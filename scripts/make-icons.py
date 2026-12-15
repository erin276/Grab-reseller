#!/usr/bin/env python3
"""Draw the Grab home-screen icons with no image libraries."""

import struct
import zlib
from pathlib import Path

GREEN = (20, 108, 67, 255)
CREAM = (255, 253, 248, 255)


def chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def in_round_rect(x: int, y: int, left: int, top: int, right: int, bottom: int, radius: int) -> bool:
    if x < left or y < top or x > right or y > bottom:
        return False
    if x < left + radius and y < top + radius:
        return (x - left - radius) ** 2 + (y - top - radius) ** 2 <= radius**2
    if x > right - radius and y < top + radius:
        return (x - (right - radius)) ** 2 + (y - top - radius) ** 2 <= radius**2
    if x < left + radius and y > bottom - radius:
        return (x - left - radius) ** 2 + (y - (bottom - radius)) ** 2 <= radius**2
    if x > right - radius and y > bottom - radius:
        return (x - (right - radius)) ** 2 + (y - (bottom - radius)) ** 2 <= radius**2
    return True


def png(size: int) -> bytes:
    rows = []
    hole_x = int(size * 0.36)
    hole_y = int(size * 0.36)
    hole_r = max(4, int(size * 0.045))
    tag_left = int(size * 0.22)
    tag_top = int(size * 0.24)
    tag_right = int(size * 0.78)
    tag_bottom = int(size * 0.78)
    radius = int(size * 0.08)
    for y in range(size):
        row = bytearray()
        for x in range(size):
            on_tag = in_round_rect(x, y, tag_left, tag_top, tag_right, tag_bottom, radius)
            in_hole = (x - hole_x) ** 2 + (y - hole_y) ** 2 <= hole_r**2
            row.extend(CREAM if on_tag and not in_hole else GREEN)
        rows.append(b"\x00" + bytes(row))
    raw = b"".join(rows)
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def main() -> None:
    public = Path(__file__).resolve().parents[1] / "public"
    public.mkdir(exist_ok=True)
    for name, size in (("icon-192.png", 192), ("icon-512.png", 512), ("apple-touch-icon.png", 180)):
        (public / name).write_bytes(png(size))
        print(name, size)


if __name__ == "__main__":
    main()
