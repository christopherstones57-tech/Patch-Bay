// Make the Windows icon from the app's own favicon.png -------------------------
//
// Electron-builder wants build/icon.ico for the exe. The source picture is
// square, so it is scaled to the sizes Windows asks for (256, 128, 64, 48, 32
// and 16) with a small bilinear filter and written as a standard PNG-packed
// ICO. Nothing is downloaded: pngjs only decodes and encodes the PNG.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const SOURCE = path.join(ROOT, 'favicon.png');
const OUTPUT = path.join(ROOT, 'build');

function resize(source, width, height) {
  const out = new PNG({ width, height });
  const scaleX = source.width / width;
  const scaleY = source.height / height;

  for (let y = 0; y < height; y++) {
    const fy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(source.height - 1, Math.floor(fy)));
    const y1 = Math.max(0, Math.min(source.height - 1, y0 + 1));
    const wy = Math.max(0, Math.min(1, fy - y0));

    for (let x = 0; x < width; x++) {
      const fx = (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(source.width - 1, Math.floor(fx)));
      const x1 = Math.max(0, Math.min(source.width - 1, x0 + 1));
      const wx = Math.max(0, Math.min(1, fx - x0));

      const w00 = (1 - wx) * (1 - wy);
      const w10 = wx * (1 - wy);
      const w01 = (1 - wx) * wy;
      const w11 = wx * wy;

      const at = (px, py) => (py * source.width + px) * 4;
      const i00 = at(x0, y0);
      const i10 = at(x1, y0);
      const i01 = at(x0, y1);
      const i11 = at(x1, y1);

      const a00 = source.data[i00 + 3] / 255;
      const a10 = source.data[i10 + 3] / 255;
      const a01 = source.data[i01 + 3] / 255;
      const a11 = source.data[i11 + 3] / 255;

      const alpha = w00 * a00 + w10 * a10 + w01 * a01 + w11 * a11;
      const o = (y * width + x) * 4;
      if (alpha <= 0) {
        out.data[o] = out.data[o + 1] = out.data[o + 2] = out.data[o + 3] = 0;
        continue;
      }

      const channel = (offset) =>
        (w00 * source.data[i00 + offset] * a00 +
          w10 * source.data[i10 + offset] * a10 +
          w01 * source.data[i01 + offset] * a01 +
          w11 * source.data[i11 + offset] * a11) / alpha;

      out.data[o] = Math.max(0, Math.min(255, Math.round(channel(0))));
      out.data[o + 1] = Math.max(0, Math.min(255, Math.round(channel(1))));
      out.data[o + 2] = Math.max(0, Math.min(255, Math.round(channel(2))));
      out.data[o + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
    }
  }
  return out;
}

const source = PNG.sync.read(fs.readFileSync(SOURCE));
fs.mkdirSync(OUTPUT, { recursive: true });

const sizes = [16, 32, 48, 64, 128, 256];
const images = sizes.map((size) => ({
  size,
  data: PNG.sync.write(resize(source, size, size))
}));

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);             // reserved
header.writeUInt16LE(1, 2);             // type: icon
header.writeUInt16LE(images.length, 4);  // number of images

let offset = 6 + 16 * images.length;
const entries = [];
const bodies = [];
for (const image of images) {
  const entry = Buffer.alloc(16);
  entry.writeUInt8(image.size === 256 ? 0 : image.size, 0);
  entry.writeUInt8(image.size === 256 ? 0 : image.size, 1);
  entry.writeUInt8(0, 2);               // no palette
  entry.writeUInt8(0, 3);               // reserved
  entry.writeUInt16LE(1, 4);              // colour planes
  entry.writeUInt16LE(32, 6);             // bits per pixel
  entry.writeUInt32LE(image.data.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += image.data.length;
  entries.push(entry);
  bodies.push(image.data);
}

fs.writeFileSync(
  path.join(OUTPUT, 'icon.ico'),
  Buffer.concat([header, ...entries, ...bodies])
);
console.log('Made build/icon.ico from favicon.png (' + sizes.join(', ') + ').');
