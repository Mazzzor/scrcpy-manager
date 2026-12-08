import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, events, type Device, type DeviceInfo, type LogLine, type Paths, type SessionInfo } from "./api";
import { ARGS, ARG_GROUPS, PRESETS, primaryFlag, type ArgDef } from "./args";
import { loadTheme, loadValues, saveTheme, saveValues } from "./storage";
import Sidebar from "./components/Sidebar";
import ArgPanel from "./components/ArgPanel";
import RightPanel from "./components/RightPanel";

export type ArgValues = Record<string, string | boolean>;
const BARE = "__BARE__";

export default function App() {
  const [paths, setPaths] = useState<Paths | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [values, setValues] = useState<ArgValues>(() => loadValues());
  const [preset, setPreset] = useState<string>("default");
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<string>("connect");
  const [dark, setDark] = useState(() => loadTheme());
  const [multi, setMulti] = useState<string[]>([]);
  const [multiMode, setMultiMode] = useState(false);
  const toastTimer = useRef<number | null>(null);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    saveTheme(dark);
  }, [dark]);

  // 参数变更自动保存
  useEffect(() => {
    saveValues(values);
  }, [values]);

  // 初始化
  useEffect(() => {
    (async () => {
      try {
        const p = await api.getPaths();
        setPaths(p);
        if (p.dir) await refreshDevices();
        else flash("未自动找到 scrcpy，请在左下角指定目录");
      } catch (e) {
        flash(String(e));
      }
      // 自检：把渲染结果回传给后端（仅用于自动化验证，需 SM_SELFTEST=1）
      const st = await invoke<boolean>("selftest_enabled").catch(() => false);
      if (st) {
        setTimeout(async () => {
          const q = (s: string) => document.querySelectorAll(s).length;
          const first = (await api.listDevices().catch(() => []))[0];
          const report = {
            ts: new Date().toISOString(),
            brand: document.querySelector(".brand-name")?.textContent ?? null,
            deviceCards: q(".device-card"),
            tabs: q(".tab"),
            argRows: q(".arg-row"),
            cmd: document.querySelector(".cmd-code")?.textContent?.trim() ?? null,
            bodyLen: document.body.innerText.length,
            devices: (await api.listDevices().catch(() => [])).map((d) => d.serial),
            info: first ? await api.deviceInfo(first.serial).catch(() => null) : null,
          };
          await invoke("report_ready", { payload: JSON.stringify(report) }).catch(() => {});
        }, 3000);
      }
    })();
  }, []);

  const refreshDevices = useCallback(async () => {
    setBusy(true);
    try {
      const d = await api.listDevices();
      setDevices(d);
      setSelected((cur) => {
        if (cur && d.some((x) => x.serial === cur)) return cur;
        return d.find((x) => x.state === "device")?.serial ?? d[0]?.serial ?? null;
      });
    } catch (e) {
      flash("设备列表获取失败: " + String(e));
    } finally {
      setBusy(false);
    }
  }, [flash]);

  // 选中设备变化 -> 拉详情
  useEffect(() => {
    if (!selected) {
      setInfo(null);
      return;
    }
    let alive = true;
    api
      .deviceInfo(selected)
      .then((i) => alive && setInfo(i))
      .catch(() => alive && setInfo(null));
    return () => {
      alive = false;
    };
  }, [selected, devices]);

  // 事件订阅
  useEffect(() => {
    const un1 = events.onLog((l) =>
      setLogs((prev) => {
        const next = prev.length > 1200 ? prev.slice(-900) : prev;
        return [...next, l];
      })
    );
    const un2 = events.onExit((p) => {
      setSessions((s) => s.map((x) => (x.id === p.session_id ? { ...x, running: false } : x)));
      refreshDevices();
    });
    return () => {
      un1.then((f) => f());
      un2.then((f) => f());
    };
  }, [refreshDevices]);

  // 轮询会话与设备
  useEffect(() => {
    const pull = async () => {
      try {
        const s = await api.listSessions();
        setSessions((prev) => {
          if (prev.length !== s.length) return s;
          const changed = s.some((x, i) => x.running !== prev[i]?.running);
          return changed ? s : prev;
        });
      } catch {
        /* ignore */
      }
    };
    pull();
    const t = window.setInterval(pull, 2000);
    return () => window.clearInterval(t);
  }, []);

  // 组装 argv
  const argv = useMemo(() => {
    const out: string[] = [];
    for (const def of ARGS) {
      const flag = primaryFlag(def.flag);
      const v = values[def.flag];
      if (v === undefined || v === false) continue;
      if (def.type === "bool") {
        if (v === true) out.push(flag);
        continue;
      }
      const s = String(v);
      if (s === "") continue;
      if (s === BARE) {
        out.push(flag);
        continue;
      }
      out.push(`${flag}=${s}`);
    }
    return out;
  }, [values]);

  const setValue = useCallback((flag: string, v: string | boolean) => {
    setValues((prev) => {
      const next = { ...prev };
      if (v === false || v === "") delete next[flag];
      else next[flag] = v;
      return next;
    });
    setPreset("");
  }, []);

  const applyPreset = useCallback((id: string) => {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    setValues({ ...p.args });
    setPreset(id);
  }, []);

  const launch = useCallback(async () => {
    if (!selected) {
      flash("请先选择一个设备");
      return;
    }
    setBusy(true);
    try {
      const title =
        (typeof values["--window-title"] === "string" && values["--window-title"]) ||
        info?.model ||
        selected;
      const s = await api.launch(selected, argv, String(title));
      setSessions((prev) => [...prev, s]);
      flash(`已启动会话 #${s.id}`);
    } catch (e) {
      flash("启动失败: " + String(e));
    } finally {
      setBusy(false);
    }
  }, [selected, argv, values, info, flash]);

  /** 对多台设备同时启动 */
  const launchMulti = useCallback(async () => {
    const targets = multi.filter((s) => devices.some((d) => d.serial === s && d.state === "device"));
    if (targets.length === 0) {
      flash("请先勾选要批量启动的设备");
      return;
    }
    setBusy(true);
    let ok = 0;
    const started: SessionInfo[] = [];
    for (const serial of targets) {
      try {
        const d = devices.find((x) => x.serial === serial);
        const s = await api.launch(serial, argv, d?.model || serial);
        started.push(s);
        ok++;
      } catch (e) {
        flash(`${serial} 启动失败: ${String(e)}`);
      }
    }
    setSessions((prev) => [...prev, ...started]);
    setBusy(false);
    flash(`批量启动 ${ok}/${targets.length} 台`);
  }, [multi, devices, argv, flash]);

  const screenshot = useCallback(async () => {
    if (!selected) {
      flash("请先选择设备");
      return;
    }
    try {
      // 传空目录，由后端落到 %USERPROFILE%\Pictures\ScrcpyManager，
      // 不往用户的 scrcpy 安装目录里写文件
      const p = await api.takeScreenshot(selected, "");
      flash("截图已保存: " + p.split(/[\\/]/).pop());
    } catch (e) {
      flash("截图失败: " + String(e));
    }
  }, [selected, flash]);

  const stop = useCallback(
    async (id: number) => {
      try {
        await api.stopSession(id);
        setSessions((s) => s.map((x) => (x.id === id ? { ...x, running: false } : x)));
      } catch (e) {
        flash(String(e));
      }
    },
    [flash]
  );

  const onPickDir = useCallback(async (dir: string) => {
    try {
      const p = await api.setDir(dir);
      setPaths(p);
      await refreshDevices();
      flash("已切换 scrcpy 目录");
    } catch (e) {
      flash(String(e));
    }
  }, [flash, refreshDevices]);

  const clearLogs = () => setLogs([]);

  return (
    <div className="app">
      <Sidebar
        paths={paths}
        devices={devices}
        selected={selected}
        onSelect={setSelected}
        onRefresh={refreshDevices}
        busy={busy}
        onPickDir={onPickDir}
        flash={flash}
        dark={dark}
        onToggleTheme={() => setDark((d) => !d)}
        multi={multi}
        onMultiChange={setMulti}
        multiMode={multiMode}
        onToggleMulti={() => {
          setMultiMode((m) => {
            if (m) setMulti([]);
            return !m;
          });
        }}
      />

      <div className="main">
        <div className="toolbar">
          {selected ? (
            <div className="target-chip">
              <span className={`dot ${devices.find((d) => d.serial === selected)?.state === "device" ? "on" : "off"}`} />
              <span>
                {devices.find((d) => d.serial === selected)?.model || info?.model || "未知设备"}
              </span>
              <span className="serial">{selected}</span>
            </div>
          ) : (
            <span style={{ color: "var(--text-faint)", fontSize: 12 }}>未选择设备</span>
          )}
          <div className="toolbar-spacer" />
          {argv.length > 0 && (
            <button className="btn ghost sm" onClick={() => setValues({})} title="清空所有参数">
              清空参数 ({argv.length})
            </button>
          )}
        </div>

        <div className="content">
          <div className="panel">
            {!paths?.dir && (
              <div className="notice warn">
                <span>⚠</span>
                <div>
                  没找到 scrcpy.exe。请把 scrcpy 解压到本程序同目录，或点左下角「目录」手动指定
                  解压后的文件夹（里面应有 <code>scrcpy.exe</code>）。
                </div>
              </div>
            )}

            {info && (
              <div className="info-grid">
                <InfoItem k="型号" v={info.model} />
                <InfoItem k="品牌" v={info.brand} />
                <InfoItem k="Android" v={info.android} />
                <InfoItem k="SDK" v={info.sdk} />
                <InfoItem k="分辨率" v={info.resolution} />
                <InfoItem k="DPI" v={info.density} />
                <InfoItem k="电量" v={info.battery} />
                <InfoItem k="IP" v={info.ip} />
              </div>
            )}

            <div className="section-head">
              <h3>场景预设</h3>
              <span className="count">{PRESETS.length}</span>
            </div>
            <div className="preset-grid">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  className={`preset-card ${preset === p.id ? "active" : ""}`}
                  onClick={() => applyPreset(p.id)}
                >
                  <div className="preset-title">
                    <span>{p.icon}</span>
                    <span>{p.name}</span>
                  </div>
                  <div className="preset-desc">{p.desc}</div>
                </button>
              ))}
            </div>

            <div className="section-head">
              <h3>参数</h3>
              <span className="count">{ARGS.length}</span>
            </div>

            <div className="tabs">
              {ARG_GROUPS.map((g) => {
                const total = ARGS.filter((a) => a.group === g.key).length;
                const on = ARGS.filter(
                  (a) => a.group === g.key && values[a.flag] !== undefined && values[a.flag] !== false
                ).length;
                return (
                  <button
                    key={g.key}
                    className={`tab ${tab === g.key ? "active" : ""}`}
                    onClick={() => setTab(g.key)}
                  >
                    <span>{g.icon}</span>
                    <span>{g.label}</span>
                    {on > 0 && <span className="tab-count">{on}</span>}
                    {on === 0 && <span className="tab-total">{total}</span>}
                  </button>
                );
              })}
            </div>

            <ArgPanel
              args={ARGS.filter((a) => a.group === tab)}
              values={values}
              onChange={setValue}
            />
          </div>

          <RightPanel
            argv={argv}
            serial={selected ?? ""}
            scrcpyPath={paths?.scrcpy ?? null}
            sessions={sessions}
            logs={logs}
            onLaunch={launch}
            onStop={stop}
            onClearLogs={clearLogs}
            onClearSessions={async () => {
              await api.clearSessions();
              setSessions(await api.listSessions());
            }}
            busy={busy}
            canLaunch={!!selected && !!paths?.dir}
            flash={flash}
            onScreenshot={screenshot}
            multi={multi}
            onLaunchMulti={launchMulti}
            onQuery={async (q) => {
              if (!selected) return "";
              return api.scrcpyQuery(selected, q);
            }}
          />
        </div>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function InfoItem({ k, v }: { k: string; v: string | null }) {
  if (!v) return null;
  return (
    <div className="info-item">
      <div className="info-k">{k}</div>
      <div className="info-v" title={v}>
        {v}
      </div>
    </div>
  );
}

export { BARE };
