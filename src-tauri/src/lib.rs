use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn no_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Device {
    pub serial: String,
    pub state: String,
    pub model: String,
    pub product: String,
    pub device: String,
    pub transport_id: String,
    pub is_tcpip: bool,
}

#[derive(Debug, Serialize, Clone)]
pub struct SessionInfo {
    pub id: u32,
    pub serial: String,
    pub title: String,
    pub args: Vec<String>,
    pub pid: u32,
    pub running: bool,
}

#[derive(Debug, Serialize, Clone)]
pub struct LogLine {
    pub session_id: u32,
    pub stream: String,
    pub text: String,
}

struct RunningSession {
    info: SessionInfo,
    child: Child,
}

#[derive(Default)]
pub struct AppState {
    scrcpy_dir: Mutex<Option<PathBuf>>,
    sessions: Mutex<HashMap<u32, RunningSession>>,
    next_id: Mutex<u32>,
}

fn resolve_exe(dir: &Path, name: &str) -> Option<PathBuf> {
    let p = dir.join(name);
    if p.is_file() {
        Some(p)
    } else {
        None
    }
}

/// 列出本机存在的固定磁盘根目录（跳过光驱、可移动盘、断开的网络盘，
/// 避免 `is_dir()` 在断连的网络驱动器上长时间阻塞）。
#[cfg(windows)]
fn local_drive_roots() -> Vec<PathBuf> {
    const DRIVE_REMOVABLE: u32 = 2;
    const DRIVE_FIXED: u32 = 3;
    const DRIVE_REMOTE: u32 = 4;
    const DRIVE_CDROM: u32 = 5;
    let _ = (DRIVE_REMOVABLE, DRIVE_REMOTE, DRIVE_CDROM);

    #[link(name = "kernel32")]
    extern "system" {
        fn GetLogicalDrives() -> u32;
        fn GetDriveTypeW(lpRootPathName: *const u16) -> u32;
    }

    let mask = unsafe { GetLogicalDrives() };
    let mut out = Vec::new();
    for i in 0..26u32 {
        if mask & (1 << i) == 0 {
            continue;
        }
        let letter = (b'A' + i as u8) as char;
        let root = format!("{}:\\", letter);
        let wide: Vec<u16> = root.encode_utf16().chain(std::iter::once(0)).collect();
        let ty = unsafe { GetDriveTypeW(wide.as_ptr()) };
        // 只认固定磁盘，网络盘/光驱/可移动盘一律跳过
        if ty == DRIVE_FIXED {
            out.push(PathBuf::from(root));
        }
    }
    out
}

#[cfg(not(windows))]
fn local_drive_roots() -> Vec<PathBuf> {
    vec![PathBuf::from("/")]
}

/// 常见安装位置探测。顺序：用户指定 → 环境变量 → exe 同目录 →
/// 各磁盘根目录下以 scrcpy 开头的文件夹 → PATH。
/// 不假设任何特定用户的路径。
fn candidate_dirs() -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = Vec::new();

    // 1. 用户上次在设置里指定的目录（持久化在 %APPDATA%\ScrcpyManager\config.json）
    if let Some(p) = load_saved_dir() {
        v.push(p);
    }

    // 2. 环境变量
    if let Ok(p) = std::env::var("SCRCPY_DIR") {
        if !p.trim().is_empty() {
            v.push(PathBuf::from(p));
        }
    }

    // 3. exe 同目录 / 同级 scrcpy 子目录（绿色版放一起即可用）
    if let Ok(exe) = std::env::current_exe() {
        if let Some(d) = exe.parent() {
            v.push(d.join("scrcpy"));
            v.push(d.to_path_buf());
            v.push(d.join("resources").join("scrcpy"));
        }
    }

    // 4. 各固定磁盘根目录下扫描以 "scrcpy" 开头的目录（覆盖 scrcpy-win64-vX.Y 这类解压包）
    for root in local_drive_roots() {
        if let Ok(rd) = std::fs::read_dir(&root) {
            let mut hits: Vec<PathBuf> = rd
                .flatten()
                .filter(|e| e.file_type().map(|t| t.is_dir()).unwrap_or(false))
                .filter(|e| {
                    e.file_name()
                        .to_string_lossy()
                        .to_ascii_lowercase()
                        .starts_with("scrcpy")
                })
                .map(|e| e.path())
                .collect();
            hits.sort();
            v.extend(hits);
        }
        for n in ["scrcpy", "Program Files\\scrcpy", "Program Files (x86)\\scrcpy"] {
            v.push(root.join(n));
        }
    }

    // 5. PATH 里的 scrcpy
    if let Ok(paths) = std::env::var("PATH") {
        for p in std::env::split_paths(&paths) {
            v.push(p);
        }
    }
    v
}

