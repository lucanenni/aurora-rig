// node tests/tuner.test.mjs — detecção de altura com harmônicos fortes (sem microfone)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../web/tuner.js", import.meta.url), "utf8").replace("function detect", "export function detect");
const { detect, freqOf } = await import("data:text/javascript," + encodeURIComponent(src));
const rate = 48000;
for (const [note, range] of [["B0", [28, 450]], ["E1", [28, 450]], ["A1", [28, 450]], ["E2", [60, 1000]], ["G3", [60, 1000]], ["E4", [60, 1000]]]) {
  const f = freqOf(note);
  const buf = new Float32Array(4096);
  for (let i = 0; i < buf.length; i++) {
    const t = i / rate;
    buf[i] = 0.2 * Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * 2 * f * t) + 0.25 * Math.sin(2 * Math.PI * 3 * f * t);
  }
  const dec = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) dec[i] = (buf[4 * i] + buf[4 * i + 1] + buf[4 * i + 2] + buf[4 * i + 3]) / 4;
  const r = detect(dec, rate / 4, range);
  const cents = r ? 1200 * Math.log2(r.hz / f) : NaN;
  console.log(note, f.toFixed(2), "→", r?.hz.toFixed(2), `${cents.toFixed(1)} cents`);
  assert.ok(Math.abs(cents) < 5, `${note} errou`);
}
console.log("ok");
