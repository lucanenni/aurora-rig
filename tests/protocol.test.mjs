// node tests/protocol.test.mjs — envelope SysEx, 7 bits e banco, conferidos com o banco lido do pedal em 07/12/2026
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as P from "../web/protocol.js";
const h = (b) => P.toHex(b).replace(/ /g, "");

// pedidos que o pedal aceitou no teste real
assert.equal(h(P.identityRequest()), "f0003245000000407ff7");
assert.equal(h(P.readRequest(5, 0, 48)), "f000320d410000400200000000000600004a01f7");

// 7 bits: ida e volta com todos os valores de byte
const all = Uint8Array.from({ length: 256 }, (_, i) => i);
assert.deepEqual(P.decodeSevenBit(P.encodeSevenBit(all)).subarray(0, 256), all);

// escrita ao vivo (Preset A, TYPE = 5)
const w = P.decodeMessage(P.writeRequest(5, P.liveAddress("A", "type"), [5]));
assert.equal(w.kind, "write-request");
assert.equal(w.address, 0x80000000);
assert.deepEqual(Array.from(w.data), [5]);
assert.equal(P.liveAddress("C", "mix"), 0x80000027);

// ack e identidade
const ack = P.decodeMessage(P.encodeEnvelope(P.MSG.ACK, [0]));
assert.equal(ack.kind, "ack"); assert.ok(ack.accepted);
const id = P.decodeMessage(P.encodeEnvelope(P.MSG.IDENTITY, [..."SINCO-CubeBaby"].map((c) => c.charCodeAt(0))));
assert.equal(id.kind, "identity-response"); assert.equal(id.name, "SINCO-CubeBaby");

// banco: os 48 bytes lidos do pedal real (tests/fixtures), como resposta de leitura
const raw = Uint8Array.from(JSON.parse(readFileSync(new URL("./fixtures/banco-pedal.json", import.meta.url))).hex.split(" ").map((x) => parseInt(x, 16)));
const resp = P.decodeMessage(P.encodeEnvelope(P.MSG.MEM_READ, [5, 0, 0, 0, 0, 48, 0, 0, ...raw]));
assert.equal(resp.kind, "read-response");
const bank = P.decodeBank(resp.data);
assert.deepEqual(bank.A, { type: 7, gain: 7, tone: 9, reverb: 5, feedback: 52, volume: 65, time: 20, mix: 30, modulation: 7, cabinet: 4, irSection: 1, delaySection: 1, toneSection: 1 });
assert.equal(bank.C.cabinet, 2);
assert.deepEqual(P.encodeBank(bank, bank.raw), bank.raw);
// faixas por versão: um timbre do Violão não é cortado com a Guitarra escolhida no topo
P.useModel("guitar");
const ac = { type: 66, gain: 62, tone: 66, reverb: 40, feedback: 0, volume: 92, time: 2, mix: 8, modulation: 3, cabinet: 1, irSection: 1, delaySection: 1, toneSection: 1 };
assert.deepEqual(P.clampParams(ac, "acoustic"), ac);
assert.equal(P.clampParams(ac).tone, 15); // sem versão: faixa da escolhida (Guitarra)
assert.equal(P.clampParams({ ...ac, mix: 99 }, "acoustic").mix, 31);
assert.equal(P.PARAM_MAX.tone, 15); // não mexe na versão escolhida
const acBank = P.decodeBank(P.encodeBank({ A: ac, B: ac, C: ac }, null, "acoustic"));
assert.deepEqual(acBank.B, ac); // banco do Violão montado com a Guitarra no topo
assert.equal(P.decodeBank(P.encodeBank({ A: ac, B: ac, C: ac })).A.tone, 15);

console.log("ok — protocolo: envelope, 7 bits, escrita ao vivo e banco do pedal | A:", JSON.stringify(bank.A));
