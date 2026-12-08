import * as P from "./protocol.js";
import { CubeClient, SimClient } from "./midi.js";
import { Tuner, TUNINGS, noteFromFreq, freqOf } from "./tuner.js";
import { STARTER, CLASSICS } from "./presets.js";
import * as IR from "./ir.js";
import { CABS, makeIr, cabSvg } from "./cablib.js";
import { t, tr, lang, setLang, LANGS, locale, translateStatic } from "./i18n.js";

translateStatic(); // antes de qualquer render: guarda o texto original (pt) da página

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem("cc." + k)) ?? d; } catch { return d; } },
  set: (k, v) => {
    try { localStorage.setItem("cc." + k, JSON.stringify(v)); }
    catch { if (!store.warned) { store.warned = true; toast(t("Sem espaço para guardar no app. Exporte a biblioteca e apague backups antigos."), true); } }
  },
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const pct = (v, max) => `${Math.round((v / max) * 100)}%`;

// ------------------------------------------------------------------ estado
const state = {
  model: P.MODELS[store.get("model", "guitar")] ? store.get("model", "guitar") : "guitar",
  slot: "A",
  client: null,
  bank: null, // último banco lido do pedal
  edit: null, // cópia de trabalho {A,B,C}
};
// Valores padrão (o "Reset") dependem da versão do pedal.
P.useModel(state.model);
let DEFAULT = P.defaultsFor(state.model);
const defaultBank = () => {
  const d = P.defaultsFor(state.model);
  return { A: { ...d }, B: { ...d, type: 3, gain: 4 }, C: { ...d, type: 6, gain: 6 } };
};
state.edit = store.get("edit", null) || defaultBank();
P.SLOTS.forEach((sl) => (state.edit[sl] = P.clampParams(state.edit[sl]))); // dentro da faixa da versão escolhida

// ------------------------------------------------------------------ toast / diálogo
// toast(msg, { kind: "ok" | "err" | "info", action: { label, run } })
// Erro fica mais tempo (dá para ler e agir); com "Desfazer" também. Sempre pode ser fechado.
let toastTimer;
function toast(msg, opts = {}) {
  if (opts === true) opts = { kind: "err" };
  const { kind = "info", action } = opts;
  const t = $("#toast");
  $(".msg", t).textContent = msg;
  t.classList.toggle("err", kind === "err");
  t.setAttribute("role", kind === "err" ? "alert" : "status"); // erro é anunciado na hora pelo leitor de tela
  t.setAttribute("aria-live", kind === "err" ? "assertive" : "polite");
  t.classList.toggle("ok", kind === "ok");
  const act = $("#toastAct");
  act.hidden = !action;
  act.textContent = action?.label ?? "";
  act.onclick = action ? () => { hideToast(); action.run(); } : null;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, kind === "err" ? 9000 : action ? 7000 : 3500);
}
const hideToast = () => $("#toast").classList.remove("show");
$("#toastX").addEventListener("click", hideToast);
$("#toast").addEventListener("pointerenter", () => clearTimeout(toastTimer));
$("#toast").addEventListener("pointerleave", () => (toastTimer = setTimeout(hideToast, 2500)));

// Diálogo com animação de saída mais curta que a de entrada.
// buttons: [{ value, label, primary }] — o padrão é Cancelar + Confirmar.
let askSeq = 0;
function ask(title, html, okText = t("Confirmar"), buttons) {
  const d = $("#dlg");
  const seq = ++askSeq;
  $("#dlgTitle").textContent = title;
  $("#dlgBody").innerHTML = html;
  const list = buttons || [{ value: "cancel", label: t("Cancelar") }, { value: "ok", label: okText, primary: true }];
  $("menu", d).innerHTML = list.map((b) => `<button value="${b.value}" class="btn${b.primary ? " primary" : ""}">${esc(b.label)}</button>`).join("");
  d.returnValue = "";
  d.classList.remove("closing");
  d.showModal();
  ($("input:checked", d) || $("input", d) || $("menu .primary", d))?.focus();
  return new Promise((resolve) => {
    const finish = (value) => {
      d.classList.add("closing");
      // só fecha se nenhum outro diálogo foi aberto nesse meio-tempo
      setTimeout(() => { if (seq === askSeq) { d.close(value); d.classList.remove("closing"); } }, 130);
      resolve(buttons ? value : value === "ok" ? d : null);
    };
    $("form", d).onsubmit = (e) => { e.preventDefault(); finish(e.submitter?.value || "ok"); };
    d.oncancel = (e) => { e.preventDefault(); finish("cancel"); };
    // Enter num campo confirma (sem isto o navegador usaria o primeiro botão, que é Cancelar)
    d.onkeydown = (e) => {
      if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
      const pri = $("menu .primary", d);
      if (pri) { e.preventDefault(); pri.click(); }
    };
  });
}

// Uma operação com o pedal por vez (salvar, ler, ouvir ou gravar IR): o MIDI é uma fila só.
let opRunning = 0;
const pedalBusy = () => opRunning > 0 || !$("#irBusy").hidden;
async function pedalOp(fn) {
  if (pedalBusy()) { toast(t("Espere a operação com o pedal terminar.")); return; }
  opRunning++;
  refreshButtons();
  try { return await fn(); } finally { opRunning--; refreshButtons(); }
}

// Estado "carregando" no próprio botão (Doherty): bloqueia clique duplo e mostra progresso.
async function busy(btn, fn) {
  btn.setAttribute("aria-busy", "true");
  btn.disabled = true;
  try { return await fn(); } finally { btn.removeAttribute("aria-busy"); btn.disabled = false; refreshButtons(); }
}

// ------------------------------------------------------------------ conexão
// Status no topo: estado em texto + cor + ícone (nunca só cor), com o nome do pedal e da porta.
let connPort = "", connMode = "", connBusy = "";
function setConn(mode, port = "") {
  if (mode === "on") connPort = port;
  connMode = mode;
  connBusy = mode === "busy" ? port : "";
  const M = P.MODELS[state.model];
  const sim = mode === "on" && state.client instanceof SimClient;
  const st = sim ? "sim" : mode || "off";
  const [title, sub] = {
    off: [t("Pedal desconectado"), t("Ligue no USB e clique em Conectar")],
    busy: port ? [t(port), t("não desligue o cabo USB")] : [t("Conectando…"), t("procurando o pedal na porta MIDI")],
    on: [t("{name} conectado", { name: M.name }), connPort || "USB-MIDI"],
    sim: [t("Modo simulação"), t("sem pedal: nada é enviado")],
  }[st];
  $("#status").dataset.state = st;
  $("#dot").className = "dot " + mode;
  $("#ledLink").className = "led " + mode;
  $("#connText").textContent = title;
  $("#connSub").textContent = sub;
  refreshButtons();
  if (!$("#tab-cabs").hidden) renderCabsTab();
}
// Um só lugar decide o estado dos botões. "Salvar" só se destaca quando há o que salvar (Von Restorff).
function refreshButtons() {
  const on = !!state.client?.connected;
  const lock = pedalBusy();
  const connect = $("#btnConnect");
  if (connect.getAttribute("aria-busy") !== "true") connect.disabled = lock;
  $("#btnSim").hidden = on; // conectado (pedal ou simulação): "Desconectar" é a saída
  if ($("#btnSim").getAttribute("aria-busy") !== "true") $("#btnSim").disabled = lock;
  if (connect.getAttribute("aria-busy") !== "true") connect.textContent = on ? t("Desconectar") : t("Conectar");
  connect.classList.toggle("primary", !on);
  $("#offline").hidden = on;
  const dirty = isDirty();
  for (const [sel, need] of [["#btnRead", on && !lock], ["#btnSave", on && !lock], ["#btnRevert", dirty]]) {
    const b = $(sel);
    if (b.getAttribute("aria-busy") === "true") continue;
    b.disabled = !need; // o motivo aparece no aviso "Pedal desconectado" logo abaixo
  }
  $("#btnSave").classList.toggle("primary", on && dirty);
  const save2 = $("#btnSave2");
  if (save2.getAttribute("aria-busy") !== "true") save2.disabled = !on || lock;
  save2.classList.toggle("primary", on && dirty);
}

// Indicador de envio ao vivo: o músico precisa saber que o pedal recebeu (Doherty).
const ICON_SYNC = {
  sending: `<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="20 18"><animateTransform attributeName="transform" type="rotate" from="0 8 8" to="360 8 8" dur=".8s" repeatCount="indefinite"/></circle></svg>`,
  ok: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  error: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v6M8 12.5v.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
};
let syncTimer;
function setSync(s) {
  const el = $("#sync");
  clearTimeout(syncTimer);
  el.dataset.state = s;
  el.innerHTML = s ? `${ICON_SYNC[s]}<span>${t({ sending: "enviando…", ok: "no pedal", error: "sem resposta" }[s])}</span>` : "";
  if (s === "ok") syncTimer = setTimeout(() => setSync(""), 1500);
}

function attach(client) {
  client.addEventListener("log", (e) => addLog(e.detail));
  client.addEventListener("ports", fillPorts);
  client.addEventListener("disconnected", (e) => { setConn(""); setSync(""); if (e.detail) toast(t("Pedal desconectado ({why}). Suas edições continuam no app.", { why: tr(e.detail) }), { kind: "err", action: { label: t("Reconectar"), run: () => connect() } }); });
}

function connect(sim = false) {
  if (state.client?.connected) { state.client.disconnect(); setConn(""); setSync(""); return; }
  return busy(sim ? $("#btnSim") : $("#btnConnect"), () => doConnect(sim));
}
async function doConnect(sim) {
  try {
    setConn("busy");
    state.client = sim ? new SimClient() : new CubeClient();
    attach(state.client);
    const ports = await state.client.init();
    fillPorts();
    const inId = $("#portIn").value || state.client.guess(ports.inputs);
    const outId = $("#portOut").value || state.client.guess(ports.outputs);
    if (!sim && (!inId || !outId)) throw new Error(t("Nenhuma porta MIDI encontrada. Ligue o pedal no USB."));
    const name = await state.client.connect(inId, outId);
    setConn("on", name);
    await readFromPedal(true);
  } catch (e) {
    state.client?.disconnect?.();
    setConn("");
    const hint = /not.?allowed|permission|denied/i.test(e.message) ? " " + t("Permita o acesso a dispositivos MIDI no navegador.") : "";
    toast(t("Não conectou: {err}.", { err: tr(e.message) }) + hint + " " + t("Feche o CubeSuite e outros programas MIDI."), true);
  }
}

function fillPorts() {
  if (!state.client?.access) return;
  const { inputs, outputs } = state.client.ports();
  const fill = (sel, list) => {
    const cur = sel.value || state.client.guess(list);
    sel.innerHTML = list.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
    if (cur) sel.value = cur;
  };
  fill($("#portIn"), inputs);
  fill($("#portOut"), outputs);
}

async function readFromPedal(isConnect = false) {
  try {
    setConn("busy", "Lendo o pedal…"); // traduzido em setConn
    const bank = await state.client.readBank();
    if (isConnect && !(state.client instanceof SimClient)) addBackup(bank.raw, "ao conectar");
    // Versão errada escolhida no topo: bytes acima da faixa desta versão (ex.: Baixo com "Guitarra").
    const fora = P.SLOTS.some((s) => P.PARAMS.some((n) => bank[s][n] > P.PARAM_MAX[n]));
    if (fora) toast(t("Os valores lidos não cabem na {name}. Confira a versão escolhida no topo antes de salvar.", { name: P.MODELS[state.model].name }), true);
    // Prevenção de erro: edições ainda não salvas no pedal não somem sem perguntar.
    const local = state.edit;
    const differs = P.SLOTS.filter((s) => P.PARAMS.some((n) => local[s][n] !== bank[s][n]));
    state.bank = bank;
    if (isConnect && store.get("offlineEdits", false) && differs.length) {
      const choice = await ask(t("Qual versão usar?"),
        `<p>${differs.length > 1 ? t("Os presets <b>{list}</b> no app estão diferentes dos que estão no pedal (edições que ainda não foram salvas nele).", { list: differs.join(", ") }) : t("O preset <b>{list}</b> no app está diferente do que está no pedal (edições que ainda não foram salvas nele).", { list: differs[0] })}</p>`,
        null, [{ value: "pedal", label: t("Usar os do pedal") }, { value: "app", label: t("Mandar os do app"), primary: true }]);
      if (choice !== "app" && choice !== "pedal") { // Esc ou fechar: não perde nada e não envia nada
        renderAll();
        toast(t("Os timbres do app foram mantidos e nada foi enviado. Use “Ler do pedal” ou “Salvar no pedal” quando quiser."));
        return;
      }
      if (choice === "pedal") {
        const antes = JSON.parse(JSON.stringify(local));
        state.edit = Object.fromEntries(P.SLOTS.map((s) => [s, { ...bank[s] }]));
        persistEdit();
        renderAll();
        toast(t("Presets do pedal carregados."), { kind: "ok", action: { label: t("Desfazer"), run: () => restoreSnapshot(antes) } });
        return;
      }
      if (choice === "app") {
        differs.forEach((s) => P.PARAMS.forEach((n) => sendLive(s, n, local[s][n])));
        store.set("offlineEdits", false);
        persistEdit();
        renderAll();
        toast(t("Timbres do app enviados ao vivo. Clique em “Salvar no pedal” para gravar."), { kind: "ok" });
        return;
      }
    }
    store.set("offlineEdits", false);
    state.edit = Object.fromEntries(P.SLOTS.map((s) => [s, { ...bank[s] }]));
    persistEdit();
    renderAll();
    toast(isConnect ? t("Pedal conectado. Presets A, B e C carregados.") : t("Presets lidos do pedal."), { kind: "ok" });
  } catch (e) {
    toast(t("Falha ao ler: {err}. Reconecte o cabo USB e tente de novo.", { err: tr(e.message) }), true);
  } finally {
    if (state.client?.connected) setConn("on", state.client.name);
  }
}

