// Pisar na tábua: liga e desliga o pedal sem apagar os ajustes feitos à mão. Usa as funções e os pedais reais do app.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as P from "../web/protocol.js";
import { CLASSICS } from "../web/presets.js";
import { stomp, withoutHand, cleanHand } from "../web/deck.js";

const src = readFileSync(new URL("../web/app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ROLES = src.match(/const DECK_ROLES = \{[\s\S]*?\n\};/)[0], CALC = src.match(/function deckParams\(d\) \{[\s\S]*?\n\}/)[0];
function build(model) {
  P.useModel(model);
  const classicById = (id) => CLASSICS.find((c) => c.id === id && c.model === model);
  return new Function("P", "state", "DEFAULT", "classicById", `${ROLES}\n${CALC}\nreturn { roles: DECK_ROLES.${model}, calc: deckParams };`)(P, { model }, P.defaultsFor(model), classicById);
}
let seed = 7;
const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % 65536 % n;
const KNOBS = P.PARAMS.filter((n) => !/Section$/.test(n));

for (const model of ["guitar", "bass", "acoustic"]) {
  const { roles, calc } = build(model);
  const press = (s, id) => { const r = stomp({ cur: s.cur, prev: s.d, id, roles, calc }); return { cur: P.clampParams(r.params), d: r.deck }; };
  const board = () => {
    const d = {};
    for (const r of roles) if (rnd(5)) { const q = CLASSICS.filter((c) => c.model === model && r.kinds.includes(c.kind)); d[r.id] = { id: q[rnd(q.length)].id, on: true }; }
    if (!rnd(3)) d.cab = 1 + rnd(8);
    return d;
  };
  for (let t = 0; t < 4000; t++) {
    const d = board(), ids = roles.map((r) => r.id).filter((i) => d[i]);
    if (!ids.length) continue;
    let s = { cur: calc(d), d };
    // em sincronia: qualquer sequência dá exatamente o que a pedaleira daria, sem guardar nada
    for (let i = 0; i < 6; i++) { s = press(s, ids[rnd(ids.length)]); assert.deepEqual(s.cur, calc(s.d)); assert.deepEqual(s.d, withoutHand(s.d)); }
    // giros à mão, qualquer ordem de pisadas: com os pedais ligados de novo, tudo volta como estava
    const cur = { ...calc(d) };
    for (let i = 0; i < 3; i++) { const n = KNOBS[rnd(KNOBS.length)]; cur[n] = rnd(P.PARAM_MAX[n] + 1); }
    const log = []; s = { cur, d };
    for (let i = 0; i < 7; i++) { const id = ids[rnd(ids.length)]; log.push(id); s = press(s, id); assert.ok(Object.values(s.cur).every(Number.isFinite)); }
    for (const id of ids) if (s.d[id].on === false) { log.push(id); s = press(s, id); }
    assert.deepEqual(s.cur, cur, `${model} ${JSON.stringify(d)} ${log}`);
    // com tudo desligado, nada do que é do pedal continua soando
    for (const id of ids) s = press(s, id);
    const off = calc(s.d);
    assert.equal(s.cur.delaySection, off.delaySection); assert.equal(s.cur.toneSection, off.toneSection);
    if (d.space && model === "guitar") { assert.equal(s.cur.reverb, off.reverb); assert.equal(s.cur.mix, 0); }
  }
}
{ // casos que já falharam, na Guitarra
  const { roles, calc } = build("guitar"), go = (cur, prev, id) => stomp({ cur, prev, id, roles, calc });
  let d = { space: { id: "grail", on: true } }, r = go({ ...calc(d), reverb: 14 }, d, "space");
  assert.equal(r.params.reverb, calc(r.deck).reverb, "reverb girado à mão cala junto com o pedal");
  assert.equal(go(r.params, r.deck, "space").params.reverb, 14);
  d = { space: { id: "grail", on: false } };
  assert.equal(go({ ...calc(d), irSection: 0 }, d, "space").params.irSection, 1, "pedal de reverb liga o bloco do REVERB");
  d = { mod: { id: "ce2", on: false }, space: { id: "echo", on: true } };
  assert.equal(go({ ...calc(d), delaySection: 0 }, d, "mod").params.delaySection, 1, "ligar um pedal liga o bloco dele");
  // gabinete escolhido depois, com ajuste antigo guardado: vale o novo
  d = { drive: { id: "treble", on: true } }; r = go({ ...calc(d), cabinet: 1 }, d, "drive");
  const d2 = { ...r.deck, cab: 5 }; r = go({ ...r.params, cabinet: 5 }, d2, "drive"); assert.equal(r.params.cabinet, 5);
}
assert.deepEqual(cleanHand({ mix: 9, gain: "x", "<b>": 1, tone: NaN }, P.PARAMS), { hand: { mix: 9 } });
assert.deepEqual(cleanHand(null, P.PARAMS), {});
console.log("ok  pedaleira (pisar na tábua)");
