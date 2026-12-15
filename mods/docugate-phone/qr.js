// A QR code for a short text (byte mode, error correction M, versions 1-6, up to 106 bytes), as an SVG.
// After Project Nayuki's QR Code generator (MIT); no dependency, so the pack stays plain files.

const EC = [10, 16, 26, 18, 24, 16];   // error-correction codewords per block, versions 1-6, level M
const BLOCKS = [1, 1, 1, 2, 2, 4];
const TOTAL = [26, 44, 70, 100, 134, 172]; // all codewords

function mul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z;
}
function ecc(data, degree) {
  const div = new Array(degree).fill(0); div[degree - 1] = 1;
  for (let i = 0, root = 1; i < degree; i++, root = mul(root, 2))
    for (let j = 0; j < degree; j++) { div[j] = mul(div[j], root); if (j + 1 < degree) div[j] ^= div[j + 1]; }
  const out = new Array(degree).fill(0);
  for (const b of data) { const f = b ^ out.shift(); out.push(0); div.forEach((c, i) => { out[i] ^= mul(c, f); }); }
  return out;
}

/** The modules (true = dark), row by row. Throws when the text is too long. */
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const v = TOTAL.findIndex((t, i) => t - EC[i] * BLOCKS[i] - 2 >= bytes.length) + 1;
  if (!v) throw new Error("Too long for a QR code here");
  const capacity = TOTAL[v - 1] - EC[v - 1] * BLOCKS[v - 1];

  // Data: mode 0100, length, bytes, terminator, then pad bytes.
  const bits = [];
  const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, capacity * 8 - bits.length)); put(0, (8 - bits.length % 8) % 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

  // Blocks (all one size at these versions), interleaved: data first, then error correction.
  const n = BLOCKS[v - 1], per = capacity / n, blocks = [];
  for (let b = 0; b < n; b++) { const d = data.slice(b * per, (b + 1) * per); blocks.push([d, ecc(d, EC[v - 1])]); }
  const words = [];
  for (let i = 0; i < per; i++) blocks.forEach(([d]) => words.push(d[i]));
  for (let i = 0; i < EC[v - 1]; i++) blocks.forEach(([, e]) => words.push(e[i]));

  const size = 17 + 4 * v;
  const m = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { m[y][x] = dark; fixed[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]])
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
    }
  if (v > 1) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
    set(size - 7 + dx, size - 7 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);

  // Format: level M (00) and mask 0, with its BCH code.
  let rem = 0;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const f = ((0 << 10) | rem) ^ 0x5412, bit = (i) => ((f >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
  set(8, size - 8, true);

  // Codewords in the zigzag, then mask 0 ((x + y) even flips) on everything that isn't fixed.
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
      if (fixed[y][x]) continue;
      if (i < words.length * 8) m[y][x] = ((words[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
      i++;
      if ((x + y) % 2 === 0) m[y][x] = !m[y][x];
    }
  }
  return m;
}

/** Black on white with a 4-module quiet zone, so phones read it on dark themes too. */
export function qrSvg(text) {
  const m = qrMatrix(text), n = m.length + 8;
  let d = "";
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + 4} ${y + 4}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