// ------------------------------------------------------------------ envio ao vivo (coalescido)
const pending = new Map();
let flushing = false;
function sendLive(slot, name, value) {
  if (!state.client?.connected) return;
  pending.set(`${slot}.${name}`, { slot, name, value });
  if (!flushing) flush();
}
async function flush() {
  flushing = true;
  let failed = false;
  setSync("sending");
  while (pending.size) {
    const [key, job] = pending.entries().next().value;
    pending.delete(key);
    try { await state.client.writeLive(job.slot, job.name, job.value); }
    catch (e) {
      failed = true;
      pending.clear();
      toast(t("O pedal não respondeu ({err}). Confira o cabo USB.", { err: tr(e.message) }), { kind: "err", action: { label: t("Reconectar"), run: () => { state.client.disconnect(); connect(); } } });
    }
  }
  flushing = false;
  setSync(failed ? "error" : "ok");
}

// ------------------------------------------------------------------ edição
function persistEdit() {
  store.set("edit", state.edit);
  // Marca edições que ainda não estão gravadas no pedal: ao conectar de novo, o app pergunta antes de trocar.
  store.set("offlineEdits", !state.client?.connected || isDirty());
  updateDirty();
}
function isDirty() {
  if (!state.bank) return false;
  return P.SLOTS.some((s) => P.PARAMS.some((n) => state.bank[s][n] !== state.edit[s][n]));
}
function updateDirty() {
  $("#dirty").hidden = $("#dirty2").hidden = !isDirty();
  $$("#slots button").forEach((b) => {
    const s = b.dataset.slot;
    const changed = !!state.bank && P.PARAMS.some((n) => state.bank[s][n] !== state.edit[s][n]);
    b.classList.toggle("changed", changed);
    b.setAttribute("aria-description", changed ? t("editado, não salvo") : "");
  });
  refreshButtons();
}
const snapshot = () => JSON.parse(JSON.stringify(state.edit));
function restoreSnapshot(snap) {
  P.SLOTS.forEach((s) => P.PARAMS.forEach((n) => { if (state.edit[s][n] !== snap[s][n]) sendLive(s, n, snap[s][n]); }));
  state.edit = snap;
  persistEdit();
  renderAll();
}

function setParam(name, value, { send = true } = {}) {
  const v = P.clamp(name, value);
  const cur = state.edit[state.slot];
  if (cur[name] === v) return;
  cur[name] = v;
  if (send) sendLive(state.slot, name, v);
  persistEdit();
  renderUnit();
}

function applyParams(slot, params) {
  const clean = P.clampParams(params);
  state.edit[slot] = clean;
  P.PARAMS.forEach((n) => sendLive(slot, n, clean[n]));
  persistEdit();
  renderAll();
}

// ------------------------------------------------------------------ knobs
// Montado a partir do layout do modelo (Guitarra, Baixo, Violão): cada versão tem outra serigrafia.
// KNOBS[byte] = [nome, formato exibido, tipo de entrada, serigrafia, seção]
const FORMAT = {
  pct: (n) => (v) => pct(v, P.PARAM_MAX[n]),
  steps: (n) => (v) => `${v}/${P.PARAM_MAX[n]}`,
  mod: () => (v) => tr(P.modLabel(v)),
  cab: () => (v) => (v ? t("Gab. {n}", { n: v }) : "Off"),
  amp: () => (v) => P.MODELS[state.model].amps[v]?.[0] ?? v,
};
let KNOBS = {};
function buildKnobs() {
  KNOBS = Object.fromEntries(P.MODELS[state.model].knobs.map(([n, silk, label, kind, sec]) =>
    [n, [t(label), FORMAT[kind](n), kind, silk, sec]]));
}
buildKnobs();
const ARC = 270, R = 30, CIRC = 2 * Math.PI * R, ARC_LEN = (CIRC * ARC) / 360;

// Texto que aparece no campo ao começar a digitar: o mesmo formato da tela, sem enfeite.
function editText(name, v) {
  const kind = KNOBS[name][2], max = P.PARAM_MAX[name];
  if (kind === "pct") return String(Math.round((v / max) * 100));
  if (kind === "mod") return v <= 6 ? `chorus ${v + 1}` : v <= 8 ? "off" : `phaser ${v - 8}`;
  if (kind === "amp") return P.MODELS[state.model].amps[v]?.[0] ?? String(v + 1);
  if (kind === "cab") return v ? String(v) : "off";
  return String(v);
}

const tt = t; // dentro de parseKnob, "t" é o texto digitado
// Postel: aceita "5", "5/7", "50%", "50 %", "0,5", "chorus 3", "ph 2", "off", "desligado".
// Devolve { value } ou { error }. Fora da faixa é ajustado, com aviso (não rejeitado).
function parseKnob(name, text) {
  const kind = KNOBS[name][2], max = P.PARAM_MAX[name];
  const t = String(text).trim().toLowerCase().replace(",", ".");
  if (!t) return { error: tt("Digite um valor.") };
  const num = (x) => { const m = x.match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
  const fit = (raw, shown) => {
    const v = Math.max(0, Math.min(max, Math.round(raw)));
    return v === Math.round(raw) ? { value: v } : { value: v, note: tt("Ajustado para {v}.", { v: shown(v) }) };
  };
  if (kind === "amp") { // nome (ou parte dele) ou posição 1–9 na lista
    const amps = P.MODELS[state.model].amps;
    const byName = amps.findIndex(([n]) => n.toLowerCase().includes(t));
    if (byName >= 0 && !/^\d+$/.test(t)) return { value: byName };
    const n = num(t);
    if (Number.isNaN(n) || n < 1 || n > amps.length) return { error: tt("Nome do amp ou número de 1 a {n}.", { n: amps.length }) };
    return { value: Math.round(n) - 1 };
  }
  if (kind === "cab") {
    if (/^(off|deslig|sem|spent|none|no\b|-)/.test(t)) return { value: 0 };
    const n = num(t);
    if (Number.isNaN(n)) return { error: tt("Gabinete de 1 a 8, ou off.") };
    return fit(n, (v) => (v ? tt("gabinete {n}", { n: v }) : "off"));
  }
  if (kind === "mod") {
    if (/^(off|deslig|nenhum|sem|spent|none|nessun|-)/.test(t)) return { value: P.MOD_OFF };
    const m = t.match(/^(ch|co|ph|fa|fe)\D*(\d+)?/); // chorus, coro, phaser, fase, phaser
    if (m) {
      const n = m[2] ? +m[2] : 4;
      if (n < 1 || n > 7) return { error: tt("Chorus e Phaser vão de 1 a 7.") };
      return { value: /^(ch|co)/.test(m[1]) ? n - 1 : 8 + n };
    }
    const n = num(t);
    if (Number.isNaN(n)) return { error: tt("Use chorus 1–7, phaser 1–7 ou off.") };
    return fit(n, (v) => tr(P.modLabel(v)));
  }
  if (t.includes("/")) { // "64/127" = valor bruto
    const n = num(t);
    if (Number.isNaN(n)) return { error: tt("Número inválido.") };
    return fit(n, KNOBS[name][1]);
  }
  let n = num(t);
  if (Number.isNaN(n)) return { error: kind === "pct" ? tt("Digite de 0 a 100 (%).") : tt("Digite de 0 a {max}.", { max }) };
  if (kind === "pct") {
    if (/\./.test(t) && !t.includes("%") && n > 0 && n <= 1) n *= 100; // "0,5" = metade
    const p = Math.max(0, Math.min(100, n));
    const v = Math.round((p / 100) * max);
    return p === n ? { value: v } : { value: v, note: tt("Ajustado para {v}.", { v: p + "%" }) };
  }
  return fit(n, KNOBS[name][1]);
}

function makeKnob(name) {
  const [label, fmt, kind] = KNOBS[name];
  const max = P.PARAM_MAX[name];
  const hint = { pct: t("0 a 100 %"), mod: t("chorus 1–7, phaser 1–7 ou off"), amp: t("nome do amp ou 1–9"), cab: t("1 a 8 ou off") }[kind] || t("0 a {max}", { max });
  const el = document.createElement("div");
  el.className = "knob";
  el.innerHTML = `
    <div class="ctl" role="slider" tabindex="0" aria-label="${label}" aria-valuemin="0" aria-valuemax="${max}">
      <svg viewBox="0 0 80 80" aria-hidden="true">
        <circle class="track" cx="40" cy="40" r="${R}" fill="none" stroke-width="6" stroke-linecap="round"
          stroke-dasharray="${ARC_LEN} ${CIRC}" transform="rotate(135 40 40)"/>
        <circle class="fill" cx="40" cy="40" r="${R}" fill="none" stroke-width="6" stroke-linecap="round"
          stroke-dasharray="${ARC_LEN} ${CIRC}" transform="rotate(135 40 40)"/>
        <circle class="cap" cx="40" cy="40" r="21" stroke-width="1"/>
        <line class="ptr" x1="40" y1="40" x2="40" y2="24" stroke-width="3" stroke-linecap="round"/>
      </svg>
    </div>
    <button type="button" class="val" aria-label="${t("Digitar valor de {label}", { label })}" title="${t("Clique para digitar ({hint})", { hint })}"></button>
    <input class="num" type="text" inputmode="${kind === "mod" || kind === "amp" ? "text" : "decimal"}" autocomplete="off" spellcheck="false"
      aria-label="${label}, ${hint}" hidden>
    <span class="lbl" aria-hidden="true">${KNOBS[name][3]}</span>
    <span class="err" role="alert"></span>`;
  const ctl = $(".ctl", el), valBtn = $(".val", el), input = $(".num", el), err = $(".err", el);
  const update = (v) => {
    const f = v / max;
    $(".fill", el).style.strokeDashoffset = ARC_LEN * (1 - f);
    $(".ptr", el).style.transform = `rotate(${-135 + f * ARC}deg)`; // via CSS para poder interpolar
    valBtn.textContent = fmt(v);
    valBtn.title = fmt(v); // nomes longos (ex.: modelo de amp) aparecem cortados: o texto inteiro fica no tooltip
    ctl.setAttribute("aria-valuenow", v);
    ctl.setAttribute("aria-valuetext", fmt(v));
  };
  el._update = update;

  // ---- digitar o valor
  let editing = false;
  const openEdit = () => {
    if (editing) return;
    editing = true;
    input.value = editText(name, state.edit[state.slot][name]);
    input.removeAttribute("aria-invalid");
    err.textContent = "";
    valBtn.hidden = true;
    input.hidden = false;
    el.classList.add("editing");
    input.focus();
    input.select();
  };
  const closeEdit = (refocus) => {
    editing = false;
    input.hidden = true;
    valBtn.hidden = false;
    el.classList.remove("editing");
    if (refocus) valBtn.focus();
  };
  const commit = (refocus) => {
    const r = parseKnob(name, input.value);
    if (r.error) { // erro perto do campo, com o que fazer
      input.setAttribute("aria-invalid", "true");
      err.textContent = r.error;
      input.focus();
      input.select();
      return false;
    }
    err.textContent = "";
    closeEdit(refocus);
    setParam(name, r.value);
    if (r.note) toast(`${label}: ${r.note}`);
    return true;
  };
  valBtn.addEventListener("click", openEdit);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); commit(true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); err.textContent = ""; closeEdit(true); }
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") { // setas continuam funcionando dentro do campo
      e.preventDefault();
      setParam(name, state.edit[state.slot][name] + (e.key === "ArrowUp" ? 1 : -1));
      input.value = editText(name, state.edit[state.slot][name]);
      input.select();
    }
  });
  input.addEventListener("input", () => { if (err.textContent) { err.textContent = ""; input.removeAttribute("aria-invalid"); } });
  input.addEventListener("blur", () => { if (editing && !commit(false)) { err.textContent = ""; closeEdit(false); } });

  // ---- arrastar, roda e teclado no knob
  // Arrastar para cima OU para a direita aumenta (como girar); o curso todo cabe em ~200 px.
  // Roda do mouse: passo proporcional à faixa (Volume 0–127 anda ~3 por clique), Shift = passo 1.
  const notch = Math.max(1, Math.round(max / 40));
  let startX, startY, startV, wheelAcc = 0;
  ctl.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    ctl.setPointerCapture(e.pointerId);
    startX = e.clientX; startY = e.clientY;
    startV = state.edit[state.slot][name];
    el.classList.add("drag");
    ctl.focus();
  });
  ctl.addEventListener("pointermove", (e) => {
    if (startY === undefined) return;
    const d = (startY - e.clientY) + (e.clientX - startX);
    if (Math.abs(d) < 3) return; // limiar: um toque não muda o valor sem querer
    const range = e.shiftKey ? 640 : 200; // Shift = ajuste fino
    setParam(name, startV + (d / range) * max);
  });
  const end = () => { startY = undefined; el.classList.remove("drag"); };
  ctl.addEventListener("pointerup", end);
  ctl.addEventListener("pointercancel", end);
  ctl.addEventListener("dblclick", openEdit);
  ctl.addEventListener("wheel", (e) => {
    // Só mexe com o knob em foco (clicado ou via Tab): rolar a página por cima não muda o som no pedal.
    if (document.activeElement !== ctl) return;
    e.preventDefault();
    wheelAcc += e.deltaY || e.deltaX; // Shift+roda vira deltaX; trackpad manda vários deltas pequenos: acumula até um "clique"
    if (Math.abs(wheelAcc) < 50) return;
    const dir = wheelAcc < 0 ? 1 : -1;
    wheelAcc = 0;
    setParam(name, state.edit[state.slot][name] + dir * (e.shiftKey ? 1 : notch));
  }, { passive: false });
  ctl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); openEdit(); return; }
    const v = state.edit[state.slot][name];
    const big = Math.max(1, Math.round(max / 10));
    const map = { ArrowUp: v + 1, ArrowRight: v + 1, ArrowDown: v - 1, ArrowLeft: v - 1, PageUp: v + big, PageDown: v - big, Home: 0, End: max };
    if (e.key in map) { e.preventDefault(); setParam(name, map[e.key]); }
  });
  return el;
}

