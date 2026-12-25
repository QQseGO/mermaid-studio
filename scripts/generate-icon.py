"""Generates a crisp multi-resolution Windows .ico (build/icon.ico) using pure Python stdlib."""
import math
import os
import struct
import zlib


def make_png(width: int, height: int, rgba_bytes: bytes) -> bytes:
    def chunk(ctype: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(ctype + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", crc)

    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)
        raw_rows.extend(rgba_bytes[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), 9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def dist_to_segment(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    wx, wy = px - ax, py - ay
    l2 = vx * vx + vy * vy
    t = 0.0 if l2 == 0 else max(0.0, min(1.0, (wx * vx + wy * vy) / l2))
    cx, cy = ax + t * vx, ay + t * vy
    return math.hypot(px - cx, py - cy)


def sd_rounded_box(px, py, cx, cy, hw, hh, r):
    dx = abs(px - cx) - (hw - r)
    dy = abs(py - cy) - (hh - r)
    return math.hypot(max(dx, 0.0), max(dy, 0.0)) + min(max(dx, dy), 0.0) - r


def clamp01(v):
    return max(0.0, min(1.0, v))


def render_icon(size: int) -> bytes:
    buf = bytearray(size * size * 4)
    inv = 1.0 / size
    aa = 1.4 / size

    for y in range(size):
        py = (y + 0.5) * inv
        for x in range(size):
            px = (x + 0.5) * inv
            # Outer rounded square
            d_bg = sd_rounded_box(px, py, 0.5, 0.5, 0.44, 0.44, 0.14)
            alpha_bg = clamp01(0.5 - d_bg / aa)
            if alpha_bg <= 0.0:
                continue

            # Rich blue-cyan diagonal gradient
            t = clamp01(0.15 + 0.7 * (px * 0.65 + py * 0.55))
            r = (29 * (1 - t) + 14 * t)
            g = (78 * (1 - t) + 165 * t)
            b = (216 * (1 - t) + 233 * t)

            # Subtle inner highlight on top edge
            hl = clamp01(1.0 - abs(py - 0.12) * 5.0) * 0.16
            r = r + (255 - r) * hl
            g = g + (255 - g) * hl
            b = b + (255 - b) * hl

            # Flow diagram motif: 3 rounded nodes + 2 connecting edges
            d_edge1 = dist_to_segment(px, py, 0.34, 0.34, 0.66, 0.34) - 0.026
            d_edge2 = dist_to_segment(px, py, 0.50, 0.34, 0.50, 0.66) - 0.026
            d_node1 = sd_rounded_box(px, py, 0.28, 0.34, 0.11, 0.09, 0.032)
            d_node2 = sd_rounded_box(px, py, 0.72, 0.34, 0.11, 0.09, 0.032)
            d_node3 = sd_rounded_box(px, py, 0.50, 0.68, 0.15, 0.095, 0.032)

            d_fg = min(d_edge1, d_edge2, d_node1, d_node2, d_node3)
            alpha_fg = clamp01(0.5 - d_fg / aa)

            # Soft shadow under foreground motif
            d_sh = min(
                sd_rounded_box(px, py - 0.022, 0.28, 0.34, 0.11, 0.09, 0.032),
                sd_rounded_box(px, py - 0.022, 0.72, 0.34, 0.11, 0.09, 0.032),
                sd_rounded_box(px, py - 0.022, 0.50, 0.68, 0.15, 0.095, 0.032),
            )
            alpha_sh = clamp01(0.5 - d_sh / (aa * 3.0)) * 0.18
            r *= 1.0 - alpha_sh
            g *= 1.0 - alpha_sh
            b *= 1.0 - alpha_sh

            # Tint bottom node pale sky white, top nodes crisp white
            is_accent = d_node3 < min(d_node1, d_node2)
            fr, fg, fb = (224, 242, 254) if is_accent else (255, 255, 255)
            r = r * (1 - alpha_fg) + fr * alpha_fg
            g = g * (1 - alpha_fg) + fg * alpha_fg
            b = b * (1 - alpha_fg) + fb * alpha_fg

            idx = (y * size + x) * 4
            buf[idx] = int(max(0, min(255, round(r))))
            buf[idx + 1] = int(max(0, min(255, round(g))))
            buf[idx + 2] = int(max(0, min(255, round(b))))
            buf[idx + 3] = int(max(0, min(255, round(alpha_bg * 255))))

    return make_png(size, size, bytes(buf))


def build_ico(out_path: str, images_by_size: dict, sizes=(16, 32, 48, 64, 128, 256)):
    images = [(s, images_by_size[s]) for s in sizes]
    header = struct.pack("<HHH", 0, 1, len(images))
    offset = 6 + 16 * len(images)
    entries = bytearray()
    payload = bytearray()
    for s, data in images:
        w = 0 if s >= 256 else s
        h = 0 if s >= 256 else s
        entries.extend(struct.pack("<BBBBHHII", w, h, 0, 0, 1, 32, len(data), offset))
        payload.extend(data)
        offset += len(data)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(header + bytes(entries) + bytes(payload))


def build_icns(out_path: str, images_by_size: dict):
    # Standard macOS PNG-in-ICNS OSType mapping (supported on OS X 10.7+ / macOS 12+)
    chunk_map = [
        (b"icp4", 16),
        (b"icp5", 32),
        (b"icp6", 64),
        (b"ic07", 128),
        (b"ic08", 256),
        (b"ic09", 512),
        (b"ic10", 1024),
    ]
    body = bytearray()
    for ostype, size in chunk_map:
        png_data = images_by_size[size]
        body.extend(ostype)
        body.extend(struct.pack(">I", 8 + len(png_data)))
        body.extend(png_data)
    header = b"icns" + struct.pack(">I", 8 + len(body))
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(header + bytes(body))


if __name__ == "__main__":
    all_sizes = (16, 32, 48, 64, 128, 256, 512, 1024)
    images_by_size = {s: render_icon(s) for s in all_sizes}
    build_ico(os.path.join("build", "icon.ico"), images_by_size)
    build_icns(os.path.join("build", "icon.icns"), images_by_size)
    with open(os.path.join("build", "icon_1024.png"), "wb") as f:
        f.write(images_by_size[1024])
    print("Generated build/icon.ico, build/icon.icns, and build/icon_1024.png successfully.")
