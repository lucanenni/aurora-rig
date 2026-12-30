// AURORA PITCH: a nota nova sai no intervalo pedido, limpa, e o detector acha a nota tocada.
import assert from "node:assert/strict";
import { Shifter, detectPeriod, toneLevel, INTERVALS, RESPONSE } from "../web/pitch.js";

const sr = 48000;
// nota com harmônicos e queda lenta, parecida com uma corda
const pluck = (f0, n) => { const x = new Float32Array(n); for (let i = 0; i < n; i++) { let v = 0; for (let h = 1; h <= 6; h++) v += Math.sin((2 * Math.PI * f0 * h * i) / sr) / h; x[i] = v * 0.3 * Math.exp((-i / sr) * 0.5); } return x; };

// detector de nota
for (const f0 of [82.41, 110, 196, 329.63, 659.25]) {
  const p = detectPeriod(pluck(f0, 4096).subarray(1024, 3072), sr);
  assert.ok(Math.abs(1200 * Math.log2(sr / p / f0)) < 5, `detecta ${f0} Hz (achou ${(sr / p).toFixed(2)})`);
}
assert.equal(detectPeriod(new Float32Array(2048), sr), 0, "silêncio não tem nota");
console.log("ok detector de nota");

// a nota nova: quase toda a energia nos harmônicos da nota alvo
function purity(f0, st, win) {
  const x = pluck(f0, sr), y = new Float32Array(sr), sh = new Shifter(sr, win);
  for (let i = 0; i < sr; i += 128) {
    if (i >= 2048 && i % 1024 === 0) sh.setPeriod(detectPeriod(x.subarray(i - 2048, i), sr));
    sh.process(x.subarray(i, i + 128), y.subarray(i, i + 128), st, 0);
  }
  const seg = y.subarray(sr / 2);
  let r = 0; for (const v of seg) r += v * v; r /= seg.length;
  const ft = f0 * 2 ** (st / 12);
  let t = 0;
  for (let h = 1; h <= 6; h++) { let b = 0; for (let d = -1.5; d <= 1.5; d += 0.5) b = Math.max(b, toneLevel(seg, ft * h + d * h, sr)); t += (b / Math.SQRT2) ** 2; }
  return t / r;
}
for (const f0 of [82.41, 147, 247, 440]) for (const st of [-12, 12, 7]) for (const win of Object.values(RESPONSE)) {
  const p = purity(f0, st, win);
  assert.ok(p > 0.9, `${f0} Hz ${st} st janela ${win}: ${(p * 100).toFixed(0)}% na nota certa`);
}
console.log("ok nota nova limpa");

// whammy: a subida chega ao intervalo no tempo pedido
{
  const sh = new Shifter(sr), x = new Float32Array(128), y = new Float32Array(128);
  for (let n = 0; n < Math.round((0.2 * sr) / 128); n++) sh.process(x, y, 12, 0.2);
  assert.ok(sh.semis > 11.5 && sh.semis <= 12, `subida em 0,2 s chega perto de +12 (ficou ${sh.semis.toFixed(2)})`);
}
// atraso do efeito: meia janela
assert.ok(new Shifter(sr, RESPONSE.rapida).latencyMs < 15, "resposta rápida acrescenta menos de 15 ms");
assert.ok(INTERVALS.every((i) => Number.isInteger(i.st) && Math.abs(i.st) <= 24 && i.label), "intervalos válidos");
console.log("ok whammy e atraso");