// O mesmo parâmetro aparece no Editor e na Pedaleira: todos os knobs dele são atualizados juntos.
let knobEls = [];
// Editor e Pedaleira montados pelo layout do modelo: mesma ordem e serigrafia do painel real.
const STOMP_COLOR = { toneSection: "red", delaySection: "blue", irSection: "green" };
const RESET_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function renderLayout() {
  const M = P.MODELS[state.model];
  P.useModel(state.model);
  DEFAULT = P.defaultsFor(state.model);
  buildKnobs();
  document.body.dataset.model = state.model;
  const slot = (n, sec) => `<div class="kslot" data-sec="${sec}" data-knob="${n}"></div>`;
  $("#pedalKnobs").innerHTML = M.knobs.map(([n, , , , sec]) => slot(n, sec)).join("");
  $$("[data-foot]").forEach((el) => (el.textContent = M.sections[el.dataset.foot][0]));
  $("#model").setAttribute("aria-label", t("Modelo do pedal"));
  const cable = (i) => `<svg class="cable" viewBox="0 0 64 40" aria-hidden="true"><path d="M0 20 C16 ${i % 2 ? 38 : 2}, 30 ${i % 2 ? 2 : 38}, 64 20"/></svg>`;
  const stomp = (sec, i) => {
    const [silk, name, desc] = M.sections[sec].map(t);
    const ks = M.knobs.filter((k) => k[4] === sec);
    return `${cable(i)}
      <article class="stomp ${STOMP_COLOR[sec]}" data-sec="${sec}" aria-label="${esc(t("Pedal {name}", { name }))}">
        <button class="stomp-reset" data-reset="${sec}" aria-label="${esc(t("Reset do pedal {name}: knobs voltam ao padrão", { name }))}">${RESET_ICON}Reset</button>
        <div class="stomp-knobs k${ks.length}">${ks.map(([n]) => slot(n, sec)).join("")}</div>
        <h3 class="stomp-name">${esc(silk)}<small>${esc(desc)}</small></h3>
        <label class="stomp-foot"><input type="checkbox" data-toggle="${sec}" aria-label="${esc(t("Pedal {name} ligado", { name }))}"><i class="led"></i><span class="metal"></span><i class="state sr-only">${t("ligado")}</i></label>
      </article>`;
  };
  $("#board").innerHTML = `<div class="jack" aria-hidden="true"><i></i><span>${t("Instrumento")}</span></div>
    ${M.chain.map(stomp).join("")}
    ${cable(M.chain.length)}
    <article class="stomp silver" data-sec="master" aria-label="${t("Pedal {name}", { name: "Volume" })}">
      <button class="stomp-reset" data-reset="master" aria-label="${t("Reset do Volume: volta ao padrão")}">${RESET_ICON}Reset</button>
      <div class="stomp-knobs k1">${slot("volume", "master")}</div>
      <h3 class="stomp-name">VOLUME<small>${t("saída geral")}</small></h3>
      <div class="stomp-foot fixed" title="${t("O volume fica sempre ligado")}"><i class="led on"></i><span class="metal"></span></div>
    </article>
    ${cable(M.chain.length + 1)}
    <div class="jack" aria-hidden="true"><i></i><span>${t("Saída")}</span></div>`;
  knobEls = $$(".kslot").map((k) => {
    const el = makeKnob(k.dataset.knob);
    k.append(el);
    return [k.dataset.knob, el];
  });
  $("#ampPanel").hidden = !M.amps.length;
  $(".details").classList.toggle("no-amps", !M.amps.length);
  $("#unverified").hidden = M.verified;
}
renderLayout();

// Reset de um bloco (ou do preset inteiro): knobs voltam ao padrão, com Desfazer.
function resetKnobs(names, what) {
  const cur = state.edit[state.slot];
  const changed = names.filter((n) => cur[n] !== DEFAULT[n]);
  if (!changed.length) return toast(t("{what} já está no padrão.", { what }));
  const before = snapshot();
  changed.forEach((n) => { cur[n] = DEFAULT[n]; sendLive(state.slot, n, DEFAULT[n]); });
  persistEdit();
  renderUnit();
  toast(t("{what} voltou ao padrão no Preset {slot}.", { what, slot: state.slot }), { kind: "ok", action: { label: t("Desfazer"), run: () => restoreSnapshot(before) } });
}
$("#board").addEventListener("click", (e) => {
  const b = e.target.closest("[data-reset]");
  if (!b) return;
  const sec = b.dataset.reset, M = P.MODELS[state.model];
  const names = sec === "master" ? ["volume"] : M.knobs.filter((k) => k[4] === sec).map((k) => k[0]);
  resetKnobs(names, sec === "master" ? t("O Volume") : t("O pedal {name}", { name: t(M.sections[sec][1]) }));
});
$("#btnReset").addEventListener("click", () => resetKnobs(P.PARAMS.filter((n) => !n.endsWith("Section")), t("O preset")));

// ------------------------------------------------------------------ render
function renderAmps() {
  const amps = P.MODELS[state.model].amps;
  $("#amps").innerHTML = amps.map(([n, cat], i) => `<button role="radio" data-type="${i}">${esc(n)}<small>${t(cat)}</small></button>`).join("");
}
const renderCabButtons = () => ($("#cabs").innerHTML = Array.from({ length: 9 }, (_, i) =>
  `<button role="radio" data-cab="${i}" title="${tr(P.cabLabel(i))}">${i === 0 ? "Off" : i}</button>`).join(""));
renderCabButtons();

function renderUnit() {
  const tt = t;
  const cur = state.edit[state.slot];
  knobEls.forEach(([n, el]) => el._update(cur[n]));
  $$("#amps button").forEach((b) => b.setAttribute("aria-checked", +b.dataset.type === cur.type));
  $$("#cabs button").forEach((b) => b.setAttribute("aria-checked", +b.dataset.cab === cur.cabinet));
  $$("[data-toggle]").forEach((t) => {
    t.checked = !!cur[t.dataset.toggle];
    document.body.classList.toggle(`off-${t.dataset.toggle}`, !t.checked);
    $(".state", t.closest("label")).textContent = t.checked ? tt("ligado") : tt("desligado"); // texto, não só cor
  });
  const amps = P.MODELS[state.model].amps;
  $$("#slots button").forEach((b) => {
    const s = b.dataset.slot;
    b.setAttribute("aria-checked", s === state.slot);
    $("small", b).textContent = amps[state.edit[s].type]?.[0] ?? "";
  });
  $$("#picks button").forEach((b) => b.setAttribute("aria-checked", b.dataset.pick === state.slot));
  $("#boardAmp").textContent = amps[cur.type]?.[0] ?? "";
  markShelf();
  renderDeck();
  updateDirty();
  rovingTabindex();
}
function renderAll() {
  if (!$("#tab-cabs").hidden) renderCabsTab();
  $$("#model button").forEach((b) => b.setAttribute("aria-checked", b.dataset.model === state.model));
  const M = P.MODELS[state.model];
  $("#pedalModel").textContent = M.badge;
  $("#pedalMaker").textContent = M.maker;
  $("#brandSub").textContent = `${M.maker} · ${M.name}`;
  document.title = `Aurora RIG — ${M.maker} ${M.name}`;
  if (state.client?.connected) setConn("on", connPort);
  renderAmps();
  renderShelf();
  renderUnit();
  renderLibrary();
  renderTunerStrings();
}

// ------------------------------------------------------------------ clássicos do rock
const KINDS = { all: "Todos", comp: "Compressor", drive: "Drive", fuzz: "Fuzz", dist: "Distorção", eq: "EQ", mod: "Modulação", space: "Eco e reverb" }; // traduzidos na hora de mostrar
let shelfKind = store.get("shelfKind", "all");
// Tinta clara ou escura conforme a cor do gabinete (contraste do nome).
function inkFor(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? ["#141518", "rgb(0 0 0 / .72)"] : ["#fff", "rgb(255 255 255 / .82)"];
}
const sameParams = (a, b) => P.PARAMS.every((n) => a[n] === b[n]);
let shelfKey = "";
const SHELF_DOTS = { guitar: ["gain", "tone", "volume"], bass: ["modulation", "tone", "gain"], acoustic: ["tone", "gain", "type"] };
const SHELF_TITLE = { guitar: "Clássicos do rock", bass: "Clássicos do baixo", acoustic: "Clássicos do violão" };
function renderShelf() {
  // só redesenha quando muda o modelo ou o filtro; aplicar um pedal só acende o LED (markShelf)
  const key = state.model + "|" + shelfKind;
  if (key === shelfKey) return markShelf();
  shelfKey = key;
  const list = CLASSICS.filter((c) => c.model === state.model);
  $("#shelfTitle").textContent = t(SHELF_TITLE[state.model]);
  const kinds = ["all", ...Object.keys(KINDS).filter((k) => list.some((c) => c.kind === k))];
  if (!kinds.includes(shelfKind)) shelfKind = "all";
  $("#shelfKinds").innerHTML = kinds.map((k) => {
    const n = k === "all" ? list.length : list.filter((c) => c.kind === k).length;
    return `<button role="radio" data-kind="${k}" aria-checked="${k === shelfKind}">${t(KINDS[k])}<small>${n}</small></button>`;
  }).join("");
  $("#shelfKinds").hidden = !list.length;
  if (!list.length) {
    $("#shelf").innerHTML = `<p class="hint">${t("Ainda não há clássicos para {model}: os knobs desta versão são outros (ANTI FB, COMP e EQ). Use a Biblioteca ou monte o seu no Editor.", { model: esc(t(P.MODELS[state.model].label)) })}</p>`;
    return;
  }
  const order = Object.keys(KINDS); // em "Todos", agrupados por tipo: drive com drive, fuzz com fuzz…
  const shown = list.filter((c) => shelfKind === "all" || c.kind === shelfKind)
    .map((c, i) => [c, i]).sort((a, b) => order.indexOf(a[0].kind) - order.indexOf(b[0].kind) || a[1] - b[1]).map(([c]) => c);
  $("#shelf").innerHTML = shown.map((c, i) => {
    const [ink, ink2] = inkFor(c.color);
    const a = (v, max) => Math.round(-135 + (v / max) * 270); // ponteiros decorativos com os valores reais
    return `<button class="mini" data-classic="${c.id}" aria-pressed="false" draggable="true" style="--c:${c.color};--ink:${ink};--ink-2:${ink2};--i:${i}"
        aria-label="${esc(c.name)}, ${esc(tr(c.ref))}. ${esc(t(c.desc))}">
      <span class="box">
        <span class="dots" aria-hidden="true">${SHELF_DOTS[state.model].map((n) => `<i style="--a:${a(c.params[n], P.PARAM_MAX[n])}deg"></i>`).join("")}</span>
        <span class="name">${esc(c.name)}</span>
        <span class="ref">${esc(tr(c.ref))}</span>
        <span class="foot" aria-hidden="true"><i class="led"></i><span class="metal"></span></span>
      </span>
      <span class="desc" aria-hidden="true">${esc(t(c.desc))}</span>
      <span class="on" hidden></span>
    </button>`;
  }).join("");
  markShelf();
}
// Antes/depois: o próprio pedal é o "preview". Alterna ao vivo entre o preset de antes e o pedal escolhido.
let compare = null; // { slot, name, before, after, showing: "after" | "before" }
function renderCompare() {
  const b = $("#btnCompare");
  const ok = compare && compare.slot === state.slot && (sameParams(state.edit[state.slot], compare.after) || sameParams(state.edit[state.slot], compare.before));
  if (!ok) compare = null;
  b.hidden = !compare;
  if (!compare) return;
  const after = compare.showing === "after";
  b.setAttribute("aria-pressed", after);
  $(".cmp-a", b).classList.toggle("on", !after);
  $(".cmp-b", b).classList.toggle("on", after);
  b.title = t("Alterna ao vivo no Preset {slot}: o som de antes ou {name}", { slot: compare.slot, name: compare.name });
}
function markShelf() {
  renderCompare();
  const cur = state.edit[state.slot];
  $("#shelfSlot").textContent = `Preset ${state.slot}`;
  $$("#shelf .mini").forEach((b) => {
    const c = CLASSICS.find((x) => x.id === b.dataset.classic);
    const on = sameParams(cur, P.clampParams(c.params));
    b.setAttribute("aria-pressed", on);
    const tag = $(".on", b);
    tag.hidden = !on;
    tag.textContent = t("● no Preset {slot}", { slot: state.slot });
  });
}
$("#shelfKinds").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  shelfKind = b.dataset.kind;
  store.set("shelfKind", shelfKind);
  renderShelf();
  rovingTabindex();
  $(`#shelfKinds [data-kind="${shelfKind}"]`)?.focus();
});
$("#shelf").addEventListener("click", (e) => {
  const b = e.target.closest(".mini");
  if (!b) return;
  const c = CLASSICS.find((x) => x.id === b.dataset.classic);
  const slot = state.slot;
  if (sameParams(state.edit[slot], P.clampParams(c.params))) return toast(t("{name} já está no Preset {slot}.", { name: c.name, slot }));
  const before = snapshot();
  b.classList.remove("stomped"); void b.offsetWidth; b.classList.add("stomped");
  compare = { slot, name: c.name, before: { ...state.edit[slot] }, after: P.clampParams(c.params), showing: "after" };
  applyParams(slot, c.params);
  const where = state.client?.connected ? t("Já está no pedal ao vivo; salve para guardar.") : t("Conecte e salve para levar ao pedal.");
  toast(`Preset ${slot}: ${c.name} (${tr(c.ref)}). ${where}`, { kind: "ok", action: { label: t("Desfazer"), run: () => restoreSnapshot(before) } });
});

