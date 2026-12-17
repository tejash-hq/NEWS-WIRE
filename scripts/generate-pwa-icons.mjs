import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Standard IEEE 802.3 CRC32 lookup table
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function clamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Signed distance to a centered rounded rectangle (half-extents bx, by, corner radius r)
function sdRoundedBox(x, y, bx, by, r) {
  const qx = Math.abs(x) - bx + r;
  const qy = Math.abs(y) - by + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

// Signed distance to a line segment from (ax, ay) to (bx, by)
function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function blendOver(base, fg, alpha) {
  const a = clamp(alpha, 0, 1);
  const inv = 1 - a;
  return [
    base[0] * inv + fg[0] * a,
    base[1] * inv + fg[1] * a,
    base[2] * inv + fg[2] * a,
  ];
}

// Crisp geometric broadcast pulse polyline strictly within the inner emblem
const PULSE_POINTS = [
  [-0.36, 0.04],
  [-0.17, 0.04],
  [-0.08, -0.22],
  [0.04, 0.24],
  [0.15, -0.10],
  [0.22, 0.04],
  [0.36, 0.04],
];

function renderIconPng(size) {
  const stride = 1 + size * 4;
  const raw = Buffer.alloc(stride * size);
  const aa = 2.2 / size; // analytical anti-aliasing pixel width in [-1, 1] space

  const bgDark = [7, 10, 18];       // #070A12 obsidian carbon base
  const bgGlow = [14, 20, 34];     // #0E1422 subtle radial terminal depth
  const tileFill = [14, 14, 19];   // inner emblem dark plate
  const crimson = [239, 68, 68];   // #EF4444 broadcast red
  const white = [255, 255, 255];   // #FFFFFF pulse signal

  for (let py = 0; py < size; py++) {
    const rowOffset = py * stride;
    raw[rowOffset] = 0; // PNG filter type 0 (None)
    const v = ((py + 0.5) / size) * 2 - 1;

    for (let px = 0; px < size; px++) {
      const u = ((px + 0.5) / size) * 2 - 1;

      // 1. Obsidian full-bleed background with subtle center lift
      const radial = clamp(1 - Math.hypot(u, v) * 0.9, 0, 1);
      let rgb = [
        bgDark[0] + (bgGlow[0] - bgDark[0]) * radial * 0.65,
        bgDark[1] + (bgGlow[1] - bgDark[1]) * radial * 0.65,
        bgDark[2] + (bgGlow[2] - bgDark[2]) * radial * 0.65,
      ];

      // 2. Centered broadcast rounded-square frame inside the 80% maskable safe circle
      // Half-size 0.54, radius 0.14 => farthest corner at (0.40 * sqrt(2) + 0.14) = 0.706 < 0.80
      const boxDist = sdRoundedBox(u, v, 0.54, 0.54, 0.14);

      // Subtle crimson outer glow around the frame
      if (boxDist > 0 && boxDist < 0.18) {
        const glowAlpha = (1 - smoothstep(0, 0.18, boxDist)) * 0.14;
        rgb = blendOver(rgb, crimson, glowAlpha);
      }

      // Inner dark plate fill
      const plateAlpha = 1 - smoothstep(-aa, aa, boxDist);
      if (plateAlpha > 0) {
        rgb = blendOver(rgb, tileFill, plateAlpha);
      }

      // Crisp crimson geometric border ring (thickness ~0.056)
      const borderDist = Math.abs(boxDist + 0.028) - 0.028;
      const borderAlpha = 1 - smoothstep(-aa, aa, borderDist);
      if (borderAlpha > 0) {
        rgb = blendOver(rgb, crimson, borderAlpha);
      }

      // 3. Live red broadcast indicator dot (top-right inside frame)
      const dotDist = Math.hypot(u - 0.30, v + 0.30);
      const haloAlpha = (1 - smoothstep(0.06, 0.145, dotDist)) * 0.32;
      if (haloAlpha > 0) {
        rgb = blendOver(rgb, crimson, haloAlpha);
      }
      const dotAlpha = 1 - smoothstep(0.068 - aa, 0.068 + aa, dotDist);
      if (dotAlpha > 0) {
        rgb = blendOver(rgb, crimson, dotAlpha);
      }

      // 4. Crisp white live-wire broadcast pulse waveform
      let pulseDist = Infinity;
      for (let i = 0; i < PULSE_POINTS.length - 1; i++) {
        const [ax, ay] = PULSE_POINTS[i];
        const [bx, by] = PULSE_POINTS[i + 1];
        const d = sdSegment(u, v, ax, ay, bx, by);
        if (d < pulseDist) pulseDist = d;
      }
      const strokeHalfWidth = 0.036;
      const pulseAlpha = 1 - smoothstep(strokeHalfWidth - aa, strokeHalfWidth + aa, pulseDist);
      if (pulseAlpha > 0) {
        rgb = blendOver(rgb, white, pulseAlpha);
      }

      const idx = rowOffset + 1 + px * 4;
      raw[idx] = Math.round(clamp(rgb[0], 0, 255));
      raw[idx + 1] = Math.round(clamp(rgb[1], 0, 255));
      raw[idx + 2] = Math.round(clamp(rgb[2], 0, 255));
      raw[idx + 3] = 255;
    }
  }

  // IHDR chunk: width, height, 8-bit depth, RGBA (6), deflate (0), adaptive (0), none (0)
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idatData = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idatData),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

const publicDir = path.resolve(process.cwd(), 'public');
fs.mkdirSync(publicDir, { recursive: true });

for (const size of [192, 512]) {
  const pngBuffer = renderIconPng(size);
  const outPath = path.join(publicDir, `icon-${size}.png`);
  fs.writeFileSync(outPath, pngBuffer);
  console.log(`[pwa-icons] Generated ${outPath} (${size}x${size}, ${pngBuffer.length} bytes)`);
}
