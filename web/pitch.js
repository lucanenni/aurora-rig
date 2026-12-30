// AURORA PITCH (protótipo): muda a altura da guitarra no computador, porque o CUBE Baby não tem pitch.
// A guitarra chega crua pela entrada USB do pedal ("Linha (USB-Audio)"), sobe ou desce aqui e volta pela
// saída USB ("Alto-falantes (USB-Audio)"), onde o delay e o reverb do pedal também pegam. O som original
// continua saindo pelo pedal: a nota nova soma com ele (harmonia, oitava) em vez de substituir.
// Este arquivo não mexe na tela: a parte de som roda em pitch-worklet.js, fora da linha da interface.

/** Intervalos oferecidos (semitons). O mais pedido primeiro. */
export const INTERVALS = [
  { st: -12, label: "Oitava abaixo" },
  { st: 12, label: "Oitava acima" },
  { st: 7, label: "Quinta acima" },
  { st: -5, label: "Quarta abaixo" },
  { st: 5, label: "Quarta acima" },
  { st: 4, label: "Terça maior acima" },
  { st: 3, label: "Terça menor acima" },
  { st: -24, label: "Duas oitavas abaixo" },
  { st: 24, label: "Duas oitavas acima" },
  { st: -2, label: "Um tom abaixo" },
  { st: -1, label: "Meio tom abaixo" },
];

// Janela do deslocador (ms): menor = menos atraso, porém mais "tremido"; maior = mais liso, porém mais atrasado.
export const RESPONSE = { rapida: 24, suave: 45 };

export const DEFAULTS = { st: -12, mode: "fixo", glide: 180, mix: 80, resp: "rapida" };

/**
 * Deslocador de altura por linha de atraso com duas cabeças de leitura que se revezam (cruzamento sen²).
 * Cada cabeça lê a guitarra numa velocidade diferente da gravação: mais rápida sobe, mais lenta desce.
 * As cabeças ficam a meia janela uma da outra; se essa distância for um número inteiro de ondas da nota
 * tocada, as duas somam em fase e o som sai limpo (senão, sai "tremido"). Por isso a janela segue a nota
 * detectada (setPeriod). O atraso médio é meia janela. Roda no worklet e nos testes (Node).
 */
export class Shifter {
  constructor(sampleRate, winMs = RESPONSE.rapida) {
    this.sr = sampleRate;
    let n = 1; while (n < sampleRate * 0.25) n <<= 1;
    this.buf = new Float32Array(n); this.mask = n - 1; this.w = 0;
    this.phase = 0; this.semis = 0; this.period = 0;
    this.kW = 1 - Math.exp(-1 / (0.015 * sampleRate));
    this.setWindow(winMs);
    this.W = this.Wt;
  }

  setWindow(ms) { this.nominal = Math.max(64, Math.round((this.sr * ms) / 1000)); this.fit(); }

  /** Período da nota tocada, em amostras (0 = sem nota clara: mantém a janela). */
  setPeriod(p) { if (p > 0) { this.period = p; this.fit(); } }

  fit() {
    const half = this.nominal / 2, p = this.period;
    this.Wt = p > 0 ? 2 * Math.max(1, Math.round(half / p)) * p : this.nominal;
  }

  /** Atraso médio que o efeito acrescenta, em ms. */
  get latencyMs() { return ((this.W / 2 + 2) / this.sr) * 1000; }

  /**
   * Processa um bloco. `target` é o deslocamento pedido (semitons); `glideSec` é quanto tempo leva para
   * chegar lá (0 = na hora). Devolve o bloco de saída (só a nota nova, sem o som original).
   */
  process(inp, out, target, glideSec = 0) {
    const k = glideSec > 0 ? 1 - Math.exp(-1 / (glideSec * this.sr * 0.25)) : 1; // ~98% do caminho em glideSec
    const buf = this.buf, m = this.mask, Wt = this.Wt, kW = this.kW;
    let s = this.semis, ph = this.phase, w = this.w, W = this.W;
    let ratio = 2 ** (s / 12);
    const rd = (d) => { const p = w - d, i = Math.floor(p), f = p - i, a = buf[i & m]; return a + (buf[(i + 1) & m] - a) * f; };
    for (let n = 0; n < inp.length; n++) {
      if (s !== target) {
        s += (target - s) * k;
        if (Math.abs(target - s) < 1e-3) s = target;
        if ((n & 15) === 0 || s === target) ratio = 2 ** (s / 12);
      }
      if (W !== Wt) { W += (Wt - W) * kW; if (Math.abs(Wt - W) < 0.01) W = Wt; }
      buf[w & m] = inp[n];
      ph += (1 - ratio) / W;
      ph -= Math.floor(ph);
      const ph2 = ph < 0.5 ? ph + 0.5 : ph - 0.5;
      const g = Math.sin(Math.PI * ph) ** 2; // a outra cabeça recebe 1 - g (cos²): soma de ganho constante
      out[n] = rd(ph * W + 2) * g + rd(ph2 * W + 2) * (1 - g);
      w = (w + 1) | 0;
      if (w > 0x3fffffff) w &= m; // não estoura o inteiro depois de horas ligado
    }
    this.semis = s; this.phase = ph; this.w = w; this.W = W;
    return out;
  }
}

/**
 * Acha o período da nota (YIN simplificado) num trecho recente da guitarra, em amostras.
 * Devolve 0 quando não há nota clara (silêncio, acorde cheio, ruído). Faixa: 60 a 1000 Hz.
 */