$("#btnCompare").addEventListener("click", () => {
  if (!compare) return;
  compare.showing = compare.showing === "after" ? "before" : "after";
  const c = compare;
  applyParams(c.slot, c.showing === "after" ? c.after : c.before);
  compare = c; // applyParams redesenha; mantém a comparação
  renderCompare();
});

// ------------------------------------------------------------------ eventos do editor
$("#amps").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setParam("type", +b.dataset.type); });
$("#cabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setParam("cabinet", +b.dataset.cab); });
document.addEventListener("change", (e) => { const t = e.target.closest?.("[data-toggle]"); if (t) setParam(t.dataset.toggle, t.checked ? 1 : 0); });
$("#slots").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  state.slot = b.dataset.slot;
  renderUnit();
});
$("#model").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  state.model = b.dataset.model;
  store.set("model", state.model);
  renderLayout();
  // Sem pedal, os timbres do app passam para a faixa da versão escolhida (ex.: Gain 80 do Baixo vira 7 na Guitarra).
  if (!state.client?.connected) { P.SLOTS.forEach((sl) => (state.edit[sl] = P.clampParams(state.edit[sl]))); persistEdit(); }
  tuner.range = P.MODELS[state.model].tunerRange;
  fillTunings();
  renderAll();
});
$("#btnConnect").addEventListener("click", () => connect(false));
$("#btnSim").addEventListener("click", () => { if (state.client?.connected) state.client.disconnect(); connect(true); });
$("#btnRead").addEventListener("click", async () => {
  if (isDirty() && !(await ask(t("Ler do pedal?"), `<p>${t("As alterações não salvas no editor serão substituídas pelo que está gravado no pedal.")}</p>`, t("Ler")))) return;
  pedalOp(() => busy($("#btnRead"), () => readFromPedal()));
});
$("#btnRevert").addEventListener("click", () => {
  if (!state.bank) return;
  const before = snapshot();
  restoreSnapshot(Object.fromEntries(P.SLOTS.map((s) => [s, { ...state.bank[s] }])));
  toast(t("Voltou ao que está gravado no pedal."), { action: { label: t("Desfazer"), run: () => restoreSnapshot(before) } });
});

$("#btnSave").addEventListener("click", () => saveToPedal());
$("#btnSave2").addEventListener("click", () => saveToPedal());
$("#picks").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  state.slot = b.dataset.pick;
  renderUnit();
});
async function saveToPedal() {
  if (!state.client?.connected) return toast(t("Conecte o pedal para salvar."));
  if (pedalBusy() || $("#dlg").open) return;
  const changed = P.SLOTS.filter((s) => state.bank && P.PARAMS.some((n) => state.bank[s][n] !== state.edit[s][n]));
  const ok = await ask(t("Salvar no pedal?"),
    `<p>${t("Grava os presets <b>A, B e C</b> como estão no editor na memória do pedal")}${changed.length ? ` (${t("mudaram")}: <b>${changed.join(", ")}</b>)` : ""}.</p>
     <p class="hint">${t("Antes, um backup do que está no pedal é guardado na aba Backup.")}</p>`, t("Salvar"));
  if (!ok) return;
  await pedalOp(() => busy($("#btnSave"), async () => { try {
    setConn("busy", "Gravando no pedal…"); // traduzido em setConn
    await flushDone();
    const before = await state.client.readMemory(P.BANK_MEMORY, P.BANK_ADDRESS, P.BANK_BYTES);
    if (!(state.client instanceof SimClient)) addBackup(before, "antes de salvar");
    const bytes = P.encodeBank(state.edit, before);
    const verified = await state.client.saveBank(bytes, state.slot);
    state.bank = P.decodeBank(await state.client.readMemory(P.BANK_MEMORY, P.BANK_ADDRESS, P.BANK_BYTES));
    persistEdit();
    renderUnit();
    toast(verified ? t("Salvo no pedal e conferido.") : t("Gravado, mas a conferência não bateu. Use “Ler do pedal” para ver o que ficou."),
      { kind: verified ? "ok" : "err", action: verified ? undefined : { label: t("Ler do pedal"), run: () => $("#btnRead").click() } });
  } catch (e) {
    toast(t("Falha ao salvar: {err}. Nada foi perdido: o backup está na aba Backup.", { err: tr(e.message) }), true);
  } finally {
    if (state.client?.connected) setConn("on", state.client.name);
  } }));
}
const flushDone = async () => { while (flushing || pending.size) await new Promise((r) => setTimeout(r, 30)); };

// ------------------------------------------------------------------ biblioteca
// Normaliza um timbre guardado ou importado: só os campos conhecidos, com os tipos certos.
// A faixa é a da versão do próprio timbre, não a escolhida no topo.
const cleanLibItem = (x) => {
  const model = P.MODELS[x.model] ? x.model : "guitar";
  return {
    ...(x.id ? { id: String(x.id) } : {}),
    name: String(x.name).slice(0, 80),
    tags: Array.isArray(x.tags) ? x.tags.map(String).filter(Boolean).slice(0, 12) : [],
    model,
    params: P.clampParams(x.params, model),
    ...(x.at ? { at: +x.at || Date.now() } : {}),
  };
};
const userLib = () => { const l = store.get("lib", []); return Array.isArray(l) ? l.filter((x) => x?.params && x.name).map(cleanLibItem) : []; };
// Cada versão mostra os knobs que definem o timbre dela (a serigrafia do próprio pedal).
const LIB_SPECS = {
  guitar: ["gain", "tone", "reverb", "mix"],
  bass: ["time", "modulation", "tone", "gain", "type"],
  acoustic: ["modulation", "tone", "gain", "type"],
};
let libTag = "";
const TRASH_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function libCard(x, i) {
  const M = P.MODELS[state.model], p = x.params;
  const silk = Object.fromEntries(M.knobs.map(([n, sk]) => [n, sk]));
  const head = M.amps.length ? M.amps[p.type]?.[0] ?? "" : M.name;
  const extras = [tr(P.cabLabel(p.cabinet)), p.delaySection ? t(M.sections.delaySection[1]) : ""].filter(Boolean);
  const specs = LIB_SPECS[state.model].map((n) => {
    const r = Math.max(0, Math.min(1, p[n] / P.PARAM_MAX[n]));
    return `<li><span>${esc(silk[n])}</span><i style="--v:${r.toFixed(3)}"></i></li>`;
  }).join("");
  const here = P.SLOTS.filter((sl) => sameParams(state.edit[sl], p));
  return `<article class="card${x.user !== undefined ? " mine" : ""}" style="--i:${Math.min(i, 12)}">
      <header>
        <div><h3>${esc(x.user !== undefined ? x.name : t(x.name))}</h3><p class="meta">${esc(head)}${extras.length ? " · " + esc(extras.join(" · ")) : ""}</p></div>
        ${here.length ? `<span class="here">${t("no {slot}", { slot: here.join(", ") })}</span>` : ""}
      </header>
      <ul class="specs" aria-label="${t("Principais knobs")}">${specs}</ul>
      ${x.tags?.length ? `<div class="tags">${x.tags.map((g) => `<span>${esc(t(g))}</span>`).join("")}</div>` : ""}
      <footer>
        <span class="use-l" id="use${i}">${t("Usar em")}</span>
        <div class="use" role="group" aria-labelledby="use${i}">
          ${P.SLOTS.map((sl) => `<button class="${here.includes(sl) ? "on" : ""}" data-load="${i}" data-slot="${sl}" aria-label="${esc(t("Usar “{name}” no preset {slot}", { name: tr(x.name), slot: sl }))}">${sl}</button>`).join("")}
        </div>
        ${x.user !== undefined ? `<button class="icon-btn danger" data-del="${x.user}" aria-label="${esc(t("Excluir “{name}”", { name: x.name }))}" title="${t("Excluir")}">${TRASH_ICON}</button>` : ""}
      </footer>
    </article>`;
}
function renderLibrary() {
  const q = $("#libSearch").value.trim().toLowerCase();
  const M = P.MODELS[state.model];
  const all = [
    ...userLib().map((x, i) => ({ ...x, user: i })),
    ...STARTER,
  ].filter((x) => x.model === state.model);
  // filtros: as etiquetas que existem nesta versão, das mais usadas para as menos
  const count = {};
  all.forEach((x) => (x.tags || []).forEach((t) => (count[t] = (count[t] || 0) + 1)));
  const tags = Object.keys(count).sort((a, b) => count[b] - count[a] || a.localeCompare(b)).slice(0, 10);
  if (libTag && !tags.includes(libTag)) libTag = "";
  $("#libTags").innerHTML = tags.length ? [["", t("Todos"), all.length], ...tags.map((g) => [g, t(g), count[g]])]
    .map(([v, l, n]) => `<button data-tag="${esc(v)}" aria-pressed="${v === libTag}">${esc(l)}<small>${n}</small></button>`).join("") : "";
  const items = all
    .filter((x) => !libTag || (x.tags || []).includes(libTag))
    .filter((x) => !q || [x.name, t(x.name), ...(x.tags || []), ...(x.tags || []).map((g) => t(g)), M.amps[x.params.type]?.[0]].join(" ").toLowerCase().includes(q));
  const mine = items.filter((x) => x.user !== undefined), ready = items.filter((x) => x.user === undefined);
  let i = 0;
  const group = (title, list, note) => list.length ? `<section class="lib-group">
      <h2>${title} <small>${list.length}</small>${note ? `<span class="hint">${note}</span>` : ""}</h2>
      <div class="lib">${list.map((x) => libCard(x, i++)).join("")}</div></section>` : "";
  $("#lib").innerHTML = items.length
    ? group(t("Seus timbres"), mine) + group(t("Timbres prontos · {name}", { name: esc(M.name) }), ready, mine.length ? "" : t("Use “Guardar na biblioteca” no Editor para salvar os seus aqui."))
    : q || libTag ? `<div class="empty"><b>${q ? t("Nenhum timbre encontrado para “{q}”.", { q: esc(q) }) : t("Nenhum timbre encontrado.")}</b>
        <span>${t("Tente outra palavra ou mostre todos.")}</span>
        <button class="btn small" data-clear>${t("Limpar busca e filtro")}</button></div>`
    : `<div class="empty"><b>${t("Ainda não há timbres do {name}.", { name: esc(M.name) })}</b><span>${t("Ajuste no Editor e use “Guardar na biblioteca”.")}</span></div>`;
  $("#lib")._items = [...mine, ...ready];
}
$("#libTags").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tag]");
  if (!b) return;
  libTag = b.dataset.tag === libTag ? "" : b.dataset.tag;
  renderLibrary();
});
$("#libSearch").addEventListener("input", renderLibrary);
$("#lib").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.clear !== undefined) { $("#libSearch").value = ""; libTag = ""; renderLibrary(); $("#libSearch").focus(); return; }
  if (b.dataset.load !== undefined) {
    const x = $("#lib")._items[+b.dataset.load];
    const before = snapshot();
    applyParams(b.dataset.slot, x.params);
    state.slot = b.dataset.slot;
    renderUnit();
    renderLibrary();
    toast(t("“{name}” no preset {slot}. Salve no pedal para manter.", { name: x.user !== undefined ? x.name : t(x.name), slot: b.dataset.slot }), { action: { label: t("Desfazer"), run: () => restoreSnapshot(before) } });
  }
  if (b.dataset.del !== undefined) {
    const lib = userLib();
    const [removed] = lib.splice(+b.dataset.del, 1);
    store.set("lib", lib);
    renderLibrary();
    toast(t("“{name}” excluído.", { name: removed.name }), { action: { label: t("Desfazer"), run: () => { const l = userLib(); l.splice(+b.dataset.del, 0, removed); store.set("lib", l); renderLibrary(); } } });
  }
});
$("#btnToLib").addEventListener("click", async () => {
  const d = await ask(t("Guardar na biblioteca"), `<label>${t("Nome")}<input type="text" id="libName" value="${esc(t("Meu timbre {slot}", { slot: state.slot }))}"></label>
    <label>${t("Etiquetas (separadas por vírgula)")}<input type="text" id="dlgTags" placeholder="rock, solo"></label>`, t("Guardar"));
  if (!d) return;
  const name = $("#libName", d).value.trim() || t("Sem nome");
  const tags = $("#dlgTags", d).value.split(",").map((t) => t.trim()).filter(Boolean);
  store.set("lib", [{ model: state.model, name, tags, params: { ...state.edit[state.slot] }, at: Date.now() }, ...userLib()]);
  renderLibrary();
  toast(t("“{name}” guardado na biblioteca.", { name }), { kind: "ok" });
});
function download(name, obj) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("#libExport").addEventListener("click", () => download("aurora-rig-biblioteca.json", { app: "aurora-rig", kind: "library", items: userLib() }));
$("#libImport").addEventListener("change", async (e) => {
  try {
    const data = JSON.parse(await e.target.files[0].text());
    if (!Array.isArray(data.items)) throw new Error(t("não é uma biblioteca do Aurora RIG"));
    const have = new Set(userLib().map((x) => x.model + x.name + JSON.stringify(x.params)));
    const items = data.items.filter((x) => x?.params && typeof x.params === "object" && x.name).map(cleanLibItem)
      .filter((x) => !have.has(x.model + x.name + JSON.stringify(x.params)));
    store.set("lib", [...items, ...userLib()]);
    renderLibrary();
    toast(items.length ? t("{n} timbre(s) importado(s).", { n: items.length }) : t("Nada novo: esses timbres já estão na biblioteca."), { kind: items.length ? "ok" : "info" });
  } catch (err) { toast(t("Arquivo inválido: {err}", { err: tr(err.message) }), true); }
  e.target.value = "";
});

