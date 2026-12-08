// 仅在浏览器预览时使用（?mock=1），真实应用走 Tauri IPC
const DEVICES = [
  {
    serial: "192.168.68.233:5555",
    state: "device",
    model: "Xiaomi 2211133C",
    product: "fuxi",
    device: "fuxi",
    transport_id: "3",
    is_tcpip: true,
  },
  {
    serial: "PA9X1234ABCD",
    state: "device",
    model: "Pixel 8 Pro",
    product: "husky",
    device: "husky",
    transport_id: "7",
    is_tcpip: false,
  },
  {
    serial: "emulator-5554",
    state: "unauthorized",
    model: "",
    product: "",
    device: "",
    transport_id: "11",
    is_tcpip: false,
  },
];

const INFO: Record<string, unknown> = {
  "192.168.68.233:5555": {
    model: "2211133C",
    brand: "Xiaomi",
    android: "16",
    sdk: "36",
    resolution: "1080x2400",
    density: "440",
    battery: "78%",
    ip: "192.168.68.233",
    abi: "arm64-v8a",
  },
};

let sid = 0;

const HANDLERS: Record<string, (a: any) => unknown> = {
  get_paths: () => ({
    dir: "D:\\scrcpy",
    scrcpy: "D:\\scrcpy\\scrcpy.exe",
    adb: "D:\\scrcpy\\adb.exe",
    version: "scrcpy 5.0.1 <https://github.com/Genymobile/scrcpy>",
  }),
  set_dir: () => HANDLERS.get_paths({}),
  list_devices: () => DEVICES,
  device_info: (a) => INFO[a.serial] ?? INFO["192.168.68.233:5555"],
  list_sessions: () => [
    { id: 1, serial: "192.168.68.233:5555", title: "Xiaomi 2211133C", args: ["--max-size=1280"], pid: 1234, running: true },
    { id: 2, serial: "PA9X1234ABCD", title: "Pixel 8 Pro", args: [], pid: 5678, running: false },
  ],
  launch_scrcpy: (a) => ({
    id: ++sid + 10,
    serial: a.serial,
    title: a.title,
    args: a.args,
    pid: 9999,
    running: true,
  }),
  scrcpy_query: () =>
    " * Google Play 商店                 com.android.vending\n * 微信                            com.tencent.mm\n * 支付宝                          com.eg.android.AlipayGphone\n",
  take_screenshot: () => "D:\\scrcpy\\shots\\192.168.68.233_5555_1765000000.png",
  adb_batch: (a) =>
    (a.serials ?? []).map((s: string) => ({ serial: s, ok: true, output: "ok" })),
  install_apk: (a) =>
    (a.serials ?? []).map((s: string) => ({ serial: s, ok: true, output: "Success" })),
  selftest_enabled: () => false,
  report_ready: () => "",
};

export function installMock() {
  const listeners: Record<string, ((e: any) => void)[]> = {};
  (window as any).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: any) => {
      const h = HANDLERS[cmd];
      if (!h) return null;
      return h(args ?? {});
    },
    transformCallback: (cb: any) => {
      const id = Math.floor(Math.random() * 1e9);
      (window as any)[`_cb_${id}`] = cb;
      return id;
    },
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
  };
  (window as any).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener: async (_id: number) => {},
  };
  // 简单事件总线替身
  (window as any).__mockEmit = (name: string, payload: any) => {
    (listeners[name] || []).forEach((f) => f({ event: name, payload, id: 0 }));
  };
}
