#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p assets/icons
magick -background none assets/icons/favicon.svg -resize 1024x1024 -depth 8 PNG32:assets/icons/icon.png
for size in 16 24 32 48 64 128 256 512; do
  magick assets/icons/icon.png -resize "${size}x${size}" -depth 8 "PNG32:assets/icons/${size}x${size}.png"
done
magick assets/icons/icon.png -define icon:auto-resize=256,128,64,48,32,16 assets/icons/icon.ico
python3 - <<'PY'
import struct
from pathlib import Path

icons = Path('assets/icons')
chunks = []
for code, filename in [
    ('icp4', '16x16.png'), ('icp5', '32x32.png'), ('icp6', '64x64.png'),
    ('ic07', '128x128.png'), ('ic08', '256x256.png'), ('ic09', '512x512.png'),
    ('ic10', 'icon.png'),
]:
    payload = (icons / filename).read_bytes()
    chunks.append(code.encode('ascii') + struct.pack('>I', len(payload) + 8) + payload)
body = b''.join(chunks)
(icons / 'icon.icns').write_bytes(b'icns' + struct.pack('>I', len(body) + 8) + body)
PY
magick assets/icons/icon.png -define icon:auto-resize=64,48,32,24,16 assets/icons/favicon.ico
cp assets/icons/32x32.png assets/icons/tray.png