// ------------------------------------------------------------------ backup
const backups = () => { const l = store.get("backups", []); return Array.isArray(l) ? l.filter((b) => typeof b?.hex === "string" && b.hex.trim().split(/\s+/).length === P.BANK_BYTES) : []; };
function addBackup(raw, why) {
  const list = backups();
  const hex = P.toHex(raw);
  if (list[0]?.hex === hex && why === "ao conectar") return;
  list.unshift({ at: Date.now(), why, hex, model: state.model });
  store.set("backups", list.slice(0, 30));
  renderBackups();
}
function renderBackups() {
  const list = backups();
  $("#backups").innerHTML = list.length ? list.map((b, i) => `
    <div class="bk">
      <span class="when">${new Date(b.at).toLocaleString(locale())}</span>
      <span class="hint">${esc(t(b.why))}</span>
      <code>${esc(b.hex)}</code>
      <button class="btn small" data-bk-restore="${i}">${t("Restaurar")}</button>
      <button class="btn small" data-bk-dl="${i}">${t("Baixar")}</button>
    </div>`).join("") : `<div class="empty">${t("Nenhum backup ainda. Conecte o pedal.")}</div>`;
}
const bytesOf = (hex) => Uint8Array.from(hex.trim().split(/\s+/).map((h) => parseInt(h, 16)));
$("#backups").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const bk = backups()[+(b.dataset.bkRestore ?? b.dataset.bkDl)];
  if (b.dataset.bkDl !== undefined) {
    const bank = P.decodeBank(bytesOf(bk.hex));
    return download(`cube-baby-backup-${new Date(bk.at).toISOString().slice(0, 19).replace(/:/g, "")}.json`,
      { app: "aurora-rig", kind: "bank", ...(P.MODELS[bk.model] ? { model: bk.model } : {}), at: bk.at, hex: bk.hex, A: bank.A, B: bank.B, C: bank.C });
  }
  loadBankIntoEditor(bytesOf(bk.hex), "backup", bk.model);
});
// Banco de outra versão (ex.: do Violão com a Guitarra no topo): pergunta antes de trocar a versão,
// em vez de cortar os valores nas faixas da versão escolhida. Devolve false se o músico desistir.
async function matchBankModel(model) {
  if (!P.MODELS[model] || model === state.model) return true;
  const bank = P.MODELS[model].name, cur = P.MODELS[state.model].name;
  const real = state.client?.connected && !(state.client instanceof SimClient);
  const choice = await ask(t("Banco de outra versão"),
    `<p>${t("Este banco é da {bank}, mas no topo está escolhida a {cur}. Carregado assim, os valores seriam cortados nas faixas da {cur}.", { bank, cur })}</p>
     ${real ? `<p class="hint">${t("O pedal conectado está configurado como {cur}: só salve nele se ele for mesmo uma {bank}.", { bank, cur })}</p>` : ""}`,
    null, [{ value: "cancel", label: t("Cancelar") }, { value: "switch", label: t("Trocar para {bank} e carregar", { bank }), primary: true }]);
  if (choice !== "switch") { toast(t("Nada foi carregado.")); return false; }
  $(`#model [data-model="${model}"]`).click();
  return true;
}
async function loadBankIntoEditor(raw, from, model) {
  if (!(await matchBankModel(model))) return;
  const bank = P.decodeBank(raw);
  const before = snapshot();
  P.SLOTS.forEach((s) => applyParams(s, bank[s]));
  document.querySelector('[data-tab="editor"]').click();
  toast(from === "backup" ? t("Banco do backup carregado no editor (e ao vivo). Clique em “Salvar no pedal” para gravar.") : t("Banco do arquivo carregado no editor (e ao vivo). Clique em “Salvar no pedal” para gravar."), { action: { label: t("Desfazer"), run: () => restoreSnapshot(before) } });
}
$("#bkImport").addEventListener("change", async (e) => {
  try {
    const d = JSON.parse(await e.target.files[0].text());
    const hasSlots = P.SLOTS.every((s) => d?.[s] && typeof d[s] === "object");
    if (!(typeof d?.hex === "string" || (d?.kind === "bank" && hasSlots) || hasSlots)) throw new Error(t("não é um backup de presets (use o arquivo baixado na aba Backup)"));
    const model = P.MODELS[d.model] ? d.model : undefined; // arquivos antigos não dizem a versão
    const raw = typeof d.hex === "string" ? bytesOf(d.hex) : P.encodeBank(d, null, model);
    if (raw.length !== P.BANK_BYTES || raw.some((b) => Number.isNaN(b))) throw new Error(t("o banco do arquivo está incompleto"));
    await loadBankIntoEditor(raw, "arquivo", model);
  } catch (err) { toast(t("Arquivo inválido: {err}", { err: tr(err.message) }), true); }
  e.target.value = "";
});

// ------------------------------------------------------------------ log
const logLines = [];
function addLog({ dir, text, t }) { // t = hora
  logLines.push({ dir, line: `${new Date(t).toLocaleTimeString(locale())}.${String(t % 1000).padStart(3, "0")} ${dir === "out" ? "→" : dir === "in" ? "←" : "·"} ${text}` });
  if (logLines.length > 500) logLines.shift();
  if (!$("#tab-log").hidden) renderLog();
}
function renderLog() {
  const el = $("#log");
  el.innerHTML = logLines.map((l) => `<span class="${l.dir}">${esc(l.line)}</span>`).join("\n");
  el.scrollTop = el.scrollHeight;
}
$("#logClear").addEventListener("click", () => { logLines.length = 0; renderLog(); });

// ------------------------------------------------------------------ afinador
const tuner = new Tuner(onPitch);
tuner.range = P.MODELS[state.model].tunerRange;
function fillTunings() {
  const sel = $("#tunPreset"), prev = sel.value;
  sel.innerHTML = Object.keys(TUNINGS[state.model]).map((k) => `<option value="${esc(k)}">${esc(t(k))}</option>`).join("");
  if (TUNINGS[state.model][prev]) sel.value = prev;
  renderTunerStrings();
}
function renderTunerStrings() {
  const notes = TUNINGS[state.model][$("#tunPreset").value] || [];
  $("#tunStrings").innerHTML = notes.map((n) => `<span data-n="${n}">${n.replace(/\d/, "")}<small>${n.slice(-1)}</small></span>`).join("");
}
function onPitch(hz) {
  const a4 = +$("#tunA4").value || 440;
  if (!hz) { $("#tunNeedle").style.opacity = .3; return; }
  const notes = TUNINGS[state.model][$("#tunPreset").value] || [];
  // mira a corda da afinação mais próxima; se nenhuma estiver perto, mostra a nota cromática
  let target = null, best = Infinity;
  for (const n of notes) { const d = Math.abs(1200 * Math.log2(hz / freqOf(n, a4))); if (d < best) { best = d; target = n; } }
  let name, cents;
  if (target && best < 150) { name = target; cents = Math.round(1200 * Math.log2(hz / freqOf(target, a4))); }
  else ({ name, cents } = noteFromFreq(hz, a4));
  const inTune = Math.abs(cents) <= 4;
  $("#tunNote").textContent = name.replace(/\d/, "");
  $("#tunNote").classList.toggle("in", inTune);
  $("#tunNote").classList.remove("idle");
  $("#tunCents").textContent = `${hz.toFixed(1)} Hz · ${cents > 0 ? "+" : ""}${cents} cents ${inTune ? "· " + t("afinado") : cents < 0 ? "· " + t("aperte") : "· " + t("afrouxe")}`;
  $("#tunNeedle").style.opacity = 1;
  $("#tunNeedle").style.left = `${50 + Math.max(-50, Math.min(50, cents))}%`;
  $$("#tunStrings span").forEach((s) => s.classList.toggle("hit", s.dataset.n === name && inTune));
}
$("#tunPreset").addEventListener("change", renderTunerStrings);
$("#tunStart").addEventListener("click", async () => {
  if (tuner.running) { tuner.stop(); $("#tunStart").textContent = t("Começar a ouvir"); return; }
  try {
    $("#tunStart").textContent = t("Parar");
    await tuner.start($("#tunInput").value);
    if (!tuner.stream) return; // parado (ou trocou de aba) enquanto o Windows pedia o microfone
    const devs = await tuner.devices();
    let cur = $("#tunInput").value;
    $("#tunInput").innerHTML = `<option value="">${t("Padrão do sistema")}</option>` + devs.map((d) => `<option value="${esc(d.deviceId)}">${esc(d.label || t("Entrada"))}</option>`).join("");
    // O CUBE Baby aparece como "Linha (USB-Audio)": usa ele sem o músico precisar procurar.
    const pedal = devs.find((d) => /usb-?audio|cube/i.test(d.label));
    if (!cur && pedal) { cur = pedal.deviceId; await tuner.start(cur); }
    $("#tunInput").value = cur;
  } catch (e) { tuner.stop(); $("#tunStart").textContent = t("Começar a ouvir"); toast(t("Sem acesso ao áudio: {err}", { err: e.message }), true); }
});
$("#tunInput").addEventListener("change", () => { if (tuner.stream) tuner.start($("#tunInput").value); });

