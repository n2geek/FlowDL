#!/usr/bin/env python3
"""Generate a valid multi-resolution macOS .icns icon from a PNG source."""

from __future__ import annotations

import io
import struct
import sys
from pathlib import Path

from PIL import Image

# (icon_type, pixel_size) — modern PNG-based ICNS chunks supported on macOS 10.7+
ICNS_ENTRIES = [
    (b"icp4", 16),
    (b"icp5", 32),
    (b"icp6", 64),
    (b"ic07", 128),
    (b"ic08", 256),
    (b"ic09", 512),
    (b"ic10", 1024),
    (b"ic11", 32),   # 16x16@2x
    (b"ic12", 64),   # 32x32@2x
    (b"ic13", 256),  # 128x128@2x
    (b"ic14", 512),  # 256x256@2x
]


def add_macos_rounded_padding(img: Image.Image, scale: float = 0.84) -> Image.Image:
    """Apply subtle Apple HIG icon padding so the icon matches Dock visual weight."""
    size = 1024
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    inner = int(size * scale)
    resized = img.resize((inner, inner), Image.Resampling.LANCZOS)
    offset = (size - inner) // 2
    canvas.alpha_composite(resized, (offset, offset))
    return canvas


def generate_icns(src: Path, dst: Path) -> None:
    base = Image.open(src).convert("RGBA")
    master = add_macos_rounded_padding(base)

    chunks = bytearray()
    for icon_type, px in ICNS_ENTRIES:
        resized = master.resize((px, px), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        resized.save(buf, format="PNG", optimize=True)
        png_bytes = buf.getvalue()
        chunks.extend(icon_type)
        chunks.extend(struct.pack(">I", len(png_bytes) + 8))
        chunks.extend(png_bytes)

    total_len = len(chunks) + 8
    header = b"icns" + struct.pack(">I", total_len)
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(header + bytes(chunks))
    print(f"Generated {dst} ({total_len} bytes, {len(ICNS_ENTRIES)} entries)")


if __name__ == "__main__":
    src_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("assets/icons/icone.png")
    dst_path = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("assets/icons/FlowDL.icns")
    generate_icns(src_path, dst_path)
