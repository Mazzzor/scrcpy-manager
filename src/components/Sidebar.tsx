import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, type Device, type Paths } from "../api";
import { loadRecent, pushRecent, removeRecent } from "../storage";

interface Props {
  paths: Paths | null;
  devices: Device[];
  selected: string | null;
  onSelect: (s: string) => void;
  onRefresh: () => void;
  busy: boolean;
  onPickDir: (dir: string) => void;
  flash: (m: string) => void;
  dark: boolean;
  onToggleTheme: () => void;
  multi: string[];
  onMultiChange: (v: string[]) => void;
  multiMode: boolean;
  onToggleMulti: () => void;
}

/** "scrcpy 5.0.1 <https://...>" -> "scrcpy 5.0.1" */
function shortVer(v: string | null | undefined): string {
  if (!v) return "未检测到";
  const m = v.match(/^scrcpy\s+([\d.]+)/i);
  return m ? `scrcpy ${m[1]}` : v.slice(0, 24);
}

export default function Sidebar({
  paths,
  devices,
  selected,
  onSelect,
  onRefresh,
  busy,
  onPickDir,
  flash,
  dark,
  onToggleTheme,
  multi,
  onMultiChange,
  multiMode,
  onToggleMulti,
}: Props) {
  const [addr, setAddr] = useState("");
  const [pairAddr, setPairAddr] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [mode, setMode] = useState<"connect" | "pair">("connect");
  const [recent, setRecent] = useState<string[]>(() => loadRecent());

  const pickDir = async () => {
    try {
      const r = await open({ directory: true, multiple: false, title: "选择 scrcpy 目录" });
      if (typeof r === "string") onPickDir(r);
    } catch (e) {
      flash(String(e));
    }
  };

  const doConnect = async (target?: string) => {
    const a = (target ?? addr).trim();
    if (!a) return;
    const full = a.includes(":") ? a : `${a}:5555`;
    try {
      const r = await api.adbConnect(full);
      flash(r.trim() || "已连接");
      setRecent(pushRecent(full));
      onRefresh();
    } catch (e) {
      flash(String(e));
    }
  };

  const doPair = async () => {
    if (!pairAddr.trim() || !pairCode.trim()) return;
    try {
      const r = await api.adbPair(pairAddr.trim(), pairCode.trim());
      flash(r.trim() || "配对完成");
      setMode("connect");
      setAddr(pairAddr.split(":")[0] + ":5555");
    } catch (e) {
      flash(String(e));
    }
  };

  const toggleWireless = async (d: Device) => {
    if (d.is_tcpip) {
      try {
        await api.adbDisconnect(d.serial);
        flash("已断开 " + d.serial);
        onRefresh();
      } catch (e) {
        flash(String(e));
      }
      return;
    }
    try {
      flash("正在开启无线调试…");
      const r = await api.adbTcpip(d.serial);
      flash(r.trim() || "已切换 tcpip，请用 IP 连接");
    } catch (e) {
      flash(String(e));
    }
  };

  const toggleMulti = (serial: string) => {
    onMultiChange(
      multi.includes(serial) ? multi.filter((s) => s !== serial) : [...multi, serial]
    );
  };

  const runBatch = async (args: string[], label: string) => {
    if (multi.length === 0) return;
    try {
      const rs = await api.adbBatch(multi, args);
      const ok = rs.filter((r) => r.ok).length;
      flash(`${label}: ${ok}/${rs.length} 成功`);
    } catch (e) {
      flash(String(e));
    }
  };

  const installApk = async () => {
    if (multi.length === 0) return;
    try {
      const picked = await open({
        multiple: false,
        filters: [{ name: "APK", extensions: ["apk"] }],
        title: "选择要安装的 APK",
      });
      if (typeof picked !== "string") return;
      flash("正在安装到 " + multi.length + " 台设备…");
      const rs = await api.installApk(multi, picked);
      const ok = rs.filter((r) => r.ok).length;
      flash(`安装完成: ${ok}/${rs.length} 成功`);
    } catch (e) {
      flash(String(e));
    }
  };

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-logo">📱</div>
        <div>
          <div className="brand-name">Scrcpy Manager</div>
          <div className="brand-ver" title={paths?.version || ""}>
            {shortVer(paths?.version)}
          </div>
        </div>
        <div className="brand-spacer" />
        <button
          className={`icon-btn ${multiMode ? "on" : ""}`}
          onClick={onToggleMulti}
          title={multiMode ? "退出多选" : "多选设备（批量操作）"}
          style={multiMode ? { color: "var(--accent)", background: "var(--accent-soft)" } : undefined}
        >
          ☑
        </button>
        <button className="icon-btn" onClick={onToggleTheme} title="切换主题">
          {dark ? "☀" : "🌙"}
        </button>
      </div>

      <div className="side-section" style={{ paddingBottom: 0 }}>
        <div className="side-label">
          <span>
            设备 ({devices.length})
            {multiMode && multi.length > 0 && (
              <span style={{ color: "var(--accent)", marginLeft: 6 }}>已选 {multi.length}</span>
            )}
          </span>
          <button onClick={onRefresh} disabled={busy}>
            {busy ? "刷新中" : "刷新"}
          </button>
        </div>
      </div>

      <div className="device-list">
        {devices.length === 0 && (
          <div className="empty">
            <div className="empty-icon">🔌</div>
            没有检测到设备
            <br />
            插上 USB 或下方输入 IP 连接
          </div>
        )}
        {devices.map((d) => (
          <div
            key={d.serial}
            className={`device-card ${selected === d.serial ? "active" : ""} ${
              d.state !== "device" ? "offline" : ""
            } ${multi.includes(d.serial) ? "checked" : ""}`}
            onClick={() => (multiMode ? toggleMulti(d.serial) : onSelect(d.serial))}
          >
            <div className="device-row">
              {multiMode ? (
                <span className={`checkbox ${multi.includes(d.serial) ? "on" : ""}`}>
                  {multi.includes(d.serial) ? "✓" : ""}
                </span>
              ) : (
                <span className={`dot ${d.state === "device" ? "on" : "off"}`} />
              )}
              <span className="device-name">{d.model || d.device || d.serial}</span>
              <span className={`badge ${d.is_tcpip ? "wifi" : "usb"}`}>
                {d.is_tcpip ? "无线" : "USB"}
              </span>
            </div>
            <div className="device-serial">{d.serial}</div>
            {d.state !== "device" && (
              <div style={{ fontSize: 10, color: "var(--warn)", marginTop: 2 }}>
                {d.state === "unauthorized" ? "未授权，请查看手机屏幕" : d.state}
              </div>
            )}
            {!multiMode && (
              <div style={{ marginTop: 5, display: "flex", gap: 4 }}>
                <button
                  className="btn sm ghost"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleWireless(d);
                  }}
                  title={d.is_tcpip ? "断开无线连接" : "开启无线调试（USB 需已连接）"}
                >
                  {d.is_tcpip ? "断开" : "转无线"}
                </button>
                {d.is_tcpip && (
                  <button
                    className="btn sm ghost"
                    onClick={async (e) => {
                      e.stopPropagation();
                      try {
                        await api.adbConnect(d.serial);
                        flash("已重连");
                        onRefresh();
                      } catch (err) {
                        flash(String(err));
                      }
                    }}
                  >
                    重连
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="connect-box">
        {multiMode && (
          <div className="batch-box">
            <div className="side-label" style={{ marginBottom: 6 }}>
              <span>批量操作（{multi.length} 台）</span>
              <button
                onClick={() => onMultiChange(multi.length === devices.length ? [] : devices.map((d) => d.serial))}
              >
                {multi.length === devices.length ? "全不选" : "全选"}
              </button>
            </div>
            <div className="batch-grid">
              <button className="btn sm" onClick={installApk} disabled={multi.length === 0}>
                装 APK
              </button>
              <button
                className="btn sm"
                onClick={() => runBatch(["shell", "input", "keyevent", "KEYCODE_WAKEUP"], "唤醒")}
                disabled={multi.length === 0}
              >
                唤醒
              </button>
              <button
                className="btn sm"
                onClick={() => runBatch(["shell", "input", "keyevent", "KEYCODE_HOME"], "回桌面")}
                disabled={multi.length === 0}
              >
                回桌面
              </button>
              <button
                className="btn sm"
                onClick={() => runBatch(["shell", "am", "force-stop", "com.tencent.mm"], "强停")}
                disabled={multi.length === 0}
                title="强制停止 com.tencent.mm（示例，可按需改）"
              >
                强停微信
              </button>
            </div>
          </div>
        )}

        <div className="side-label" style={{ marginBottom: 6 }}>
          <span>{mode === "connect" ? "无线连接" : "无线配对"}</span>
          <button onClick={() => setMode(mode === "connect" ? "pair" : "connect")}>
            {mode === "connect" ? "配对" : "连接"}
          </button>
        </div>

        {mode === "connect" ? (
          <div className="connect-row">
            <input
              placeholder="192.168.1.10:5555"
              value={addr}
              onChange={(e) => setAddr(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && doConnect()}
            />
            <button className="btn" onClick={() => doConnect()}>
              连接
            </button>
          </div>
        ) : (
          <>
            <div className="connect-row">
              <input
                placeholder="配对地址 ip:port"
                value={pairAddr}
                onChange={(e) => setPairAddr(e.target.value)}
              />
            </div>
            <div className="connect-row">
              <input
                placeholder="6 位配对码"
                value={pairCode}
                onChange={(e) => setPairCode(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && doPair()}
              />
              <button className="btn" onClick={doPair}>
                配对
              </button>
            </div>
          </>
        )}

        {recent.length > 0 && mode === "connect" && (
          <div className="recent-list">
            {recent.slice(0, 4).map((r) => (
              <div key={r} className="recent-item">
                <span
                  className="recent-addr"
                  onClick={() => doConnect(r)}
                  title="点击连接"
                >
                  {r}
                </span>
                <button
                  className="recent-del"
                  onClick={() => setRecent(removeRecent(r))}
                  title="移除记录"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: "flex", gap: 4, marginTop: 6 }}>
          <button className="btn sm ghost" style={{ flex: 1 }} onClick={pickDir}>
            📁 目录
          </button>
          <button
            className="btn sm ghost"
            style={{ flex: 1 }}
            onClick={async () => {
              try {
                const r = await api.adbReconnectOffline();
                flash(r.trim() || "已重连离线设备");
                onRefresh();
              } catch (e) {
                flash(String(e));
              }
            }}
          >
            重连离线
          </button>
          <button
            className="btn sm ghost"
            style={{ flex: 1 }}
            onClick={async () => {
              try {
                await api.adbKillServer();
                flash("adb 已重启");
                onRefresh();
              } catch (e) {
                flash(String(e));
              }
            }}
          >
            重启 adb
          </button>
        </div>
        {paths?.dir && (
          <div
            className="device-serial"
            style={{ marginTop: 6, cursor: "pointer" }}
            onClick={() => api.openDir().catch(() => {})}
            title="点击打开目录"
          >
            {paths.dir}
          </div>
        )}
      </div>
    </aside>
  );
}
