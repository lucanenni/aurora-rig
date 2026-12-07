// Afinador por autocorrelação (acha o período real; FFT erraria a oitava nas cordas graves).
const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const midiOf = (n) => { const m = n.match(/^([A-G]#?)(\d)$/); return NOTES.indexOf(m[1]) + (Number(m[2]) + 1) * 12; };
export const freqOf = (n, a4 = 440) => a4 * 2 ** ((midiOf(n) - 69) / 12);

export const TUNINGS = {
  guitar: {
    "Padrão (E A D G B E)": ["E2", "A2", "D3", "G3", "B3", "E4"],
    "Meio tom abaixo": ["D#2", "G#2", "C#3", "F#3", "A#3", "D#4"],
    "Drop D": ["D2", "A2", "D3", "G3", "B3", "E4"],
    "Um tom abaixo (D)": ["D2", "G2", "C3", "F3", "A3", "D4"],
    "Drop C": ["C2", "G2", "C3", "F3", "A3", "D4"],
    "Open G": ["D2", "G2", "D3", "G3", "B3", "D4"],
    "DADGAD": ["D2", "A2", "D3", "G3", "A3", "D4"],
  },
  bass: {
    "Padrão 4 cordas (E A D G)": ["E1", "A1", "D2", "G2"],
    "5 cordas (B E A D G)": ["B0", "E1", "A1", "D2", "G2"],
    "6 cordas (B E A D G C)": ["B0", "E1", "A1", "D2", "G2", "C3"],
    "Meio tom abaixo": ["D#1", "G#1", "C#2", "F#2"],
    "Drop D": ["D1", "A1", "D2", "G2"],
    "Drop C": ["C1", "G1", "C2", "F2"],
  },
};
// Violão: as mesmas afinações da guitarra, mais DADGAD.
TUNINGS.acoustic = {
  ...TUNINGS.guitar,
  "DADGAD": ["D2", "A2", "D3", "G3", "A3", "D4"],
};

export function noteFromFreq(f, a4 = 440) {
  const m = 69 + 12 * Math.log2(f / a4);
  const r = Math.round(m);
  return { name: NOTES[((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1), cents: Math.round((m - r) * 100) };
}

function detect(buf, rate, [minHz, maxHz]) {
  let rms = 0;
  for (const v of buf) rms += v * v;
  rms = Math.sqrt(rms / buf.length);
  if (rms < 0.01) return null;
  const minLag = Math.floor(rate / maxHz), maxLag = Math.min(Math.floor(rate / minHz), buf.length >> 1);
  const n = buf.length - maxLag;
  const corr = new Float32Array(maxLag + 2);
  let best = -1, bestLag = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0, e1 = 0, e2 = 0;
    for (let i = 0; i < n; i++) { s += buf[i] * buf[i + lag]; e1 += buf[i] * buf[i]; e2 += buf[i + lag] * buf[i + lag]; }
    corr[lag] = s / Math.sqrt(e1 * e2 || 1);
  }
  // primeiro pico forte (evita escolher múltiplos do período)
  let peak = 0;
  for (let lag = minLag; lag <= maxLag; lag++) peak = Math.max(peak, corr[lag]);
  if (peak < 0.6) return null;
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (corr[lag] >= 0.9 * peak && corr[lag] >= corr[lag - 1] && corr[lag] >= corr[lag + 1]) { bestLag = lag; best = corr[lag]; break; }
  }
  if (bestLag < 0) return null;
  const a = corr[bestLag - 1], b = corr[bestLag], c = corr[bestLag + 1];
  const shift = (a - c) / (2 * (a - 2 * b + c) || 1);
  return { hz: rate / (bestLag + shift), clarity: best };
}

export class Tuner {
  constructor(onPitch) { this.onPitch = onPitch; this.range = [60, 1000]; this.gen = 0; }

  async devices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === "audioinput");
  }

  get running() { return !!this.stream || this.starting; }

  async start(deviceId) {
    this.stop();
    const gen = this.gen; // stop() troca a geração: um start antigo que termina depois desiste sozinho
    this.starting = true;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } finally { if (gen === this.gen) this.starting = false; }
    if (gen !== this.gen) { stream.getTracks().forEach((t) => t.stop()); return; }
    this.stream = stream;
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.an = this.ctx.createAnalyser();
    this.an.fftSize = 4096;
    src.connect(this.an);
    const buf = new Float32Array(this.an.fftSize);
    const dec = new Float32Array(this.an.fftSize / 4);
    let smooth = null;
    const tick = () => {
      this.an.getFloatTimeDomainData(buf);
      // decima por 4 (média = passa-baixa): ~12 kHz basta para 28–1000 Hz e corta o custo por 16
      for (let i = 0; i < dec.length; i++) dec[i] = (buf[4 * i] + buf[4 * i + 1] + buf[4 * i + 2] + buf[4 * i + 3]) / 4;
      const r = detect(dec, this.ctx.sampleRate / 4, this.range);
      if (r) smooth = smooth && Math.abs(smooth - r.hz) / r.hz < 0.03 ? smooth * 0.7 + r.hz * 0.3 : r.hz;
      else smooth = null;
      this.onPitch(smooth);
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  stop() {
    this.gen = (this.gen || 0) + 1;
    this.starting = false;
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close();
    this.stream = this.ctx = null;
  }
}