/// 配置文件路径：%APPDATA%\ScrcpyManager\config.json（与安装目录无关，可写）
fn config_path() -> Option<PathBuf> {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .or_else(|_| std::env::var("LOCALAPPDATA").map(PathBuf::from))
        .ok()?;
    Some(base.join("ScrcpyManager").join("config.json"))
}

fn load_saved_dir() -> Option<PathBuf> {
    let p = config_path()?;
    let s = std::fs::read_to_string(&p).ok()?;
    let v: serde_json::Value = serde_json::from_str(&s).ok()?;
    let d = v.get("scrcpy_dir")?.as_str()?;
    let pb = PathBuf::from(d);
    if resolve_exe(&pb, "scrcpy.exe").is_some() {
        Some(pb)
    } else {
        None
    }
}

fn save_dir(dir: &Path) -> Result<(), String> {
    let p = config_path().ok_or("无法定位配置目录")?;
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let data = serde_json::json!({ "scrcpy_dir": dir.to_string_lossy() });
    std::fs::write(&p, serde_json::to_string_pretty(&data).unwrap())
        .map_err(|e| e.to_string())
}

fn detect_dir() -> Option<PathBuf> {
    for d in candidate_dirs() {
        if resolve_exe(&d, "scrcpy.exe").is_some() {
            return Some(d);
        }
    }
    None
}

#[derive(Serialize)]
pub struct Paths {
    pub dir: Option<String>,
    pub scrcpy: Option<String>,
    pub adb: Option<String>,
    pub version: Option<String>,
}

/// 是否启用自检（通过环境变量 SM_SELFTEST=1 开启）
#[tauri::command]
fn selftest_enabled() -> bool {
    std::env::var("SM_SELFTEST").map(|v| v == "1").unwrap_or(false)
}

fn read_version(dir: &Path) -> Option<String> {
    let exe = resolve_exe(dir, "scrcpy.exe")?;
    let mut cmd = Command::new(exe);
    cmd.arg("--version");
    no_window(&mut cmd);
    let out = cmd.output().ok()?;
    let s = String::from_utf8_lossy(&out.stdout);
    s.lines()
        .next()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
}

#[tauri::command]
fn get_paths(state: State<AppState>) -> Paths {
    let dir = state.scrcpy_dir.lock().unwrap().clone().or_else(detect_dir);
    match dir {
        Some(d) => Paths {
            scrcpy: resolve_exe(&d, "scrcpy.exe").map(|p| p.to_string_lossy().to_string()),
            adb: resolve_exe(&d, "adb.exe").map(|p| p.to_string_lossy().to_string()),
            version: read_version(&d),
            dir: Some(d.to_string_lossy().to_string()),
        },
        None => Paths {
            dir: None,
            scrcpy: None,
            adb: None,
            version: None,
        },
    }
}

#[tauri::command]
fn set_dir(state: State<AppState>, dir: String) -> Result<Paths, String> {
    let p = PathBuf::from(&dir);
    if !p.is_dir() {
        return Err(format!("目录不存在: {}", dir));
    }
    if resolve_exe(&p, "scrcpy.exe").is_none() {
        return Err("该目录下没有 scrcpy.exe".into());
    }
    save_dir(&p)?;
    *state.scrcpy_dir.lock().unwrap() = Some(p);
    Ok(get_paths(state))
}

