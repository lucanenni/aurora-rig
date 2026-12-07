// IR dos gabinetes: formato do setor, bloco ao vivo, WAV e reamostragem (sem arquivos externos).
import assert from "node:assert/strict";
import * as IR from "../web/ir.js";
import { decodeEnvelope } from "../web/protocol.js";

// endereços: gabinete 1 = 0x69000, gabinete 8 = 0x70000
assert.equal(IR.irAddress(1), 0x69000);
assert.equal(IR.irAddress(8), 0x70000);
assert.throws(() => IR.irAddress(0));
assert.throws(() => IR.irAddress(9));

// setor: 4 bytes de presença + float32 volume + 512 float32, resto em zero
const imp = new Float32Array(512).map((_, i) => Math.exp(-i / 40) * Math.cos(i / 3));
const rebuilt = IR.buildSector(imp, { presence: [1, 0, 0, 0], volume: 0.5 });
assert.equal(rebuilt.length, 4096);
const dv = new DataView(rebuilt.buffer);
assert.deepEqual(Array.from(rebuilt.subarray(0, 4)), [1, 0, 0, 0]);
assert.equal(dv.getFloat32(4, true), 0.5);
assert.equal(dv.getFloat32(8, true), Math.fround(imp[0]));
assert.equal(dv.getFloat32(8 + 511 * 4, true), Math.fround(imp[511]));
assert.ok(rebuilt.subarray(IR.IR_PAYLOAD).every((b) => b === 0), "resto do setor em zero (nunca 0xFF)");
const parsed = IR.parseSector(rebuilt);
assert.equal(parsed.volume, 0.5);
assert.deepEqual(parsed.presence, [1, 0, 0, 0]);
assert.equal(parsed.bad, 0);
assert.ok(IR.sameBytes(IR.buildSector(parsed.samples, parsed), rebuilt), "ler e remontar dá os mesmos bytes");

// RAM: o bloco ao vivo é o setor sem os 4 bytes de presença
assert.ok(IR.sameBytes(IR.livePayload(parsed.samples, parsed.volume), rebuilt.subarray(4, IR.IR_PAYLOAD)), "bloco ao vivo = volume + amostras");

// pedidos: erase e register no envelope certo
const er = decodeEnvelope(IR.eraseRequest(0, 0x70000));
assert.equal(er.type, 0x21); assert.deepEqual(Array.from(er.content), [0, 0x00, 0x00, 0x07, 0x00]); assert.ok(er.checksumValid);
const rg = decodeEnvelope(IR.registerRequest(4, 0x768, 2052));
assert.equal(rg.type, 0x24); assert.deepEqual(Array.from(rg.content), [4, 0x68, 0x07, 0, 0, 0x04, 0x08, 0, 0]);

// WAV → 512 amostras a 48 kHz com pico 1,0
const dec = IR.decodeWav(IR.encodeWav(imp));
assert.equal(dec.sampleRate, 48000);
const prep = IR.prepareIr(dec);
assert.equal(prep.samples.length, 512);
assert.ok(Math.abs(Math.max(...prep.samples.map(Math.abs)) - 1) < 1e-6);

// reamostragem: 1 s de 96 kHz estéreo vira 512 pontos, cortado com final suave
const n = 96000, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
const asc = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
asc(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); asc(8, "WAVE"); asc(12, "fmt "); v.setUint32(16, 16, true);
v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, 96000, true); v.setUint32(28, 96000 * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
asc(36, "data"); v.setUint32(40, n * 2 * 2, true);
for (let i = 0; i < n / 2; i++) { const s = Math.round(Math.exp(-i / 300) * 20000); v.setInt16(44 + i * 4, s, true); v.setInt16(46 + i * 4, s, true); }
const p2 = IR.prepareIr(IR.decodeWav(new Uint8Array(buf)));
assert.equal(p2.cut, true);
assert.equal(p2.channels, 2);
assert.ok(Math.abs(p2.samples[511]) < 1e-3, "final suave");
assert.ok(p2.keptPct > 80 && p2.keptPct <= 100);

// WAV de saída lê de volta igual
const back = IR.decodeWav(IR.encodeWav(parsed.samples));
assert.ok(back.samples.every((s, i) => s === parsed.samples[i]));

// base64 ida e volta
assert.ok(IR.sameBytes(IR.fromB64(IR.toB64(rebuilt)), rebuilt));

assert.throws(() => IR.decodeWav(new Uint8Array(60)), /WAV/);
console.log("ok — IR: setor, bloco ao vivo, WAV, reamostragem e corte conferidos");

// ---- revisão de 07/12: WAV com NaN/Inf, IR pouco maior que 512 e cabeçalho com lixo
{
  const IRm = await import("../web/ir.js");
  const s = new Float32Array(600); s[0] = 1; s[3] = NaN; s[5] = Infinity; s[519] = 0.5;
  const wav = IRm.encodeWav(s.subarray(0, 520));
  const dec = IRm.decodeWav(wav);
  if (!dec.samples.every(Number.isFinite)) throw new Error("NaN/Inf passaram pelo decodeWav");
  const prep = IRm.prepareIr(dec);
  if (!prep.samples.every(Number.isFinite)) throw new Error("prepareIr devolveu NaN");
  if (!prep.cut) throw new Error("IR de 520 amostras deveria ser marcada como cortada");
  if (Math.abs(prep.samples[511]) > 1e-6) throw new Error("corte sem suavização");
  let threw = false; try { IRm.buildSector(new Float32Array(512).fill(NaN)); } catch { threw = true; }
  if (!threw) throw new Error("buildSector aceitou NaN");
  const lixo = new Uint8Array(4096).fill(0x7f); lixo.set([9, 9, 9, 9], 0);
  const ps = IRm.parseSector(lixo);
  if (ps.volume !== 0.5 || ps.presence.join() !== "1,0,0,0") throw new Error("cabeçalho com lixo foi aceito");
  console.log("ok — IR: NaN/Inf, corte de IR pouco maior e cabeçalho com lixo");
}
