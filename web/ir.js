// IR dos gabinetes (IR CAB 1–8) da CUBE Baby: formato da memória e conversão de WAV.
// Mapa conferido no tráfego do programa oficial (CubeSuite):
// - Flash: memória 0, setor de 4096 bytes por gabinete em 0x69000 + (gabinete-1)×0x1000.
//   Setor = 4 bytes de "presença" + float32 volume + 512 amostras float32 (48 kHz) + zeros.
//   O CubeSuite grava 2056 bytes (cabeçalho + 512 amostras); o resto do setor fica em zero.
// - RAM do IR ativo: memória 4, flag em 0x764, dados em 0x768 (float32 volume + 512 amostras).
//   Escrever aqui muda o som na hora, sem gravar: some ao trocar de gabinete ou desligar.
// - Trocar o knob IR CAB recarrega da flash o setor do gabinete escolhido.
import { encodeEnvelope, w32 } from "./protocol.js";

export const IR_SR = 48000;
export const IR_SAMPLES = 512;               // ~10,7 ms a 48 kHz
export const IR_SECTOR = 4096;
export const IR_HEADER = 8;
export const IR_PAYLOAD = IR_HEADER + IR_SAMPLES * 4; // 2056, o mesmo do CubeSuite
export const IR_ROM_MEMORY = 0;
export const IR_ROM_BASE = 0x69000;
export const IR_ROM_STRIDE = 0x1000;
export const IR_WRITE_CHUNK = 128;
export const IR_LIVE_MEMORY = 4;
export const IR_LIVE_FLAG = 0x764;
export const IR_LIVE_DATA = 0x768;
export const IR_LIVE_PAYLOAD = 4 + IR_SAMPLES * 4; // 2052

/** Endereço do setor do gabinete 1..8 (o knob IR CAB). */
export function irAddress(cab) {
  if (!Number.isInteger(cab) || cab < 1 || cab > 8) throw new Error("gabinete precisa ser de 1 a 8");
  return IR_ROM_BASE + (cab - 1) * IR_ROM_STRIDE;
}

export const eraseRequest = (mem, addr) => encodeEnvelope(0x21, [mem, ...w32(addr)]);
export const registerRequest = (mem, addr, value) => encodeEnvelope(0x24, [mem, ...w32(addr), ...w32(value)]);

/** Lê o setor: cabeçalho, volume e as 512 amostras (NaN/Inf viram 0). */
export function parseSector(sector) {
  if (sector.length !== IR_SECTOR) throw new Error(`setor precisa ter ${IR_SECTOR} bytes`);
  const v = new DataView(sector.buffer, sector.byteOffset, sector.byteLength);
  const vol = v.getFloat32(4, true);
  const samples = new Float32Array(IR_SAMPLES);
  let bad = 0;
  for (let i = 0; i < IR_SAMPLES; i++) {
    const s = v.getFloat32(IR_HEADER + i * 4, true);
    if (Number.isFinite(s)) samples[i] = s; else bad++;
  }
  const blank = sector.every((b) => b === 0xff) || sector.every((b) => b === 0);
  // cabeçalho de um setor meio gravado pode vir com lixo: só aceita valores plausíveis
  const pres = Array.from(sector.subarray(0, 4));
  const presence = pres.every((b, i) => b === [1, 0, 0, 0][i]) || pres.every((b) => b === 0) ? pres : [1, 0, 0, 0];
  const volume = Number.isFinite(vol) && vol > 0 && vol <= 1 ? vol : 0.5;
  return { presence, volume, samples, bad, blank };
}

/**
 * Monta o setor de 4096 bytes. `presence` vem do setor que estava lá (mantém o que o pedal espera:
 * 01 00 00 00 nos de fábrica); `volume` também (0,5 é o que o CubeSuite usa).
 */
