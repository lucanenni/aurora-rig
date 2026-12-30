// Parte de som do AURORA PITCH: roda na linha de áudio do navegador (AudioWorklet), longe da interface.
// Recebe a guitarra, devolve só a nota nova (o som original já sai pelo pedal), com limitador e trava
// contra microfonia: se a entrada e a saída ficarem no talo juntas, o efeito se cala e avisa.
import { Shifter, toneLevel, detectPeriod } from "./pitch.js";

const PROBE_HZ = 997, PROBE_AMP = 0.05, PROBE_S = 0.35, PROBE_SKIP_S = 0.1;

class AuroraPitch extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sh = new Shifter(sampleRate);
    this.p = { target: 0, glide: 0, gain: 0, win: 22, gate: false };
    this.g = 0; // ganho atual (rampa curta, sem estalo)
    this.tmp = new Float32Array(128);
    this.inPk = 0; this.outPk = 0; this.n = 0;
    this.hot = 0; this.muted = false;
    this.probe = null;
    this.hist = new Float32Array(2048); this.hw = 0; this.sinceDet = 0; // o trecho recente, para achar a nota
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.type === "set") {
        if (d.win !== this.p.win) this.sh.setWindow(d.win);
        this.p = d;
      } else if (d.type === "probe") {
        this.probe = { t: 0, ph: 0, rec: new Float32Array(Math.round(sampleRate * (PROBE_S - PROBE_SKIP_S))), w: 0 };
      } else if (d.type === "unmute") { this.muted = false; this.hot = 0; }
    };
  }

  process(inputs, outputs) {
    const inp = inputs[0]?.[0], out = outputs[0];
    const L = out[0], R = out[1] || out[0];
    if (!inp) { L.fill(0); if (R !== L) R.fill(0); return true; }
    if (this.tmp.length !== inp.length) this.tmp = new Float32Array(inp.length);
    const H = this.hist, HN = H.length;
    for (let i = 0; i < inp.length; i++) H[(this.hw + i) % HN] = inp[i];
    this.hw = (this.hw + inp.length) % HN;
    this.sinceDet += inp.length;
    if (this.sinceDet >= 1024) {
      this.sinceDet = 0;
      const lin = this.lin || (this.lin = new Float32Array(HN));
      lin.set(H.subarray(this.hw)); lin.set(H.subarray(0, this.hw), HN - this.hw);
      this.sh.setPeriod(detectPeriod(lin, sampleRate));
    }
    this.sh.process(inp, this.tmp, this.p.target, this.p.glide);

    // bipe de checagem: o efeito fica mudo e a entrada é gravada para ver se o bipe volta
    const pr = this.probe;
    const P = this.p, sm = Math.abs(this.sh.semis);
    const want = pr || this.muted ? 0 : P.gate && P.target === 0 ? P.gain * Math.min(1, sm) : P.gain;
    const step = 1 / (0.01 * sampleRate);
    let ip = this.inPk, op = this.outPk, g = this.g;
    for (let i = 0; i < inp.length; i++) {
      g += Math.max(-step, Math.min(step, want - g));
      let y = this.tmp[i] * g;
      if (pr) {
        const t = pr.t / sampleRate;
        const env = Math.min(1, t / 0.01, (PROBE_S - t) / 0.01);
        y += Math.sin(pr.ph) * PROBE_AMP * Math.max(0, env);
        pr.ph += (2 * Math.PI * PROBE_HZ) / sampleRate;
        if (t >= PROBE_SKIP_S && pr.w < pr.rec.length) pr.rec[pr.w++] = inp[i];
        pr.t++;
      }
      y = Math.tanh(y * 1.2) / 1.2; // limitador suave: nunca passa de ±0,83
      L[i] = y; if (R !== L) R[i] = y;
      const a = Math.abs(inp[i]); if (a > ip) ip = a;
      const b = Math.abs(y); if (b > op) op = b;
    }
    this.g = g;
    if (pr && pr.t / sampleRate >= PROBE_S) {
      this.port.postMessage({ type: "probe", tone: toneLevel(pr.rec, PROBE_HZ, sampleRate), sent: PROBE_AMP });
      this.probe = null;
    }
    this.inPk = ip; this.outPk = op;
    this.n += inp.length;
    if (this.n >= sampleRate * 0.05) {
      // microfonia: entrada quase estourando com o efeito também no talo por mais de 1,5 s
      if (ip > 0.95 && op > 0.6 && !this.muted) { this.hot += this.n; if (this.hot > sampleRate * 1.5) { this.muted = true; this.port.postMessage({ type: "level", inPk: ip, outPk: op, runaway: true }); } }
      else if (!this.muted) this.hot = 0;
      this.port.postMessage({ type: "level", inPk: ip, outPk: op, semis: this.sh.semis, hz: this.sh.period ? sampleRate / this.sh.period : 0, muted: this.muted, lat: this.sh.latencyMs });
      this.inPk = this.outPk = 0; this.n = 0;
    }
    return true;
  }
}

registerProcessor("aurora-pitch", AuroraPitch);
