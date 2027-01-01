// Capturas NAM: leitura do arquivo, conta da rede e timbre. As redes daqui são pequenas e feitas à mão;
// a conta completa foi comparada com o NeuralAmpModelerCore em 23 capturas (erro abaixo de -113 dB).
import assert from "node:assert/strict";
import { parseNam, render, toneOf, cabCurve, ampFor } from "../web/nam.js";
import { makeIr } from "../web/cablib.js";
import { response } from "../web/ir.js";

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);

// uma camada, um canal: confere a ordem dos pesos e o sentido da dilatação contra a conta escrita à mão
const wave = (over = {}, weights) => ({ version: "0.5.0", architecture: "WaveNet", config: { head: null, head_scale: 1, layers: [{ input_size: 1, condition_size: 1, head_size: 1, channels: 1, kernel_size: 2, dilations: [3], activation: "Tanh", gated: false, head_bias: true, ...over }] }, weights });
const w = [0.5, 0.7, -0.4, 0.1, 0.3, 0.9, 0.2, 2, 0.05, 1.5]; // entrada; conv (antigo, novo), viés; mistura; 1x1, viés; saída, viés; escala
const net = parseNam(JSON.stringify(wave({}, w)));
assert.equal(net.reach, 3);
assert.equal(net.sampleRate, 48000, "sem taxa no arquivo, vale 48 kHz");
const x = Float32Array.from([1, 0, 0, 0.5, -1, 0.25]);
const y = render(net, x);
x.forEach((v, t) => near(y[t], 1.5 * (2 * Math.tanh(0.7 * 0.5 * (x[t - 3] ?? 0) - 0.4 * 0.5 * v + 0.1 + 0.3 * v) + 0.05)));

// com porta (gated): tanh × sigmoide
const g = parseNam(JSON.stringify(wave({ gated: true, kernel_size: 1, dilations: [1] }, [1, 0.8, -0.6, 0, 0.2, 0, 0, 1, 0, 1, 0, 1])));
const yg = render(g, x);
x.forEach((v, t) => near(yg[t], Math.tanh(0.8 * v) * (1 / (1 + Math.exp(-(-0.6 * v + 0.2))))));

// LSTM de um neurônio
const lw = [0.5, 0.1, 0.4, -0.2, 0.9, 0.3, 0.6, 0.2, 0.1, 1, 0, 0.2, 0, 0, 1.2, 0.05];
const l = parseNam(JSON.stringify({ architecture: "LSTM", config: { input_size: 1, hidden_size: 1, num_layers: 1 }, weights: lw, sample_rate: 44100 }));
assert.equal(l.sampleRate, 44100);
{
  const s = (v) => 1 / (1 + Math.exp(-v)), out = l.run(x);
  let h = 0, c = 0;
  x.forEach((v, t) => {
    const [i, f, gg, o] = [0, 1, 2, 3].map((r) => lw[2 * r] * v + lw[2 * r + 1] * h + lw[8 + r]);
    c = s(f) * c + s(i) * Math.tanh(gg); h = s(o) * Math.tanh(c);
    near(out[t], 1.2 * h + 0.05);
  });
}

// vários tamanhos no mesmo arquivo: vale o mais completo
const pack = parseNam(JSON.stringify({ architecture: "SlimmableContainer", config: { submodels: [{ max_value: 1, model: wave({}, w) }, { max_value: 0.5, model: wave({}, w.map(() => 0)) }] } }));
near(render(pack, x)[3], y[3]);

// arquivos que não servem dizem por quê
for (const [m, re] of [["{", /não é uma captura/], ["[]", /não é uma captura/], ["null", /não é uma captura/], [JSON.stringify({ architecture: "Outra", weights: [1] }), /Outra/],
  [JSON.stringify(wave({}, w.slice(1))), /faltam pesos/], [JSON.stringify(wave({}, [...w, 1])), /sobraram pesos/], [JSON.stringify(wave({}, w.map(() => null))).replace(/null\]/, "\"a\"]"), /pesos inválidos/],
  [JSON.stringify(wave({ activation: "Xis" }, w)), /Xis/], [JSON.stringify(wave({ conv_pre_film: { active: true } }, w)), /FiLM/]]) assert.throws(() => parseNam(m), re);

// timbre: amp de mentira = tanh com ganho seguido de um filtro conhecido
const fake = (k, ir) => ({ sampleRate: 48000, reach: 0, run: (s) => { const d = s.map((v) => Math.tanh(k * v)), o = new Float32Array(s.length); for (let t = 0; t < o.length; t++) for (let j = 0; j < ir.length && j <= t; j++) o[t] += ir[j] * d[t - j]; return o; } });
const shape = [[60, -9], [120, 0], [450, -7], [2500, 4], [5000, -2], [10000, -26], [20000, -40]];
const ir = makeIr(shape).slice(0, 256);
const want = response(ir, 48).filter((p) => p.f > 100 && p.f < 7000);
for (const [k, drive] of [[1, "limpo"], [40, "crunch"], [800, "distorcido"]]) {
  const t = toneOf(fake(k, ir));
  assert.equal(t.drive, drive, `ganho ${k}: ${t.comp}`);
  assert.equal(t.hasCab, true);
  const got = response(makeIr(cabCurve(t.curve)), 48).filter((p) => p.f > 100 && p.f < 7000);
  const d = got.map((p, i) => p.db - want[i].db), m = d.reduce((a, b) => a + b) / d.length;
  const e = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length);
  assert.ok(e < 1.5, `ganho ${k}: o timbre volta com erro de ${e.toFixed(2)} dB`);
}
const flat = toneOf(fake(1, Float32Array.from([1])));
assert.equal(flat.hasCab, false, "sem queda de agudos, não há caixa");
const box = response(ir, 96), sum = response(makeIr(cabCurve(flat.curve, box)), 48).filter((p) => p.f > 100 && p.f < 7000);
{ const d = sum.map((p, i) => p.db - want[i].db), m = d.reduce((a, b) => a + b) / d.length; assert.ok(d.every((v) => Math.abs(v - m) < 2.5), "captura plana + caixa = a caixa"); }
assert.throws(() => toneOf({ sampleRate: 48000, reach: 0, run: (s) => new Float32Array(s.length) }), /não produz som/);

// amp e ganho
const amps = [["a", "Limpo"], ["b", "Overdrive"], ["c", "Distorção"], ["d", "Distorção"]];
assert.deepEqual(ampFor({ drive: "distorcido", amount: 1 }, amps), { type: 2, gain: 7 });
assert.deepEqual(ampFor({ drive: "distorcido", amount: 0 }, amps, { current: 3 }), { type: 3, gain: 4 });
assert.deepEqual(ampFor({ drive: "limpo", amount: 0 }, amps, { current: 3 }), { type: 0, gain: 1 });
console.log("nam: ok");