export function buildSector(samples, { presence = [0, 0, 0, 0], volume = 0.5 } = {}) {
  const sector = new Uint8Array(IR_SECTOR); // resto em zero: setor apagado fica 0xFF, que é ruído/silêncio
  if (!(volume > 0 && volume <= 1)) throw new Error("volume da IR fora da faixa");
  sector.set(presence.slice(0, 4), 0);
  const v = new DataView(sector.buffer);
  v.setFloat32(4, volume, true);
  for (let i = 0; i < IR_SAMPLES; i++) {
    const s = samples[i] ?? 0;
    if (!Number.isFinite(s) || Math.abs(s) > 4) throw new Error("a IR tem amostras inválidas");
    v.setFloat32(IR_HEADER + i * 4, s, true);
  }
  return sector;
}

/** Bloco da RAM do IR ativo (volume + 512 amostras). */
export function livePayload(samples, volume = 0.5) {
  const out = new Uint8Array(IR_LIVE_PAYLOAD);
  const v = new DataView(out.buffer);
  v.setFloat32(0, volume, true);
  for (let i = 0; i < IR_SAMPLES; i++) v.setFloat32(4 + i * 4, samples[i] ?? 0, true);
  return out;
}

// ---------------------------------------------------------------- WAV
const tag = (v, o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

/** WAV PCM 16/24/32 ou float 32, qualquer taxa, mono ou estéreo (vira mono pela média). */
export function decodeWav(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length < 44 || tag(v, 0) !== "RIFF" || tag(v, 8) !== "WAVE") throw new Error("não é um arquivo WAV");
  let fmt, data, o = 12;
  while (o + 8 <= v.byteLength) {
    const id = tag(v, o), size = v.getUint32(o + 4, true);
    if (id === "fmt ") fmt = { o: o + 8, size };
    if (id === "data") { data = { o: o + 8, size: Math.min(size, v.byteLength - o - 8) }; if (fmt) break; }
    o += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error("WAV sem os blocos fmt/data");
  let format = v.getUint16(fmt.o, true);
  const channels = v.getUint16(fmt.o + 2, true);
  const sampleRate = v.getUint32(fmt.o + 4, true);
  const bits = v.getUint16(fmt.o + 14, true);
  if (format === 0xfffe && fmt.size >= 26) format = v.getUint16(fmt.o + 24, true); // WAVE_FORMAT_EXTENSIBLE
  if (fmt.size < 16) throw new Error("WAV com bloco fmt incompleto");
  if (!channels || !sampleRate) throw new Error("WAV sem canais ou taxa de amostragem");
  const blockAlign = v.getUint16(fmt.o + 12, true);
  const bps = bits / 8, frame = blockAlign >= bps * channels ? blockAlign : bps * channels;
  const stride = frame / channels; // alguns programas guardam 24 bits em caixas de 4 bytes
  const frames = Math.floor(data.size / frame);
  const read = format === 3 && bits === 32 ? (p) => v.getFloat32(p, true)
    : format === 3 && bits === 64 ? (p) => v.getFloat64(p, true)
    : format === 1 && bits === 16 ? (p) => v.getInt16(p, true) / 32768
    : format === 1 && bits === 24 ? (p) => { let s = v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getUint8(p + 2) << 16); if (s & 0x800000) s |= ~0xffffff; return s / 8388608; }
    : format === 1 && bits === 32 ? (p) => v.getInt32(p, true) / 2147483648
    : format === 1 && bits === 8 ? (p) => (v.getUint8(p) - 128) / 128
    : null;
  if (!read) throw new Error(`formato de WAV não suportado (${bits} bits, tipo ${format})`);
  const mono = new Float32Array(frames);
  for (let i = 0, p = data.o; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++, p += stride) sum += read(p);
    mono[i] = Number.isFinite(sum) ? sum / channels : 0; // NaN/Inf de exportação quebrada viram silêncio
  }
  return { sampleRate, channels, bits, samples: mono };
}

