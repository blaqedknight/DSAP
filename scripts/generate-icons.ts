import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type);
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, combined, crcBuf]);
}

const FONT_MAP: Record<string, string[]> = {
  C: [
    '.###.',
    '#...#',
    '#....',
    '#....',
    '#....',
    '#...#',
    '.###.',
  ],
  S: [
    '.###.',
    '#...#',
    '#....',
    '.###.',
    '....#',
    '#...#',
    '.###.',
  ],
  A: [
    '.###.',
    '#...#',
    '#...#',
    '#####',
    '#...#',
    '#...#',
    '#...#',
  ],
};

function renderBitmap(text: string): boolean[][] {
  const chars = text.split('');
  const height = 7;
  const charWidth = 5;
  const spacing = 1;
  const totalWidth = chars.length * charWidth + (chars.length - 1) * spacing;

  const grid: boolean[][] = Array.from({ length: height }, () => Array(totalWidth).fill(false));

  let cursorX = 0;
  for (const ch of chars) {
    const glyph = FONT_MAP[ch] || FONT_MAP['A'];
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < charWidth; col++) {
        if (glyph[row][col] === '#') {
          grid[row][cursorX + col] = true;
        }
      }
    }
    cursorX += charWidth + spacing;
  }

  return grid;
}

function generatePng(width: number, height: number, text: string, scale: number): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 6; // color type 6 (RGBA)
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const grid = renderBitmap(text);
  const gridH = grid.length;
  const gridW = grid[0].length;

  const renderedW = gridW * scale;
  const renderedH = gridH * scale;

  const offsetX = Math.floor((width - renderedW) / 2);
  const offsetY = Math.floor((height - renderedH) / 2);

  // Background color: #1e293b (Slate-800)
  const bgR = 30;
  const bgG = 41;
  const bgB = 59;
  const bgA = 255;

  // Text color: #ffffff (Pure White)
  const fgR = 255;
  const fgG = 255;
  const fgB = 255;
  const fgA = 255;

  const rowStride = 1 + width * 4;
  const raw = Buffer.alloc(rowStride * height);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowStride;
    raw[rowOffset] = 0; // filter None

    for (let x = 0; x < width; x++) {
      const px = rowOffset + 1 + x * 4;

      let isFg = false;
      if (x >= offsetX && x < offsetX + renderedW && y >= offsetY && y < offsetY + renderedH) {
        const gridCol = Math.floor((x - offsetX) / scale);
        const gridRow = Math.floor((y - offsetY) / scale);
        if (grid[gridRow] && grid[gridRow][gridCol]) {
          isFg = true;
        }
      }

      if (isFg) {
        raw[px] = fgR;
        raw[px + 1] = fgG;
        raw[px + 2] = fgB;
        raw[px + 3] = fgA;
      } else {
        raw[px] = bgR;
        raw[px + 1] = bgG;
        raw[px + 2] = bgB;
        raw[px + 3] = bgA;
      }
    }
  }

  const idat = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function generateIco(png32: Buffer): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // 1 = ICO
  header.writeUInt16LE(1, 4); // 1 image count

  const dir = Buffer.alloc(16);
  dir[0] = 32; // width
  dir[1] = 32; // height
  dir[2] = 0;  // 0 = >= 256 colors
  dir[3] = 0;  // reserved
  dir.writeUInt16LE(1, 4); // color planes
  dir.writeUInt16LE(32, 6); // bits per pixel
  dir.writeUInt32LE(png32.length, 8); // image size
  dir.writeUInt32LE(22, 12); // image offset: 6 header + 16 dir = 22

  return Buffer.concat([header, dir, png32]);
}

async function main() {
  const publicDir = path.resolve(process.cwd(), 'public');
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }

  // 1. icon-192.png (192x192, purpose: any)
  const icon192 = generatePng(192, 192, 'SAA', 8);
  fs.writeFileSync(path.join(publicDir, 'icon-192.png'), icon192);

  // 2. icon-512.png (512x512, purpose: any)
  const icon512 = generatePng(512, 512, 'SAA', 22);
  fs.writeFileSync(path.join(publicDir, 'icon-512.png'), icon512);

  // 3. icon-512-maskable.png (512x512, purpose: maskable - scaled inside safe zone)
  const icon512Maskable = generatePng(512, 512, 'SAA', 18);
  fs.writeFileSync(path.join(publicDir, 'icon-512-maskable.png'), icon512Maskable);

  // 4. apple-touch-icon.png (192x192, purpose: any)
  const appleTouchIcon = generatePng(192, 192, 'SAA', 8);
  fs.writeFileSync(path.join(publicDir, 'apple-touch-icon.png'), appleTouchIcon);

  // 5. favicon.ico (32x32 ICO containing PNG)
  const faviconPng = generatePng(32, 32, 'SAA', 1);
  const faviconIco = generateIco(faviconPng);
  fs.writeFileSync(path.join(publicDir, 'favicon.ico'), faviconIco);

  const files = [
    'icon-192.png',
    'icon-512.png',
    'icon-512-maskable.png',
    'apple-touch-icon.png',
    'favicon.ico',
  ];

  console.log('--- GENERATED ICONS INVENTORY ---');
  for (const file of files) {
    const filePath = path.join(publicDir, file);
    const stat = fs.statSync(filePath);
    const buf = fs.readFileSync(filePath);
    const hex3 = [buf[0], buf[1], buf[2]]
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join(' ');
    console.log(`${file}: ${stat.size} bytes, first 3 bytes: ${hex3}`);
  }
}

main().catch(console.error);