export function detectPeriod(x, sr, thresh = 0.2) {
  const dec = sr > 32000 ? 2 : 1, n = Math.floor(x.length / dec);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = dec === 2 ? (x[2 * i] + x[2 * i + 1]) * 0.5 : x[i];
  let e = 0; for (let i = 0; i < n; i++) e += y[i] * y[i];
  if (e / n < 1e-6) return 0; // silêncio (abaixo de -60 dB)
  const fs = sr / dec, minL = Math.floor(fs / 1000), maxL = Math.min(Math.ceil(fs / 60), (n >> 1) - 2), win = n - maxL;
  if (maxL <= minL + 2) return 0;
  const d = new Float32Array(maxL + 2);
  let run = 0;
  for (let L = 1; L <= maxL + 1; L++) {
    let s = 0;
    for (let i = 0; i < win; i++) { const v = y[i] - y[i + L]; s += v * v; }
    run += s;
    d[L] = run > 0 ? (s * L) / run : 1; // diferença normalizada (CMND)
  }
  for (let L = minL; L <= maxL; L++) {
    if (d[L] < thresh) {
      while (L + 1 <= maxL && d[L + 1] < d[L]) L++;
      const a = d[L - 1], b = d[L], c = d[L + 1], den = a - 2 * b + c;
      const off = den > 0 ? (0.5 * (a - c)) / den : 0; // refina entre amostras
      return (L + off) * dec;
    }
  }
  return 0;
}

/** Mede a força de uma frequência num trecho (Goertzel), em amplitude de 0 a 1. */
export function toneLevel(data, freq, sr) {
  const c = 2 * Math.cos((2 * Math.PI * freq) / sr);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < data.length; i++) { const s0 = data[i] + c * s1 - s2; s2 = s1; s1 = s0; }
  const pow = s1 * s1 + s2 * s2 - c * s1 * s2;
  return (2 * Math.sqrt(Math.max(0, pow))) / data.length;
}

/** Liga a entrada do pedal ao worklet e o worklet à saída escolhida. */
export class PitchFx {
  constructor(opts = {}) { this.o = { ...DEFAULTS, ...opts }; this.ctx = null; this.held = false; this.onLevel = null; this.onProbe = null; }

  get running() { return !!this.node; }

  async start(inputId = "", sinkId = "") {
    this.stop();
    const ctx = (this.ctx = new AudioContext({ latencyHint: 0 }));
    try {
      if (sinkId && typeof ctx.setSinkId === "function") await ctx.setSinkId(sinkId);
      await ctx.audioWorklet.addModule(new URL("./pitch-worklet.js", import.meta.url));
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: inputId ? { exact: inputId } : undefined, channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false, latency: 0 },
      });
      if (this.ctx !== ctx) { this.stream.getTracks().forEach((t) => t.stop()); return; } // parado enquanto o sistema pedia o áudio
      this.src = ctx.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(ctx, "aurora-pitch", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      this.node.port.onmessage = (e) => {
        const d = e.data;
        if (d.type === "level") this.onLevel?.(d);
        else if (d.type === "probe") this.onProbe?.(d);
      };
      this.src.connect(this.node).connect(ctx.destination);
      this.sink = sinkId;
      if (ctx.state !== "running") await ctx.resume();
      this.push();
    } catch (e) {
      if (this.ctx !== ctx) { ctx.close().catch(() => {}); return; } // outro start passou na frente: este só sai
      this.stop(); throw e;
    }
  }

  stop() {
    if (this.node) this.node.port.onmessage = null; // uma medida atrasada não pode reacender o visor
    this.stream?.getTracks().forEach((t) => t.stop());
    try { this.src?.disconnect(); this.node?.disconnect(); } catch { /* já desligado */ }
    this.ctx?.close().catch(() => {});
    this.ctx = this.node = this.src = this.stream = null;
    this.held = false;
  }

  async setOutput(sinkId = "") {
    this.sink = sinkId;
    if (this.ctx && typeof this.ctx.setSinkId === "function") await this.ctx.setSinkId(sinkId);
  }

  set(k, v) { this.o[k] = v; this.push(); }

  /** Whammy: segurar sobe (ou desce) até o intervalo; soltar volta. */
  hold(on) { this.held = !!on; this.push(); }

  /** Toca um bipe baixinho e confere se ele volta pela entrada (USB loopback do pedal ligado = microfonia). */
  probe() { this.node?.port.postMessage({ type: "probe" }); }

  push() {
    if (!this.node) return;
    const o = this.o, whammy = o.mode === "whammy";
    this.node.port.postMessage({
      type: "set",
      target: whammy ? (this.held ? o.st : 0) : o.st,
      glide: whammy ? o.glide / 1000 : 0.03,
      gain: (o.mix / 100) ** 1.5 * 1.4,
      // no whammy, parada em 0 a cópia só dobraria o som original (com atraso): ao soltar, a nota volta
      // audível e some no último semitom do caminho
      gate: whammy,
      win: RESPONSE[o.resp] || RESPONSE.rapida,
    });
  }

  /** Atraso estimado entre tocar e ouvir a nota nova (ms): entrada + saída do sistema + o próprio efeito. */
  latencyMs(fxMs) {
    if (!this.ctx) return 0;
    const tr = this.stream?.getAudioTracks()[0]?.getSettings?.().latency || 0;
    const sys = (this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0) + tr;
    const fx = fxMs > 0 ? fxMs : (RESPONSE[this.o.resp] || RESPONSE.rapida) / 2; // o worklet manda o real
    return Math.round(sys * 1000 + fx);
  }
}
