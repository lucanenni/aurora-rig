// Capturas NAM (Neural Amp Modeler): lê o arquivo .nam, roda a rede no computador e tira dela o timbre
// (vira a curva de um gabinete) e quanto o som distorce (vira a sugestão de amp e ganho).
// Formato e ordem dos pesos conferidos com o NeuralAmpModelerCore, de Steven Atkinson (licença MIT).
// O sinal inteiro passa por uma camada de cada vez: não serve para tocar ao vivo, só para analisar.
import { fft } from "./ir.js";

const bad = (msg) => { throw new Error(msg); };
const sigmoid = (v) => 1 / (1 + Math.exp(-v));

/** Ativação pelo nome ou pelo objeto { type, … } do arquivo. A PReLU pode ter uma inclinação por canal. */
function activation(cfg) {
  const a = typeof cfg === "string" ? { type: cfg } : cfg || {};
  switch (a.type) {
    case "Tanh": case "Fasttanh": return () => Math.tanh;
    case "ReLU": return () => (v) => (v > 0 ? v : 0);
    case "LeakyReLU": { const s = a.negative_slope ?? 0.01; return () => (v) => (v > 0 ? v : s * v); }
    case "PReLU": { const l = a.negative_slopes; return (c) => { const s = l ? l[c % l.length] : a.negative_slope ?? 0.01; return (v) => (v > 0 ? v : s * v); }; }
    case "Sigmoid": return () => sigmoid;
    case "SiLU": return () => (v) => v * sigmoid(v);
    case "Hardtanh": return () => (v) => (v < -1 ? -1 : v > 1 ? 1 : v);
    case "Hardswish": return () => (v) => (v * Math.max(0, Math.min(6, v + 3))) / 6;
    case "Softsign": return () => (v) => v / (1 + Math.abs(v));
    case "LeakyHardtanh": case "LeakyHardTanh": {
      const lo = a.min_val ?? -1, hi = a.max_val ?? 1, sl = a.min_slope ?? 0.01, sh = a.max_slope ?? 0.01;
      return () => (v) => (v < lo ? (v - lo) * sl + lo : v > hi ? (v - hi) * sh + hi : v);
    }
    default: return bad(`a captura usa uma função que o app não conhece (${a.type})`);
  }
}

/** Leitor da lista de pesos, na ordem do arquivo. */
class Weights {
  constructor(list) {
    if (!Array.isArray(list) || !list.length) bad("a captura veio sem os pesos da rede");
    this.w = Float32Array.from(list);
    for (const v of this.w) if (!Number.isFinite(v)) bad("a captura tem pesos inválidos");
    this.i = 0;
  }
  take(n) {
    if (this.i + n > this.w.length) bad("a captura está incompleta (faltam pesos)");
    return this.w.subarray(this.i, (this.i += n));
  }
  end() { if (this.i !== this.w.length) bad("a captura não bate com a rede descrita (sobraram pesos)"); }
}

const zeros = (ch, n) => Array.from({ length: ch }, () => new Float32Array(n));

/** Convolução causal com dilatação. Pesos: saída → entrada → posição no tempo (a primeira é a mais antiga). */
class Conv {
  constructor(W, cin, cout, k = 1, dilation = 1, bias = true) {
    Object.assign(this, { cin, cout, k, dilation });
    this.w = W.take(cin * cout * k);
    this.b = bias ? W.take(cout) : null;
  }
  get reach() { return (this.k - 1) * this.dilation; }
  run(x, n) {
    const out = zeros(this.cout, n);
    for (let o = 0; o < this.cout; o++) {
      const y = out[o];
      if (this.b) y.fill(this.b[o]);
      for (let c = 0; c < this.cin; c++) for (let q = 0; q < this.k; q++) {
        const w = this.w[(o * this.cin + c) * this.k + q], d = (this.k - 1 - q) * this.dilation, src = x[c];
        if (w) for (let t = d; t < n; t++) y[t] += w * src[t - d];
      }
    }
    return out;
  }
}

