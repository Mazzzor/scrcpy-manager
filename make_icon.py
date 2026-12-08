import struct, zlib, os, math

BG1 = (58, 130, 246)
BG2 = (139, 92, 246)


def lerp(a, b, t):
    return a + (b - a) * t


def rounded_rect_sdf(x, y, cx, cy, hw, hh, r):
    """有符号距离场：负值在内部"""
    qx = abs(x - cx) - (hw - r)
    qy = abs(y - cy) - (hh - r)
    ax, ay = max(qx, 0.0), max(qy, 0.0)
    return math.hypot(ax, ay) + min(max(qx, qy), 0.0) - r


def make_png(size):
    S = float(size)
    cx = cy = S / 2.0
    # 外框圆角方块
    out_hw = out_hh = S / 2.0
    out_r = S * 0.225
    # 手机外框
    ph_hw, ph_hh = S * 0.168, S * 0.275
    ph_r = S * 0.055
    # 屏幕（内缩）
    ins = S * 0.032
    sc_hw, sc_hh = ph_hw - ins, ph_hh - ins
    sc_r = ph_r - ins * 0.6

    rows = []
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            x = px + 0.5
            y = py + 0.5

            d_out = rounded_rect_sdf(x, y, cx, cy, out_hw, out_hh, out_r)
            # 抗锯齿覆盖度
            cov_out = min(max(0.5 - d_out, 0.0), 1.0)
            if cov_out <= 0.001:
                row.extend((0, 0, 0, 0))
                continue

            t = (x + y) / (2.0 * S)
            br = lerp(BG1[0], BG2[0], t)
            bg = lerp(BG1[1], BG2[1], t)
            bb = lerp(BG1[2], BG2[2], t)

            d_ph = rounded_rect_sdf(x, y, cx, cy, ph_hw, ph_hh, ph_r)
            cov_ph = min(max(0.5 - d_ph, 0.0), 1.0)

            d_sc = rounded_rect_sdf(x, y, cx, cy, sc_hw, sc_hh, sc_r)
            cov_sc = min(max(0.5 - d_sc, 0.0), 1.0)

            # 屏幕内部：深色玻璃
            r, g, b = br, bg, bb
            r = lerp(r, 24, cov_ph)
            g = lerp(g, 30, cov_ph)
            b = lerp(b, 46, cov_ph)
            # 屏幕亮面
            r = lerp(r, 92, cov_sc * 0.75)
            g = lerp(g, 168, cov_sc * 0.75)
            b = lerp(b, 255, cov_sc * 0.75)

            # 手机外框描边为白色
            stroke = cov_ph * (1.0 - cov_sc)
            r = lerp(r, 255, stroke)
            g = lerp(g, 255, stroke)
            b = lerp(b, 255, stroke)

            a = int(round(255 * cov_out))
            row.extend((int(r), int(g), int(b), a))
        rows.append(bytes(row))

    raw = b"".join(rows)

    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data +
                struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) +
            chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


base = r"F:\AI\workbuddy\2026-12-09-02-52-56\scrcpy-manager\src-tauri\icons"
os.makedirs(base, exist_ok=True)

png256 = make_png(256)
with open(os.path.join(base, "icon.png"), "wb") as f:
    f.write(png256)

sizes = [16, 32, 48, 64, 128, 256]
pngs = {s: make_png(s) for s in sizes}

header = struct.pack("<HHH", 0, 1, len(sizes))
offset = 6 + 16 * len(sizes)
entries = b""
data = b""
for s in sizes:
    d = pngs[s]
    w = 0 if s >= 256 else s
    entries += struct.pack("<BBBBHHII", w, w, 0, 0, 1, 32, len(d), offset)
    offset += len(d)
    data += d

with open(os.path.join(base, "icon.ico"), "wb") as f:
    f.write(header + entries + data)

print("icon.png", len(png256), "bytes")
print("icon.ico", 6 + 16 * len(sizes) + len(data), "bytes")