fn current_dir(state: &State<AppState>) -> Result<PathBuf, String> {
    state
        .scrcpy_dir
        .lock()
        .unwrap()
        .clone()
        .or_else(detect_dir)
        .ok_or_else(|| "未找到 scrcpy，请先设置目录".to_string())
}

fn adb_path(state: &State<AppState>) -> Result<PathBuf, String> {
    let dir = current_dir(state)?;
    resolve_exe(&dir, "adb.exe").ok_or_else(|| "未找到 adb.exe".to_string())
}

fn run_adb(state: &State<AppState>, args: &[&str]) -> Result<String, String> {
    let adb = adb_path(state)?;
    let mut cmd = Command::new(adb);
    cmd.args(args);
    no_window(&mut cmd);
    let out = cmd.output().map_err(|e| e.to_string())?;
    let mut s = String::from_utf8_lossy(&out.stdout).to_string();
    let err = String::from_utf8_lossy(&out.stderr).to_string();
    if s.trim().is_empty() {
        s = err;
    }
    Ok(s)
}

fn parse_devices(raw: &str) -> Vec<Device> {
    let mut out = Vec::new();
    for line in raw.lines().skip(1) {
        let line = line.trim();
        if line.is_empty() || line.starts_with('*') {
            continue;
        }
        let mut it = line.split_whitespace();
        let serial = match it.next() {
            Some(s) => s.to_string(),
            None => continue,
        };
        let state = it.next().unwrap_or("unknown").to_string();
        let mut model = String::new();
        let mut product = String::new();
        let mut device = String::new();
        let mut transport_id = String::new();
        for tok in it {
            if let Some(v) = tok.strip_prefix("model:") {
                model = v.replace('_', " ");
            } else if let Some(v) = tok.strip_prefix("product:") {
                product = v.to_string();
            } else if let Some(v) = tok.strip_prefix("device:") {
                device = v.to_string();
            } else if let Some(v) = tok.strip_prefix("transport_id:") {
                transport_id = v.to_string();
            }
        }
        let is_tcpip = serial.contains(':');
        out.push(Device {
            serial,
            state,
            model,
            product,
            device,
            transport_id,
            is_tcpip,
        });
    }
    out
}

#[tauri::command]
fn list_devices(state: State<AppState>) -> Result<Vec<Device>, String> {
    let raw = run_adb(&state, &["devices", "-l"])?;
    Ok(parse_devices(&raw))
}

#[tauri::command]
fn adb_connect(state: State<AppState>, addr: String) -> Result<String, String> {
    run_adb(&state, &["connect", &addr])
}

#[tauri::command]
fn adb_disconnect(state: State<AppState>, addr: String) -> Result<String, String> {
    run_adb(&state, &["disconnect", &addr])
}

#[tauri::command]
fn adb_tcpip(state: State<AppState>, serial: String, port: Option<u16>) -> Result<String, String> {
    let p = port.unwrap_or(5555).to_string();
    run_adb(&state, &["-s", &serial, "tcpip", &p])
}

#[tauri::command]
fn adb_pair(state: State<AppState>, addr: String, code: String) -> Result<String, String> {
    run_adb(&state, &["pair", &addr, &code])
}

#[tauri::command]
fn adb_reconnect_offline(state: State<AppState>) -> Result<String, String> {
    run_adb(&state, &["reconnect", "offline"])
}

#[tauri::command]
fn adb_kill_server(state: State<AppState>) -> Result<String, String> {
    let r = run_adb(&state, &["kill-server"])?;
    let s = run_adb(&state, &["start-server"])?;
    Ok(format!("{}\n{}", r.trim(), s.trim()))
}

/// 从设备截图并保存到本地
/// 截图默认保存目录：%USERPROFILE%\Pictures\ScrcpyManager
/// （不写进用户的 scrcpy 安装目录，避免污染别人的程序文件）
fn default_shot_dir() -> PathBuf {
    if let Ok(up) = std::env::var("USERPROFILE") {
        return PathBuf::from(up).join("Pictures").join("ScrcpyManager");
    }
    std::env::temp_dir().join("ScrcpyManager")
}