const listOf = (v, n) => (Array.isArray(v) ? v : Array(n).fill(v));

function waveNet(cfg, W) {
  if (cfg.condition_dsp) bad("este tipo de captura NAM (com rede auxiliar) ainda não é aceito");
  if (!Array.isArray(cfg.layers) || !cfg.layers.length) bad("a captura não descreve a rede");
  const arrays = cfg.layers.map((L) => {
    const ch = L.channels, bn = L.bottleneck ?? ch, nL = L.dilations.length, cond = L.condition_size ?? 1;
    if (cond !== 1) bad("este tipo de captura NAM (com mais de uma entrada) ainda não é aceito");
    if (Object.entries(L).some(([k, v]) => /film/.test(k) && v && v.active)) bad("este tipo de captura NAM (com FiLM) ainda não é aceito");
    if ([L.groups_input, L.groups_input_mixin, L.layer1x1?.groups, L.head1x1?.groups].some((g) => (g ?? 1) !== 1)) bad("este tipo de captura NAM (em grupos) ainda não é aceito");
    const modes = listOf(L.gating_mode ?? (L.gated ? "gated" : "none"), nL).map((m) => m || "none");
    const acts = listOf(L.activation, nL), second = listOf(L.secondary_activation ?? null, nL), ks = listOf(L.kernel_sizes ?? L.kernel_size, nL);
    const with1 = L.layer1x1?.active ?? true, hOut = L.head1x1?.active ? L.head1x1.out_channels : 0;
    if (!with1 && bn !== ch) bad("a captura não bate com a rede descrita");
    const re = new Conv(W, L.input_size, ch, 1, 1, false);
    const layers = L.dilations.map((d, i) => {
      if (!["none", "gated", "blended"].includes(modes[i])) bad("este tipo de captura NAM ainda não é aceito");
      const z = modes[i] === "none" ? bn : 2 * bn;
      return {
        mode: modes[i], act: activation(acts[i]), act2: modes[i] === "none" ? null : activation(second[i] || "Sigmoid"),
        conv: new Conv(W, ch, z, ks[i], d, true), mix: new Conv(W, cond, z, 1, 1, false),
        one: with1 ? new Conv(W, bn, ch) : null, head: hOut ? new Conv(W, bn, hOut) : null,
      };
    });
    const h = L.head || {};
    const head = new Conv(W, hOut || bn, h.out_channels ?? L.head_size, h.kernel_size ?? L.head_kernel_size ?? 1, h.dilation ?? 1, h.bias ?? L.head_bias ?? false);
    return { re, layers, head, bn, hOut: hOut || bn };
  });
  let post = null;
  if (cfg.head) {
    const H = cfg.head, ks = H.kernel_sizes || bad("este tipo de captura NAM ainda não é aceito");
    let cin = H.in_channels ?? arrays.at(-1).head.cout;
    post = ks.map((k, i) => { const o = i === ks.length - 1 ? H.out_channels ?? 1 : H.channels; const c = { act: activation(H.activation), conv: new Conv(W, cin, o, k) }; cin = o; return c; });
  }
  const scale = W.take(1)[0];
  if ((post ? post.at(-1).conv : arrays.at(-1).head).cout !== 1) bad("a captura tem mais de uma saída");
  const reach = arrays.reduce((s, a) => s + a.head.reach + a.layers.reduce((q, l) => q + l.conv.reach, 0), 0) + (post ? post.reduce((s, p) => s + p.conv.reach, 0) : 0);
  const steps = arrays.reduce((s, a) => s + a.layers.length, 0);
  const run = (x, tick) => {
    const n = x.length, input = [x];
    let sig = input, acc = null, done = 0;
    for (const a of arrays) {
      sig = a.re.run(sig, n);
      acc = acc || zeros(a.hOut, n);
      if (acc.length !== a.hOut) bad("a captura não bate com a rede descrita");
      for (const l of a.layers) {
        const z = l.conv.run(sig, n), m = l.mix.run(input, n);
        for (let c = 0; c < z.length; c++) { const zc = z[c], mc = m[c]; for (let t = 0; t < n; t++) zc[t] += mc[t]; }
        for (let c = 0; c < a.bn; c++) {
          const f = l.act(c), zc = z[c];
          if (l.mode === "none") { for (let t = 0; t < n; t++) zc[t] = f(zc[t]); continue; }
          const g = l.act2(c), gc = z[a.bn + c];
          if (l.mode === "gated") for (let t = 0; t < n; t++) zc[t] = f(zc[t]) * g(gc[t]);
          else for (let t = 0; t < n; t++) { const k = g(gc[t]); zc[t] = k * f(zc[t]) + (1 - k) * zc[t]; }
        }
        z.length = a.bn;
        const skip = l.head ? l.head.run(z, n) : z;
        for (let c = 0; c < a.hOut; c++) { const s = skip[c], d = acc[c]; for (let t = 0; t < n; t++) d[t] += s[t]; }
        if (l.one) {
          const r = l.one.run(z, n);
          for (let c = 0; c < r.length; c++) { const rc = r[c], sc = sig[c]; for (let t = 0; t < n; t++) rc[t] += sc[t]; }
          sig = r;
        }
        tick?.(++done / steps);
      }
      acc = a.head.run(acc, n);
    }
    let y = acc;
    for (const c of y) for (let t = 0; t < n; t++) c[t] *= scale;
    for (const p of post || []) {
      y.forEach((c, i) => { const f = p.act(i); for (let t = 0; t < n; t++) c[t] = f(c[t]); });
      y = p.conv.run(y, n);
    }
    return y[0];
  };
  return { run, reach };
}