/** WAV mono float 32 (para baixar a IR de um gabinete). */
export function encodeWav(samples, sampleRate = IR_SR) {
  const buf = new ArrayBuffer(44 + samples.length * 4);
  const v = new DataView(buf);
  const ascii = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  ascii(0, "RIFF"); v.setUint32(4, 36 + samples.length * 4, true); ascii(8, "WAVE");
  ascii(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 3, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 32, true);
  ascii(36, "data"); v.setUint32(40, samples.length * 4, true);
  samples.forEach((s, i) => v.setFloat32(44 + i * 4, s, true));
  return new Uint8Array(buf);
}

/**
 * WAV → 512 amostras a 48 kHz prontas para o pedal:
 * reamostra (interpolação linear, com filtro simples ao reduzir a taxa), corta em 512,
 * suaviza o fim (sem "clique" no corte) e normaliza o pico em 1,0 como o CubeSuite faz.
 */
export function prepareIr(decoded, { normalize = true } = {}) {
  let x = decoded.samples;
  if (!x.length) throw new Error("o WAV não tem áudio");
  const ratio = decoded.sampleRate / IR_SR;
  if (ratio > 1) { // reduzir a taxa: média móvel antes, para não dobrar agudos (aliasing)
    const k = Math.max(1, Math.round(ratio));
    const y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) {
      let s = 0, n = 0;
      for (let j = i - (k >> 1); j <= i + ((k - 1) >> 1); j++) if (j >= 0 && j < x.length) { s += x[j]; n++; }
      y[i] = s / n;
    }
    x = y;
  }
  const outLen = Math.min(IR_SAMPLES, Math.max(1, Math.round(x.length / ratio)));
  const out = new Float32Array(IR_SAMPLES);
  for (let i = 0; i < outLen; i++) {
    const src = i * ratio, i0 = Math.floor(src), f = src - i0;
    const a = x[Math.min(i0, x.length - 1)], b = x[Math.min(i0 + 1, x.length - 1)];
    out[i] = a + (b - a) * f;
  }
  const lengthMs = (decoded.samples.length / decoded.sampleRate) * 1000;
  const cut = Math.round(x.length / ratio) > IR_SAMPLES;
  // energia que ficou de fora do corte (para avisar quando a IR é longa demais)
  let eAll = 0, eKept = 0;
  const keptSrc = Math.min(x.length, Math.round(IR_SAMPLES * ratio));
  for (let i = 0; i < x.length; i++) { eAll += x[i] * x[i]; if (i < keptSrc) eKept += x[i] * x[i]; }
  if (cut) { // meia janela de Hann nos últimos 64 pontos
    const F = 64;
    for (let i = 0; i < F; i++) out[IR_SAMPLES - F + i] *= 0.5 * (1 + Math.cos((Math.PI * (i + 1)) / F));
  }
  let peak = 0;
  for (const s of out) peak = Math.max(peak, Math.abs(s));
  if (!(peak >= 1e-6)) throw new Error("a IR está em silêncio nos primeiros 10 ms");
  if (normalize) for (let i = 0; i < out.length; i++) out[i] /= peak;
  return { samples: out, lengthMs, cut, keptPct: eAll ? Math.round((eKept / eAll) * 100) : 100, sampleRate: decoded.sampleRate, channels: decoded.channels };
}

/** Resposta em frequência (dB) em pontos log de 60 Hz a 16 kHz, para desenhar a curva do gabinete. */
export function response(samples, points = 64, sr = IR_SR) {
  const out = [];
  for (let k = 0; k < points; k++) {
    const f = 60 * Math.pow(16000 / 60, k / (points - 1));
    const w = (2 * Math.PI * f) / sr;
    let re = 0, im = 0;
    for (let n = 0; n < samples.length; n++) { re += samples[n] * Math.cos(w * n); im -= samples[n] * Math.sin(w * n); }
    out.push({ f, db: 10 * Math.log10(re * re + im * im + 1e-12) });
  }
  return out;
}

/** Igualdade byte a byte (setor gravado × lido). */
export const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** base64 ⇄ bytes, para guardar os backups no navegador. */
export const toB64 = (u8) => btoa(String.fromCharCode(...u8));
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
