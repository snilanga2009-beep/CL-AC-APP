import fs from "fs";
import path from "path";
import zlib from "zlib";

/**
 * Generates crisp valid RGBA PNG icons (180x180, 192x192, 512x512, maskable 512x512)
 * with a vibrant indigo->emerald gradient and white spark emblem using pure Node zlib.
 */
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createIconPng(size: number, maskable = false): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  const cx = size / 2;
  const cy = size / 2;
  const emblemRadius = size * (maskable ? 0.24 : 0.3);

  for (let y = 0; y < size; y++) {
    const rowOffset = y * stride;
    raw[rowOffset] = 0; // filter none
    const ty = y / size;
    for (let x = 0; x < size; x++) {
      const tx = x / size;
      const px = rowOffset + 1 + x * 4;

      // Vibrant gradient from Indigo (#4f46e5) to Emerald-Teal (#10b981)
      const mix = (tx * 0.55 + ty * 0.45);
      let r = Math.round(79 * (1 - mix) + 16 * mix);
      let g = Math.round(70 * (1 - mix) + 185 * mix);
      let b = Math.round(229 * (1 - mix) + 129 * mix);

      // Draw crisp 4-point white spark/star in the center
      const dx = Math.abs(x - cx) / emblemRadius;
      const dy = Math.abs(y - cy) / emblemRadius;
      const diamond = Math.pow(dx, 0.65) + Math.pow(dy, 0.65);
      if (diamond <= 1.0) {
        r = 255;
        g = 255;
        b = 255;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const compressed = zlib.deflateSync(raw, { level: 6 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const outDir = path.join(process.cwd(), "public", "icons");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "apple-touch-icon.png"), createIconPng(180, false));
fs.writeFileSync(path.join(outDir, "icon-192.png"), createIconPng(192, false));
fs.writeFileSync(path.join(outDir, "icon-512.png"), createIconPng(512, false));
fs.writeFileSync(path.join(outDir, "icon-maskable-512.png"), createIconPng(512, true));
console.log("Generated PWA PNG icons in public/icons/");