// ------------------------------------------------------------------ gabinetes (IR própria)
// Guarda por gabinete: original (a 1ª leitura, nunca sobrescrita), atual (última leitura ou gravação) e nome.
// O Simular tem a sua própria gaveta: IR de mentira nunca vira "original" do pedal de verdade.
const irKey = () => (state.client instanceof SimClient && state.client.connected ? "ir.sim" : "ir");
const irStore = () => store.get(irKey(), {});
const irSave = (all) => store.set(irKey(), all);
const irMemAll = { ir: {}, "ir.sim": {} }; // setores lidos nesta sessão: cab → Uint8Array
const irMem = new Proxy({}, { get: (_, k) => irMemAll[irKey()][k], set: (_, k, v) => ((irMemAll[irKey()][k] = v), true) });
function irSector(cab) {
  if (irMem[cab]) return irMem[cab];
  const s = irStore()[cab]?.current;
  return s ? IR.fromB64(s) : null;
}
function irRemember(cab, sector, name) {
  const all = irStore();
  const cur = all[cab] || {};
  const b64 = IR.toB64(sector);
  all[cab] = { ...cur, original: cur.original || b64, originalAt: cur.originalAt || Date.now(), current: b64, name: name ?? cur.name ?? "De fábrica", at: Date.now(), unsure: false };
  irSave(all);
  irMem[cab] = sector;
}
function irCurve(samples) {
  const pts = IR.response(samples, 72);
  const top = Math.max(...pts.map((p) => p.db));
  const W = 240, H = 72, lo = -36;
  const xy = pts.map((p, i) => [(i / (pts.length - 1)) * W, Math.max(0, Math.min(H, ((top - p.db) / -lo) * H))]);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  return `<svg class="ircurve" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <line x1="${W * 0.36}" x2="${W * 0.36}" y1="0" y2="${H}"/><line x1="${W * 0.72}" x2="${W * 0.72}" y1="0" y2="${H}"/>
    <path class="area" d="${line}L${W} ${H}L0 ${H}Z"/><path class="ln" d="${line}"/></svg>
    <div class="irscale" aria-hidden="true"><span>${t("graves")}</span><span>${t("médios")}</span><span>${t("agudos")}</span></div>`;
}
const irReady = () => P.MODELS[state.model].verified;
function irConnected() {
  if (!state.client?.connected) { toast(t("Conecte o pedal para ler ou trocar os gabinetes."), { kind: "err", action: { label: t("Conectar"), run: () => connect() } }); return false; }
  if (!(state.client instanceof SimClient) && !/cube/i.test(state.client.name || "")) {
    toast(t("O aparelho respondeu como “{name}”, não como CUBE Baby. Por segurança, nada foi gravado.", { name: state.client.name }), true);
    return false;
  }
  return true;
}
function renderCabsTab() {
  renderCabLib();
  const ok = irReady();
  $("#irBlocked").hidden = ok;
  $("#irBlocked").textContent = ok ? "" : t("Troca de IR liberada só na Guitarra por enquanto: o endereço dos gabinetes do {name} ainda não foi conferido num pedal real.", { name: P.MODELS[state.model].name });
  $("#irReadAll").disabled = !ok;
  const all = irStore();
  const cur = state.edit[state.slot].cabinet;
  $("#irGrid").innerHTML = [1, 2, 3, 4, 5, 6, 7, 8].map((cab) => {
    const sec = irSector(cab);
    const info = all[cab];
    const parsed = sec ? IR.parseSector(sec) : null;
    const custom = info && info.original && (info.unsure || (info.current && info.original !== info.current));
    return `<article class="ircard${cur === cab ? " live" : ""}" style="--i:${cab - 1}">
      <header><h3>${t("Gabinete {n}", { n: cab })}</h3>${cur === cab ? `<span class="here">${t("no {slot}", { slot: state.slot })}</span>` : ""}</header>
      <p class="irname">${sec ? (custom ? `<b>${esc(t(info.name))}</b>` : t("De fábrica")) : t("Ainda não lido")}</p>
      ${custom && info.lib && CABS.find((x) => x.id === info.lib) ? `<div class="irthumb" aria-hidden="true">${cabSvg(CABS.find((x) => x.id === info.lib), "t" + cab)}</div>` : ""}
      <div class="irplot">${parsed && !parsed.blank ? irCurve(parsed.samples) : `<div class="irempty">${parsed?.blank ? t("setor vazio") : t("Leia do pedal para ver a curva")}</div>`}</div>
      <p class="irsafe">${info?.original ? `${SAFE_ICON} ${t("original guardado")}` : "&nbsp;"}</p>
      <footer>
        <button class="btn small" data-ir="swap" data-cab="${cab}" ${ok ? "" : "disabled"}>${t("Trocar…")}</button>
        <button class="btn small ghost" data-ir="use" data-cab="${cab}" title="${t("Usar o Gabinete {n} no Preset {slot}", { n: cab, slot: state.slot })}">${t("Usar")}</button>
        ${sec ? `<button class="icon-btn" data-ir="wav" data-cab="${cab}" aria-label="${t("Baixar a IR do Gabinete {n} em WAV", { n: cab })}" title="${t("Baixar WAV")}">${DL_ICON}</button>` : ""}
        ${custom && ok ? `<button class="btn small ghost" data-ir="restore" data-cab="${cab}">${t("Restaurar original")}</button>` : ""}
      </footer>
    </article>`;
  }).join("");
}
const SAFE_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 3l7 3v6c0 4-3 7.5-7 9-4-1.5-7-5-7-9V6z M9 12l2 2 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>';
const DL_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Tela de progresso: gravar na flash não pode ser interrompido.
function irBusy(title) {
  $("#irBusyTitle").textContent = t(title);
  $("#irBusy").hidden = false;
  $$("header.top, nav.tabs, main").forEach((el) => (el.inert = true)); // nada de mexer no pedal no meio da gravação
  $("#irBusy").focus();
  refreshButtons();
  return {
    step: (text, frac) => { $("#irBusyStep").textContent = t(text); $("#irBusyBar").style.transform = `scaleX(${Math.max(0.02, frac)})`; },
    done: () => { $("#irBusy").hidden = true; $$("header.top, nav.tabs, main").forEach((el) => (el.inert = false)); refreshButtons(); },
  };
}
const STEP_TEXT = { apagando: "Apagando o setor do gabinete…", gravando: "Gravando a IR nova…", conferindo: "Conferindo o que foi gravado…" };

async function irRead(cab, ui, base = 0, share = 1) {
  const sec = await state.client.readIrSector(cab, (f) => ui?.step(t("Lendo o Gabinete {n}…", { n: cab }), base + f * share));
  irRemember(cab, sec);
  return sec;
}
// Faz o pedal recarregar da flash o gabinete do preset ativo (troca e volta o knob IR CAB).
async function reloadCabinet() {
  const cab = state.edit[state.slot].cabinet;
  await state.client.writeLive(state.slot, "cabinet", cab === 1 ? 2 : 1);
  await new Promise((r) => setTimeout(r, 350));
  await state.client.writeLive(state.slot, "cabinet", cab);
}

async function irWrite(cab, sector, name, verb) {
  if (pedalBusy()) throw new Error(t("outra operação com o pedal ainda está em andamento"));
  await flushDone();
  const ui = irBusy(t(verb === "Restaurando" ? "Restaurando o Gabinete {n}" : "Gravando o Gabinete {n}", { n: cab }));
  const slot = state.slot;
  try {
    // 1) backup: sem o original guardado, não grava
    if (!irStore()[cab]?.original) await irRead(cab, ui, 0, 0.25);
    // 2) apagar, gravar e conferir
    let ok;
    try {
      ok = await state.client.writeIrSector(cab, sector, (step, f) => ui.step(STEP_TEXT[step], 0.25 + 0.75 * ({ apagando: 0, gravando: 0.1, conferindo: 0.75 }[step] + f * ({ apagando: 0.1, gravando: 0.65, conferindo: 0.25 }[step]))));
    } catch (e) {
      // parou no meio: o setor pode ter ficado apagado ou pela metade. Registra para "Restaurar original" aparecer.
      try { irRemember(cab, await state.client.readIrSector(cab), "Gravação interrompida"); }
      catch { const all = irStore(); if (all[cab]) { all[cab].unsure = true; irSave(all); } }
      throw e;
    }
    irRemember(cab, sector, name);
    if (!ok) {
      // o que ficou lá é desconhecido: guarda a leitura real
      try { irRemember(cab, await state.client.readIrSector(cab), "Gravação incompleta"); } catch { /* fica o registro anterior */ }
      throw new Error(t("o que voltou do pedal não é igual ao que foi gravado"));
    }
    if (state.slot === slot && state.edit[slot].cabinet === cab) await reloadCabinet();
    return true;
  } finally { ui.done(); renderCabsTab(); }
}

$("#irReadAll").addEventListener("click", async () => {
  if (!irConnected() || pedalBusy()) return;
  await flushDone();
  const ui = irBusy("Lendo os gabinetes");
  try {
    for (let cab = 1; cab <= 8; cab++) await irRead(cab, ui, (cab - 1) / 8, 1 / 8);
    toast(t("Os 8 gabinetes foram lidos e os originais estão guardados no app."), { kind: "ok" });
  } catch (e) { toast(t("Não consegui ler os gabinetes: {err}.", { err: tr(e.message) }), true); }
  finally { ui.done(); renderCabsTab(); }
});

// Backup em arquivo: os originais (setores inteiros) para guardar fora do app.
$("#irExport").addEventListener("click", () => {
  const all = irStore();
  const cabs = Object.fromEntries(Object.entries(all).filter(([, v]) => v.original).map(([k, v]) => [k, { original: v.original, originalAt: v.originalAt, current: v.current, name: v.name }]));
  if (!Object.keys(cabs).length) return toast(t("Ainda não há originais guardados. Use “Ler os 8 do pedal” primeiro."), true);
  download(`cube-baby-gabinetes-${new Date().toISOString().slice(0, 10)}.json`, { app: "aurora-rig", kind: "ir-backup", format: "setor 4096 bytes base64", cabs });
});
$("#irImport").addEventListener("change", async (e) => {
  try {
    const data = JSON.parse(await e.target.files[0].text());
    if (data.kind !== "ir-backup" || !data.cabs) throw new Error(t("não é um backup de gabinetes do Aurora RIG"));
    const all = irStore();
    let n = 0, skipped = 0;
    for (const [k, v] of Object.entries(data.cabs)) {
      const cab = +k;
      const okSec = (b) => { try { return typeof b === "string" && IR.fromB64(b).length === IR.IR_SECTOR; } catch { return false; } };
      if (!(cab >= 1 && cab <= 8) || !okSec(v.original)) continue;
      if (v.current && !okSec(v.current)) v.current = null;
      if (all[cab]?.original && all[cab].original !== v.original) { skipped++; continue; } // o original já guardado nunca é trocado
      all[cab] = { ...(all[cab] || {}), original: v.original, originalAt: v.originalAt || Date.now(), current: all[cab]?.current || v.current || v.original, name: all[cab]?.name || v.name || "De fábrica" };
      n++;
    }
    irSave(all);
    renderCabsTab();
    toast(t("{n} original(is) importado(s).", { n }) + (skipped ? " " + t("{n} não foram trocados porque o app já guarda um original diferente para esse gabinete (outro pedal?).", { n: skipped }) : ""), { kind: skipped ? "err" : "ok" });
  } catch (err) { toast(t("Não importou: {err}.", { err: tr(err.message) }), true); }
  e.target.value = "";
});

// ---- base de gabinetes: IRs geradas por curva, com desenho próprio
let cabSize = "all";
const cabIrCache = {};
const cabIr = (c) => (cabIrCache[c.id] ??= makeIr(c.curve));
function renderCabLib() {
  const list = CABS.filter((c) => c.model === state.model);
  const sizes = ["all", ...new Set(list.map((c) => c.size))];
  if (!sizes.includes(cabSize)) cabSize = "all";
  $("#cablibSize").innerHTML = list.length > 1 ? sizes.map((z) => `<button role="radio" data-size="${z}" aria-checked="${z === cabSize}">${z === "all" ? t("Todos") : z}<small>${z === "all" ? list.length : list.filter((c) => c.size === z).length}</small></button>`).join("") : "";
  const ok = irReady();
  const used = Object.fromEntries(Object.entries(irStore()).filter(([, v]) => v.lib).map(([k, v]) => [v.lib, k]));
  $("#cablib").innerHTML = list.length ? list.filter((c) => cabSize === "all" || c.size === cabSize).map((c, i) => `
    <article class="cabcard" style="--i:${i}">
      <div class="cabart">${cabSvg(c)}<span class="cabsize">${c.size}</span>
        <button class="icon-btn cabdl" data-cl="wav" data-id="${c.id}" aria-label="${esc(t("Baixar {name} em WAV", { name: c.name }))}" title="${t("Baixar WAV")}">${DL_ICON}</button></div>
      <div class="cabinfo">
        <h3>${esc(c.name)}${used[c.id] ? `<span class="here">${t("no Gab. {n}", { n: used[c.id] })}</span>` : ""}</h3>
        <p class="ref">${esc(tr(c.ref))}</p>
        <p class="meta">${esc(tr(c.speaker))} · ${esc(t(c.back === "aberta" ? "caixa aberta" : "caixa fechada"))}</p>
        <p class="desc">${esc(t(c.desc))}</p>
        <div class="irplot mini">${irCurve(cabIr(c))}</div>
        <footer>
          <button class="btn small" data-cl="listen" data-id="${c.id}" ${ok ? "" : "disabled"}>${t("Ouvir no pedal")}</button>
          <button class="btn small primary-soft" data-cl="write" data-id="${c.id}" ${ok ? "" : "disabled"}>${t("Gravar em…")}</button>
        </footer>
      </div>
    </article>`).join("") : `<p class="hint">${t("Ainda não há gabinetes prontos para {model}.", { model: esc(t(P.MODELS[state.model].label)) })}</p>`;
}
$("#cablibSize").addEventListener("click", (e) => {
  const b = e.target.closest("[data-size]");
  if (!b) return;
  cabSize = b.dataset.size;
  renderCabLib();
});
$("#cablib").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-cl]");
  if (!b) return;
  const c = CABS.find((x) => x.id === b.dataset.id);
  const ir = cabIr(c);
  if (b.dataset.cl === "wav") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([IR.encodeWav(ir)], { type: "audio/wav" }));
    a.download = `aurora-rig-${c.id}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return;
  }
  if (!irConnected()) return;
  if (b.dataset.cl === "listen") {
    await pedalOp(() => busy(b, async () => {
      try {
        await flushDone();
        if (state.edit[state.slot].irSection === 0) setParam("irSection", 1);
        await state.client.auditionIr(ir, 0.5);
        toast(t("Tocando {name} no pedal, sem gravar. Girar o IR CAB ou voltar volta ao gabinete gravado.", { name: c.name }), { kind: "ok", action: { label: t("Voltar"), run: () => pedalOp(async () => { try { await reloadCabinet(); } catch { /* o próximo giro recarrega */ } }) } });
      } catch (err) { toast(t("Não tocou: {err}.", { err: tr(err.message) }), true); }
    }));
    return;
  }
  // gravar: escolher o gabinete de destino
  const all = irStore();
  const cur = state.edit[state.slot].cabinet;
  const choice = await ask(t("Gravar {name}", { name: c.name }), `
    <p>${t("Em qual gabinete? A IR que está lá sai do pedal; o original fica guardado no app para restaurar.")}</p>
    <div class="cabpick" role="radiogroup" aria-label="${t("Gabinete de destino")}">
      ${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<label><input type="radio" name="cabdest" value="${n}" ${n === (cur || 8) ? "checked" : ""}><span><b>${n}</b><small>${esc(all[n]?.name && all[n].original !== all[n].current ? t(all[n].name) : all[n] ? t("de fábrica") : t("não lido"))}</small></span></label>`).join("")}
    </div>`, null, [{ value: "cancel", label: t("Cancelar") }, { value: "ok", label: t("Gravar"), primary: true }]);
  if (choice !== "ok") return;
  const dest = +($("#dlg input[name=cabdest]:checked")?.value || 0);
  if (!dest) return;
  const old = irSector(dest);
  const op = old ? IR.parseSector(old) : null;
  const header = op && !op.blank ? { presence: op.presence, volume: op.volume } : { presence: [1, 0, 0, 0], volume: 0.5 };
  try {
    await irWrite(dest, IR.buildSector(ir, header), c.name, "Gravando");
    const s2 = irStore(); s2[dest].lib = c.id; irSave(s2);
    renderCabsTab();
    toast(t("{name} gravado no Gabinete {n} e conferido.", { name: c.name, n: dest }), { kind: "ok", action: state.edit[state.slot].cabinet === dest ? undefined : { label: t("Usar agora"), run: () => { setParam("cabinet", dest); renderCabsTab(); } } });
  } catch (err) { toast(t("A gravação falhou: {err}. O original está guardado: use “Restaurar original”.", { err: tr(err.message) }), true); }
});

