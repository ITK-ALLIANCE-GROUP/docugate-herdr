// node docuterm/pack/mods/docugate-phone/qr.test.mjs
// Decoded with OpenCV for versions 1-6 when written (2026-12-15); this keeps the shape from drifting.
import assert from "node:assert/strict";
import { qrMatrix, qrSvg } from "./qr.js";

const m = qrMatrix("docugate-remote:192.168.0.104");
assert.equal(m.length, 29); // version 3
const finder = (x, y) => [0, 6].every((d) => m[y][x + d] && m[y + d][x]) && m[y + 3][x + 3] && !m[y + 1][x + 1];
assert.ok(finder(0, 0) && finder(22, 0) && finder(0, 22));
assert.ok(m[21][8], "dark module");
assert.equal(qrMatrix("hi").length, 21);
assert.throws(() => qrMatrix("z".repeat(107)));
assert.match(qrSvg("hi"), /^<svg [^>]*viewBox="0 0 29 29"/);
console.log("qr ok");
