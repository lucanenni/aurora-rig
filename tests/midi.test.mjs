// Cliente MIDI contra um pedal de mentira (flash com apagar/gravar/ler), sem Web MIDI.
import * as P from "../web/protocol.js";
import * as IR from "../web/ir.js";
import { CubeClient } from "../web/midi.js";

const w24 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff];
function fakePedal(opts = {}) {
  const flash = new Map(); // endereço → byte (ausente = 0x00, como gabinete de fábrica)
  const c = new CubeClient();
  c.output = {
    send(bytes) {
      const m = P.decodeMessage(bytes);
      const reply = (type, content) => setTimeout(() => c.onMessage(P.encodeEnvelope(type, content)), 2);
      if (m.kind === "identity-request") return reply(P.MSG.IDENTITY, [..."SINCO-CubeBaby"].map((x) => x.charCodeAt(0)));
      if (m.env.type === P.MSG.ERASE) {
        const a = m.env.content[1] | (m.env.content[2] << 8) | (m.env.content[3] << 16) | (m.env.content[4] << 24);
        if (!opts.refuseErase) for (let i = 0; i < 4096; i++) flash.set((a >>> 0) + i, 0xff);
        return reply(P.MSG.ACK, [opts.refuseErase ? 1 : 0]);
      }
      if (m.kind === "write-request") {
        m.data.forEach((b, i) => flash.set(m.address + i, (flash.get(m.address + i) ?? 0) & b)); // NOR: só limpa bits
        return reply(P.MSG.ACK, [0]);
      }
      if (m.kind === "read-request") {
        const data = Array.from({ length: m.length }, (_, i) => flash.get(m.address + i) ?? 0);
        const env = P.encodeEnvelope(P.MSG.MEM_READ, [m.memory, ...P.w32(m.address), ...w24(m.length), ...data]);
        if (opts.corruptRead) { opts.corruptRead = false; env[env.length - 3] ^= 0x01; } // estraga um byte
        return setTimeout(() => c.onMessage(env), 2);
      }
    },
  };
  return { c, flash };
}

// 1. leitura com checksum errado é recusada (não vira backup)
{
  const { c } = fakePedal({ corruptRead: true });
  let err; try { await c.readMemory(0, 0x69000, 64); } catch (e) { err = e; }
  if (!err || !/corrompida/.test(err.message)) throw new Error("leitura corrompida foi aceita: " + err?.message);
}
// 2. gravação completa confere byte a byte
{
  const { c } = fakePedal();
  const s = new Float32Array(512); s[0] = 1; s[1] = -0.5;
  const sector = IR.buildSector(s, { presence: [1, 0, 0, 0] });
  if (!(await c.writeIrSector(3, sector))) throw new Error("gravação no pedal de mentira não conferiu");
}
// 3. apagamento recusado: nada é gravado e o gabinete antigo continua lá
{
  const { c, flash } = fakePedal({ refuseErase: true });
  const base = IR.irAddress(2);
  for (let i = 0; i < 4096; i++) flash.set(base + i, 0x5a);
  let err; try { await c.writeIrSector(2, IR.buildSector(new Float32Array(512).fill(0.1))); } catch (e) { err = e; }
  if (!err || !/não apagou/.test(err.message)) throw new Error("apagamento recusado não parou a gravação");
  for (let i = 0; i < 4096; i++) if (flash.get(base + i) !== 0x5a) throw new Error("gabinete antigo foi alterado");
}
// 4. endereço ao vivo inválido não vira escrita silenciosa
{
  let threw = false; try { P.liveAddress("D", "gain"); } catch { threw = true; }
  if (!threw) throw new Error("liveAddress aceitou preset inválido");
}
console.log("ok — MIDI: leitura corrompida recusada, gravação conferida, apagamento recusado não grava");