#[tauri::command]
fn take_screenshot(state: State<AppState>, serial: String, out_dir: String) -> Result<String, String> {
    use std::io::Write;
    let adb = adb_path(&state)?;
    let mut cmd = Command::new(&adb);
    cmd.args(["-s", &serial, "exec-out", "screencap", "-p"]);
    no_window(&mut cmd);
    let out = cmd.output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).to_string());
    }
    let data = out.stdout;
    if data.len() < 100 {
        return Err("截图数据异常（可能设备未授权或屏幕锁定）".into());
    }

    let dir = if out_dir.trim().is_empty() {
        default_shot_dir()
    } else {
        PathBuf::from(&out_dir)
    };
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建目录失败: {}", e))?;

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let safe_serial = serial.replace(':', "_").replace('.', "_");
    let file = dir.join(format!("{}_{}.png", safe_serial, ts));

    let mut f = std::fs::File::create(&file).map_err(|e| format!("写入失败: {}", e))?;
    f.write_all(&data).map_err(|e| e.to_string())?;
    Ok(file.to_string_lossy().to_string())
}

/// 批量对多台设备执行 adb 命令（群控基础）
#[derive(Serialize)]
pub struct BatchResult {
    pub serial: String,
    pub ok: bool,
    pub output: String,
}

#[tauri::command]
fn adb_batch(state: State<AppState>, serials: Vec<String>, args: Vec<String>) -> Vec<BatchResult> {
    let adb = match adb_path(&state) {
        Ok(a) => a,
        Err(e) => {
            return serials
                .into_iter()
                .map(|s| BatchResult {
                    serial: s,
                    ok: false,
                    output: e.clone(),
                })
                .collect()
        }
    };
    let mut results = Vec::new();
    for serial in serials {
        let mut cmd = Command::new(&adb);
        cmd.arg("-s").arg(&serial);
        for a in &args {
            cmd.arg(a);
        }
        no_window(&mut cmd);
        match cmd.output() {
            Ok(o) => {
                let mut text = String::from_utf8_lossy(&o.stdout).to_string();
                if !o.status.success() {
                    let e = String::from_utf8_lossy(&o.stderr).to_string();
                    if !e.trim().is_empty() {
                        text.push_str(&e);
                    }
                }
                results.push(BatchResult {
                    serial,
                    ok: o.status.success(),
                    output: text.trim().to_string(),
                });
            }
            Err(e) => results.push(BatchResult {
                serial,
                ok: false,
                output: e.to_string(),
            }),
        }
    }
    results
}

/// 安装 APK 到指定设备
#[tauri::command]
fn install_apk(state: State<AppState>, serials: Vec<String>, path: String) -> Vec<BatchResult> {
    if !Path::new(&path).is_file() {
        return serials
            .into_iter()
            .map(|s| BatchResult {
                serial: s,
                ok: false,
                output: "APK 文件不存在".into(),
            })
            .collect();
    }
    adb_batch(state, serials, vec!["install".into(), "-r".into(), path])
}

#[derive(Serialize)]
pub struct DeviceInfo {
    pub model: Option<String>,
    pub brand: Option<String>,
    pub android: Option<String>,
    pub sdk: Option<String>,
    pub resolution: Option<String>,
    pub density: Option<String>,
    pub battery: Option<String>,
    pub ip: Option<String>,
    pub abi: Option<String>,
}

fn prop(state: &State<AppState>, serial: &str, key: &str) -> Option<String> {
    let r = run_adb(state, &["-s", serial, "shell", "getprop", key]).ok()?;
    let t = r.trim().to_string();
    if t.is_empty() {
        None
    } else {
        Some(t)
    }
}