function lstm(cfg, W) {
  const H = cfg.hidden_size, nL = cfg.num_layers, I = cfg.input_size ?? 1;
  if (I !== 1) bad("este tipo de captura NAM (com mais de uma entrada) ainda não é aceito");
  const cells = Array.from({ length: nL }, (_, i) => {
    const inp = i ? H : I;
    return { inp, w: W.take(4 * H * (inp + H)), b: W.take(4 * H), h0: W.take(H), c0: W.take(H) };
  });
  const hw = W.take(H), hb = W.take(1)[0];
  const run = (x, tick) => {
    const n = x.length, out = new Float32Array(n);
    const st = cells.map((c) => ({ h: Float32Array.from(c.h0), c: Float32Array.from(c.c0), z: new Float32Array(4 * H) }));
    const first = new Float32Array(1);
    for (let t = 0; t < n; t++) {
      first[0] = x[t];
      let v = first;
      for (let i = 0; i < nL; i++) {
        const { inp, w, b } = cells[i], { h, c, z } = st[i], row = inp + H;
        for (let r = 0; r < 4 * H; r++) {
          let s = b[r];
          const o = r * row;
          for (let j = 0; j < inp; j++) s += w[o + j] * v[j];
          for (let j = 0; j < H; j++) s += w[o + inp + j] * h[j];
          z[r] = s;
        }
        for (let j = 0; j < H; j++) {
          c[j] = sigmoid(z[H + j]) * c[j] + sigmoid(z[j]) * Math.tanh(z[2 * H + j]);
          h[j] = sigmoid(z[3 * H + j]) * Math.tanh(c[j]);
        }
        v = h;
      }
      let y = hb;
      for (let j = 0; j < H; j++) y += hw[j] * v[j];
      out[t] = y;
      if (tick && t % 8192 === 0) tick(t / n);
    }
    return out;
  };
  return { run, reach: 24000 }; // meio segundo de silêncio acomoda a memória da rede (mesmo valor do programa oficial)
}

