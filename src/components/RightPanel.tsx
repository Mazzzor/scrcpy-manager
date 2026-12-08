import { useEffect, useRef, useState } from "react";
import type { LogLine, SessionInfo } from "../api";

interface Props {
  argv: string[];
  serial: string;
  scrcpyPath: string | null;
  sessions: SessionInfo[];
  logs: LogLine[];
  onLaunch: () => void;
  onStop: (id: number) => void;
  onClearLogs: () => void;
  onClearSessions: () => void;
  busy: boolean;
  canLaunch: boolean;
  flash: (m: string) => void;
  onQuery: (q: string) => Promise<string>;
  onScreenshot: () => void;
  multi: string[];
  onLaunchMulti: () => void;
}

export default function RightPanel({
  argv,
  serial,
  scrcpyPath,
  sessions,
  logs,
  onLaunch,
  onStop,
  onClearLogs,
  onClearSessions,
  busy,
  canLaunch,
  flash,
  onQuery,
  onScreenshot,
  multi,
  onLaunchMulti,
}: Props) {
  const logRef = useRef<HTMLDivElement>(null);
  const [queryOut, setQueryOut] = useState<string>("");
  const [querying, setQuerying] = useState<string | null>(null);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs]);

  const exeName = scrcpyPath ? `"${scrcpyPath}"` : "scrcpy";

  const copy = async () => {
    const cmd = [exeName, serial ? `-s ${serial}` : "", ...argv].filter(Boolean).join(" ");
    try {
      await navigator.clipboard.writeText(cmd);
      flash("命令已复制");
    } catch {
      flash("复制失败");
    }
  };

  const runQuery = async (q: string) => {
    if (!serial) {
      flash("请先选择设备");
      return;
    }
    setQuerying(q);
    try {
      const r = await onQuery(q);
      setQueryOut(r);
    } catch (e) {
      setQueryOut(String(e));
    } finally {
      setQuerying(null);
    }
  };

  const running = sessions.filter((s) => s.running).length;
  const validMulti = multi.length;

  return (
    <div className="panel-right">
      <div className="cmd-head">
        <h3>命令预览</h3>
        <button className="btn sm ghost" onClick={copy}>
          复制
        </button>
      </div>

      <div className="cmd-box">
        <div className="cmd-code">
          <span className="exe">{exeName}</span>
          {serial && (
            <>
              {" "}
              <span className="flag">-s</span> <span className="val">{serial}</span>
            </>
          )}
          {argv.map((a, i) => {
            const eq = a.indexOf("=");
            if (eq > 0) {
              return (
                <span key={i}>
                  {" "}
                  <span className="flag">{a.slice(0, eq)}</span>
                  <span className="val">={a.slice(eq + 1)}</span>
                </span>
              );
            }
            return (
              <span key={i}>
                {" "}
                <span className="flag">{a}</span>
              </span>
            );
          })}
        </div>
      </div>

      <div className="launch-area">
        <button className="launch-btn" onClick={onLaunch} disabled={!canLaunch || busy}>
          {busy ? <span className="spin">◌</span> : "▶"} 启动投屏
        </button>

        <div style={{ display: "flex", gap: 5 }}>
          <button
            className="btn sm"
            style={{ flex: 1, fontSize: 11 }}
            onClick={onScreenshot}
            disabled={!serial}
            title="截取当前屏幕保存为 PNG"
          >
            📷 截图
          </button>
          <button
            className="btn sm"
            style={{ flex: 1, fontSize: 11 }}
            onClick={onLaunchMulti}
            disabled={validMulti === 0 || busy}
            title="对勾选的设备同时启动"
          >
            ⧉ 批量启动{validMulti > 0 ? ` (${validMulti})` : ""}
          </button>
        </div>

        <div style={{ display: "flex", gap: 5 }}>
          {[
            ["--list-apps", "应用"],
            ["--list-displays", "显示"],
            ["--list-cameras", "摄像头"],
            ["--list-encoders", "编码器"],
          ].map(([q, label]) => (
            <button
              key={q}
              className="btn sm ghost"
              style={{ flex: 1, fontSize: 10.5 }}
              onClick={() => runQuery(q)}
              disabled={!serial || querying !== null}
            >
              {querying === q ? "…" : label}
            </button>
          ))}
        </div>
      </div>

      {queryOut && (
        <div className="cmd-box" style={{ maxHeight: 170, overflow: "auto" }}>
          <div className="cmd-code" style={{ maxHeight: 150 }}>
            {queryOut}
          </div>
          <button
            className="btn sm ghost"
            style={{ marginTop: 5, width: "100%" }}
            onClick={() => setQueryOut("")}
          >
            关闭
          </button>
        </div>
      )}

      <div className="sessions-area">
        <div className="side-label" style={{ marginBottom: 7 }}>
          <span>运行中会话 ({running})</span>
          {sessions.some((s) => !s.running) && (
            <button onClick={onClearSessions}>清理</button>
          )}
        </div>
        {sessions.length === 0 && (
          <div className="empty" style={{ padding: "14px 8px" }}>
            还没有启动过会话
          </div>
        )}
        {sessions.map((s) => (
          <div className="session-item" key={s.id}>
            <div className="session-top">
              <span className={`dot ${s.running ? "on" : "off"}`} />
              <span className="session-title">{s.title}</span>
              <span className="session-sub">#{s.id}</span>
              {s.running ? (
                <button className="btn sm danger" onClick={() => onStop(s.id)}>
                  停止
                </button>
              ) : (
                <span className="session-sub">已退出</span>
              )}
            </div>
            <div className="session-sub">{s.args.slice(0, 4).join(" ") || "默认参数"}</div>
          </div>
        ))}
      </div>

      <div className="log-area">
        <div className="log-head">
          <span>日志</span>
          <span style={{ color: "var(--text-faint)", fontWeight: 400 }}>{logs.length}</span>
          <div style={{ flex: 1 }} />
          <button className="btn sm ghost" onClick={onClearLogs} disabled={logs.length === 0}>
            清空
          </button>
        </div>
        <div className="log-body" ref={logRef}>
          {logs.length === 0 && (
            <div style={{ color: "var(--text-faint)", paddingTop: 6 }}>等待输出…</div>
          )}
          {logs.map((l, i) => (
            <div key={i} className={`log-line ${l.stream === "stderr" ? "err" : ""}`}>
              <span className="sid">#{l.session_id}</span>
              {l.text}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