#[tauri::command]
fn device_info(state: State<AppState>, serial: String) -> Result<DeviceInfo, String> {
    let model = prop(&state, &serial, "ro.product.model");
    let brand = prop(&state, &serial, "ro.product.brand");
    let android = prop(&state, &serial, "ro.build.version.release");
    let sdk = prop(&state, &serial, "ro.build.version.sdk");
    let abi = prop(&state, &serial, "ro.product.cpu.abi");
    let wm = run_adb(&state, &["-s", &serial, "shell", "wm", "size"])
        .unwrap_or_default()
        .trim()
        .to_string();
    let resolution = wm
        .split(':')
        .nth(1)
        .map(|s| s.trim().to_string())
        .or(Some(wm))
        .filter(|s| !s.is_empty());
    let dm = run_adb(&state, &["-s", &serial, "shell", "wm", "density"])
        .unwrap_or_default()
        .trim()
        .to_string();
    let density = dm
        .split(':')
        .nth(1)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let battery = run_adb(
        &state,
        &["-s", &serial, "shell", "dumpsys", "battery"],
    )
    .unwrap_or_default()
    .lines()
    .find(|l| l.trim_start().starts_with("level:"))
    .map(|l| l.split(':').nth(1).unwrap_or("").trim().to_string())
    .filter(|s| !s.is_empty())
    .map(|v| format!("{}%", v));
    let ip = run_adb(
        &state,
        &["-s", &serial, "shell", "ip", "route"],
    )
    .unwrap_or_default()
    .split_whitespace()
    .skip_while(|t| *t != "src")
    .nth(1)
    .map(|s| s.to_string());
    Ok(DeviceInfo {
        model,
        brand,
        android,
        sdk,
        resolution,
        density,
        battery,
        ip,
        abi,
    })
}

/// 跑一次性 scrcpy 查询命令（--list-apps 等），返回原始输出
#[tauri::command]
fn scrcpy_query(state: State<AppState>, serial: String, query: String) -> Result<String, String> {
    let allowed = ["--list-apps", "--list-displays", "--list-cameras", "--list-camera-sizes", "--list-encoders"];
    if !allowed.contains(&query.as_str()) {
        return Err(format!("不允许的查询: {}", query));
    }
    let dir = current_dir(&state)?;
    let exe = resolve_exe(&dir, "scrcpy.exe").ok_or("未找到 scrcpy.exe")?;
    let mut cmd = Command::new(exe);
    cmd.arg("-s").arg(&serial).arg(&query);
    cmd.current_dir(&dir);
    no_window(&mut cmd);
    let out = cmd.output().map_err(|e| e.to_string())?;
    let mut s = String::from_utf8_lossy(&out.stdout).to_string();
    s.push_str(&String::from_utf8_lossy(&out.stderr));
    Ok(s)
}

fn spawn_reader<R: std::io::Read + Send + 'static>(
    app: tauri::AppHandle,
    session_id: u32,
    stream: &'static str,
    reader: R,
) {
    std::thread::spawn(move || {
        let buf = BufReader::new(reader);
        for line in buf.lines() {
            match line {
                Ok(text) => {
                    let _ = app.emit(
                        "scrcpy-log",
                        LogLine {
                            session_id,
                            stream: stream.to_string(),
                            text,
                        },
                    );
                }
                Err(_) => break,
            }
        }
    });
}

#[tauri::command]
fn launch_scrcpy(
    app: tauri::AppHandle,
    state: State<AppState>,
    serial: String,
    args: Vec<String>,
    title: String,
) -> Result<SessionInfo, String> {
    let dir = current_dir(&state)?;
    let exe = resolve_exe(&dir, "scrcpy.exe").ok_or("未找到 scrcpy.exe")?;

    let mut cmd = Command::new(&exe);
    if !serial.is_empty() {
        cmd.arg("-s").arg(&serial);
    }
    for a in &args {
        cmd.arg(a);
    }
    cmd.current_dir(&dir);
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped()).stdin(Stdio::null());
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd.spawn().map_err(|e| format!("启动失败: {}", e))?;
    let pid = child.id();

    let mut id_guard = state.next_id.lock().unwrap();
    *id_guard += 1;
    let session_id = *id_guard;
    drop(id_guard);

    if let Some(out) = child.stdout.take() {
        spawn_reader(app.clone(), session_id, "stdout", out);
    }
    if let Some(err) = child.stderr.take() {
        spawn_reader(app.clone(), session_id, "stderr", err);
    }

    let info = SessionInfo {
        id: session_id,
        serial: serial.clone(),
        title,
        args,
        pid,
        running: true,
    };

    state.sessions.lock().unwrap().insert(
        session_id,
        RunningSession {
            info: info.clone(),
            child,
        },
    );

    // 后台等待退出，通知前端
    let app2 = app.clone();
    let handle = app.clone();
    std::thread::spawn(move || {
        // 通过 try_wait 轮询判断退出
        loop {
            std::thread::sleep(std::time::Duration::from_millis(600));
            let st = handle.state::<AppState>();
            let mut map = st.sessions.lock().unwrap();
            if let Some(s) = map.get_mut(&session_id) {
                match s.child.try_wait() {
                    Ok(Some(status)) => {
                        s.info.running = false;
                        let code = status.code();
                        drop(map);
                        let _ = app2.emit(
                            "scrcpy-exit",
                            serde_json::json!({
                                "session_id": session_id,
                                "code": code
                            }),
                        );
                        break;
                    }
                    Ok(None) => {}
                    Err(_) => break,
                }
            } else {
                break;
            }
        }
    });

    Ok(info)
}