let irTarget = 0;
$("#irGrid").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-ir]");
  if (!b) return;
  const cab = +b.dataset.cab;
  const act = b.dataset.ir;
  if (act === "use") { setParam("cabinet", cab); if (state.edit[state.slot].irSection === 0) setParam("irSection", 1); renderCabsTab(); toast(t("Preset {slot} agora usa o Gabinete {n}.", { slot: state.slot, n: cab }), { kind: "ok" }); return; }
  if (act === "wav") {
    const sec = irSector(cab);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([IR.encodeWav(IR.parseSector(sec).samples)], { type: "audio/wav" }));
    a.download = `cube-baby-gabinete-${cab}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return;
  }
  if (!irConnected()) return;
  if (act === "swap") { irTarget = cab; $("#irFile").value = ""; $("#irFile").click(); return; }
  if (act === "restore") {
    const info = irStore()[cab];
    const go = await ask(t("Restaurar o Gabinete {n}?", { n: cab }), `<p>${t("Volta a IR que estava no pedal antes da troca (guardada em {when}). A IR “{name}” sai do pedal.", { when: new Date(info.originalAt).toLocaleString(locale()), name: esc(t(info.name)) })}</p>`, t("Restaurar"));
    if (!go) return;
    try {
      await irWrite(cab, IR.fromB64(info.original), "De fábrica", "Restaurando");
      const all = irStore(); all[cab].name = "De fábrica"; delete all[cab].lib; irSave(all); renderCabsTab();
      toast(t("Gabinete {n} restaurado e conferido.", { n: cab }), { kind: "ok" });
    } catch (err) { toast(t("Não restaurou: {err}. Tente de novo; o original continua guardado no app.", { err: tr(err.message) }), true); }
  }
});

$("#irFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  const cab = irTarget;
  if (!file || !cab) return;
  let prep;
  try { prep = IR.prepareIr(IR.decodeWav(new Uint8Array(await file.arrayBuffer()))); }
  catch (err) { toast(t("Não deu para usar “{name}”: {err}.", { name: file.name, err: tr(err.message) }), true); return; }
  const name = file.name.replace(/\.wav$/i, "");
  const old = irSector(cab);
  const oldParsed = old ? IR.parseSector(old) : null;
  const header = oldParsed && !oldParsed.blank ? { presence: oldParsed.presence, volume: oldParsed.volume } : { presence: [1, 0, 0, 0], volume: 0.5 };
  const sector = IR.buildSector(prep.samples, header);
  const notes = [
    `${(prep.sampleRate / 1000).toLocaleString(locale())} kHz · ${prep.channels === 1 ? "mono" : t("{n} canais (misturados em mono)", { n: prep.channels })} · ${prep.lengthMs.toLocaleString(locale(), { maximumFractionDigits: 1 })} ms`,
    prep.cut ? t("É mais longa que os 10,7 ms do pedal: {pct}% da energia fica, o resto da cauda é cortado com final suave.", { pct: prep.keptPct }) : t("Cabe inteira no pedal."),
  ];
  let auditioned = false;
  for (;;) {
    const choice = await ask(t("Trocar o Gabinete {n}", { n: cab }), `
      <p><b>${esc(name)}</b></p>
      <div class="irplot dlgplot">${irCurve(prep.samples)}</div>
      <ul class="irnotes">${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
      <p class="hint">${auditioned ? t("<b>Tocando no pedal agora</b>, sem gravar.") + " " : ""}${t("“Ouvir no pedal” toca a IR nova no lugar do gabinete atual sem gravar nada. “Gravar” apaga e regrava o Gabinete {n};", { n: cab })} ${irStore()[cab]?.original ? t("o original já está guardado no app.") : t("antes disso o app lê e guarda o original.")}</p>`,
      null, [{ value: "cancel", label: t("Cancelar") }, { value: "listen", label: auditioned ? t("Ouvir de novo") : t("Ouvir no pedal") }, { value: "write", label: t("Gravar no Gabinete {n}", { n: cab }), primary: true }]);
    if (choice === "listen") {
      await pedalOp(async () => {
        try {
          await flushDone();
          if (state.edit[state.slot].irSection === 0) setParam("irSection", 1);
          await state.client.auditionIr(prep.samples, header.volume);
          auditioned = true;
        } catch (err) { toast(t("Não tocou: {err}.", { err: tr(err.message) }), true); }
      });
      continue;
    }
    if (choice === "write") {
      try {
        await irWrite(cab, sector, name, "Gravando");
        { const s2 = irStore(); delete s2[cab].lib; irSave(s2); renderCabsTab(); }
        toast(t("“{name}” gravado no Gabinete {n} e conferido.", { name, n: cab }) + (state.edit[state.slot].cabinet === cab ? "" : " " + t("Toque em Usar para ouvir.")), { kind: "ok", action: state.edit[state.slot].cabinet === cab ? undefined : { label: t("Usar agora"), run: () => { setParam("cabinet", cab); renderCabsTab(); } } });
      } catch (err) {
        toast(t("A gravação falhou: {err}. O original está guardado: use “Restaurar original”.", { err: tr(err.message) }), true);
      }
      return;
    }
    // cancelou: se tocou a IR nova na RAM, o pedal volta ao gabinete gravado
    if (auditioned) { try { await reloadCabinet(); } catch { /* o próximo giro do IR CAB recarrega */ } }
    return;
  }
});

// ------------------------------------------------------------------ pedaleira virtual
// Um pedal da prateleira por função, na ordem do sinal, mais o gabinete. Cada função "é dona" de
// alguns bytes do preset (o drive manda em TYPE/GAIN/TONE, a modulação no MOD…); o resto vem do padrão.
// soft: bytes que o pedal só preenche quando a função dona está vazia (ex.: o gabinete sugerido pelo drive).
const DECK_ROLES = {
  guitar: [
    { id: "drive", label: "Drive", hint: "drive, fuzz ou distorção", kinds: ["drive", "fuzz", "dist"], sec: "toneSection", own: ["type", "gain", "tone", "volume"], soft: ["cabinet", "reverb"] },
    { id: "mod", label: "Modulação", hint: "chorus, phaser ou vibe", kinds: ["mod"], sec: "delaySection", own: ["modulation"] },
    { id: "space", label: "Eco e reverb", hint: "delay e ambiência", kinds: ["space"], sec: "delaySection", own: ["time", "feedback", "mix", "reverb"] },
  ],
  bass: [
    { id: "comp", label: "Compressor", hint: "compressão", kinds: ["comp"], sec: "toneSection", own: ["time"], soft: ["type", "gain", "tone", "modulation", "volume", "cabinet"] },
    { id: "drive", label: "Drive e EQ", hint: "drive, fuzz ou equalizador", kinds: ["drive", "fuzz", "eq"], sec: "toneSection", own: ["type", "gain", "tone", "modulation", "volume"], soft: ["cabinet"] },
    { id: "space", label: "Ambiência", hint: "reverb e eco", kinds: ["space"], sec: "delaySection", own: ["reverb", "mix", "feedback"] },
  ],
  acoustic: [
    { id: "pre", label: "Pré e EQ", hint: "equalizador ou compressor", kinds: ["eq", "comp"], sec: "toneSection", own: ["time", "modulation", "tone", "gain", "type", "volume"], soft: ["cabinet"] },
    { id: "space", label: "Ambiência", hint: "reverb e eco", kinds: ["space"], sec: "delaySection", own: ["reverb", "mix", "feedback"] },
  ],
};
const classicById = (id) => CLASSICS.find((c) => c.id === id && c.model === state.model);
const deckAll = () => store.get("deck", {});
const deckOf = () => deckAll()[state.model]?.[state.slot] ?? {};
function deckStore(d, slot = state.slot, model = state.model) {
  const all = deckAll();
  (all[model] ??= {})[slot] = d;
  store.set("deck", all);
}
const roleOf = (c) => DECK_ROLES[state.model].find((r) => r.kinds.includes(c.kind));
const deckEmpty = (d) => !d.cab && !DECK_ROLES[state.model].some((r) => d[r.id]);

// A pedaleira → bytes do preset.
function deckParams(d) {
  const roles = DECK_ROLES[state.model];
  const out = { ...DEFAULT, mix: 0 };
  if (state.model === "guitar") out.modulation = P.MOD_OFF; else out.feedback = 0;
  const placed = roles.map((r) => ({ r, c: d[r.id] && classicById(d[r.id].id), on: d[r.id]?.on !== false })).filter((x) => x.c);
  const live = placed.filter((x) => x.on);
  const vals = (c) => P.clampParams(c.params);
  live.forEach(({ r, c }) => (r.soft || []).forEach((n) => (out[n] = vals(c)[n])));
  live.forEach(({ r, c }) => r.own.forEach((n) => (out[n] = vals(c)[n])));
  if (d.cab) out.cabinet = d.cab;
  out.irSection = 1;
  // pedal desligado no bloco do amp = footswitch do próprio bloco desligado (guarda os ajustes, como no aparelho)
  const offTone = placed.filter((x) => x.r.sec === "toneSection" && !x.on);
  if (offTone.length && !live.some((x) => x.r.sec === "toneSection")) {
    offTone.forEach(({ r, c }) => r.own.forEach((n) => (out[n] = vals(c)[n])));
    out.toneSection = 0;
  } else out.toneSection = 1;
  out.delaySection = live.some((x) => x.r.sec === "delaySection") ? 1 : 0;
  return out;
}

function cabInfo(n) {
  const s = irStore()[n];
  const custom = s && s.original && s.current && s.original !== s.current;
  const lib = custom && s.lib && CABS.find((x) => x.id === s.lib);
  return { name: lib ? lib.name : custom ? t(s.name) : t("de fábrica"), lib };
}
const GENERIC_CAB = (n) => `<svg class="cabsvg" viewBox="0 0 120 110" aria-hidden="true">
  <rect x="4" y="4" width="112" height="102" rx="8" fill="#1d1f23" stroke="#3a3e45" stroke-width="2"/>
  <rect x="14" y="14" width="92" height="82" rx="4" fill="#26292e"/>
  <circle cx="60" cy="55" r="32" fill="rgb(0 0 0 / .3)"/><circle cx="60" cy="55" r="10" fill="rgb(0 0 0 / .3)"/>
  <text x="60" y="61" text-anchor="middle" font-size="18" font-weight="700" fill="#c9ced6">${n}</text></svg>`;

const SWAP_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 7h12l-3-3M17 17H5l3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const X_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const deckCable = (i) => `<svg class="cable" viewBox="0 0 64 40" aria-hidden="true"><path d="M0 20 C16 ${i % 2 ? 34 : 6}, 30 ${i % 2 ? 6 : 34}, 64 20"/></svg>`;

let deckKey = "";
function renderDeck() {
  const d = deckOf();
  $("#deckSlot").textContent = `Preset ${state.slot}`;
  const L = (r) => ({ label: t(r.label), hint: t(r.hint) });
  const key = state.model + state.slot + JSON.stringify(d) + JSON.stringify(irStore());
  if (key !== deckKey) {
    deckKey = key;
    const roles = DECK_ROLES[state.model];
    const pedal = (r) => {
      const x = d[r.id], c = x && classicById(x.id);
      if (!c) {
        return `<div class="dslot" data-role="${r.id}">
          <button class="dempty" data-deck-pick="${r.id}" aria-label="${esc(t("Escolher {label}: {hint}", L(r)))}">
            <span class="plus" aria-hidden="true">+</span><b>${esc(L(r).label)}</b><small>${esc(L(r).hint)}</small></button>
          <span class="dlabel">${state.model === "guitar" && r.id === "drive" ? t("vazio: amp limpo") : t("vazio")}</span></div>`;
      }
      const [ink, ink2] = inkFor(c.color), on = x.on !== false;
      const a = (n) => Math.round(-135 + (P.clampParams(c.params)[n] / P.PARAM_MAX[n]) * 270);
      return `<div class="dslot" data-role="${r.id}">
        <div class="mini dk${on ? "" : " off"}" style="--c:${c.color};--ink:${ink};--ink-2:${ink2};--i:0">
          <span class="box">
            <span class="dots" aria-hidden="true">${SHELF_DOTS[state.model].map((n) => `<i style="--a:${a(n)}deg"></i>`).join("")}</span>
            <span class="name">${esc(c.name)}</span>
            <span class="ref">${esc(c.ref)}</span>
            <button class="foot dfoot" data-deck-foot="${r.id}" aria-pressed="${on}" aria-label="${esc(on ? t("{name} ligado: pisar para desligar", { name: c.name }) : t("{name} desligado: pisar para ligar", { name: c.name }))}">
              <i class="led"></i><span class="metal"></span></button>
          </span>
        </div>
        <span class="dlabel">${esc(L(r).label)}${on ? "" : " · " + t("desligado")}</span>
        <span class="dacts">
          <button class="icon-btn" data-deck-pick="${r.id}" aria-label="${esc(t("Trocar {name}", { name: c.name }))}" title="${t("Trocar")}">${SWAP_ICON}</button>
          <button class="icon-btn" data-deck-rm="${r.id}" aria-label="${esc(t("Tirar {name} da pedaleira", { name: c.name }))}" title="${t("Tirar")}">${X_ICON}</button>
        </span></div>`;
    };
    const cabN = d.cab || 0;
    const sugg = deckParams({ ...d, cab: 0 }).cabinet;
    const ci = cabN ? cabInfo(cabN) : null;
    const cab = `<div class="dslot cabslot" data-role="cab">
      <button class="dcab${cabN ? "" : " auto"}" data-deck-cab aria-label="${cabN ? t("Gabinete: Gabinete {n}, {name}. Trocar", { n: cabN, name: esc(ci.name) }) : t("Gabinete: automático, Gabinete {n}. Trocar", { n: sugg })}">
        ${cabN ? (ci.lib ? cabSvg(ci.lib, "dk" + cabN) : GENERIC_CAB(cabN)) : GENERIC_CAB(sugg)}
      </button>
      <span class="dlabel">${cabN ? `${t("Gab. {n}", { n: cabN })} · ${esc(ci.name)}` : `${t("Gab. {n}", { n: sugg })} · ${t("automático")}`}</span></div>`;
    $("#deckBoard").innerHTML = `<div class="jack" aria-hidden="true"><i></i><span>${t("Instrumento")}</span></div>
      ${roles.map((r, i) => deckCable(i) + pedal(r)).join("")}
      ${deckCable(roles.length)}${cab}${deckCable(roles.length + 1)}
      <div class="jack" aria-hidden="true"><i></i><span>${t("Saída")}</span></div>`;
  }
  // a pedaleira está tocando? (se os knobs mudaram depois, avisa e oferece aplicar de novo)
  const empty = deckEmpty(d);
  const synced = !empty && sameParams(state.edit[state.slot], deckParams(d));
  $("#deckState").textContent = empty ? "" : synced ? t("● tocando no Preset {slot}", { slot: state.slot }) : t("O Preset {slot} mudou depois", { slot: state.slot });
  $("#deckState").classList.toggle("warn", !empty && !synced);
  $("#deckReapply").hidden = empty || synced;
  $("#deckClear").hidden = empty;
}

// Toda mudança na tábua vai ao pedal na hora, com Desfazer.
function deckApply(d, msg) {
  const before = snapshot(), prev = deckOf();
  deckStore(d);
  const slot = state.slot;
  applyParams(slot, deckParams(d));
  const where = state.client?.connected ? "" : " " + t("Conecte e salve para levar ao pedal.");
  toast(`${msg}${where}`, { kind: "ok", action: { label: t("Desfazer"), run: ((sl, md) => () => { deckStore(prev, sl, md); restoreSnapshot(before); })(state.slot, state.model) } });
}
function deckPlace(c, { stomp = true } = {}) {
  const r = roleOf(c);
  if (!r) return toast(t("{name} não tem lugar na pedaleira desta versão.", { name: c.name }));
  const d = { ...deckOf(), [r.id]: { id: c.id, on: true } };
  deckApply(d, t("{name} entrou como {label} no Preset {slot}.", { name: c.name, label: t(r.label), slot: state.slot }));
  if (stomp) {
    const el = $(`#deckBoard [data-role="${r.id}"] .mini`);
    el?.classList.add("stomped");
  }
}