function build(m) {
  if (!m || typeof m !== "object") bad("o arquivo não é uma captura NAM");
  const cfg = m.config || {};
  if (m.architecture === "SlimmableContainer") { // mesma captura em vários tamanhos: a última é a mais completa
    const subs = cfg.submodels;
    if (!Array.isArray(subs) || !subs.length) bad("a captura não descreve a rede");
    const last = subs.reduce((a, b) => ((b.max_value ?? 0) >= (a.max_value ?? 0) ? b : a)).model;
    return { ...build(last), meta: { ...last.metadata, ...m.metadata } };
  }
  const make = { WaveNet: waveNet, LSTM: lstm }[m.architecture];
  if (!make) bad(m.architecture ? `este tipo de captura NAM (${m.architecture}) ainda não é aceito` : "o arquivo não é uma captura NAM");
  const W = new Weights(m.weights), net = make(cfg, W);
  W.end();
  return { ...net, architecture: m.architecture, sampleRate: m.sample_rate || 48000, meta: m.metadata || {} };
}

/** Texto do .nam → { run(x, tick), reach, architecture, sampleRate, meta }. Lança erro explicando o que não serve. */
export function parseNam(text) {
  let m;
  try { m = JSON.parse(text); } catch { bad("o arquivo não é uma captura NAM"); }
  return build(m);
}

/** Roda a rede depois de acomodá-la em silêncio, como o programa oficial faz ao carregar. */
export function render(net, x, tick) {
  const buf = new Float32Array(net.reach + x.length);
  buf.set(x, net.reach);
  return net.run(buf, tick).subarray(net.reach);
}

// ---------------------------------------------------------------- timbre e distorção
// Ruído rosa em três volumes. O alto (RMS 0,08) é o de tocar: numa captura distorcida, o timbre que se ouve
// vem de depois da distorção, e o som baixinho mostraria outra curva. Medido em 17 capturas reais com guitarra
// sintética: a diferença para a captura cai de 5,1 dB (sem gabinete) para 2,3 dB em média, contra 3,5 com som baixinho.
export const LEVELS = { faint: 0.0008, soft: 0.008, play: 0.08 };
const TONE_F = Array.from({ length: 47 }, (_, i) => 70 * 2 ** (i / 6)); // 70 Hz a ~14 kHz, 6 por oitava
const db = (v) => 20 * Math.log10(v + 1e-12);
const rms = (x) => { let e = 0; for (const v of x) e += v * v; return Math.sqrt(e / x.length); };

function pinkNoise(n, sr, level, seed) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  let N = 1; while (N < n) N <<= 1;
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let k = 1; k < N / 2; k++) {
    const f = (k * sr) / N;
    if (f < 60) continue;
    const a = 1 / Math.sqrt(f), p = rnd() * 2 * Math.PI;
    re[k] = re[N - k] = a * Math.cos(p); im[k] = a * Math.sin(p); im[N - k] = -im[k];
  }
  fft(re, im, true);
  const x = Float32Array.from(re.subarray(0, n)), g = level / rms(x);
  return x.map((v) => v * g);
}

