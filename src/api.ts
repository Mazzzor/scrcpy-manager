import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface Device {
  serial: string;
  state: string;
  model: string;
  product: string;
  device: string;
  transport_id: string;
  is_tcpip: boolean;
}

export interface Paths {
  dir: string | null;
  scrcpy: string | null;
  adb: string | null;
  version: string | null;
}

export interface DeviceInfo {
  model: string | null;
  brand: string | null;
  android: string | null;
  sdk: string | null;
  resolution: string | null;
  density: string | null;
  battery: string | null;
  ip: string | null;
  abi: string | null;
}

export interface SessionInfo {
  id: number;
  serial: string;
  title: string;
  args: string[];
  pid: number;
  running: boolean;
}

export interface LogLine {
  session_id: number;
  stream: string;
  text: string;
}

export interface BatchResult {
  serial: string;
  ok: boolean;
  output: string;
}

export const api = {
  getPaths: () => invoke<Paths>("get_paths"),
  setDir: (dir: string) => invoke<Paths>("set_dir", { dir }),
  listDevices: () => invoke<Device[]>("list_devices"),
  deviceInfo: (serial: string) => invoke<DeviceInfo>("device_info", { serial }),
  adbConnect: (addr: string) => invoke<string>("adb_connect", { addr }),
  adbDisconnect: (addr: string) => invoke<string>("adb_disconnect", { addr }),
  adbTcpip: (serial: string, port?: number) =>
    invoke<string>("adb_tcpip", { serial, port: port ?? null }),
  adbPair: (addr: string, code: string) => invoke<string>("adb_pair", { addr, code }),
  adbReconnectOffline: () => invoke<string>("adb_reconnect_offline"),
  adbKillServer: () => invoke<string>("adb_kill_server"),
  scrcpyQuery: (serial: string, query: string) =>
    invoke<string>("scrcpy_query", { serial, query }),
  launch: (serial: string, args: string[], title: string) =>
    invoke<SessionInfo>("launch_scrcpy", { serial, args, title }),
  listSessions: () => invoke<SessionInfo[]>("list_sessions"),
  stopSession: (id: number) => invoke<void>("stop_session", { id }),
  clearSessions: () => invoke<number>("clear_sessions"),
  buildCommand: (serial: string, args: string[]) =>
    invoke<string>("build_command", { serial, args }),
  openDir: () => invoke<void>("open_dir"),
  takeScreenshot: (serial: string, outDir: string) =>
    invoke<string>("take_screenshot", { serial, outDir }),
  adbBatch: (serials: string[], args: string[]) =>
    invoke<BatchResult[]>("adb_batch", { serials, args }),
  installApk: (serials: string[], path: string) =>
    invoke<BatchResult[]>("install_apk", { serials, path }),
};
export const events = {
  onLog: (cb: (l: LogLine) => void) => listen<LogLine>("scrcpy-log", (e) => cb(e.payload)),
  onExit: (cb: (p: { session_id: number; code: number | null }) => void) =>
    listen<{ session_id: number; code: number | null }>("scrcpy-exit", (e) => cb(e.payload)),
};