#[tauri::command]
fn list_sessions(state: State<AppState>) -> Vec<SessionInfo> {
    let mut map = state.sessions.lock().unwrap();
    let mut out = Vec::new();
    for (_, s) in map.iter_mut() {
        if let Ok(Some(_)) = s.child.try_wait() {
            s.info.running = false;
        }
        out.push(s.info.clone());
    }
    out.sort_by_key(|s| s.id);
    out
}

#[tauri::command]
fn stop_session(state: State<AppState>, id: u32) -> Result<(), String> {
    let mut map = state.sessions.lock().unwrap();
    if let Some(s) = map.get_mut(&id) {
        s.child.kill().map_err(|e| e.to_string())?;
        s.info.running = false;
        Ok(())
    } else {
        Err("会话不存在".into())
    }
}

#[tauri::command]
fn clear_sessions(state: State<AppState>) -> usize {
    let mut map = state.sessions.lock().unwrap();
    let ids: Vec<u32> = map
        .iter()
        .filter(|(_, s)| !s.info.running)
        .map(|(k, _)| *k)
        .collect();
    for id in &ids {
        map.remove(id);
    }
    ids.len()
}

/// 生成等价的完整命令行（供 UI 预览/复制）
#[tauri::command]
fn build_command(state: State<AppState>, serial: String, args: Vec<String>) -> String {
    let dir = state
        .scrcpy_dir
        .lock()
        .unwrap()
        .clone()
        .or_else(detect_dir);
    // 未找到目录时只输出裸命令名，不编造任何路径
    let head = match dir {
        Some(d) => format!("\"{}\"", d.join("scrcpy.exe").to_string_lossy()),
        None => "scrcpy".to_string(),
    };
    let mut parts = vec![head];
    if !serial.is_empty() {
        parts.push("-s".into());
        parts.push(serial);
    }
    for a in args {
        if a.contains(' ') {
            parts.push(format!("\"{}\"", a));
        } else {
            parts.push(a);
        }
    }
    parts.join(" ")
}

#[tauri::command]
fn open_dir(app: tauri::AppHandle, state: State<AppState>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let dir = current_dir(&state)?;
    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

/// 自检上报：前端挂载后写入临时文件，用于验证 WebView 渲染与 IPC 链路
#[tauri::command]
fn report_ready(payload: String) -> Result<String, String> {
    let path = std::env::temp_dir().join("scrcpy-manager-ready.log");
    let line = format!("{}\n", payload);
    use std::io::Write;
    let mut f = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    f.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}


#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            get_paths,
            set_dir,
            list_devices,
            device_info,
            adb_connect,
            adb_disconnect,
            adb_tcpip,
            adb_pair,
            adb_reconnect_offline,
            adb_kill_server,
            scrcpy_query,
            launch_scrcpy,
            list_sessions,
            stop_session,
            clear_sessions,
            build_command,
            open_dir,
            report_ready,
            selftest_enabled,
            take_screenshot,
            adb_batch,
            install_apk
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
