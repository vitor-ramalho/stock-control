import { crc32, deflateSync } from 'zlib';

/** Wallet hero image size (Google recommends ~3:1). */
const W = 1032;
const H = 336;
const PAD = 24;
const GAP = 24;

type Rgb = [number, number, number];
/** Signed distance from a pixel to a shape: negative inside. */
type Shape = (x: number, y: number) => number;

const roundRect =
  (cx: number, cy: number, w: number, h: number, r: number): Shape =>
  (x, y) => {
    const dx = Math.abs(x - cx) - w / 2 + r;
    const dy = Math.abs(y - cy) - h / 2 + r;
    return (
      Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) +
      Math.min(Math.max(dx, dy), 0) -
      r
    );
  };

/** Line segment with round caps. */
const stroke =
  (ax: number, ay: number, bx: number, by: number, width: number): Shape =>
  (x, y) => {
    const t = Math.max(
      0,
      Math.min(
        1,
        ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) /
          ((bx - ax) ** 2 + (by - ay) ** 2),
      ),
    );
    return (
      Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) - width / 2
    );
  };

/** Paints a shape inside the box at (left, top); the 1 px distance ramp is the anti-aliasing. */
function paint(
  px: Buffer,
  left: number,
  top: number,
  size: number,
  shape: Shape,
  color: Rgb,
) {
  for (let y = Math.floor(top); y < top + size; y++) {
    for (let x = Math.floor(left); x < left + size; x++) {
      const a = Math.max(0, Math.min(1, 0.5 - shape(x + 0.5, y + 0.5)));
      if (!a) continue;
      const i = y * (1 + W * 3) + 1 + x * 3;
      for (let c = 0; c < 3; c++)
        px[i + c] = Math.round(px[i + c] * (1 - a) + color[c] * a);
    }
  }
}

function box(
  px: Buffer,
  left: number,
  top: number,
  size: number,
  state: 'filled' | 'empty' | 'prize',
  bg: Rgb,
  fg: Rgb,
) {
  const at = (fx: number) => left + fx * size;
  const down = (fy: number) => top + fy * size;
  const draw = (shape: Shape, color: Rgb) =>
    paint(px, left, top, size, shape, color);
  const square = (inset: number) =>
    roundRect(
      at(0.5),
      down(0.5),
      size - inset,
      size - inset,
      size * 0.2 - inset / 2,
    );
  draw(square(0), fg);
  if (state === 'filled') {
    const w = size * 0.11;
    draw(stroke(at(0.27), down(0.53), at(0.43), down(0.69), w), bg);
    draw(stroke(at(0.43), down(0.69), at(0.74), down(0.35), w), bg);
    return;
  }
  draw(square(size * 0.1), bg); // empty box: only the outline stays
  if (state !== 'prize') return;
  const w = size * 0.07;
  draw(roundRect(at(0.5), down(0.43), size * 0.56, size * 0.14, 3), fg); // lid
  draw(roundRect(at(0.5), down(0.65), size * 0.46, size * 0.26, 3), fg); // box
  draw(roundRect(at(0.5), down(0.57), size * 0.07, size * 0.44, 0), bg); // ribbon
  for (const side of [-1, 1]) {
    const tip = at(0.5 + side * 0.17);
    draw(stroke(at(0.5), down(0.34), tip, down(0.22), w), fg);
    draw(stroke(tip, down(0.22), tip, down(0.34), w), fg);
  }
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** Black or white over the program color (same WCAG rule as the web card's textOn). */
function contrast(rgb: Rgb): Rgb {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179
    ? [0, 0, 0]
    : [255, 255, 255];
}

/**
 * Stamp card as a PNG (Google Wallet takes no HTML or SVG): `goal` boxes, the first `filled` checked,
 * the last one showing the prize until filled. Pure function of its arguments, so cacheable forever.
 * @param hex program color, 6 hex digits without "#".
 */
export function stampPng(goal: number, filled: number, hex: string): Buffer {
  const bg = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
  const fg = contrast(bg);
  const stride = 1 + W * 3; // each row starts with filter byte 0 (none)
  const px = Buffer.alloc(H * stride);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) px.set(bg, y * stride + 1 + x * 3);

  const rows = goal <= 6 ? 1 : 2;
  const cols = Math.ceil(goal / rows);
  const size = Math.floor(
    Math.min(
      (W - 2 * PAD - (cols - 1) * GAP) / cols,
      (H - 2 * PAD - (rows - 1) * GAP) / rows,
    ),
  );
  const top = (H - rows * size - (rows - 1) * GAP) / 2;
  for (let i = 0; i < goal; i++) {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, goal - row * cols);
    const left = (W - inRow * size - (inRow - 1) * GAP) / 2;
    box(
      px,
      Math.round(left + (i % cols) * (size + GAP)),
      Math.round(top + row * (size + GAP)),
      size,
      i < filled ? 'filled' : i === goal - 1 ? 'prize' : 'empty',
      bg,
      fg,
    );
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(W, 0);
  header.writeUInt32BE(H, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits per channel, truecolor RGB
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(px)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