/** Espectro médio (dB) nas frequências de TONE_F. */
function spectrum(x, sr) {
  const N = 4096, pow = new Float64Array(N / 2), re = new Float64Array(N), im = new Float64Array(N);
  for (let a = 0; a + N <= x.length; a += 1024) {
    for (let i = 0; i < N; i++) { re[i] = x[a + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < N / 2; k++) pow[k] += re[k] * re[k] + im[k] * im[k];
  }
  return TONE_F.map((f) => {
    const k0 = Math.max(1, Math.round((f * 2 ** (-1 / 8) * N) / sr)), k1 = Math.min(N / 2 - 1, Math.max(k0, Math.round((f * 2 ** (1 / 8) * N) / sr)));
    let p = 0; for (let k = k0; k <= k1; k++) p += pow[k];
    return 10 * Math.log10(p / (k1 - k0 + 1) + 1e-20);
  });
}

/**
 * Timbre e distorção de uma captura: { curve: [[Hz, dB]…], hasCab, comp, drive, amount }.
 * curve sai sem o que a própria distorção faz ao espectro (o amp da CUBE já põe a dele); comp = quanto o volume
 * é comprimido (dB, em 40 dB de faixa); amount 0–1 = quanto de ganho dentro da categoria; hasCab = os agudos
 * caem como numa caixa de guitarra.
 */
export function toneOf(net, tick) {
  const sr = net.sampleRate, gap = Math.round(sr * 0.05), settle = 1000;
  const parts = [["faint", 0.25, 3], ["soft", 0.25, 5], ["play", 1.2, 7]].map(([k, sec, seed]) => ({ k, x: pinkNoise(Math.round(sr * sec), sr, LEVELS[k], seed) }));
  const all = new Float32Array(parts.reduce((s, p) => s + p.x.length + gap, 0));
  let at = 0;
  for (const p of parts) { all.set(p.x, at); p.at = at; at += p.x.length + gap; }
  const y = render(net, all, tick);
  for (const v of y) if (!Number.isFinite(v)) bad("a captura deu um resultado inválido");
  const out = {}, inp = {};
  for (const p of parts) { out[p.k] = y.slice(p.at + settle, p.at + p.x.length); inp[p.k] = p.x.slice(settle); }
  if (rms(out.play) < 1e-5) bad("a captura não produz som");
  const gain = (k) => db(rms(out[k]) / rms(inp[k]));
  const comp = gain("faint") - gain("play"), near = gain("soft") - gain("play");
  // amp genérico (tanh) que comprime tanto quanto a captura: o que ele faz ao espectro não é timbre
  let best = null;
  for (let k = 0.3; k < 800; k *= 1.25) {
    const g = (key) => { let e = 0; for (const v of inp[key]) e += Math.tanh(k * v) ** 2; return db(Math.sqrt(e / inp[key].length) / rms(inp[key])); };
    const d = Math.abs(g("soft") - g("play") - near);
    if (!best || d < best.d) best = { d, k };
  }
  const plain = spectrum(inp.play.map((v) => Math.tanh(best.k * v)), sr), wet = spectrum(out.play, sr);
  const raw = wet.map((v, i) => v - plain[i]), top = Math.max(...raw);
  const curve = TONE_F.map((f, i) => [f, Math.max(-48, raw[i] - top)]);
  const at3 = (f) => { const l = curve.filter(([q]) => q > f / 1.3 && q < f * 1.3); return l.reduce((s, [, v]) => s + v, 0) / l.length; };
  const drive = comp < 10 ? "limpo" : comp < 30 ? "crunch" : "distorcido";
  const [a, b] = { limpo: [0, 10], crunch: [10, 30], distorcido: [30, 40] }[drive];
  return { curve, hasCab: at3(10000) - at3(3000) < -17, comp, drive, amount: Math.max(0, Math.min(1, (comp - a) / (b - a))) };
}

/** Curva pronta para makeIr: a da captura, somada à de uma caixa ([{ f, db }] de response) quando ela não tem uma. */
export function cabCurve(curve, cab = null) {
  const at = (f) => {
    if (!cab) return 0;
    let i = 0; while (i < cab.length - 2 && cab[i + 1].f < f) i++;
    const t = Math.max(0, Math.min(1, Math.log(f / cab[i].f) / Math.log(cab[i + 1].f / cab[i].f)));
    return cab[i].db + (cab[i + 1].db - cab[i].db) * t;
  };
  const pts = curve.map(([f, v]) => [f, v + at(f)]);
  const [f0, v0] = pts[0], [f1, v1] = pts.at(-1);
  return [[f0 / 2, v0 - 12], ...pts, [Math.min(22000, f1 * 1.5), v1 - 12]];
}

const RANGE = { limpo: [0.15, 0.4], crunch: [0.3, 0.75], distorcido: [0.6, 1] };
const KIND = { limpo: "Limpo", crunch: "Overdrive", distorcido: "Distorção" };
/** Amp e ganho da Guitarra para a distorção medida; fica no amp atual se ele já for da categoria. */
export function ampFor(tone, amps, { gainMax = 7, current = -1 } = {}) {
  const kind = KIND[tone.drive], [a, b] = RANGE[tone.drive];
  const type = amps[current]?.[1] === kind ? current : amps.findIndex((x) => x[1] === kind);
  return { type, gain: Math.round((a + (b - a) * tone.amount) * gainMax) };
}