async function deckPick(roleId) {
  const r = DECK_ROLES[state.model].find((x) => x.id === roleId);
  const cur = deckOf()[roleId]?.id;
  const list = CLASSICS.filter((c) => c.model === state.model && r.kinds.includes(c.kind));
  const html = `<p class="hint">${esc(t(r.label))}: ${esc(t(r.hint))}. ${t("O resto da pedaleira continua como está.")}</p>
    <div class="dpick" role="radiogroup" aria-label="${esc(t(r.label))}">
      ${list.map((c) => `<label style="--c:${c.color}"><input type="radio" name="dpick" value="${c.id}" ${c.id === cur ? "checked" : ""}>
        <i class="sw" aria-hidden="true"></i><span><b>${esc(c.name)}</b><small>${esc(tr(c.ref))}</small></span></label>`).join("")}
      <label class="none"><input type="radio" name="dpick" value="" ${cur ? "" : "checked"}><i class="sw" aria-hidden="true"></i><span><b>${t("Nenhum")}</b><small>${t("espaço vazio")}</small></span></label>
    </div>`;
  const dlg = await ask(t("Escolher {label}", { label: t(r.label).toLowerCase() }), html, t("Colocar na pedaleira"));
  if (!dlg) return;
  const id = $("input[name=dpick]:checked", dlg)?.value ?? "";
  if (id === (cur ?? "")) return;
  const d = { ...deckOf() };
  if (!id) { delete d[roleId]; return deckApply(d, t("{name} saiu da pedaleira.", { name: t(r.label) })); }
  deckPlace(classicById(id));
}
async function deckPickCab() {
  const d = deckOf();
  const sugg = deckParams({ ...d, cab: 0 }).cabinet;
  const opt = (n) => {
    const info = n ? cabInfo(n) : null;
    return `<label><input type="radio" name="dcab" value="${n}" ${(d.cab || 0) === n ? "checked" : ""}>
      <span><b>${n ? t("Gabinete {n}", { n }) : t("Automático")}</b><small>${n ? esc(info.name) : t("o do drive (Gab. {n})", { n: sugg })}</small></span></label>`;
  };
  const html = `<p class="hint">${t("Os nomes vêm da aba Gabinetes: se você gravou uma caixa da base num gabinete, ela aparece aqui.")}</p>
    <div class="dpick cabpick2" role="radiogroup" aria-label="${t("Gabinete")}">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map(opt).join("")}</div>`;
  const dlg = await ask(t("Escolher gabinete"), html, t("Usar este"));
  if (!dlg) return;
  const n = +($("input[name=dcab]:checked", dlg)?.value ?? 0);
  if (n === (d.cab || 0)) return;
  deckApply({ ...d, cab: n }, n ? t("Gabinete {n} na pedaleira do Preset {slot}.", { n, slot: state.slot }) : t("Gabinete automático (o do drive)."));
}

$("#deckBoard").addEventListener("click", (e) => {
  const pick = e.target.closest("[data-deck-pick]");
  if (pick) return deckPick(pick.dataset.deckPick);
  if (e.target.closest("[data-deck-cab]")) return deckPickCab();
  const rm = e.target.closest("[data-deck-rm]");
  if (rm) {
    const d = { ...deckOf() }, c = classicById(d[rm.dataset.deckRm]?.id);
    delete d[rm.dataset.deckRm];
    return deckApply(d, t("{name} saiu da pedaleira.", { name: c?.name ?? "Pedal" }));
  }
  const foot = e.target.closest("[data-deck-foot]");
  if (foot) {
    const id = foot.dataset.deckFoot, d = { ...deckOf() }, x = d[id];
    const on = x.on === false;
    d[id] = { ...x, on };
    deckStore(d);
    applyParams(state.slot, deckParams(d)); // pisar não pede Desfazer: é só pisar de novo
    $(`#deckBoard [data-role="${id}"] .mini`)?.classList.add("stomped");
  }
});
$("#deckClear").addEventListener("click", () => {
  const before = snapshot(), prev = deckOf();
  deckStore({});
  renderDeck();
  toast(t("Pedaleira do Preset {slot} esvaziada. O som do preset não mudou.", { slot: state.slot }), { action: { label: t("Desfazer"), run: ((sl, md) => () => { deckStore(prev, sl, md); restoreSnapshot(before); })(state.slot, state.model) } });
});
$("#deckReapply").addEventListener("click", () => deckApply(deckOf(), t("Pedaleira aplicada de novo no Preset {slot}.", { slot: state.slot })));

// Arrastar da prateleira: a tábua acende o lugar certo para aquele tipo de pedal.
let dragRole = "";
$("#shelf").addEventListener("dragstart", (e) => {
  const b = e.target.closest(".mini");
  if (!b) return;
  const c = classicById(b.dataset.classic), r = c && roleOf(c);
  if (!r) return e.preventDefault();
  dragRole = r.id;
  e.dataTransfer.setData("text/plain", c.id);
  e.dataTransfer.effectAllowed = "copy";
  $("#deckBoard").classList.add("dragging");
  $(`#deckBoard [data-role="${r.id}"]`)?.classList.add("target");
});
$("#shelf").addEventListener("dragend", () => {
  dragRole = "";
  $("#deckBoard").classList.remove("dragging", "over");
  $$("#deckBoard .target").forEach((x) => x.classList.remove("target"));
});
$("#deckBoard").addEventListener("dragover", (e) => {
  if (!dragRole) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
  $("#deckBoard").classList.add("over");
});
$("#deckBoard").addEventListener("dragleave", (e) => { if (!$("#deckBoard").contains(e.relatedTarget)) $("#deckBoard").classList.remove("over"); });
$("#deckBoard").addEventListener("drop", (e) => {
  e.preventDefault();
  const c = classicById(e.dataTransfer.getData("text/plain"));
  $("#deckBoard").classList.remove("over", "dragging");
  if (c) deckPlace(c);
});

// ------------------------------------------------------------------ abas
$(".tabs").addEventListener("keydown", (e) => {
  const tabs = $$(".tabs [role=tab]"), i = tabs.indexOf(document.activeElement);
  const k = { ArrowRight: 1, ArrowLeft: -1, Home: -i, End: tabs.length - 1 - i }[e.key];
  if (i < 0 || k === undefined) return;
  e.preventDefault();
  const t = tabs[(i + k + tabs.length) % tabs.length];
  t.click();
  t.focus();
});
$$(".tabs button").forEach((b) => b.addEventListener("click", () => {
  $$(".tabs button").forEach((x) => { x.setAttribute("aria-selected", x === b); x.tabIndex = x === b ? 0 : -1; });
  $$(".tab").forEach((t) => (t.hidden = t.id !== "tab-" + b.dataset.tab));
  if (b.dataset.tab === "log") renderLog();
  if (b.dataset.tab === "backup") renderBackups();
  if (b.dataset.tab === "cabs") renderCabsTab();
  if (b.dataset.tab === "library") renderLibrary();
  if (b.dataset.tab !== "tuner" && tuner.running) { tuner.stop(); $("#tunStart").textContent = t("Começar a ouvir"); }
}));

// ------------------------------------------------------------------ teclado
// Setas dentro de grupos de opção (padrão ARIA de radiogroup): uma parada de Tab por grupo.
function radioKeys(group) {
  group.addEventListener("keydown", (e) => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (!(e.key in keys)) return;
    const items = $$("[role=radio]", group);
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next = items[(i + keys[e.key] + items.length) % items.length];
    next.click();
    next.focus();
  });
}
["#slots", "#amps", "#cabs", "#model", "#picks", "#shelfKinds"].forEach((s) => radioKeys($(s)));
function rovingTabindex() {
  ["#slots", "#amps", "#cabs", "#model", "#picks", "#shelfKinds"].forEach((s) => {
    const items = $$("[role=radio]", $(s));
    const sel = items.find((b) => b.getAttribute("aria-checked") === "true") || items[0];
    items.forEach((b) => (b.tabIndex = b === sel ? 0 : -1));
  });
}
// Atalhos das ações mais frequentes: 1/2/3 trocam o preset, Ctrl+S salva.
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (!e.repeat) saveToPedal(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || $("#dlg").open || pedalBusy()) return;
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
  const slot = { 1: "A", 2: "B", 3: "C" }[e.key];
  if (slot && (!$("#tab-editor").hidden || !$("#tab-board").hidden)) { state.slot = slot; renderUnit(); }
});

// ------------------------------------------------------------------ janela do app (Windows)
// O AuroraRIG.exe abre a interface numa janela própria sem barra de título e expõe estas duas funções.
if (typeof window.janelaMinimizar === "function") {
  $("#winctl").hidden = false;
  $("#winMin").addEventListener("click", () => window.janelaMinimizar());
  $("#winClose").addEventListener("click", async () => {
    if (isDirty() && (await ask(t("Fechar o Aurora RIG?"), `<p>${t("Há alterações que ainda não foram salvas no pedal. Elas continuam guardadas no app.")}</p>`, t("Fechar"))) === null) return;
    window.janelaFechar();
  });
}

// ------------------------------------------------------------------ idioma
// Troca na hora, sem recarregar: o pedal continua conectado e nada do que está na tela se perde.
const langSel = $("#lang");
langSel.innerHTML = Object.entries(LANGS).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join("");
langSel.value = lang;
langSel.setAttribute("aria-label", t("Idioma"));
langSel.addEventListener("change", () => {
  setLang(langSel.value);
  translateStatic();
  langSel.setAttribute("aria-label", t("Idioma"));
  shelfKey = ""; deckKey = "";
  renderLayout();
  renderCabButtons();
  fillTunings();
  $("#tunStart").textContent = tuner.running ? t("Parar") : t("Começar a ouvir");
  if (!tuner.running) { $("#tunCents").textContent = t("toque uma corda"); }
  renderAll();
  renderBackups();
  if (!$("#tab-cabs").hidden) renderCabsTab();
  setConn(connMode, connMode === "busy" ? connBusy : connPort);
});

// ------------------------------------------------------------------ início
fillTunings();
$$(".tabs button").forEach((x) => (x.tabIndex = x.getAttribute("aria-selected") === "true" ? 0 : -1));
renderAll();
renderBackups();
setConn("");
// Com o lançador Go: avisa que a janela segue aberta (ele encerra quando ela fecha).
if (location.hostname === "127.0.0.1") setInterval(() => fetch("/ping").catch(() => {}), 4000);
