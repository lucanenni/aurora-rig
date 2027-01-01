// Pedaleira montada: pisar num pedal da tábua sem apagar o que o músico girou à mão (função pura, testada em tests/deck.test.mjs).
const SECTIONS = ["toneSection", "delaySection", "irSection"];

/**
 * Pisa no pedal `id`. Devolve os valores novos do preset (`params`) e a pedaleira nova (`deck`).
 * cur: preset como está; prev: pedaleira antes de pisar; calc: pedaleira → valores (deckParams); roles: DECK_ROLES da versão.
 *
 * O que foi girado à mão fica guardado junto de quem manda naquele valor: em prev[pedal].hand se é um valor do
 * pedal, ou em prev.hand se nenhum pedal ligado manda nele. Assim o ajuste sai com o pedal e volta com ele.
 */
export function stomp({ cur, prev, id, roles, calc }) {
  const on = prev[id]?.on === false, role = roles.find((r) => r.id === id);
  const deck = { ...prev, hand: { ...prev.hand } };
  for (const r of roles) if (deck[r.id]) deck[r.id] = { ...deck[r.id], hand: { ...deck[r.id].hand } };
  const before = calc(deck);
  // quem manda no valor: o pedal ligado dono dele; com o bloco do amp desligado, o pedal guarda os ajustes mesmo desligado
  const owner = (d, vals, n) => roles.find((r) => d[r.id] && r.own.includes(n)
    && (d[r.id].on !== false || (r.sec === "toneSection" && !vals.toneSection)));
  const store = (d, vals, n) => { const r = owner(d, vals, n); return r ? d[r.id].hand : d.hand; };
  const names = Object.keys(before).filter((n) => !SECTIONS.includes(n));
  for (const n of names) {
    const h = store(deck, before, n);
    if (cur[n] === (h[n] ?? before[n])) continue; // ninguém mexeu desde a última pisada
    if (cur[n] === before[n]) delete h[n]; else h[n] = cur[n];
  }
  deck[id].on = on;
  const after = calc(deck), params = { ...cur };
  for (const n of names) params[n] = store(deck, after, n)[n] ?? after[n];
  for (const n of SECTIONS) if (before[n] !== after[n]) params[n] = after[n];
  if (on) {
    params[role.sec] = 1; // o bloco podia estar desligado pela chave dele
    if (role.wet && !params.mix) params[role.wet] = 1; // pedal só de reverb: na Guitarra o REVERB toca por outro bloco
  }
  for (const x of [deck, ...roles.map((r) => deck[r.id])]) if (x && !Object.keys(x.hand).length) delete x.hand;
  return { params, deck };
}

/** A pedaleira sem os ajustes guardados (quando o preset é refeito a partir dela). */
export const withoutHand = (d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== "hand")
  .map(([k, x]) => { if (!x?.hand) return [k, x]; const { hand, ...rest } = x; return [k, rest]; }));

/** Ajustes guardados vindos de um arquivo: só nomes conhecidos com número. */
export function cleanHand(h, names) {
  const out = {};
  if (h && typeof h === "object") for (const n of names) if (Number.isFinite(h[n])) out[n] = h[n];
  return Object.keys(out).length ? { hand: out } : {};
}
