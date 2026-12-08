# Scrcpy Manager

[scrcpy](https://github.com/Genymobile/scrcpy) 的图形化管理工具 —— 把 98 个命令行参数变成可视化开关，把设备连接、无线配对、多设备投屏收进一个窗口。

不用记 `--max-size=1920 --video-bit-rate=8M --max-fps=60`，点几下就行。

![界面预览](final.png)

---

## 为什么做这个

scrcpy 本身极强，但它是纯 CLI：

- 参数太多（98 个），`--help` 输出几百行，查一个参数要滚半天
- 无线连接要手敲 `adb tcpip 5555` → `adb connect ip:5555`，顺序错了就连不上
- 多设备时每次都要 `-s <serial>`，序列号靠复制粘贴
- 改个码率得翻文档确认单位是 `8M` 还是 `8000000`

这个工具把这些收进界面：**左侧选设备，中间调参数，右侧看命令和日志**。

---

## 功能

### 设备连接管理
- USB / 无线设备自动枚举，显示型号、Android 版本、分辨率、DPI、电量、ABI
- 一键切换无线：自动执行 `adb tcpip` + `adb connect`，不用记顺序
- 无线配对（Android 11+）：输入配对码即可，自动调 `adb pair`
- 最近连接记录，点一下重连
- 离线设备一键 `reconnect offline`，ADB 卡死可重启 server

### 参数可视化
- 98 个参数按 **10 个分组**整理：连接 / 视频 / 音频 / 输入控制 / 窗口 / 录制截图 / 摄像头 / 虚拟显示 / 设备行为 / 其它
- 每个参数带中文说明和默认值提示
- 布尔参数用开关，枚举参数用下拉框，可选值参数（如 `--tcpip`、`--new-display`）支持「无值 / 有值」切换
- **实时命令预览**：调参数的同时看到最终命令行，可一键复制
- 参数自动保存在本地，下次打开还在

### 场景预设
8 个开箱可用的配置，也可自己微调后再存：

| 预设 | 适用场景 |
|---|---|
| 标准镜像 | 默认画质，8M 码率，全功能控制 |
| 流畅优先 | 720p / 4M / 60fps，低延迟 |
| 画质优先 | 高分辨率高码率，看视频/看图 |
| 录制模式 | 不开窗口，直接录到文件 |
| 只读投屏 | 禁用键鼠控制，只给人看 |
| 熄屏挂机 | 关闭设备屏幕，省电跑脚本 |
| 应用多开 | 虚拟显示，同一 App 开多个实例 |
| OTG 键鼠 | 不依赖 ADB 的键鼠模拟 |

### 多设备
- 勾选多台设备批量启动投屏
- 批量执行 adb 命令：装 APK、唤醒屏幕、回桌面、强停应用
- 每台设备独立会话，可单独停止

### 其它
- 实时日志流（stdout / stderr 分色）
- 一键截图，存到 `图片\ScrcpyManager`
- 4 个 `--list-*` 查询（编码器、显示、摄像头、输入设备）
- 深浅色主题

---

## 使用

### 方式一：直接运行（推荐）

1. 从 [scrcpy Releases](https://github.com/Genymobile/scrcpy/releases) 下载 Windows 版并解压
2. 把解压出的文件夹**改名为 `scrcpy`**，和 `ScrcpyManager.exe` 放在同一目录：

```
任意文件夹\
├── ScrcpyManager.exe
└── scrcpy\
    ├── scrcpy.exe
    ├── adb.exe
    └── ...
```

3. 双击 `ScrcpyManager.exe`

程序会自动找到同目录的 `scrcpy\`。也可以放在别处，用界面左下角「目录」手动指定。

### 方式二：安装包

运行 `ScrcpyManager-Setup-0.1.0.exe` 安装。首次启动若没找到 scrcpy，点左下角「目录」选解压位置即可，之后会记住。

### 自动探测顺序

程序按以下顺序查找 scrcpy，找到即用：

1. 上次手动指定的目录（存在 `%APPDATA%\ScrcpyManager\config.json`）
2. `SCRCPY_DIR` 环境变量
3. exe 同目录 / 同目录下 `scrcpy\` / `resources\scrcpy\`
4. 各固定磁盘根目录下以 `scrcpy` 开头的文件夹
5. `Program Files\scrcpy`
6. 系统 PATH

> 只扫描固定磁盘，跳过网络盘和光驱，避免断连的网络驱动器拖慢启动。

### 系统要求

- Windows 10 1803+ / Windows 11
- **WebView2 Runtime**（Win11 自带；Win10 若缺失，[点此下载](https://developer.microsoft.com/microsoft-edge/webview2/)）
- 无需安装 VC++ 运行库，已静态链接
- 手机需开启 USB 调试

---

## 从源码构建

需要 Node.js 18+、Rust 1.77+。

```bash
npm install
npm run tauri build
```

产物在 `src-tauri/target/release/`。

### 国内网络注意事项

- **crates.io**：建议配 rsproxy 镜像。注意 rsproxy **必须直连**，走本地代理反而失败：

```toml
# ~/.cargo/config.toml
[source.crates-io]
replace-with = 'rsproxy-sparse'

[source.rsproxy-sparse]
registry = "sparse+https://rsproxy.cn/index/"

[registries.rsproxy]
index = "https://rsproxy.cn/crates.io-index"
```

- **NSIS 打包**：tauri-bundler 会自动下载 NSIS，国内常失败。手动装好后设环境变量跳过下载：

```bash
# 1. 下载解压 NSIS 3.13 到任意目录
#    https://github.com/tauri-apps/binary-releases/releases/download/nsis-3.13/nsis-3.13.zip
# 2. 下载 nsis_tauri_utils 插件，把 dll 放进 NSIS 的 Plugins/<arch>/ 下
#    https://github.com/tauri-apps/nsis-tauri-utils/releases
# 3. 指定路径
export NSIS_PATH="C:\path\to\nsis"
npx tauri build
```

### 开发模式

```bash
npm run tauri dev
```

浏览器里预览界面（用 mock 数据，不需要真机）：

```bash
npm run dev
# 打开 http://localhost:1420/?mock=1
```

---

## 技术栈

- **Tauri 2** —— 后端 Rust，体积小（3.5 MB），内存占用低
- **React 19** + TypeScript + Vite
- **adb** 做设备管理，**scrcpy** 做投屏

后端用 `std::process::Command` 拉起进程，`BufReader` 逐行读日志，通过 Tauri 事件推给前端；会话存在 `Mutex<HashMap<u32, RunningSession>>` 里。

### 项目结构

```
src/
├── args.ts              # 98 个参数定义 + 8 个预设（核心数据）
├── App.tsx              # 主界面与状态
├── api.ts               # IPC 封装
├── storage.ts           # localStorage 持久化
├── mock.ts              # 浏览器预览用的假数据
└── components/
    ├── Sidebar.tsx      # 设备列表、无线连接、批量操作
    ├── ArgPanel.tsx     # 参数渲染
    └── RightPanel.tsx   # 命令预览、启动、会话、日志

src-tauri/src/lib.rs     # 全部后端逻辑（约 840 行）
```

### 关于 GPU 参数

`tauri.conf.json` 里给 WebView2 加了：

```json
"additionalBrowserArgs": "--disable-gpu --disable-software-rasterizer --no-sandbox"
```

部分机器上 WebView2 渲染进程会在默认 GPU 配置下启动即崩（窗口全白，Breadcrumbs 记 `RenderProcessGone`）。加这几个参数可解，代价是界面渲染走软件光栅，对这种工具界面无感知。

---

## 已知限制

- 仅支持 Windows（后端有 `#[cfg(windows)]` 分支，跨平台需改 `no_window()` 和盘符扫描）
- 截图功能依赖 `adb exec-out screencap`，部分定制 ROM 可能失败
- 参数表基于 scrcpy 5.0.1，上游新增参数需手动补进 `src/args.ts`

## 相关

- [scrcpy](https://github.com/Genymobile/scrcpy) —— 本项目只是它的界面，投屏能力全部来自它
- [Tauri](https://tauri.app/)

## License

MIT
