import { lang, setLang, LANGS } from "./i18n.js"; // primeiro: traduz a tela antes do resto aparecer
import * as P from "./protocol.js";
import { CubeClient, SimClient } from "./midi.js";
import { Tuner, TUNINGS, noteFromFreq, freqOf } from "./tuner.js";
import { STARTER, CLASSICS } from "./presets.js";
import * as IR from "./ir.js";
import { CABS, makeIr, cabSvg } from "./cablib.js";
import { Metronome, Tap, METERS, SOUNDS, BPM_MIN, BPM_MAX } from "./metronome.js";
import { TakeRecorder, MAX_SECONDS, wavFromChannels } from "./recorder.js";
import { Looper, LOOP_BARS, loopSeconds } from "./looper.js";
import { NOTES as DELAY_NOTES, noteMs, fitPoints, stepFor, rangeMs } from "./delaysync.js";
import { ampFor, cabCurve } from "./nam.js";
import { captureSweep, deconvolve, SWEEP } from "./capture.js";
import { analyze as matchAnalyze, suggest as matchSuggest, balanceOf } from "./match.js";
import * as PAD from "./pad.js";
import * as PIT from "./pitch.js";
import { shareMessage, decodePreset } from "./share.js";
import { FootCtl, sigOk, sigName, resolveAction, ACTIONS as FOOT_ACTIONS } from "./footctl.js";
import { VERSION } from "./version.js";
import { stomp, withoutHand, cleanHand } from "./deck.js";
import { normalizeStage, songStep, songInfo, SONG_MAX } from "./setlist.js";
import { checkLatest, newer, CHECK_EVERY, RELEASES_PAGE } from "./update.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
// No Mac os atalhos usam ⌘ (o app aceita Ctrl e ⌘ nos dois sistemas).
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent);
const MOD = IS_MAC ? "⌘" : "Ctrl";
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem("cc." + k)) ?? d; } catch { return d; } },
  set: (k, v) => {
    try { localStorage.setItem("cc." + k, JSON.stringify(v)); }
    catch { if (!store.warned) { store.warned = true; toast("Sem espaço para guardar no app. Exporte a biblioteca e apague backups antigos.", true); } }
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
const okBank = (e) => e && typeof e === "object" && !Array.isArray(e) && P.SLOTS.every((s) => e[s] && typeof e[s] === "object");
state.edit = okBank(store.get("edit", null)) ? store.get("edit", null) : defaultBank();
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
let askSeq = 0, askCancel = null;
function ask(title, html, okText = "Confirmar", buttons) {
  const d = $("#dlg");
  askCancel?.(); // outro pedido ainda aberto conta como Cancelar; sem isso a promessa dele nunca termina (e trava a fila do pedal)
  const seq = ++askSeq;
  $("#dlgTitle").textContent = title;
  $("#dlgBody").innerHTML = html;
  const list = buttons || [{ value: "cancel", label: "Cancelar" }, { value: "ok", label: okText, primary: true }];
  $("menu", d).innerHTML = list.map((b) => `<button value="${b.value}" class="btn${b.primary ? " primary" : ""}">${esc(b.label)}</button>`).join("");
  d.returnValue = "";
  d.classList.remove("closing");
  if (!d.open) d.showModal();
  ($("input:checked", d) || $("input", d) || $("menu .primary", d))?.focus();
  return new Promise((resolve) => {
    let done = false;
    const cancelMe = () => { done = true; resolve(buttons ? "cancel" : null); };
    askCancel = cancelMe;
    const finish = (value) => {
      if (done) return;
      done = true;
      if (askCancel === cancelMe) askCancel = null;
      d.classList.add("closing");
      // só fecha se nenhum outro diálogo foi aberto nesse meio-tempo
      setTimeout(() => { if (seq === askSeq) { d.close(value); d.classList.remove("closing"); } }, 130);
      resolve(buttons ? value : value === "ok" ? d : null);
    };
    $("form", d).onsubmit = (e) => { e.preventDefault(); finish(e.submitter?.value || "ok"); };
    d.oncancel = (e) => { e.preventDefault(); finish("cancel"); };
    // Enter num campo confirma (sem isto o navegador usaria o primeiro botão, que é Cancelar)
    d.onkeydown = (e) => {
      if (e.key !== "Enter" || e.target.tagName !== "INPUT" || !/^(text|number|search)$/.test(e.target.type)) return;
      const pri = $("menu .primary", d);
      if (pri) { e.preventDefault(); pri.click(); }
    };
  });
}

// Uma operação com o pedal por vez (salvar, ler, ouvir ou gravar IR): o MIDI é uma fila só.
let opRunning = 0;
const pedalBusy = () => opRunning > 0 || !$("#irBusy").hidden;
async function pedalOp(fn) {
  if (pedalBusy()) { toast("Espere a operação com o pedal terminar."); return; }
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
let connPort = "";
// Com um pedal real conectado, só a versão dele fica disponível no topo.
function lockModel() {
  const real = state.client?.connected && !(state.client instanceof SimClient);
  const chip = real ? IR.CHIP_MODEL[state.devInfo?.chip] : null;
  $$("#model button").forEach((b) => {
    const off = !!chip && b.dataset.model !== chip;
    b.disabled = off;
    b.title = off ? `Conectado a um ${P.MODELS[chip].name}: desconecte para escolher outra versão.` : P.MODELS[b.dataset.model].name;
  });
}
function setConn(mode, port = "") {
  if (mode === "on") connPort = port;
  queueMicrotask(lockModel);
  const M = P.MODELS[state.model];
  const sim = mode === "on" && state.client instanceof SimClient;
  const st = sim ? "sim" : mode || "off";
  const [title, sub] = {
    off: ["Pedal desconectado", "Ligue no USB: o app conecta sozinho"],
    busy: port ? [port, "não desligue o cabo USB"] : ["Conectando…", "procurando o pedal na porta MIDI"],
    on: [`${M.name} conectado`, connPort || "USB-MIDI"],
    sim: ["Modo simulação", "sem pedal: nada é enviado"],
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
  if (connect.getAttribute("aria-busy") !== "true") connect.textContent = on ? "Desconectar" : "Conectar";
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
  $("#mbSave").disabled = !on || lock;
  $("#mbSave").classList.toggle("primary", on && dirty);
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
  el.innerHTML = s ? `${ICON_SYNC[s]}<span>${{ sending: "enviando…", ok: "no pedal", error: "sem resposta" }[s]}</span>` : "";
  if (s === "ok") syncTimer = setTimeout(() => setSync(""), 1500);
}

function attach(client) {
  client.addEventListener("log", (e) => addLog(e.detail));
  client.addEventListener("ports", fillPorts);
  client.addEventListener("disconnected", (e) => { setConn(""); setSync(""); if (e.detail) toast(`Pedal desconectado (${e.detail}). Suas edições continuam no app.`, { kind: "err", action: { label: "Reconectar", run: () => connect() } }); });
}

let connecting = false;
function connect(sim = false, auto = false) {
  if (connecting) return; // um Conectar por vez (clique e conexão automática juntos)
  if (state.client?.connected) {
    if (auto) return;
    autoConn.off = true; state.client.disconnect(); setConn(""); setSync(""); return;
  }
  if (!auto) autoConn.off = false;
  connecting = true;
  return busy(sim ? $("#btnSim") : $("#btnConnect"), () => doConnect(sim, auto)).finally(() => { connecting = false; });
}
async function doConnect(sim, auto = false) {
  try {
    setConn("busy");
    if (state.client?.access) state.client.access.onstatechange = null; // o cliente anterior para de reagir às portas
    state.client = sim ? new SimClient() : new CubeClient();
    attach(state.client);
    const ports = await state.client.init();
    fillPorts();
    const inId = $("#portIn").value || state.client.guess(ports.inputs);
    const outId = $("#portOut").value || state.client.guess(ports.outputs);
    if (!sim && (!inId || !outId)) throw new Error("Nenhuma porta MIDI encontrada. Ligue o pedal no USB.");
    const name = await state.client.connect(inId, outId);
    setConn("on", name);
    if (!sim) store.set("connectedOnce", true);
    state.devInfo = null;
    try { state.devInfo = await state.client.deviceInfo(); } catch { /* aparelho que não informa: a gravação de IR confere de novo */ }
    // O pedal diz qual versão é (chip): o app troca sozinho antes de ler, para os knobs e as faixas baterem.
    const chipModel = state.devInfo?.sim ? null : IR.CHIP_MODEL[state.devInfo?.chip];
    const switched = chipModel && chipModel !== state.model ? state.model : null;
    if (switched) {
      // como trocar de versão sem pedal: as edições da outra versão ficam guardadas nela,
      // e voltam as desta versão (limitadas à faixa dela); nada da outra versão vai para este pedal
      modelSwitchAsOffline = true;
      try { $(`#model [data-model="${chipModel}"]`)?.click(); } finally { modelSwitchAsOffline = false; }
    }
    lockModel();
    await readFromPedal(true);
    const hx = (n) => "0x" + (n >>> 0).toString(16).toUpperCase();
    $("#devInfo").textContent = state.devInfo?.sim ? "Simulação: sem aparelho." : state.devInfo
      ? `${state.client.name || "Aparelho"} · versão ${hx(state.devInfo.version)} · chip ${hx(state.devInfo.chip)}${IR.CHIP_MODEL[state.devInfo.chip] ? ` (${P.MODELS[IR.CHIP_MODEL[state.devInfo.chip]].label})` : " (versão não reconhecida)"} · gabinetes em ${hx(state.devInfo.irBase)}`
      : "O aparelho não informou a versão.";
    if (switched) {
      const M = P.MODELS[chipModel];
      toast(`Pedal reconhecido: ${M.maker} ${M.name}. O app passou para a versão ${M.label}.`, { kind: "ok" });
    } else if (!sim && irReady() && !Object.values(irStore()).some((v) => v?.original) && !store.get("fullBackupAt", 0)) {
      setTimeout(() => toast("Dica: faça um backup completo (presets e os 8 gabinetes) antes de trocar qualquer IR.", { action: { label: "Backup completo", run: () => $("#bkFull").click() } }), 3600);
    }
  } catch (e) {
    state.client?.disconnect?.();
    setConn("");
    if (auto) return; // tentativa automática: sem aviso de erro (o botão Conectar continua lá)
    const hint = /not.?allowed|permission|denied/i.test(e.message) ? " Permita o acesso a dispositivos MIDI no navegador." : "";
    toast(`Não conectou: ${e.message}.${hint} Feche o CubeSuite e outros programas MIDI.`, true);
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
    setConn("busy", "Lendo o pedal…");
    const bank = await state.client.readBank();
    if (isConnect && !(state.client instanceof SimClient)) addBackup(bank.raw, "ao conectar");
    // Versão errada escolhida no topo: bytes acima da faixa desta versão (ex.: Baixo com "Guitarra").
    const fora = P.SLOTS.some((s) => P.PARAMS.some((n) => bank[s][n] > P.PARAM_MAX[n]));
    if (fora) toast(`Os valores lidos não cabem na ${P.MODELS[state.model].name}. Confira a versão escolhida no topo antes de salvar.`, true);
    // Prevenção de erro: edições ainda não salvas no pedal não somem sem perguntar.
    const local = state.edit;
    const differs = P.SLOTS.filter((s) => P.PARAMS.some((n) => local[s][n] !== bank[s][n]));
    state.bank = bank;
    if (isConnect && store.get("offlineEdits", false) && differs.length) {
      const choice = await ask("Qual versão usar?",
        `<p>${differs.length > 1 ? `Os presets <b>${differs.join(", ")}</b> no app estão diferentes dos que estão no pedal (edições que ainda não foram salvas nele).` : `O preset <b>${differs[0]}</b> no app está diferente do que está no pedal (edições que ainda não foram salvas nele).`}</p>`,
        null, [{ value: "pedal", label: "Usar os do pedal" }, { value: "app", label: "Mandar os do app", primary: true }]);
      if (choice !== "app" && choice !== "pedal") { // Esc ou fechar: não perde nada e não envia nada
        renderAll();
        toast("Os timbres do app foram mantidos e nada foi enviado. Use “Ler do pedal” ou “Salvar no pedal” quando quiser.");
        return;
      }
      if (choice === "pedal") {
        const antes = JSON.parse(JSON.stringify(local));
        state.edit = Object.fromEntries(P.SLOTS.map((s) => [s, { ...bank[s] }]));
        persistEdit();
        renderAll();
        toast("Presets do pedal carregados.", { kind: "ok", action: { label: "Desfazer", run: () => restoreSnapshot(antes) } });
        return;
      }
      if (choice === "app") {
        differs.forEach((s) => P.PARAMS.forEach((n) => sendLive(s, n, local[s][n])));
        store.set("offlineEdits", false);
        persistEdit();
        renderAll();
        toast("Timbres do app enviados ao vivo. Clique em “Salvar no pedal” para gravar.", { kind: "ok" });
        return;
      }
    }
    store.set("offlineEdits", false);
    state.edit = Object.fromEntries(P.SLOTS.map((s) => [s, { ...bank[s] }]));
    persistEdit();
    renderAll();
    toast(isConnect ? "Pedal conectado. Presets A, B e C carregados." : "Presets lidos do pedal.", { kind: "ok" });
  } catch (e) {
    toast(`Falha ao ler: ${e.message}. Reconecte o cabo USB e tente de novo.`, true);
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
      toast(`O pedal não respondeu (${e.message}). Confira o cabo USB.`, { kind: "err", action: { label: "Reconectar", run: () => { state.client.disconnect(); connect(); } } });
    }
  }
  flushing = false;
  setSync(failed ? "error" : "ok");
}

// ------------------------------------------------------------------ edição
function persistEdit() {
  undoTrack();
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
    b.setAttribute("aria-description", changed ? "editado, não salvo" : "");
  });
  refreshButtons();
}
const snapshot = () => JSON.parse(JSON.stringify(state.edit));

// Desfazer/refazer (Ctrl+Z, Ctrl+Y): cada passo é um retrato dos 3 presets e da pedaleira montada desta versão. Mudanças seguidas com menos de
// 600 ms entre elas (arrastar um knob, girar a roda) viram um passo só.
const undoShot = () => ({ edit: snapshot(), deck: deckAll()[state.model] ?? {} });
const undo = { past: [], future: [], base: null, at: 0, quiet: false };
function undoTrack() {
  const cur = undoShot();
  if (!undo.quiet && undo.base && JSON.stringify(cur) !== JSON.stringify(undo.base)) {
    const now = Date.now();
    if (now - undo.at > 600 || !undo.past.length) { undo.past.push(undo.base); if (undo.past.length > 100) undo.past.shift(); }
    undo.future = [];
    undo.at = now;
  }
  undo.base = cur;
  refreshUndo();
}
const undoBreak = () => (undo.at = 0); // a próxima mudança abre um passo novo
function undoReset() { undo.past = []; undo.future = []; undo.at = 0; undo.base = undoShot(); refreshUndo(); }
function refreshUndo() {
  const u = $("#btnUndo"), r = $("#btnRedo");
  if (u) u.disabled = !undo.past.length;
  if (r) r.disabled = !undo.future.length;
  $("#mbUndo").disabled = !undo.past.length;
}
function undoStep(dir) {
  const from = dir < 0 ? undo.past : undo.future, to = dir < 0 ? undo.future : undo.past;
  if (!from.length) { toast(dir < 0 ? "Nada para desfazer." : "Nada para refazer."); return; }
  const cur = undoShot(), { edit: snap, deck } = from.pop();
  to.push(cur);
  const changed = P.SLOTS.filter((s) => P.PARAMS.some((n) => cur.edit[s][n] !== snap[s][n]));
  const all = deckAll();
  all[state.model] = deck;
  store.set("deck", all);
  undo.quiet = true;
  try { restoreSnapshot(snap); } finally { undo.quiet = false; }
  undo.at = 0;
  if (changed.length === 1 && changed[0] !== state.slot) { state.slot = changed[0]; renderUnit(); }
  refreshUndo();
  toast(`${dir < 0 ? "Desfeito" : "Refeito"}${changed.length ? ` (Preset ${changed.join(", ")})` : ""}.`);
}
function restoreSnapshot(snap) {
  P.SLOTS.forEach((s) => P.PARAMS.forEach((n) => { if (state.edit[s][n] !== snap[s][n]) sendLive(s, n, snap[s][n]); }));
  state.edit = snap;
  persistEdit();
  renderAll();
}

let liveWarned = false;
function warnLiveOnce() {
  if (liveWarned || !state.client?.connected) return;
  liveWarned = true;
  setTimeout(() => toast("A mudança já toca no pedal, mas só fica guardada depois de “Salvar no pedal”: desligar o pedal perde o que não foi salvo.", { action: { label: "Salvar agora", run: () => saveToPedal() } }), 400);
}
function setParam(name, value, { send = true } = {}) {
  const v = P.clamp(name, value);
  const cur = state.edit[state.slot];
  if (cur[name] === v) return;
  cur[name] = v;
  if (send) sendLive(state.slot, name, v);
  persistEdit();
  if (send) warnLiveOnce();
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
  mod: () => (v) => P.modLabel(v),
  cab: () => (v) => (v ? `Gab. ${v}` : "Off"),
  amp: () => (v) => P.MODELS[state.model].amps[v]?.[0] ?? v,
};
let KNOBS = {};
function buildKnobs() {
  KNOBS = Object.fromEntries(P.MODELS[state.model].knobs.map(([n, silk, label, kind, sec]) =>
    [n, [label, FORMAT[kind](n), kind, silk, sec]]));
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

// Postel: aceita "5", "5/7", "50%", "50 %", "0,5", "chorus 3", "ph 2", "off", "desligado".
// Devolve { value } ou { error }. Fora da faixa é ajustado, com aviso (não rejeitado).
function parseKnob(name, text) {
  const kind = KNOBS[name][2], max = P.PARAM_MAX[name];
  const t = String(text).trim().toLowerCase().replace(",", ".");
  if (!t) return { error: "Digite um valor." };
  const num = (x) => { const m = x.match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
  const fit = (raw, shown) => {
    const v = Math.max(0, Math.min(max, Math.round(raw)));
    return v === Math.round(raw) ? { value: v } : { value: v, note: `Ajustado para ${shown(v)}.` };
  };
  if (kind === "amp") { // nome (ou parte dele) ou posição 1–9 na lista
    const amps = P.MODELS[state.model].amps;
    const exact = amps.findIndex(([n]) => n.toLowerCase() === t); // "two stone coral od" também contém "wo stone coral od"
    const byName = exact >= 0 ? exact : amps.findIndex(([n]) => n.toLowerCase().includes(t));
    if (byName >= 0 && !/^\d+$/.test(t)) return { value: byName };
    const n = num(t);
    if (Number.isNaN(n) || n < 1 || n > amps.length) return { error: `Nome do amp ou número de 1 a ${amps.length}.` };
    return { value: Math.round(n) - 1 };
  }
  if (kind === "cab") {
    if (/^(off|deslig|sem|-)/.test(t)) return { value: 0 };
    const n = num(t);
    if (Number.isNaN(n)) return { error: "Gabinete de 1 a 8, ou off." };
    return fit(n, (v) => (v ? `gabinete ${v}` : "off"));
  }
  if (kind === "mod") {
    if (/^(off|deslig|nenhum|sem|-)/.test(t)) return { value: P.MOD_OFF };
    const m = t.match(/^(ch|co|ph|fa|fe)\D*(\d+)?/); // chorus, coro, phaser, fase, phaser
    if (m) {
      const n = m[2] ? +m[2] : 4;
      if (n < 1 || n > 7) return { error: "Chorus e Phaser vão de 1 a 7." };
      return { value: /^(ch|co)/.test(m[1]) ? n - 1 : 8 + n };
    }
    const n = num(t);
    if (Number.isNaN(n)) return { error: "Use chorus 1–7, phaser 1–7 ou off." };
    return fit(n, P.modLabel);
  }
  if (t.includes("/")) { // "64/127" = valor bruto
    const n = num(t);
    if (Number.isNaN(n)) return { error: "Número inválido." };
    return fit(n, KNOBS[name][1]);
  }
  let n = num(t);
  if (Number.isNaN(n)) return { error: kind === "pct" ? "Digite de 0 a 100 (%)." : `Digite de 0 a ${max}.` };
  if (kind === "pct") {
    if (/\./.test(t) && !t.includes("%") && n > 0 && n <= 1) n *= 100; // "0,5" = metade
    const p = Math.max(0, Math.min(100, n));
    const v = Math.round((p / 100) * max);
    return p === n ? { value: v } : { value: v, note: `Ajustado para ${p}%.` };
  }
  return fit(n, KNOBS[name][1]);
}

function makeKnob(name) {
  const [label, fmt, kind] = KNOBS[name];
  const max = P.PARAM_MAX[name];
  const hint = { pct: "0 a 100 %", mod: "chorus 1–7, phaser 1–7 ou off", amp: "nome do amp ou 1–9", cab: "1 a 8 ou off" }[kind] || `0 a ${max}`;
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
    <button type="button" class="val" aria-label="Digitar valor de ${label}" title="Clique para digitar (${hint})"></button>
    <input class="num" type="text" inputmode="${kind === "mod" || kind === "amp" ? "text" : "decimal"}" autocomplete="off" spellcheck="false"
      aria-label="${label}, ${hint}" hidden>
    <span class="lbl" aria-hidden="true">${KNOBS[name][3]}</span>
    <span class="err" role="alert"></span>`;
  const ctl = $(".ctl", el), valBtn = $(".val", el), input = $(".num", el), err = $(".err", el);
  // Em % (0–127 ou 0–118) dois passos vizinhos podem mostrar o mesmo número: no ajuste fino (Shift)
  // o visor troca para o passo exato, para cada movimento mostrar alguma mudança.
  let fine = false;
  const exact = kind === "pct";
  const update = (v) => {
    const f = v / max;
    $(".fill", el).style.strokeDashoffset = ARC_LEN * (1 - f);
    $(".ptr", el).style.transform = `rotate(${-135 + f * ARC}deg)`; // via CSS para poder interpolar
    valBtn.textContent = fine && exact ? `${v}/${max}` : fmt(v);
    // nomes longos (ex.: modelo de amp) aparecem cortados: o texto inteiro fica no tooltip, com o passo exato
    valBtn.title = exact ? `${fmt(v)} (passo ${v} de ${max})` : fmt(v);
    ctl.setAttribute("aria-valuenow", v);
    ctl.setAttribute("aria-valuetext", fmt(v));
  };
  const setFine = (on) => {
    if (fine === on) return;
    fine = on;
    el.classList.toggle("fine", on);
    update(state.edit[state.slot][name]);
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
    // Campo sem mudança: só fecha. O % arredondado não volta ao mesmo valor bruto (2/127 → "2" → 3),
    // então reenviar mudaria o som e marcaria o preset como editado sem o usuário ter mexido.
    if (input.value.trim() === editText(name, state.edit[state.slot][name])) { err.textContent = ""; closeEdit(refocus); return true; }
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
  let startX, startY, startV, range, moved, wheelAcc = 0;
  // Recomeça a conta do arrasto a partir do ponto atual: trocar Shift no meio não dá salto,
  // e passar do fim não cria "zona morta" (ao voltar, o knob responde na hora).
  const anchor = (e, v) => { startX = e.clientX; startY = e.clientY; startV = v; range = e.shiftKey ? 640 : 200; };
  ctl.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    ctl.focus();
    if (e.altKey) { e.preventDefault(); setParam(name, DEFAULT[name]); return; } // Alt (⌥) + clique: volta ao padrão
    ctl.setPointerCapture(e.pointerId);
    anchor(e, state.edit[state.slot][name]);
    moved = false;
    el.classList.add("drag");
    setFine(e.shiftKey);
  });
  ctl.addEventListener("pointermove", (e) => {
    if (startY === undefined) return;
    if ((range === 640) !== e.shiftKey) { anchor(e, state.edit[state.slot][name]); setFine(e.shiftKey); return; } // Shift = ajuste fino
    const d = (startY - e.clientY) + (e.clientX - startX);
    if (!moved && Math.abs(d) < 3) return; // limiar: um toque não muda o valor sem querer
    moved = true;
    const raw = startV + (d / range) * max;
    setParam(name, raw);
    if (raw < 0 || raw > max) anchor(e, raw < 0 ? 0 : max);
  });
  const end = () => { startY = undefined; el.classList.remove("drag"); setFine(false); };
  ctl.addEventListener("pointerup", end);
  ctl.addEventListener("pointercancel", end);
  ctl.addEventListener("dblclick", (e) => { if (!e.altKey) openEdit(); });
  ctl.addEventListener("wheel", (e) => {
    // Só mexe com o knob em foco (clicado ou via Tab): rolar a página por cima não muda o som no pedal.
    if (document.activeElement !== ctl) return;
    e.preventDefault();
    const dir = wheelStep(e);
    if (!dir) return;
    setFine(e.shiftKey);
    setParam(name, state.edit[state.slot][name] + dir * (e.shiftKey ? 1 : notch));
  }, { passive: false });
  ctl.addEventListener("blur", () => setFine(false));
  ctl.addEventListener("keyup", (e) => { if (e.key === "Shift") setFine(false); });
  ctl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); openEdit(); return; }
    const v = state.edit[state.slot][name];
    const big = Math.max(1, Math.round(max / 10));
    const map = { ArrowUp: v + 1, ArrowRight: v + 1, ArrowDown: v - 1, ArrowLeft: v - 1, PageUp: v + big, PageDown: v - big, Home: 0, End: max, Delete: DEFAULT[name], Backspace: DEFAULT[name] };
    if (e.key in map) { e.preventDefault(); if (e.key.startsWith("Arrow")) setFine(e.shiftKey); setParam(name, map[e.key]); }
  });
  // Roda do mouse e trackpad: o trackpad manda vários deltas pequenos, então acumula até um "clique"
  // (50 px). Shift+roda chega como deltaX no Windows. Devolve +1, -1 ou 0 (ainda acumulando).
  function wheelStep(e) {
    wheelAcc += e.deltaY || e.deltaX;
    if (Math.abs(wheelAcc) < 50) return 0;
    const dir = wheelAcc < 0 ? 1 : -1;
    wheelAcc = 0;
    return dir;
  }
  return el;
}

// O mesmo parâmetro aparece no Editor e na Pedaleira: todos os knobs dele são atualizados juntos.
let knobEls = [];
let openStomp = ""; // celular: qual pedal está aberto (um por vez)
const markOpenStomp = () => $$("#board .stomp").forEach((s) => {
  const on = s.dataset.sec === openStomp;
  s.classList.toggle("open", on);
  $(".stomp-head", s).setAttribute("aria-expanded", on);
});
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
  const cable = (i) => `<svg class="cable" viewBox="0 0 64 40" aria-hidden="true"><path d="M0 20 C16 ${i % 2 ? 38 : 2}, 30 ${i % 2 ? 2 : 38}, 64 20"/></svg>`;
  // no celular o pedal vira uma linha (nome + valores) que abre ao toque; ver "celular" no app.css
  const head = (sec, title) => `<button class="stomp-head" data-open="${sec}" aria-expanded="${openStomp === sec}"><b>${esc(title)}</b><span class="stomp-sum"></span></button>`;
  // no dedo, escolher o amp ou o gabinete numa lista é mais fácil do que acertar no knob
  const pick = (n, label, opts) => `<label class="stomp-pick">${label}<select data-set="${n}">${opts.map((o, i) => `<option value="${i}">${esc(o)}</option>`).join("")}</select></label>`;
  const picks = (ks) => (ks.some((k) => k[0] === "type" && k[3] === "amp") ? pick("type", "Modelo do amp", M.amps.map((a) => a[0])) : "")
    + (ks.some((k) => k[0] === "cabinet" && k[3] === "cab") ? pick("cabinet", "Gabinete (IR)", Array.from({ length: 9 }, (_, i) => P.cabLabel(i))) : "");
  const stomp = (sec, i) => {
    const [silk, name, desc] = M.sections[sec];
    const ks = M.knobs.filter((k) => k[4] === sec);
    return `${cable(i)}
      <article class="stomp ${STOMP_COLOR[sec]}" data-sec="${sec}" aria-label="Pedal ${esc(name)}">
        ${head(sec, silk)}${picks(ks)}
        <button class="stomp-reset" data-reset="${sec}" aria-label="Reset do pedal ${esc(name)}: knobs voltam ao padrão">${RESET_ICON}Reset</button>
        <div class="stomp-knobs k${ks.length}">${ks.map(([n]) => slot(n, sec)).join("")}</div>
        <h3 class="stomp-name">${esc(silk)}<small>${esc(desc)}</small></h3>
        <label class="stomp-foot"><input type="checkbox" data-toggle="${sec}" aria-label="Pedal ${esc(name)} ligado"><i class="led"></i><span class="metal"></span><i class="state sr-only">ligado</i></label>
      </article>`;
  };
  $("#board").innerHTML = `<div class="jack" aria-hidden="true"><i></i><span>Instrumento</span></div>
    ${M.chain.map(stomp).join("")}
    ${cable(M.chain.length)}
    <article class="stomp silver" data-sec="master" aria-label="Pedal Volume">
      ${head("master", "VOLUME")}
      <button class="stomp-reset" data-reset="master" aria-label="Reset do Volume: volta ao padrão">${RESET_ICON}Reset</button>
      <div class="stomp-knobs k1">${slot("volume", "master")}</div>
      <h3 class="stomp-name">VOLUME<small>saída geral</small></h3>
      <div class="stomp-foot fixed" title="O volume fica sempre ligado"><i class="led on"></i><span class="metal"></span></div>
    </article>
    ${cable(M.chain.length + 1)}
    <div class="jack" aria-hidden="true"><i></i><span>Saída</span></div>`;
  knobEls = $$(".kslot").map((k) => {
    const el = makeKnob(k.dataset.knob);
    k.append(el);
    return [k.dataset.knob, el];
  });
  markOpenStomp();
  $("#ampPanel").hidden = !M.amps.length;
  $(".details").classList.toggle("no-amps", !M.amps.length);
  $("#unverified").hidden = M.verified;
}
renderLayout();

// Reset de um bloco (ou do preset inteiro): knobs voltam ao padrão, com Desfazer.
function resetKnobs(names, what) {
  const cur = state.edit[state.slot];
  const changed = names.filter((n) => cur[n] !== DEFAULT[n]);
  if (!changed.length) return toast(`${what} já está no padrão.`);
  const before = snapshot();
  changed.forEach((n) => { cur[n] = DEFAULT[n]; sendLive(state.slot, n, DEFAULT[n]); });
  persistEdit();
  renderUnit();
  toast(`${what} voltou ao padrão no Preset ${state.slot}.`, { kind: "ok", action: { label: "Desfazer", run: () => restoreSnapshot(before) } });
}
$("#board").addEventListener("change", (e) => {
  const s = e.target.closest("[data-set]");
  if (s) setParam(s.dataset.set, +s.value);
});
$("#board").addEventListener("click", (e) => {
  const h = e.target.closest("[data-open]");
  if (h) { openStomp = openStomp === h.dataset.open ? "" : h.dataset.open; markOpenStomp(); return; }
  const b = e.target.closest("[data-reset]");
  if (!b) return;
  const sec = b.dataset.reset, M = P.MODELS[state.model];
  const names = sec === "master" ? ["volume"] : M.knobs.filter((k) => k[4] === sec).map((k) => k[0]);
  resetKnobs(names, sec === "master" ? "O Volume" : `O pedal ${M.sections[sec][1]}`);
});
$("#btnReset").addEventListener("click", () => resetKnobs(P.PARAMS.filter((n) => !n.endsWith("Section")), "O preset"));

// ------------------------------------------------------------------ render
function renderAmps() {
  const amps = P.MODELS[state.model].amps;
  $("#amps").innerHTML = amps.map(([n, cat], i) => `<button role="radio" data-type="${i}">${esc(n)}<small>${cat}</small></button>`).join("");
}
$("#cabs").innerHTML = Array.from({ length: 9 }, (_, i) =>
  `<button role="radio" data-cab="${i}" title="${P.cabLabel(i)}">${i === 0 ? "Off" : i}</button>`).join("");

// O pedal desliga alguns efeitos pelo próprio knob (manual do fabricante): avisa quando isso
// acontece com o bloco ligado, para ninguém procurar defeito no som.
function renderUnitNote(cur) {
  const el = $("#unitNote");
  const notes = [];
  if (state.model === "guitar") {
    if (cur.delaySection && cur.mix === 0) notes.push("MIX no mínimo: o pedal desliga o DELAY, mesmo com o bloco DELAY · MOD ligado.");
    if (cur.irSection && cur.reverb === 0) notes.push("REVERB no mínimo: o reverb fica desligado (o gabinete continua).");
    if (cur.irSection && cur.cabinet === 0) notes.push("IR CAB em Off: o som sai sem gabinete, áspero direto no fone ou na mesa.");
  }
  if (!cur.irSection && !cur.delaySection && !cur.toneSection) notes.push("Os três blocos estão desligados: sai o som do instrumento quase limpo, sem amp nem gabinete.");
  el.hidden = !notes.length;
  el.innerHTML = notes.map((n) => `<span>${esc(n)}</span>`).join("");
}
function renderUnit() {
  const cur = state.edit[state.slot];
  knobEls.forEach(([n, el]) => el._update(cur[n]));
  $$("#amps button").forEach((b) => b.setAttribute("aria-checked", +b.dataset.type === cur.type));
  $$("#cabs button").forEach((b) => b.setAttribute("aria-checked", +b.dataset.cab === cur.cabinet));
  $$("[data-toggle]").forEach((t) => {
    t.checked = !!cur[t.dataset.toggle];
    document.body.classList.toggle(`off-${t.dataset.toggle}`, !t.checked);
    $(".state", t.closest("label")).textContent = t.checked ? "ligado" : "desligado"; // texto, não só cor
  });
  const amps = P.MODELS[state.model].amps;
  $$("#slots button").forEach((b) => {
    const s = b.dataset.slot;
    b.setAttribute("aria-checked", s === state.slot);
    $("small", b).textContent = amps[state.edit[s].type]?.[0] ?? "";
  });
  $$("#picks button, #mbSlots button").forEach((b) => b.setAttribute("aria-checked", b.dataset.pick === state.slot));
  $$("#mbSlots button").forEach((b) => ($("small", b).textContent = amps[state.edit[b.dataset.pick].type]?.[0] ?? ""));
  $$("#board [data-set]").forEach((s) => (s.value = cur[s.dataset.set]));
  // resumo da linha: o que cada pedal está fazendo, sem precisar abrir
  const isAmp = (k) => k.parentNode.dataset.knob === "type" && amps.length > 0; // o nome do amp vem primeiro e dispensa rótulo
  $$("#board .stomp").forEach((s) => ($(".stomp-sum", s).innerHTML = $$(".knob", s).sort((a, b) => isAmp(b) - isAmp(a))
    .map((k) => `<span>${isAmp(k) ? "" : `${esc($(".lbl", k).textContent)} `}<i>${esc($(".val", k).textContent)}</i></span>`).join("")));
  $("#boardAmp").textContent = amps[cur.type]?.[0] ?? "";
  renderUnitNote(cur);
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
  renderDelayRow();
  renderUnit();
  renderLibrary();
  renderTunerStrings();
  if (!$("#tab-stage").hidden) renderStage();
}

// ------------------------------------------------------------------ clássicos do rock
const KINDS = { all: "Todos", comp: "Compressor", boost: "Boost", drive: "Drive", dist: "Distorção", fuzz: "Fuzz", eq: "EQ", mod: "Modulação", space: "Eco e reverb" };
// Quando usar cada tipo de ganho (aparece ao filtrar a prateleira por ele).
const KIND_USE = {
  boost: ["Boost limpo", "solo na frente: sobe o volume sem mudar o timbre"],
  drive: ["Overdrive", "crunch e para apertar um amp que já está quente"],
  dist: ["Distorção", "peso a partir de um amp limpo"],
  fuzz: ["Fuzz", "som gordo, saturado e vintage"],
};
let shelfKind = store.get("shelfKind", "all");
// Favoritos (estrela) dos pedais e da Biblioteca, guardados no app; busca sem ligar para acento ou maiúscula.
const arr = (v) => (Array.isArray(v) ? v : []); // valor corrompido no armazenamento não impede o app de abrir
const favs = { shelf: new Set(arr(store.get("favShelf", []))), lib: new Set(arr(store.get("favLib", []))) };
const favSave = () => { store.set("favShelf", [...favs.shelf]); store.set("favLib", [...favs.lib]); };
const fold = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const STAR = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
// Tinta clara ou escura conforme a cor do gabinete (contraste do nome).
function inkFor(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? ["#141518", "rgb(0 0 0 / .72)"] : ["#fff", "rgb(255 255 255 / .82)"];
}
const sameParams = (a, b) => P.PARAMS.every((n) => a[n] === b[n]);
let shelfKey = "";
const SHELF_DOTS = { guitar: ["gain", "tone", "volume"], bass: ["modulation", "tone", "gain"], acoustic: ["tone", "gain", "type"] };
const SHELF_TITLE = { guitar: "Pedais clássicos", bass: "Pedais clássicos do baixo", acoustic: "Pedais clássicos do violão" };
function renderShelf() {
  // só redesenha quando muda o modelo ou o filtro; aplicar um pedal só acende o LED (markShelf)
  // filtros: sempre atualizados (a contagem de favoritos muda sem redesenhar os pedais)
  const q = fold($("#shelfSearch").value.trim());
  const list = CLASSICS.filter((c) => c.model === state.model);
  const nFav = list.filter((c) => favs.shelf.has(c.id)).length;
  const kinds = ["all", ...(nFav ? ["fav"] : []), ...Object.keys(KINDS).filter((k) => list.some((c) => c.kind === k))];
  if (!kinds.includes(shelfKind)) shelfKind = "all";
  const kindsHtml = kinds.map((k) => {
    const n = k === "all" ? list.length : k === "fav" ? nFav : list.filter((c) => c.kind === k).length;
    return `<button role="radio" data-kind="${k}" aria-checked="${k === shelfKind}">${k === "fav" ? "★ Favoritos" : KINDS[k]}<small>${n}</small></button>`;
  }).join("");
  if ($("#shelfKinds").innerHTML !== kindsHtml) { $("#shelfKinds").innerHTML = kindsHtml; rovingTabindex(); }
  const key = [state.model, shelfKind, q, shelfKind === "fav" ? [...favs.shelf].join() : ""].join("|");
  if (key === shelfKey) return markShelf();
  shelfKey = key;
  $("#shelfTitle").textContent = SHELF_TITLE[state.model];
  $("#shelfSearch").hidden = !list.length;
  $("#shelfKinds").hidden = !list.length;
  const uses = q ? [] : Object.keys(KIND_USE).filter((k) => (shelfKind === "all" || shelfKind === k) && list.some((c) => c.kind === k));
  $("#shelfUse").innerHTML = uses.length ? `<b>Quando usar:</b> ${uses.map((k) => `<span><i class="kdot k-${k}"></i><b>${KIND_USE[k][0]}</b> → ${KIND_USE[k][1]}</span>`).join("")}` : "";
  $("#shelfUse").hidden = !uses.length;
  if (!list.length) {
    $("#shelf").innerHTML = `<p class="hint">Ainda não há clássicos para ${esc(P.MODELS[state.model].label)}: os knobs desta versão são outros (ANTI FB, COMP e EQ). Use a Biblioteca ou monte o seu no Editor.</p>`;
    return;
  }
  const order = Object.keys(KINDS); // em "Todos", agrupados por tipo: drive com drive, fuzz com fuzz…
  const shown = list.filter((c) => shelfKind === "all" || (shelfKind === "fav" ? favs.shelf.has(c.id) : c.kind === shelfKind))
    .filter((c) => !q || fold([c.name, c.ref, c.desc, KINDS[c.kind]].join(" ")).includes(q))
    .map((c, i) => [c, i]).sort((a, b) => order.indexOf(a[0].kind) - order.indexOf(b[0].kind) || a[1] - b[1]).map(([c]) => c);
  if (!shown.length) {
    $("#shelf").innerHTML = `<div class="empty"><b>Nenhum pedal encontrado${q ? ` para “${esc($("#shelfSearch").value.trim())}”` : ""}.</b>
      <span>Tente outra palavra (nome, estilo como “Klon” ou tipo como “fuzz”) ou mostre todos.</span>
      <button class="btn small" data-shelf-clear>Limpar busca e filtro</button></div>`;
    return;
  }
  $("#shelf").innerHTML = shown.map((c, i) => {
    const [ink, ink2] = inkFor(c.color);
    const a = (v, max) => Math.round(-135 + (v / max) * 270); // ponteiros decorativos com os valores reais
    const fav = favs.shelf.has(c.id);
    return `<div class="mini-cell"><button class="mini" data-classic="${c.id}" aria-pressed="false" draggable="true" style="--c:${c.color};--ink:${ink};--ink-2:${ink2};--i:${i}"
        aria-label="${esc(c.name)}, ${esc(c.ref)}. ${esc(c.desc)}">
      <span class="box">
        <span class="dots" aria-hidden="true">${SHELF_DOTS[state.model].map((n) => `<i style="--a:${a(c.params[n], P.PARAM_MAX[n])}deg"></i>`).join("")}</span>
        <span class="name">${esc(c.name)}</span>
        <span class="ref">${esc(c.ref)}</span>
        <span class="kindtag" aria-hidden="true">${esc(KINDS[c.kind] ?? "")}</span>
        <span class="foot" aria-hidden="true"><i class="led"></i><span class="metal"></span></span>
      </span>
      <span class="desc" aria-hidden="true">${esc(c.desc)}</span>
      <span class="on" hidden></span>
    </button><button class="fav" data-fav-shelf="${c.id}" aria-pressed="${fav}" aria-label="${fav ? "Tirar dos favoritos" : "Marcar como favorito"}: ${esc(c.name)}" title="${fav ? "Tirar dos favoritos" : "Favorito"}">${STAR}</button></div>`;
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
  b.title = `Alterna ao vivo no Preset ${compare.slot}: o som de antes ou ${compare.name}`;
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
    tag.textContent = `● no Preset ${state.slot}`;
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
$("#shelfSearch").addEventListener("input", renderShelf);
function toggleFav(set, id, btn) {
  set.has(id) ? set.delete(id) : set.add(id);
  favSave();
  const on = set.has(id);
  btn.setAttribute("aria-pressed", on);
  btn.title = on ? "Tirar dos favoritos" : "Favorito";
  btn.setAttribute("aria-label", btn.getAttribute("aria-label").replace(/^[^:]+/, on ? "Tirar dos favoritos" : "Marcar como favorito"));
  return on;
}
$("#shelf").addEventListener("click", (e) => {
  if (e.target.closest("[data-shelf-clear]")) { $("#shelfSearch").value = ""; shelfKind = "all"; store.set("shelfKind", shelfKind); renderShelf(); $("#shelfSearch").focus(); return; }
  const f = e.target.closest("[data-fav-shelf]");
  if (f) {
    toggleFav(favs.shelf, f.dataset.favShelf, f);
    renderShelf(); // só o filtro "Favoritos" redesenha os pedais; nos outros a estrela muda e o pedal fica no lugar
    ($(`[data-fav-shelf="${f.dataset.favShelf}"]`) || $(`#shelfKinds [aria-checked="true"]`))?.focus();
    return;
  }
  const b = e.target.closest(".mini");
  if (!b) return;
  const c = CLASSICS.find((x) => x.id === b.dataset.classic);
  const slot = state.slot;
  if (sameParams(state.edit[slot], P.clampParams(c.params))) return toast(`${c.name} já está no Preset ${slot}.`);
  const before = snapshot();
  b.classList.remove("stomped"); void b.offsetWidth; b.classList.add("stomped");
  compare = { slot, name: c.name, before: { ...state.edit[slot] }, after: P.clampParams(c.params), showing: "after" };
  applyParams(slot, c.params);
  const where = state.client?.connected ? "Já está no pedal ao vivo; salve para guardar." : "Conecte e salve para levar ao pedal.";
  toast(`Preset ${slot}: ${c.name} (${c.ref}). ${where}`, { kind: "ok", action: { label: "Desfazer", run: () => restoreSnapshot(before) } });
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

// Footswitch híbrido, como nas pedaleiras: toque rápido liga/desliga e fica assim;
// segurar troca só enquanto segura (ao soltar volta ao que estava). Mouse, toque e Espaço.
// O efeito de segurar não fica no Desfazer nem marca o preset como editado.
const FOOT_HOLD_MS = 350;
const FOOT_SEL = ".fx, .stomp-foot:not(.fixed)";
function footDown(t, lab) {
  const sec = t.dataset.toggle, was = state.edit[state.slot][sec] ? 1 : 0;
  const h = { sec, was, slot: state.slot, lab, held: false, before: JSON.stringify(state.edit),
    undo: { past: undo.past.slice(), future: undo.future.slice(), at: undo.at }, offline: store.get("offlineEdits", false) };
  setParam(sec, was ? 0 : 1);
  lab.classList.add("pressing");
  h.timer = setTimeout(() => { h.held = true; lab.classList.add("holding"); }, FOOT_HOLD_MS);
  return h;
}
function footUp(h) {
  if (!h) return;
  clearTimeout(h.timer);
  h.lab.classList.remove("pressing", "holding");
  // volta no preset em que foi pisado, mesmo que tenham trocado de preset enquanto segurava;
  // não volta se outra coisa já mexeu no bloco (cena do Palco, Desfazer)
  if (!h.held || state.edit[h.slot][h.sec] === h.was) return;
  if (h.slot === state.slot) setParam(h.sec, h.was);
  else { state.edit[h.slot][h.sec] = h.was; sendLive(h.slot, h.sec, h.was); persistEdit(); renderUnit(); }
  if (JSON.stringify(state.edit) !== h.before) return; // mexeram em outra coisa enquanto segurava: fica no histórico
  Object.assign(undo, h.undo, { base: snapshot() });
  refreshUndo();
  store.set("offlineEdits", h.offline);
}
document.addEventListener("pointerdown", (e) => {
  const lab = e.target.closest?.(FOOT_SEL), t = lab?.querySelector("[data-toggle]");
  if (!t || e.button !== 0) return;
  e.preventDefault();
  if (lab.classList.contains("pressing")) return; // segundo dedo no mesmo botão
  t.focus({ preventScroll: true });
  const h = footDown(t, lab);
  lab.setPointerCapture?.(e.pointerId);
  const evs = ["pointerup", "pointercancel", "lostpointercapture"];
  const end = () => { evs.forEach((ev) => lab.removeEventListener(ev, end)); footUp(h); };
  evs.forEach((ev) => lab.addEventListener(ev, end));
});
// o clique do mouse/toque já foi tratado no pointerdown; o do leitor de tela (detail 0) segue o caminho normal
document.addEventListener("click", (e) => { if (e.detail > 0 && e.target.closest?.(FOOT_SEL)) e.preventDefault(); }, true);
document.addEventListener("contextmenu", (e) => { if (e.target.closest?.(FOOT_SEL)) e.preventDefault(); });
let footKey = null;
document.addEventListener("keydown", (e) => {
  const t = e.target.closest?.("[data-toggle]");
  if (!t || e.key !== " ") return;
  e.preventDefault();
  if (!e.repeat && !footKey) footKey = footDown(t, t.closest(FOOT_SEL) || t);
}, true);
document.addEventListener("keyup", (e) => {
  if (e.key !== " " || !footKey) return;
  e.preventDefault();
  const h = footKey; footKey = null; footUp(h);
}, true);
window.addEventListener("blur", () => { const h = footKey; footKey = null; footUp(h); });
$("#slots").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  state.slot = b.dataset.slot;
  renderUnit();
});
let modelSwitchAsOffline = false; // troca feita pelo app ao reconhecer o pedal
$("#model").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || b.disabled) return;
  const from = state.model;
  if (b.dataset.model === from) return;
  const offline = !state.client?.connected || modelSwitchAsOffline;
  if (offline) { const by = store.get("editBy", {}); store.set("editBy", { ...(by && typeof by === "object" ? by : {}), [from]: snapshot() }); }
  hideToast(); // um "Desfazer" antigo traria valores da outra versão
  state.model = b.dataset.model;
  store.set("model", state.model);
  renderLayout();
  undo.quiet = true; // trocar de versão não entra no histórico
  // Sem pedal, os timbres do app passam para a faixa da versão escolhida (ex.: Gain 80 do Baixo vira 7 na Guitarra).
  if (offline) {
    const saved = store.get("editBy", {})?.[state.model];
    if (okBank(saved)) state.edit = JSON.parse(JSON.stringify(saved)); // os presets que esta versão tinha
  }
  state.bank = null; // o que foi lido era da outra versão: não serve de referência ("editado", Reverter)
  P.SLOTS.forEach((sl) => (state.edit[sl] = P.clampParams(state.edit[sl]))); // conectado (ex.: simulação) também fica na faixa
  if (offline) {
    persistEdit();
    // Ao reconhecer o pedal, as edições guardadas desta versão ainda não estão nele: a leitura pergunta antes de trocar.
    if (modelSwitchAsOffline && okBank(store.get("editBy", {})?.[state.model])) store.set("offlineEdits", true);
  }
  undo.quiet = false;
  undoReset();
  tuner.range = P.MODELS[state.model].tunerRange;
  fillTunings();
  renderAll();
});
$("#btnUndo").addEventListener("click", () => undoStep(-1));
$("#btnRedo").addEventListener("click", () => undoStep(1));
$("#btnConnect").addEventListener("click", () => connect(false));
$("#btnSim").addEventListener("click", () => { if (state.client?.connected) state.client.disconnect(); connect(true); });
$("#btnRead").addEventListener("click", async () => {
  if (isDirty() && !(await ask("Ler do pedal?", "<p>As alterações não salvas no editor serão substituídas pelo que está gravado no pedal.</p>", "Ler"))) return;
  pedalOp(() => busy($("#btnRead"), () => readFromPedal()));
});
$("#btnRevert").addEventListener("click", () => {
  if (!state.bank) return;
  const before = snapshot();
  restoreSnapshot(Object.fromEntries(P.SLOTS.map((s) => [s, { ...state.bank[s] }])));
  toast("Voltou ao que está gravado no pedal.", { action: { label: "Desfazer", run: () => restoreSnapshot(before) } });
});

$("#btnSave").addEventListener("click", () => saveToPedal());
$("#btnSave2").addEventListener("click", () => saveToPedal());
["#picks", "#mbSlots"].forEach((g) => $(g).addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  state.slot = b.dataset.pick;
  renderUnit();
}));
$("#mbSave").addEventListener("click", () => saveToPedal());
$("#mbUndo").addEventListener("click", () => undoStep(-1));
async function saveToPedal() {
  if (!state.client?.connected) return toast("Conecte o pedal para salvar.");
  if (pedalBusy() || $("#dlg").open) return;
  const changed = P.SLOTS.filter((s) => state.bank && P.PARAMS.some((n) => state.bank[s][n] !== state.edit[s][n]));
  const ok = await ask("Salvar no pedal?",
    `<p>Grava os presets <b>A, B e C</b> como estão no editor na memória do pedal${changed.length ? ` (mudaram: <b>${changed.join(", ")}</b>)` : ""}.</p>
     <p class="hint">Antes, um backup do que está no pedal é guardado na aba Backup.</p>`, "Salvar");
  if (!ok) return;
  await pedalOp(() => busy($("#btnSave"), async () => { try {
    setConn("busy", "Gravando no pedal…");
    await flushDone();
    const before = await state.client.readMemory(P.BANK_MEMORY, P.BANK_ADDRESS, P.BANK_BYTES);
    if (!(state.client instanceof SimClient)) addBackup(before, "antes de salvar");
    const bytes = P.encodeBank(state.edit, before);
    const verified = await state.client.saveBank(bytes, state.slot);
    state.bank = P.decodeBank(await state.client.readMemory(P.BANK_MEMORY, P.BANK_ADDRESS, P.BANK_BYTES));
    persistEdit();
    renderUnit();
    toast(verified ? "Salvo no pedal e conferido." : "Gravado, mas a conferência não bateu. Use “Ler do pedal” para ver o que ficou.",
      { kind: verified ? "ok" : "err", action: verified ? undefined : { label: "Ler do pedal", run: () => $("#btnRead").click() } });
  } catch (e) {
    toast(`Falha ao salvar: ${e.message}. Nada foi perdido: o backup está na aba Backup.`, true);
  } finally {
    if (state.client?.connected) setConn("on", state.client.name);
  } }));
}
const flushDone = async () => { while (flushing || pending.size) await new Promise((r) => setTimeout(r, 30)); };

// ------------------------------------------------------------------ biblioteca
// Normaliza um timbre guardado ou importado: só os campos conhecidos, com os tipos certos.
const cleanLibItem = (x) => ({
  ...(x.id ? { id: String(x.id) } : {}),
  name: String(x.name).slice(0, 80),
  tags: Array.isArray(x.tags) ? x.tags.map(String).filter(Boolean).slice(0, 12) : [],
  model: P.MODELS[x.model] ? x.model : "guitar",
  params: P.clampParamsFor(x.params, P.MODELS[x.model] ? x.model : "guitar"),
  ...(x.at ? { at: +x.at || Date.now() } : {}),
});
const userLib = () => { const l = store.get("lib", []); return Array.isArray(l) ? l.filter((x) => x?.params && x.name).map(cleanLibItem) : []; };
// Cada versão mostra os knobs que definem o timbre dela (a serigrafia do próprio pedal).
const LIB_SPECS = {
  guitar: ["gain", "tone", "reverb", "mix"],
  bass: ["time", "modulation", "tone", "gain", "type"],
  acoustic: ["modulation", "tone", "gain", "type"],
};
let libTag = ""; // estilo escolhido no filtro
const GENRES = ["Guias de timbre", "Violões famosos", "Rock", "Blues", "Jazz", "Funk e soul", "Pop", "MPB e bossa", "Sertanejo", "Country", "Gospel e worship", "Reggae", "Indie e alternativo", "Ambiente", "Metal", "Punk"];
const TRASH_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SHARE_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// Copia para a área de transferência; se o sistema não deixar, mostra o texto para copiar à mão.
async function copyText(text, okMsg) {
  try { await navigator.clipboard.writeText(text); toast(okMsg, { kind: "ok" }); }
  catch {
    const p = ask("Copie o texto", `<p>O app não conseguiu copiar sozinho. Selecione tudo e copie:</p><textarea class="copybox" id="copyBox" readonly rows="7">${esc(text)}</textarea>`, null, [{ value: "ok", label: "Fechar", primary: true }]);
    $("#copyBox").focus(); $("#copyBox").select();
    await p;
  }
}
const shareItem = (x) => copyText(shareMessage(x), `Código de “${x.name}” copiado. Cole numa conversa; quem recebe usa Biblioteca → Colar código.`);
function libCard(x, i) {
  const M = P.MODELS[state.model], p = x.params;
  const silk = Object.fromEntries(M.knobs.map(([n, sk]) => [n, sk]));
  const head = M.amps.length ? M.amps[p.type]?.[0] ?? "" : M.name;
  const extras = [P.cabLabel(p.cabinet), p.delaySection ? M.sections.delaySection[1] : ""].filter(Boolean);
  const specs = LIB_SPECS[state.model].map((n) => {
    const r = Math.max(0, Math.min(1, p[n] / P.PARAM_MAX[n]));
    return `<li><span>${esc(silk[n])}</span><i style="--v:${r.toFixed(3)}"></i></li>`;
  }).join("");
  const here = P.SLOTS.filter((sl) => sameParams(state.edit[sl], p));
  const fav = favs.lib.has(libKey(x));
  return `<article class="card${x.user !== undefined ? " mine" : ""}" style="--i:${Math.min(i, 12)}">
      <header>
        <div><h3>${esc(x.name)}</h3><p class="meta">${esc(head)}${extras.length ? " · " + esc(extras.join(" · ")) : ""}</p></div>
        ${here.length ? `<span class="here">no ${here.join(", ")}</span>` : ""}
        <button class="fav" data-fav-lib="${i}" aria-pressed="${fav}" aria-label="${fav ? "Tirar dos favoritos" : "Marcar como favorito"}: ${esc(x.name)}" title="${fav ? "Tirar dos favoritos" : "Favorito"}">${STAR}</button>
      </header>
      <ul class="specs" aria-label="Principais knobs">${specs}</ul>
      ${x.tags?.length ? `<div class="tags">${x.tags.map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}
      ${x.guide ? guideHtml(x.guide, i) : ""}
      <footer>
        <span class="use-l" id="use${i}">Usar em</span>
        <div class="use" role="group" aria-labelledby="use${i}">
          ${P.SLOTS.map((sl) => `<button class="${here.includes(sl) ? "on" : ""}" data-load="${i}" data-slot="${sl}" aria-label="Usar “${esc(x.name)}” no preset ${sl}">${sl}</button>`).join("")}
        </div>
        <button class="icon-btn" data-share="${i}" aria-label="Compartilhar “${esc(x.name)}”" title="Copiar um código deste timbre para mandar por mensagem">${SHARE_ICON}</button>
        ${x.user !== undefined ? `<button class="icon-btn danger" data-del="${x.user}" aria-label="Excluir “${esc(x.name)}”" title="Excluir">${TRASH_ICON}</button>` : ""}
      </footer>
    </article>`;
}
// receita de um guia de timbre: dica, captador e a cadeia, com o que a CUBE já faz em destaque
function guideHtml(g, i) {
  const names = g.deck ? DECK_ROLES[state.model].map((r) => g.deck[r.id] && classicById(g.deck[r.id])?.name).filter(Boolean) : [];
  return `<details class="lguide">
      <summary>Como montar</summary>
      <p>${esc(g.tip)}</p>
      <p><b>Captador:</b> ${esc(g.pickup)}</p>
      <ol class="chain" aria-label="Ordem do sinal">${g.chain.map(([n, cube]) => `<li${cube ? ' class="cube"' : ""}>${esc(n)}${cube ? '<span class="sr-only"> (este timbre faz)</span>' : ""}</li>`).join("")}</ol>
      <p class="legend"><span class="key"></span> o que este timbre já faz na CUBE; o resto fica na guitarra ou em outros pedais.</p>
      ${g.note ? `<p class="hint">${esc(g.note)}</p>` : ""}
      ${g.deck ? `<button class="btn small guide-deck" data-guide-deck="${i}">Montar na Pedaleira</button>
      <p class="hint">Põe ${names.length ? esc(names.join(", ")) : "o amp limpo"} e o gabinete ${g.deck.cab || "automático"} na pedaleira do preset em edição.</p>` : ""}
    </details>`;
}
// chave do favorito: o modelo e o nome (o índice dos seus timbres muda quando um é excluído)
const libKey = (x) => `${x.model}|${x.user !== undefined ? "meu" : "pronto"}|${x.name}`;
function renderLibrary() {
  const q = fold($("#libSearch").value.trim());
  const M = P.MODELS[state.model];
  const all = [
    ...userLib().map((x, i) => ({ ...x, user: i })),
    ...STARTER,
  ].filter((x) => x.model === state.model);
  // filtros por estilo musical (os seus timbres ficam em "Meus"), na ordem fixa dos estilos
  const genreOf = (x) => (x.user !== undefined ? "Meus" : GENRES.includes(x.genre) ? x.genre : "Outros");
  const count = {};
  all.forEach((x) => (count[genreOf(x)] = (count[genreOf(x)] || 0) + 1));
  const nFav = all.filter((x) => favs.lib.has(libKey(x))).length;
  const genres = [...(nFav ? ["★ Favoritos"] : []), "Meus", ...GENRES, "Outros"].filter((g) => count[g] || (g === "★ Favoritos" && nFav));
  if (libTag && !genres.includes(libTag)) libTag = "";
  count["★ Favoritos"] = nFav;
  $("#libTags").innerHTML = genres.length > 1 ? [["", "Todos", all.length], ...genres.map((g) => [g, g, count[g]])]
    .map(([v, l, n]) => `<button data-tag="${esc(v)}" aria-pressed="${v === libTag}">${esc(l)}<small>${n}</small></button>`).join("") : "";
  const items = all
    .filter((x) => !libTag || (libTag === "★ Favoritos" ? favs.lib.has(libKey(x)) : genreOf(x) === libTag))
    .filter((x) => !q || fold([x.name, x.genre, ...(x.tags || []), M.amps[x.params.type]?.[0], x.guide?.tip, x.guide?.pickup, ...(x.guide?.chain || []).map((c) => c[0])].join(" ")).includes(q));
  const mine = items.filter((x) => x.user !== undefined), ready = items.filter((x) => x.user === undefined);
  let i = 0;
  const group = (title, list, note) => list.length ? `<section class="lib-group">
      <h2>${title} <small>${list.length}</small>${note ? `<span class="hint">${note}</span>` : ""}</h2>
      <div class="lib">${list.map((x) => libCard(x, i++)).join("")}</div></section>` : "";
  // timbres prontos agrupados por estilo: fica fácil achar jazz, blues, worship…
  const byGenre = [...GENRES, "Outros"].map((g) => [g, ready.filter((x) => genreOf(x) === g)]).filter(([, l]) => l.length);
  const readyOrdered = byGenre.flatMap(([, l]) => l);
  $("#lib").innerHTML = items.length
    ? group("Seus timbres", mine) + (mine.length || q ? "" : `<p class="hint lib-note">Use “Guardar na biblioteca” (menu Preset, no Editor) para salvar os seus aqui.</p>`)
      + byGenre.map(([g, l]) => group(esc(g), l)).join("")
    : q || libTag ? `<div class="empty"><b>Nenhum timbre encontrado${q ? ` para “${esc(q)}”` : ""}.</b>
        <span>Tente outra palavra ou mostre todos.</span>
        <button class="btn small" data-clear>Limpar busca e filtro</button></div>`
    : `<div class="empty"><b>Ainda não há timbres do ${esc(M.name)}.</b><span>Ajuste no Editor e use “Guardar na biblioteca”.</span></div>`;
  $("#lib")._items = [...mine, ...readyOrdered];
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
  if (b.dataset.share !== undefined) { const x = $("#lib")._items[+b.dataset.share]; return shareItem({ model: x.model, name: x.name, params: x.params }); }
  if (b.dataset.favLib !== undefined) {
    const x = $("#lib")._items[+b.dataset.favLib];
    toggleFav(favs.lib, libKey(x), b);
    // redesenha só quando o filtro de favoritos aparece, some ou está em uso; o foco volta para a mesma estrela
    const chip = !!$('#libTags [data-tag="★ Favoritos"]');
    if (libTag === "★ Favoritos" || chip !== favs.lib.size > 0 || !chip) {
      renderLibrary();
      const k = $("#lib")._items.findIndex((y) => libKey(y) === libKey(x));
      ($(`#lib [data-fav-lib="${k}"]`) || $("#libSearch")).focus();
    } else $('#libTags [data-tag="★ Favoritos"] small').textContent = [...userLib().map((y, n) => ({ ...y, user: n })), ...STARTER].filter((y) => y.model === state.model && favs.lib.has(libKey(y))).length;
    return;
  }
  if (b.dataset.guideDeck !== undefined) {
    const x = $("#lib")._items[+b.dataset.guideDeck], g = x.guide.deck, d = {};
    DECK_ROLES[state.model].forEach((r) => { if (g[r.id] && classicById(g[r.id])) d[r.id] = { id: g[r.id], on: true }; });
    if (g.cab) d.cab = g.cab;
    deckApply(d, `“${x.name}” montado na pedaleira do Preset ${state.slot}.`);
    $("#tb-board").click();
    return;
  }
  if (b.dataset.load !== undefined) {
    const x = $("#lib")._items[+b.dataset.load];
    const before = snapshot();
    applyParams(b.dataset.slot, x.params);
    state.slot = b.dataset.slot;
    renderUnit();
    renderLibrary();
    toast(`“${x.name}” no preset ${b.dataset.slot}. Salve no pedal para manter.`, { action: { label: "Desfazer", run: () => restoreSnapshot(before) } });
  }
  if (b.dataset.del !== undefined) {
    const lib = userLib();
    const [removed] = lib.splice(+b.dataset.del, 1);
    store.set("lib", lib);
    renderLibrary();
    toast(`“${removed.name}” excluído.`, { action: { label: "Desfazer", run: () => { const l = userLib(); l.splice(+b.dataset.del, 0, removed); store.set("lib", l); renderLibrary(); } } });
  }
});
$("#btnCopy").addEventListener("click", async () => {
  const from = state.slot, others = P.SLOTS.filter((s) => s !== from);
  const p = ask(`Preset ${from}: copiar ou trocar`, `
    <p>Escolha o outro preset. <b>Copiar</b> põe o ${from} por cima dele; <b>Trocar</b> troca os dois de lugar.</p>
    <div class="cabpick slots3" role="radiogroup" aria-label="Outro preset">
      ${others.map((s, i) => `<label><input type="radio" name="slotdest" value="${s}" ${i === 0 ? "checked" : ""}><span><b>${s}</b><small>${esc(KNOBS.type ? KNOBS.type[1](state.edit[s].type) : `Preset ${s}`)}</small></span></label>`).join("")}
    </div>
    <label class="chk"><input type="checkbox" id="cpDeck" checked> Levar junto a pedaleira montada</label>`,
    null, [{ value: "cancel", label: "Cancelar" }, { value: "swap", label: "Trocar de lugar" }, { value: "copy", label: "Copiar", primary: true }]);
  const v = await p;
  if (v !== "copy" && v !== "swap") return;
  const to = $("#dlg input[name=slotdest]:checked")?.value, withDeck = !!$("#cpDeck")?.checked;
  if (!P.SLOTS.includes(to)) return;
  const before = snapshot(), model = state.model, deckBefore = JSON.parse(JSON.stringify(deckAll()[model] ?? {}));
  const a = { ...state.edit[from] }, b = { ...state.edit[to] };
  undoBreak();
  applyParams(to, a);
  if (v === "swap") applyParams(from, b);
  if (withDeck) {
    const da = deckAll()[model]?.[from] ?? {}, db = deckAll()[model]?.[to] ?? {};
    deckStore(JSON.parse(JSON.stringify(da)), to, model);
    if (v === "swap") deckStore(JSON.parse(JSON.stringify(db)), from, model);
    undoTrack(); // a pedaleira entra no mesmo passo dos valores
  }
  undoBreak();
  state.slot = to;
  renderAll();
  toast(v === "copy" ? `Preset ${from} copiado para o ${to}. Salve no pedal para manter.` : `Presets ${from} e ${to} trocados de lugar. Salve no pedal para manter.`, {
    action: { label: "Desfazer", run: () => { const all = deckAll(); all[model] = deckBefore; store.set("deck", all); restoreSnapshot(before); } },
  });
});
$("#btnToLib").addEventListener("click", async () => {
  const d = await ask("Guardar na biblioteca", `<label>Nome<input type="text" id="libName" value="Meu timbre ${state.slot}"></label>
    <label>Etiquetas (separadas por vírgula)<input type="text" id="dlgTags" placeholder="rock, solo"></label>`, "Guardar");
  if (!d) return;
  const name = $("#libName", d).value.trim() || "Sem nome";
  const tags = $("#dlgTags", d).value.split(",").map((t) => t.trim()).filter(Boolean);
  store.set("lib", [{ model: state.model, name, tags, params: { ...state.edit[state.slot] }, at: Date.now() }, ...userLib()]);
  renderLibrary();
  toast(`“${name}” guardado na biblioteca.`, { kind: "ok" });
});
$("#btnShare").addEventListener("click", async () => {
  const d = await ask("Compartilhar o preset " + state.slot, `<label>Nome do timbre<input type="text" id="shName" maxlength="80" value="Meu timbre ${state.slot}"></label>
    <p class="hint">O código leva os 10 knobs e os 3 blocos deste preset. Não leva gabinetes (IR) trocados por você.</p>`, "Copiar código");
  if (d) shareItem({ model: state.model, name: $("#shName", d).value.trim() || `Meu timbre ${state.slot}`, params: { ...state.edit[state.slot] } });
});
$("#libPaste").addEventListener("click", async () => {
  const p = ask("Colar código de timbre", `<label>Código recebido<textarea class="copybox" id="pasteBox" rows="5" placeholder="aurora-rig:…"></textarea></label>
    <p class="hint">Pode colar a mensagem inteira: o app acha o código dentro dela.</p>`, "Guardar na biblioteca");
  $("#pasteBox").focus();
  try { const t = await navigator.clipboard.readText(); if (/aurora-rig:/.test(t) && $("#pasteBox") && !$("#pasteBox").value) $("#pasteBox").value = t; } catch { /* sem permissão de leitura: a pessoa cola */ }
  const d = await p;
  if (!d) return;
  let x;
  try { x = decodePreset($("#pasteBox", d).value); } catch (err) { return toast(`Não deu para ler: ${err.message}.`, true); }
  const lib = userLib();
  if (lib.some((y) => y.model === x.model && y.name === x.name && sameParamsOf(y.params, x.params))) return toast(`“${x.name}” já está na sua biblioteca.`);
  store.set("lib", [{ ...x, tags: ["recebido"], at: Date.now() }, ...lib]);
  libTag = ""; $("#libSearch").value = "";
  renderLibrary();
  toast(x.model === state.model ? `“${x.name}” guardado em Meus timbres.` : `“${x.name}” é da versão ${P.MODELS[x.model].label}: ficou guardado e aparece quando você escolher essa versão no topo.`, { kind: "ok" });
});
const sameParamsOf = (a, b) => P.PARAMS.every((n) => a[n] === b[n]);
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
    const data = await readJsonFile(e.target.files[0]);
    if (!Array.isArray(data.items)) throw new Error("não é uma biblioteca do Aurora RIG");
    const have = new Set(userLib().map((x) => x.model + x.name + JSON.stringify(x.params)));
    const items = data.items.filter((x) => x?.params && typeof x.params === "object" && x.name).map(cleanLibItem)
      .filter((x) => !have.has(x.model + x.name + JSON.stringify(x.params)));
    store.set("lib", [...items, ...userLib()]);
    renderLibrary();
    toast(items.length ? `${items.length} timbre(s) importado(s).` : "Nada novo: esses timbres já estão na biblioteca.", { kind: items.length ? "ok" : "info" });
  } catch (err) { toast(`Arquivo inválido: ${err.message}`, true); }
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
  const M = P.MODELS[state.model];
  $("#bkFactory").disabled = !M.factory;
  $("#bkFactory").title = M.factory ? `Carrega os presets A, B e C de fábrica do ${M.name} (mostra o que muda antes)` : `Os presets de fábrica do ${M.name} ainda não são conhecidos`;
  const list = backups();
  $("#backups").innerHTML = list.length ? list.map((b, i) => `
    <div class="bk">
      <span class="when">${new Date(b.at).toLocaleString("pt-BR")}</span>
      <span class="hint">${esc(b.why)}${b.model && b.model !== state.model ? ` · ${esc(P.MODELS[b.model]?.label ?? b.model)}` : ""}</span>
      <code>${esc(b.hex)}</code>
      <button class="btn small" data-bk-restore="${i}" title="Mostra o que muda e põe no editor; só vai para o pedal com “Salvar no pedal”">Abrir no editor</button>
      <button class="btn small" data-bk-dl="${i}">Baixar</button>
    </div>`).join("") : `<div class="empty"><b>Nenhum backup ainda</b>Ao conectar o pedal, o primeiro aparece aqui sozinho.</div>`;
}
const bytesOf = (hex) => Uint8Array.from(hex.trim().split(/\s+/).map((h) => parseInt(h, 16)));
const hexOk = (hex) => typeof hex === "string" && hex.trim().split(/\s+/).length === P.BANK_BYTES && hex.trim().split(/\s+/).every((h) => /^[0-9a-f]{1,2}$/i.test(h));
$("#backups").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const bk = backups()[+(b.dataset.bkRestore ?? b.dataset.bkDl)];
  if (b.dataset.bkDl !== undefined) {
    const bank = P.decodeBank(bytesOf(bk.hex));
    return download(`cube-baby-backup-${new Date(bk.at).toISOString().slice(0, 19).replace(/:/g, "")}.json`,
      { app: "aurora-rig", kind: "bank", model: bk.model, at: bk.at, hex: bk.hex, A: bank.A, B: bank.B, C: bank.C });
  }
  loadBankIntoEditor(bytesOf(bk.hex), `o backup de ${new Date(bk.at).toLocaleString("pt-BR")}`,
    { model: bk.model });
});
// Lista o que muda em cada preset: "GAIN 5/7 → 7/7". Os footswitches aparecem como ligado/desligado.
function bankDiffHtml(next) {
  const name = (n) => KNOBS[n]?.[3] ?? $(`[data-foot="${n}"]`)?.textContent ?? n;
  const fmt = (n, v) => (KNOBS[n] ? KNOBS[n][1](v) : v ? "ligado" : "desligado");
  return `<div class="diff">${P.SLOTS.map((s) => {
    const ch = P.PARAMS.filter((n) => fmt(n, state.edit[s][n]) !== fmt(n, next[s][n])); // MOD 7 e 8 são os dois "Desligado"
    return `<section><h4>Preset ${s}${ch.length ? ` <small>${ch.length} ${ch.length > 1 ? "mudanças" : "mudança"}</small>` : ""}</h4>${ch.length
      ? `<ul>${ch.map((n) => `<li><span>${esc(name(n))}</span><s>${esc(fmt(n, state.edit[s][n]))}</s><i aria-hidden="true">→</i><span class="sr-only">vira</span><b>${esc(fmt(n, next[s][n]))}</b></li>`).join("")}</ul>`
      : `<p class="hint">igual ao editor</p>`}</section>`;
  }).join("")}</div>`;
}
// what: "o backup", "o arquivo", "os presets de fábrica"
// model: a versão de onde o banco veio. Se for outra, oferece trocar antes: cada versão tem a sua faixa de valores.
async function loadBankIntoEditor(raw, what, { model } = {}) {
  const bank = P.decodeBank(raw);
  let note = "", undoSwitch = null;
  if (P.MODELS[model] && model !== state.model) {
    const from = state.model, theirs = P.MODELS[model].label, ours = P.MODELS[from].label;
    const pick = $(`#model [data-model="${model}"]`);
    if (pick.disabled) note = `Isto foi salvo na versão ${theirs}, e o pedal ligado é da versão ${ours}. Os valores abaixo foram ajustados para a faixa dela, e o som vai ser outro.`;
    else {
      // pedal real que o app não reconheceu: o seletor fica livre, mas carregar já toca nele
      const real = state.client?.connected && !(state.client instanceof SimClient);
      const warn = real ? `<p class="warnbox">O app não reconheceu a versão do pedal ligado, e os valores tocam nele assim que forem carregados. Só troque se ele for mesmo da versão ${theirs}.</p>` : "";
      const r = await ask("Trocar de versão?", `${warn}<p>Isto foi salvo na versão <b>${theirs}</b>, e a escolhida no topo é <b>${ours}</b>. Cada versão tem os seus knobs e a sua faixa de valores.</p><p>Troque de versão para carregar os valores originais. Sem trocar, eles são ajustados para a faixa da versão escolhida, e o som vai ser outro.</p>`, "", [
        { value: "cancel", label: "Cancelar" }, { value: "keep", label: "Ajustar os valores" }, { value: "switch", label: "Trocar de versão", primary: true }]);
      if (r === "switch") {
        const before = snapshot(), read = state.bank;
        pick.click();
        undoSwitch = () => { $(`#model [data-model="${from}"]`).click(); state.bank = read; restoreSnapshot(before); undoReset(); };
      } else if (r === "keep") note = `Valores da versão ${theirs} ajustados para a faixa da versão ${ours}.`;
      else return false;
    }
  }
  const next = Object.fromEntries(P.SLOTS.map((s) => [s, P.clampParams(bank[s])]));
  if (P.SLOTS.every((s) => P.PARAMS.every((n) => state.edit[s][n] === next[s][n]))) {
    toast(`Nada muda: ${what} e o editor já são iguais.`);
    return "same";
  }
  const go = await ask(`Carregar ${what}?`, `${note ? `<p class="warnbox">${note}</p>` : ""}<p>Isto é o que muda no editor (e ao vivo no pedal). Nada é gravado até você clicar em “Salvar no pedal”.</p>${bankDiffHtml(next)}`, "Carregar");
  if (!go) { undoSwitch?.(); return false; } // desistiu: volta também a versão que estava escolhida
  const before = snapshot();
  undoBreak();
  P.SLOTS.forEach((s) => applyParams(s, next[s]));
  undoBreak();
  homeTab().click();
  toast(`${what[0].toUpperCase() + what.slice(1)} no editor (e ao vivo). Clique em “Salvar no pedal” para gravar.`, { action: { label: "Desfazer", run: () => restoreSnapshot(before) } });
  return true;
}
$("#bkFactory").addEventListener("click", () => {
  const f = P.MODELS[state.model].factory;
  if (f) loadBankIntoEditor(bytesOf(f), "os presets de fábrica");
});
// Backup completo: presets + os 8 gabinetes lidos agora do pedal, num arquivo só.
$("#bkFull").addEventListener("click", () => { if (irConnected()) pedalOp(fullBackup); });
async function fullBackup() {
  await flushDone();
  const withIr = irReady();
  const ui = irBusy("Backup completo");
  try {
    ui.step("Lendo os presets…", 0.02);
    const bank = await state.client.readBank();
    if (!(state.client instanceof SimClient)) addBackup(bank.raw, "backup completo");
    const cabs = {};
    if (withIr) for (let cab = 1; cab <= 8; cab++) {
      const sec = await irRead(cab, ui, 0.06 + ((cab - 1) / 8) * 0.94, 0.94 / 8);
      const v = irStore()[cab] || {}; // o registro pode não ter sido gravado (armazenamento cheio)
      cabs[cab] = { original: v.original, originalAt: v.originalAt, current: IR.toB64(sec), name: v.name };
    }
    download(`aurora-rig-backup-completo-${new Date().toISOString().slice(0, 10)}.json`, {
      app: "aurora-rig", kind: "full-backup", model: state.model, at: Date.now(), sim: state.client instanceof SimClient || undefined,
      hex: P.toHex(bank.raw), A: bank.A, B: bank.B, C: bank.C,
      ...(withIr ? { format: "setor 4096 bytes base64", cabs } : {}),
    });
    store.set("fullBackupAt", Date.now());
    toast(withIr ? "Backup completo baixado: presets A, B, C e os 8 gabinetes." : "Backup baixado com os presets A, B e C (os gabinetes desta versão ainda não são lidos).", { kind: "ok" });
  } catch (err) { toast(`Não fiz o backup completo: ${err.message}.`, true); }
  finally { ui.done(); if (!$("#tab-cabs").hidden) renderCabsTab(); }
}
const MAX_JSON = 8 * 1024 * 1024; // arquivo maior que isso não é do app (e travaria a janela)
async function readJsonFile(file) {
  if (!file) throw new Error("nenhum arquivo escolhido");
  if (file.size > MAX_JSON) throw new Error("arquivo grande demais para ser um backup do app");
  try { return JSON.parse(await file.text()); } catch { throw new Error("não é um arquivo JSON"); }
}
// Dados do app: tudo o que fica guardado só neste computador.
const APP_KEYS = ["lib", "deck", "stage", "foot", "backups", "ir", "ir.acoustic", "ir.bass", "edit", "editBy", "model"];
$("#bkAppExport").addEventListener("click", () => {
  const data = Object.fromEntries(APP_KEYS.map((k) => [k, store.get(k, null)]).filter(([, v]) => v !== null));
  download(`aurora-rig-dados-${new Date().toISOString().slice(0, 10)}.json`, { app: "aurora-rig", kind: "app-data", at: Date.now(), data });
  toast("Dados do app baixados. Para levar a outro computador, use “Importar arquivo” lá.", { kind: "ok" });
});
// Junta sem apagar nada: timbres e backups novos entram, originais já guardados nunca são trocados,
// pedaleiras só preenchem os presets que estão vazios aqui.
async function importAppData(d) {
  const x = d.data || {};
  const lib = Array.isArray(x.lib) ? x.lib.filter((i) => i?.params && typeof i.params === "object" && i.name).map(cleanLibItem) : [];
  const have = new Set(userLib().map((i) => i.model + i.name + JSON.stringify(i.params)));
  const newLib = lib.filter((i) => !have.has(i.model + i.name + JSON.stringify(i.params)));
  const bks = Array.isArray(x.backups) ? x.backups.filter((b) => hexOk(b?.hex)) : [];
  const oldBk = backups(), seen = new Set(oldBk.map((b) => b.at + b.hex));
  // só ocupa o espaço livre do histórico (30): nenhum backup daqui sai para dar lugar a um do arquivo
  const newBk = bks.filter((b) => !seen.has(b.at + b.hex)).map((b) => ({ at: +b.at || Date.now(), why: String(b.why || "importado").slice(0, 40), hex: b.hex, model: P.MODELS[b.model] ? b.model : undefined }))
    .sort((a, b) => b.at - a.at).slice(0, Math.max(0, 30 - oldBk.length));
  const cabs = x.ir && typeof x.ir === "object" ? x.ir : {};
  const nCabs = ["ir", "ir.acoustic", "ir.bass"].reduce((s, k) => s + Object.values(x[k] && typeof x[k] === "object" ? x[k] : {}).filter((v) => v?.original).length, 0);
  const go = await ask("Importar dados do app?", `<p>Do arquivo entram, sem apagar nada daqui:</p>
    <ul class="irnotes"><li>${newLib.length} timbre(s) novo(s) na biblioteca</li><li>${newBk.length} backup(s) de presets</li><li>até ${nCabs} original(is) de gabinete (os já guardados aqui não são trocados)</li><li>pedaleiras só nos presets que estão vazios aqui</li><li>cenas do Palco só nas versões que ainda não têm cenas aqui</li></ul>`, "Importar");
  if (!go) return;
  store.set("lib", [...newLib, ...userLib()]);
  store.set("backups", [...newBk, ...oldBk].sort((a, b) => b.at - a.at));
  const r = state.client instanceof SimClient && state.client.connected ? { n: 0, skipped: 0 } : importIrOriginalsInto("ir", cabs);
  for (const key of ["ir.acoustic", "ir.bass"]) {
    const more = x[key] && typeof x[key] === "object" ? x[key] : {};
    if (!(state.client instanceof SimClient && state.client.connected)) { const r2 = importIrOriginalsInto(key, more); r.n += r2.n; r.skipped += r2.skipped; }
  }
  const deckIn = x.deck && typeof x.deck === "object" ? x.deck : {};
  const deck = deckAll();
  for (const [model, slots] of Object.entries(deckIn)) {
    if (!P.MODELS[model] || !slots || typeof slots !== "object") continue;
    for (const sl of P.SLOTS) if (slots[sl] && typeof slots[sl] === "object" && deckEmptyAny(deck[model]?.[sl])) (deck[model] ??= {})[sl] = cleanDeckSlot(slots[sl]);
  }
  store.set("deck", deck);
  undo.base = undoShot(); // importar não é passo do Ctrl+Z
  const stIn = x.stage && typeof x.stage === "object" && !Array.isArray(x.stage) ? x.stage : {};
  const stAll = stageAll();
  for (const [model, st] of Object.entries(stIn)) {
    if (!P.MODELS[model] || !st || typeof st !== "object") continue;
    const inc = cleanStage(st, model), have = cleanStage(stAll[model] || {}, model);
    if (inc.songs.some((x) => x.scenes.length) && !have.songs.some((x) => x.scenes.length)) stAll[model] = inc;
  }
  store.set("stage", stAll);
  renderLibrary(); renderBackups(); renderDeck(); renderStage();
  toast(`Importado: ${newLib.length} timbre(s), ${newBk.length} backup(s), ${r.n} original(is) de gabinete.${r.skipped ? ` ${r.skipped} original(is) diferente(s) não foram trocados.` : ""}`, { kind: "ok" });
}
const deckEmptyAny = (d) => !d || !Object.keys(d).length;
// Pedaleira vinda de arquivo: só gabinete 0–8 e pedais que existem no app (nada de texto solto na tela).
function cleanDeckSlot(d) {
  const out = {};
  const cab = Math.round(+d.cab || 0);
  if (cab >= 1 && cab <= 8) out.cab = cab;
  for (const roles of Object.values(DECK_ROLES)) for (const r of roles) {
    const v = d[r.id];
    if (v && typeof v.id === "string" && classicById(v.id)) out[r.id] = { id: v.id, on: v.on !== false, ...cleanHand(v.hand, P.PARAMS) };
  }
  if (Object.keys(out).length) Object.assign(out, cleanHand(d.hand, P.PARAMS));
  return out;
}
$("#bkImport").addEventListener("change", async (e) => {
  try {
    const d = await readJsonFile(e.target.files[0]);
    if (d?.kind === "app-data") { e.target.value = ""; return await importAppData(d); }
    if (d?.kind === "ir-backup") {
      if (d.sim) throw new Error("o arquivo foi feito no Simular: as IRs dele não são do pedal");
      if ((d.model || "guitar") !== state.model) throw new Error(`o arquivo é de um ${P.MODELS[d.model]?.name ?? d.model}; escolha essa versão no topo antes`);
      const r = importIrOriginals(d.cabs);
      e.target.value = "";
      return toast(`${r.n} original(is) de gabinete guardado(s) no app.${r.skipped ? ` ${r.skipped} não foram trocados (o app já guarda outro original para esse gabinete).` : ""}`, { kind: r.skipped ? "err" : "ok" });
    }
    const hasSlots = P.SLOTS.every((s) => d?.[s] && typeof d[s] === "object");
    if (!(typeof d?.hex === "string" || (d?.kind === "bank" && hasSlots) || hasSlots)) throw new Error("não é um backup de presets (use o arquivo baixado na aba Backup)");
    if (typeof d.hex === "string" && !hexOk(d.hex)) throw new Error("o banco do arquivo está incompleto ou com valores inválidos");
    const raw = typeof d.hex === "string" ? bytesOf(d.hex) : P.encodeBank(d, null, P.MODELS[d.model] ? d.model : undefined);
    if (raw.length !== P.BANK_BYTES) throw new Error("o banco do arquivo está incompleto");
    const loaded = await loadBankIntoEditor(raw, "o arquivo", { model: d.model });
    const other = P.MODELS[d.model] && d.model !== state.model; // depois da pergunta: a versão pode ter sido trocada
    if (loaded && d.kind === "full-backup" && d.cabs && d.sim) toast("Esse backup foi feito no Simular: os gabinetes dele não entram como originais do pedal.");
    else if (loaded && d.kind === "full-backup" && d.cabs && !other) { // os originais dos gabinetes vão para o app (nunca para o pedal)
      const r = importIrOriginals(d.cabs);
      if (r.n || r.skipped) toast(`${r.n} original(is) de gabinete guardado(s) no app.${r.skipped ? ` ${r.skipped} não foram trocados (o app já guarda outro original para esse gabinete).` : ""}`, { kind: r.skipped ? "err" : "ok" });
    }
  } catch (err) { toast(`Arquivo inválido: ${err.message}`, true); }
  e.target.value = "";
});

// ------------------------------------------------------------------ log
const logLines = [];
function addLog({ dir, text, t }) {
  logLines.push({ dir, line: `${new Date(t).toLocaleTimeString("pt-BR")}.${String(t % 1000).padStart(3, "0")} ${dir === "out" ? "→" : dir === "in" ? "←" : "·"} ${text}` });
  if (logLines.length > 500) logLines.shift();
  if (!$("#tab-log").hidden) renderLog();
}
function renderLog() {
  const el = $("#log");
  el.innerHTML = logLines.map((l) => `<span class="${l.dir}">${esc(l.line)}</span>`).join("\n");
  el.scrollTop = el.scrollHeight;
}
$("#logClear").addEventListener("click", () => { logLines.length = 0; renderLog(); });
// Texto para colar num relato de problema: o que o app, o sistema e o pedal são, e o que acabou de acontecer.
function diagText() {
  const c = state.client, d = state.devInfo, hx = (n) => "0x" + n.toString(16);
  const uad = navigator.userAgentData;
  let ports = "não pedido ainda";
  try { if (c?.access) { const p = c.ports(); ports = `entradas [${p.inputs.map((x) => x.name).join(", ") || "nenhuma"}], saídas [${p.outputs.map((x) => x.name).join(", ") || "nenhuma"}]`; } } catch { /* sem acesso */ }
  return [
    `Aurora RIG ${VERSION} (${typeof window.janelaMinimizar === "function" ? "janela do app" : "navegador"})`,
    `Sistema: ${uad?.platform || navigator.platform || "?"} · ${uad?.brands?.map((b) => `${b.brand} ${b.version}`).join(", ") || navigator.userAgent}`,
    `Janela: ${innerWidth}×${innerHeight} @${devicePixelRatio}x`,
    `Versão escolhida no app: ${P.MODELS[state.model].label}`,
    `Pedal: ${c?.connected ? (c instanceof SimClient ? "simulação" : `conectado (${c.name || "sem nome"})`) : "desconectado"}`,
    `Aparelho: ${d && !d.sim ? `versão ${hx(d.version)}, chip ${hx(d.chip)}, gabinetes em ${hx(d.irBase)}` : "não informado"}`,
    `Web MIDI: ${navigator.requestMIDIAccess ? "sim" : "não"} · portas: ${ports}`,
    `Pedal MIDI de pé: ${foot.name || "nenhum"}`,
    `Áudio: escolher saída ${typeof AudioContext !== "undefined" && "setSinkId" in AudioContext.prototype ? "sim" : "não"} · afinador ${tuner.running ? "ligado" : "desligado"}`,
    `Alterações não salvas: ${isDirty() ? "sim" : "não"}`,
    `Últimas mensagens (${Math.min(30, logLines.length)} de ${logLines.length}):`,
    ...logLines.slice(-30).map((l) => "  " + l.line),
  ].join("\n");
}
$("#logDiag").addEventListener("click", () => copyText(diagText(), "Diagnóstico copiado. Cole no relato do problema (não leva seus timbres)."));

// ------------------------------------------------------------------ afinador
const tuner = new Tuner(onPitch);
tuner.range = P.MODELS[state.model].tunerRange;
function fillTunings() {
  const sel = $("#tunPreset");
  sel.innerHTML = Object.keys(TUNINGS[state.model]).map((k) => `<option>${esc(k)}</option>`).join("");
  renderTunerStrings();
}
function renderTunerStrings() {
  const notes = TUNINGS[state.model][$("#tunPreset").value] || [];
  $("#tunStrings").innerHTML = notes.map((n) => `<span data-n="${n}">${n.replace(/\d/, "")}<small>${n.slice(-1)}</small></span>`).join("");
}
// Régua de 21 LEDs de 5 cents (-50 a +50): vermelho longe, amarelo perto, verde no centro.
$("#tunLeds").innerHTML = Array.from({ length: 21 }, (_, k) => `<i class="${k === 10 ? "g" : Math.abs(k - 10) <= 2 ? "y" : ""}"></i>`).join("");
function setTunerOn(on) {
  $("#tunBox").classList.toggle("on", on);
  $("#tunStart").setAttribute("aria-pressed", on);
  $("#tunStart").setAttribute("aria-label", on ? "Afinador: desligar" : "Afinador: ligar");
  $("#tunState").textContent = on ? "OUVINDO" : "DESLIGADO";
  if (!on) {
    $("#tunNote").textContent = "–"; $("#tunNote").className = "note idle";
    $("#tunCents").textContent = "pise na chave e toque uma corda";
    $$("#tunLeds i, #tunFlat, #tunSharp, #tunStrings span").forEach((x) => x.classList.remove("on", "hit"));
    meterReset();
  } else $("#tunCents").textContent = "toque uma corda";
}
// Medidor de entrada: barra em dB com marca de pico (segura 1 s) e CLIP (segura 1,5 s).
const meter = { hold: -60, holdAt: 0, clipAt: 0, txtAt: 0 };
const meterPct = (db) => `${Math.max(0, Math.min(100, ((db + 60) / 60) * 100)).toFixed(1)}%`;
function meterReset() {
  meter.hold = -60; meter.clipAt = 0;
  $("#tunMeter").style.setProperty("--v", "0%"); $("#tunMeter").style.setProperty("--h", "0%");
  $("#tunMeter").setAttribute("aria-valuenow", "-60"); $("#tunMeter").setAttribute("aria-valuetext", "sem sinal");
  $("#tunDb").textContent = "–"; $("#tunClip").classList.remove("on");
}
tuner.onLevel = ({ db, clip }) => {
  const now = performance.now(), m = $("#tunMeter");
  if (db >= meter.hold || now - meter.holdAt > 1000) { meter.hold = db; meter.holdAt = now; }
  if (clip) meter.clipAt = now;
  m.style.setProperty("--v", meterPct(db));
  m.style.setProperty("--h", meterPct(meter.hold));
  if (now - meter.txtAt < 120) return; // o número e o leitor de tela não precisam de 60 atualizações por segundo
  meter.txtAt = now;
  const clipping = now - meter.clipAt < 1500 && meter.clipAt > 0;
  $("#tunClip").classList.toggle("on", clipping);
  const quiet = meter.hold <= -59;
  $("#tunDb").textContent = quiet ? "–" : `${meter.hold.toFixed(0)} dB`;
  m.setAttribute("aria-valuenow", meter.hold.toFixed(0));
  m.setAttribute("aria-valuetext", quiet ? "sem sinal" : clipping ? `${meter.hold.toFixed(0)} dB, alto demais` : `${meter.hold.toFixed(0)} dB`);
};
function onPitch(hz) {
  const a4 = +$("#tunA4").value || 440;
  if (!hz) { $$("#tunLeds i").forEach((x) => x.classList.remove("on")); $("#tunFlat").classList.remove("on"); $("#tunSharp").classList.remove("on"); return; }
  const notes = TUNINGS[state.model][$("#tunPreset").value] || [];
  // mira a corda da afinação mais próxima; se nenhuma estiver perto, mostra a nota cromática
  let target = null, best = Infinity;
  for (const n of notes) { const d = Math.abs(1200 * Math.log2(hz / freqOf(n, a4))); if (d < best) { best = d; target = n; } }
  let name, cents;
  if (target && best < 150) { name = target; cents = Math.round(1200 * Math.log2(hz / freqOf(target, a4))); }
  else ({ name, cents } = noteFromFreq(hz, a4));
  const inTune = Math.abs(cents) <= 4;
  $("#tunNote").textContent = name.replace(/\d/, "");
  $("#tunNote").className = `note${inTune ? " in" : ""}`;
  $("#tunCents").textContent = `${hz.toFixed(1)} Hz · ${cents > 0 ? "+" : ""}${cents} cents ${inTune ? "· afinado" : cents < 0 ? "· aperte" : "· afrouxe"}`;
  const k = 10 + Math.max(-10, Math.min(10, Math.round(cents / 5)));
  $$("#tunLeds i").forEach((x, n) => x.classList.toggle("on", inTune ? Math.abs(n - 10) <= 0 : n === k));
  $("#tunFlat").classList.toggle("on", !inTune && cents < 0);
  $("#tunSharp").classList.toggle("on", !inTune && cents > 0);
  $$("#tunStrings span").forEach((s) => s.classList.toggle("hit", s.dataset.n === name && inTune));
}
// Lista as entradas de áudio (os nomes só aparecem depois da permissão) e escolhe a do pedal:
// o CUBE Baby aparece como "Linha (USB-Audio)", então o músico não precisa procurar. Devolve o deviceId escolhido.
async function fillInputs() {
  const devs = await tuner.devices();
  let cur = $("#tunInput").value;
  $("#tunInput").innerHTML = `<option value="">Padrão do sistema</option>` + devs.map((d) => `<option value="${esc(d.deviceId)}">${esc(d.label || "Entrada")}</option>`).join("");
  const pedal = devs.find((d) => /usb-?audio|cube/i.test(d.label));
  if (!cur && pedal) cur = pedal.deviceId;
  $("#tunInput").value = devs.some((d) => d.deviceId === cur) ? cur : "";
  return $("#tunInput").value;
}
$("#tunPreset").addEventListener("change", renderTunerStrings);
$("#tunStart").addEventListener("click", async () => {
  if (tuner.running) { tuner.stop(); setTunerOn(false); return; }
  try {
    setTunerOn(true);
    await tuner.start($("#tunInput").value);
    if (!tuner.stream) return; // parado (ou trocou de aba) enquanto o sistema pedia o microfone
    const had = $("#tunInput").value;
    const cur = await fillInputs();
    fillPadOutputs();
    if (!had && cur) await tuner.start(cur);
  } catch (e) { tuner.stop(); setTunerOn(false); toast(`Sem acesso ao áudio: ${e.message}`, true); }
});
$("#tunInput").addEventListener("change", () => {
  if (tuner.stream) tuner.start($("#tunInput").value).catch((e) => { tuner.stop(); setTunerOn(false); toast(`Sem acesso ao áudio: ${e.message}`, true); });
});

// ------------------------------------------------------------------ metrônomo
// Toca pela saída de áudio do computador e continua ligado em qualquer aba. Liga pela chave do pedal na aba
// Ensaio ou pela chave CLICK do Palco. O andamento e o compasso ficam guardados.
const metro = new Metronome(onBeat);
const tap = new Tap();
{
  const m = store.get("metro", {});
  if (Number.isFinite(m?.bpm)) metro.bpm = Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(m.bpm)));
  if (METERS[m?.meter]) metro.meter = m.meter;
  if (SOUNDS[m?.sound]) metro.sound = m.sound;
  if (Number.isFinite(m?.vol)) metro.volume = Math.max(0, Math.min(1, m.vol));
}
$("#metMeter").innerHTML = Object.keys(METERS).map((k) => `<option>${k}</option>`).join("");
$("#metSound").innerHTML = Object.entries(SOUNDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
const MET_R = 32, MET_C = 2 * Math.PI * MET_R, MET_ARC = MET_C * 0.75;
$$("#metKnob .track, #metKnob .fill").forEach((c) => { c.setAttribute("stroke-dasharray", `${MET_ARC} ${MET_C}`); c.setAttribute("transform", "rotate(135 40 40)"); });
const metSave = () => store.set("metro", { bpm: metro.bpm, meter: metro.meter, sound: metro.sound, vol: metro.volume });
function renderMetro() {
  const f = (metro.bpm - BPM_MIN) / (BPM_MAX - BPM_MIN);
  $("#metKnob .fill").style.strokeDashoffset = MET_ARC * (1 - f);
  $("#metKnob .ptr").style.transform = `rotate(${-135 + f * 270}deg)`;
  $("#metKnob").setAttribute("aria-valuenow", metro.bpm);
  $("#metKnob").setAttribute("aria-valuetext", `${metro.bpm} BPM`);
  $("#metBpmLcd").textContent = metro.bpm;
  if (document.activeElement !== $("#metBpm")) $("#metBpm").value = metro.bpm;
  $("#metMeterLcd").textContent = metro.meter;
  $("#metMeter").value = metro.meter;
  $("#metSound").value = metro.sound;
  $("#metVol").value = Math.round(metro.volume * 100);
  $("#stageClickBpm").textContent = `${metro.bpm} BPM · ${metro.meter}`;
  if ($("#metDelayRow")) renderDelayRow();
  const m = METERS[metro.meter];
  if ($("#metBeats").childElementCount !== m.beats || $("#metBeats").dataset.m !== metro.meter) {
    $("#metBeats").innerHTML = Array.from({ length: m.beats }, (_, b) => `<i class="${b === 0 || m.accents.includes(b) ? "acc" : ""}"></i>`).join("");
    $("#metBeats").dataset.m = metro.meter;
  }
  const on = metro.running;
  $("#metBox").classList.toggle("on", on);
  $("#metStart").setAttribute("aria-pressed", on);
  $("#metStart").setAttribute("aria-label", on ? "Metrônomo: desligar" : "Metrônomo: ligar");
  $("#metState").textContent = on ? "TOCANDO" : "DESLIGADO";
  $("#stageClick").setAttribute("aria-pressed", on);
  if (!on) $$("#metBeats i").forEach((x) => x.classList.remove("on"));
}
function setBpm(v) {
  const n = Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(v)));
  if (!Number.isFinite(n) || n === metro.bpm) return renderMetro();
  metro.bpm = n; metSave(); renderMetro();
  delaySync();
  loopTempoChanged();
}
// O loop tem o tamanho do andamento e do compasso em que foi gravado: se o clique muda, ele para (dá para apagar e gravar outro).
function loopTempoChanged() {
  if (!looper.layers.length || looper.state === "stopped") return;
  looper.stop(); renderLoop();
  $("#loopMsg").textContent = "parado: o andamento mudou";
}

// ---- delay no andamento (Guitarra): o TIME acompanha o CLICK, a música do repertório e o tap
// O passo → ms vem da calibração pelo ouvido (ninguém publicou a tabela do pedal).
const delayCfg = () => {
  const d = store.get("delaySync", {}) || {};
  return { note: DELAY_NOTES[d.note] ? d.note : "", points: Array.isArray(d.points) ? d.points.filter((p) => Number.isFinite(p?.step) && Number.isFinite(p?.ms)).slice(0, 2) : [] };
};
let delayWarned = 0;
function delaySync(force = false) {
  if (state.model !== "guitar") return;
  const c = delayCfg(), fit = fitPoints(c.points);
  if (!c.note || !fit) return;
  const ms = noteMs(metro.bpm, c.note), step = stepFor(ms, fit, P.PARAM_MAX.time);
  if (step === null) {
    if (force || !delayWarned) toast(`${Math.round(ms)} ms (${DELAY_NOTES[c.note].label.toLowerCase()} a ${metro.bpm} BPM) fica fora do TIME do pedal (${rangeMs(fit, P.PARAM_MAX.time).join("–")} ms).`);
    delayWarned = true; // avisa ao sair da faixa, não a cada BPM do knob
    return;
  }
  delayWarned = false;
  if (state.edit[state.slot].time !== step) setParam("time", step);
  renderDelayRow();
}
function renderDelayRow() {
  const row = $("#metDelayRow");
  row.hidden = state.model !== "guitar";
  if (row.hidden) return;
  const c = delayCfg(), fit = fitPoints(c.points);
  const sel = $("#metDelay");
  sel.innerHTML = `<option value="">Desligado</option>` + Object.entries(DELAY_NOTES).map(([k, v]) => `<option value="${k}" ${fit ? "" : "disabled"}>${v.label}</option>`).join("");
  sel.value = fit ? c.note : "";
  $("#metDelayInfo").textContent = !fit ? "calibre uma vez para ligar"
    : c.note ? `${Math.round(noteMs(metro.bpm, c.note))} ms → TIME ${state.edit[state.slot].time}` : `cada passo ≈ ${Math.round(fit.a)} ms`;
}
$("#metDelay").addEventListener("change", (e) => {
  const d = store.get("delaySync", {}) || {};
  store.set("delaySync", { ...d, note: e.target.value });
  if (e.target.value && state.edit[state.slot].delaySection === 0) setParam("delaySection", 1);
  delaySync(true); renderDelayRow();
});
$("#metDelayCal").addEventListener("click", delayCalDialog);
async function delayCalDialog() {
  if (state.model !== "guitar") return;
  const c = delayCfg(), pts = [...c.points];
  const defs = [140, 90];
  const row = (i) => {
    const p = pts[i], bpm = p ? Math.round(60000 / p.ms) : defs[i];
    return `<div class="cal-row" data-cal="${i}">
      <b>${i + 1}º ponto</b>
      <label>Andamento<span class="suffix"><input type="number" class="cal-bpm" min="40" max="240" value="${bpm}"><span>BPM</span></span></label>
      <button type="button" class="btn small" data-cal-act="click">Tocar o CLICK</button>
      <label class="cal-time">TIME <input type="range" class="cal-step" min="0" max="${P.PARAM_MAX.time}" value="${p ? p.step : state.edit[state.slot].time}"><output>${p ? p.step : state.edit[state.slot].time}</output></label>
      <button type="button" class="btn small primary-soft" data-cal-act="save">Guardar</button>
      <small class="cal-ok">${p ? `guardado: TIME ${p.step} = ${Math.round(p.ms)} ms` : "ainda não"}</small>
    </div>`;
  };
  const body = () => `<p>O app ainda não sabe quantos milissegundos vale cada passo do <b>TIME</b> no seu pedal. Ensine pelo ouvido, em dois andamentos:</p>
    <ol class="cal-steps"><li>Suba o MIX e deixe o FEEDBACK baixo, para ouvir uma repetição só.</li>
    <li>Toque o CLICK e pise uma nota curta junto com um clique.</li>
    <li>Mova o TIME até a repetição cair em cima do clique seguinte (o pedal muda na hora) e clique em <b>Guardar</b>.</li></ol>
    ${row(0)}${row(1)}<p class="hint" id="calFit"></p>`;
  const p = ask("Calibrar o delay no tempo", body(), null, [{ value: "cancel", label: "Fechar" }, { value: "ok", label: "Pronto", primary: true }]);
  if (state.edit[state.slot].delaySection === 0) setParam("delaySection", 1);
  const showFit = () => { const f = fitPoints(pts); $("#calFit").textContent = f ? `Cada passo ≈ ${Math.round(f.a)} ms; o TIME vai de ${rangeMs(f, P.PARAM_MAX.time).join(" a ")} ms.` : "Faltam os dois pontos, em andamentos diferentes."; };
  showFit();
  const off = new AbortController(); // os ouvintes saem com a janela (o #dlgBody é reaproveitado)
  $("#dlgBody").addEventListener("input", (e) => {
    if (!e.target.classList.contains("cal-step")) return;
    e.target.nextElementSibling.textContent = e.target.value;
    setParam("time", +e.target.value);
  }, { signal: off.signal });
  $("#dlgBody").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-cal-act]");
    if (!b) return;
    const r = b.closest("[data-cal]"), i = +r.dataset.cal, bpm = Math.max(40, Math.min(240, +$(".cal-bpm", r).value || defs[i]));
    if (b.dataset.calAct === "click") { setBpm(bpm); if (!metro.running) await metroToggle(); return; }
    pts[i] = { step: +$(".cal-step", r).value, ms: 60000 / bpm };
    $(".cal-ok", r).textContent = `guardado: TIME ${pts[i].step} = ${Math.round(pts[i].ms)} ms`;
    showFit();
  }, { signal: off.signal });
  await p;
  off.abort();
  const f = fitPoints(pts);
  if (pts.length) store.set("delaySync", { ...(store.get("delaySync", {}) || {}), points: pts.filter(Boolean) });
  if (pts.filter(Boolean).length === 2 && !f) toast("Os dois pontos não fecham (TIME maior tem de dar eco mais longo). Calibre de novo.", true);
  else if (f) toast(`Delay calibrado: cada passo do TIME ≈ ${Math.round(f.a)} ms. Escolha a figura em “Delay no tempo”.`, { kind: "ok" });
  renderDelayRow();
}
function onBeat(b, accent) {
  $$("#metBeats i").forEach((x, n) => x.classList.toggle("on", n === b));
  for (const led of [$("#metLed"), $("#stageClick .fsw-led")]) {
    led.classList.remove("flash", "acc"); void led.offsetWidth; // reinicia a animação
    led.classList.add("flash"); led.classList.toggle("acc", accent === 2);
  }
}
async function metroToggle() {
  try { await metro.toggle(); } catch (e) { toast(`Sem áudio para o metrônomo: ${e.message}`, true); }
  if (!metro.running && looper.layers.length && looper.state !== "stopped") { looper.stop(); renderLoop(); } // o loop segue o clique
  renderMetro();
}
$("#metStart").addEventListener("click", metroToggle);
$("#stageClick").addEventListener("click", metroToggle);
$("#metTap").addEventListener("click", () => { const b = tap.hit(); if (b) setBpm(b); });
$("#metMinus").addEventListener("click", () => setBpm(metro.bpm - 1));
$("#metPlus").addEventListener("click", () => setBpm(metro.bpm + 1));
$("#metBpm").addEventListener("change", (e) => setBpm(+e.target.value || metro.bpm));
$("#metMeter").addEventListener("change", (e) => { metro.meter = e.target.value; metro.beat = 0; metSave(); renderMetro(); loopTempoChanged(); });
$("#metSound").addEventListener("change", (e) => { metro.sound = e.target.value; metSave(); });
$("#metVol").addEventListener("input", (e) => { metro.setVolume(e.target.value / 100); metSave(); });
{ // knob: arrastar para cima/baixo (Shift = mais fino), roda do mouse com o knob em foco e setas (Shift = de 10 em 10)
  const k = $("#metKnob");
  let y0 = 0, b0 = 0, px = 2, acc = 0;
  const anchor = (e) => { y0 = e.clientY; b0 = metro.bpm; px = e.shiftKey ? 8 : 2; };
  k.addEventListener("pointerdown", (e) => { if (e.button !== 0) return; k.focus(); anchor(e); k.setPointerCapture(e.pointerId); k.classList.add("drag"); });
  k.addEventListener("pointermove", (e) => {
    if (!k.classList.contains("drag")) return;
    if ((px === 8) !== e.shiftKey) return anchor(e); // trocar Shift no meio não dá salto
    const raw = b0 + (y0 - e.clientY) / px;
    setBpm(raw);
    if (raw < BPM_MIN || raw > BPM_MAX) { y0 = e.clientY; b0 = metro.bpm; } // sem zona morta depois do fim
  });
  const end = () => k.classList.remove("drag");
  k.addEventListener("pointerup", end); k.addEventListener("pointercancel", end);
  k.addEventListener("wheel", (e) => {
    if (document.activeElement !== k) return; // rolar a página por cima não muda o andamento
    e.preventDefault();
    acc += e.deltaY || e.deltaX; // trackpad: acumula; Shift+roda chega como deltaX
    if (Math.abs(acc) < 50) return;
    setBpm(metro.bpm + (acc < 0 ? 1 : -1));
    acc = 0;
  }, { passive: false });
  k.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 10 : 1;
    const d = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: 10, PageDown: -10 }[e.key];
    if (d) { e.preventDefault(); setBpm(metro.bpm + d); }
    else if (e.key === "Home") { e.preventDefault(); setBpm(BPM_MIN); }
    else if (e.key === "End") { e.preventDefault(); setBpm(BPM_MAX); }
  });
}
renderMetro();

// ------------------------------------------------------------------ gravador A/B
// Grava o som que sai do pedal (a mesma entrada do afinador) em dois takes. Cada take guarda o timbre
// usado, para voltar a ele depois. Na comparação, A e B tocam juntos e a troca é instantânea.
const recorder = new TakeRecorder();
let recSlot = "A", recTimer = 0;
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
function takeLabel(t) {
  const M = P.MODELS[t.model];
  const amp = M?.amps[t.params.type]?.[0] ?? `Amp ${t.params.type + 1}`;
  return `${amp} · Gain ${t.params.gain}/${P.PARAM_MAX.gain} · ${t.params.cabinet ? `Gab. ${t.params.cabinet}` : "sem gab."}`;
}
function renderRec() {
  const rec = recorder.recording, playing = !!recorder.playing;
  $("#recBox").classList.toggle("on", rec);
  $("#recStart").setAttribute("aria-pressed", rec);
  $("#recStart").setAttribute("aria-label", rec ? `Gravador: parar e guardar o take ${recSlot}` : `Gravador: gravar no take ${recSlot}`);
  $("#recState").textContent = rec ? `GRAVANDO ${recSlot}` : playing ? `OUVINDO ${recorder.hear}` : "PRONTO";
  $$("[data-rec-slot]").forEach((b) => { b.setAttribute("aria-checked", b.dataset.recSlot === recSlot); b.tabIndex = b.dataset.recSlot === recSlot ? 0 : -1; b.disabled = rec; });
  $("#recTakes").innerHTML = ["A", "B"].map((k) => {
    const t = recorder.takes[k];
    return `<div class="${t ? "" : "empty"}${t && playing && recorder.hear === k ? " hear" : ""}"><b>Take ${k}${t ? ` · ${mmss(t.buffer.duration)}` : ""}</b>
      <span>${t ? `Preset ${t.slot} · ${esc(takeLabel(t))}` : "vazio"}</span></div>`;
  }).join("");
  const any = recorder.takes.A || recorder.takes.B, both = recorder.takes.A && recorder.takes.B;
  // divulgação progressiva: ouvir, trocar e baixar só aparecem depois do primeiro take (Hick)
  $("#recPlayRow").hidden = $("#recTakeRow").hidden = !any;
  $("#recPlay").disabled = rec || !any;
  $("#recPlay").textContent = playing ? "Parar" : "Ouvir";
  $("#recAB").disabled = rec || !both;
  $("#recAB").textContent = playing ? `Trocar para ${recorder.hear === "A" ? "B" : "A"}` : "Trocar A/B";
  const cur = recorder.takes[playing ? recorder.hear : recSlot] || recorder.takes[recorder.hear];
  $("#recLoad").disabled = rec || !cur;
  $("#recWav").disabled = rec || !cur;
  if (!rec) $("#recLevel").style.transform = "scaleX(0)";
}
function recTick() {
  if (recorder.recording) $("#recTime").textContent = mmss(recorder.elapsed);
  else if (recorder.playing) $("#recTime").textContent = mmss(recorder.position);
  else { clearInterval(recTimer); recTimer = 0; return; }
}
const recRun = () => { if (!recTimer) recTimer = setInterval(recTick, 200); recTick(); };
async function recStop(save = true) {
  if (!recorder.recording) return;
  const slot = recSlot;
  $("#recMsg").textContent = "guardando…";
  try {
    const t = save ? await recorder.stop({ slot: state.slot, model: state.model, params: { ...state.edit[state.slot] } }) : (recorder.abort(), null);
    if (!save) $("#recMsg").textContent = "gravação cancelada";
    else if (!t) $("#recMsg").textContent = "não chegou som: confira a entrada e o volume do pedal";
    else {
      $("#recMsg").textContent = slot === "A" && !recorder.takes.B ? "agora troque o timbre e grave o B" : "toque em Ouvir e troque A/B";
      if (slot === "A" && !recorder.takes.B) recSlot = "B";
      recorder.hear = slot;
    }
  } catch (e) { recorder.abort(); $("#recMsg").textContent = "não deu para guardar"; toast(`O take não foi guardado: ${e.message}.`, true); }
  renderRec(); recTick();
}
let recPending = false; // o microfone ainda está sendo aberto: o 2º toque não abre outro
$("#recStart").addEventListener("click", async () => {
  if (recorder.recording) return recStop(true);
  if (recPending) return;
  recPending = true;
  try {
    recorder.stopPlay();
    let id = $("#tunInput").value;
    if (!id) { // primeira vez: pede a permissão e procura a entrada do pedal
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      id = await fillInputs();
    }
    await recorder.start(id, recSlot, (pk) => { $("#recLevel").style.transform = `scaleX(${Math.min(1, pk)})`; }, () => { recStop(true); toast(`O take chegou ao limite de ${MAX_SECONDS} s e foi guardado.`); });
    $("#recMsg").textContent = `gravando o take ${recSlot}: toque e pise de novo para parar`;
    renderRec(); recRun();
  } catch (e) { recorder.abort(); renderRec(); toast(`Sem acesso ao áudio: ${e.message}`, true); }
  finally { recPending = false; }
});
$$("[data-rec-slot]").forEach((b) => b.addEventListener("click", () => { if (recorder.recording) return; recSlot = b.dataset.recSlot; renderRec(); }));
$("#recPlay").addEventListener("click", async () => {
  if (recorder.playing) { recorder.stopPlay(); $("#recTime").textContent = "0:00"; }
  else { await recorder.play(); recRun(); }
  renderRec();
});
$("#recAB").addEventListener("click", () => {
  const to = recorder.hear === "A" ? "B" : "A";
  recorder.listen(to);
  if (!recorder.playing) recorder.play().then(recRun);
  renderRec();
});
$("#recLoad").addEventListener("click", () => {
  const k = recorder.playing ? recorder.hear : recorder.takes[recSlot] ? recSlot : recorder.hear;
  const t = recorder.takes[k];
  if (!t) return;
  if (t.model !== state.model) return toast(`O take ${k} foi gravado na versão ${P.MODELS[t.model].label}. Troque a versão no topo para usar o timbre dele.`, true);
  applyParams(state.slot, t.params);
  toast(`O Preset ${state.slot} recebeu o timbre do take ${k}. Use Desfazer para voltar.`, { kind: "ok" });
});
$("#recWav").addEventListener("click", () => {
  const k = recorder.playing ? recorder.hear : recorder.takes[recSlot] ? recSlot : recorder.hear;
  const bytes = recorder.wav(k);
  if (!bytes) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
  a.download = `aurora-rig-take-${k}.wav`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
renderRec();

// ------------------------------------------------------------------ looper
// Usa o relógio de áudio do metrônomo: a 1ª camada começa no próximo compasso do CLICK e as outras
// entram na volta seguinte do loop, então tudo fica no tempo do clique.
const looper = new Looper();
{
  const o = store.get("looper", {}) || {};
  looper.bars = LOOP_BARS.includes(o.bars) ? o.bars : 2;
  looper.vol = Number.isFinite(o.vol) ? Math.max(0, Math.min(1, o.vol)) : 0.9;
}
const loopSave = () => store.set("looper", { bars: looper.bars, vol: looper.vol });
$("#loopBars").innerHTML = LOOP_BARS.map((b) => `<option value="${b}">${b} compasso${b > 1 ? "s" : ""}</option>`).join("");
$("#loopBars").value = looper.bars;
$("#loopVol").value = Math.round(looper.vol * 100);
let loopRaf = 0;
function renderLoop() {
  const s = looper.state, n = looper.layers.length;
  const rec = s === "arming" || s === "recording";
  $("#loopBox").classList.toggle("on", rec || s === "playing");
  $("#loopBox").classList.toggle("rec", rec);
  $("#loopStart").setAttribute("aria-pressed", rec);
  $("#loopStart").setAttribute("aria-label", rec ? "Looper: cancelar a gravação" : n ? "Looper: gravar outra camada" : "Looper: gravar");
  $("#loopState").dataset.s = s;
  $("#loopState").textContent = { idle: "VAZIO", arming: "CONTANDO", recording: n ? "SOBREPONDO" : "GRAVANDO", playing: "TOCANDO", stopped: "PARADO" }[s];
  $("#loopTime").textContent = `${n} camada${n === 1 ? "" : "s"}`;
  $("#loopRow1").hidden = $("#loopRow2").hidden = !n;
  $("#loopPlay").textContent = s === "playing" ? "Parar" : "Tocar";
  $("#loopPlay").disabled = $("#loopUndo").disabled = $("#loopClear").disabled = rec;
  $("#loopBars").disabled = n > 0 || rec;
  $("#loopBars").title = n ? "Apague o loop para mudar o tamanho" : "";
  if (!rec) $("#loopLevel").style.transform = "scaleX(0)";
  cancelAnimationFrame(loopRaf);
  if (s !== "idle" && s !== "stopped") loopRaf = requestAnimationFrame(loopTick);
  else $("#loopPos").style.transform = "scaleX(0)";
}
function loopTick() {
  const c = looper.ctx;
  if (c && looper.len) {
    const L = looper.len / looper.sr, ph = ((((c.currentTime - looper.t0) % L) + L) % L) / L;
    $("#loopPos").style.transform = `scaleX(${c.currentTime < looper.t0 ? 0 : ph})`;
  }
  if (looper.state === "arming") {
    const left = Math.max(0, (looper.cur?.from ?? 0) - (c?.currentTime ?? 0));
    $("#loopMsg").textContent = `grava em ${Math.ceil(left * metro.bpm / 60)}…`;
  }
  if (looper.state !== "idle" && looper.state !== "stopped") loopRaf = requestAnimationFrame(loopTick);
}
// início do próximo compasso do CLICK (com pelo menos 0,25 s de folga), no relógio do áudio do metrônomo
function nextBar() {
  const m = METERS[metro.meter], spb = 60 / metro.bpm;
  let at = metro.next + ((m.beats - (metro.beat % m.beats)) % m.beats) * spb;
  if (at < metro.ctx.currentTime + 0.25) at += m.beats * spb;
  return at;
}
let loopPending = false; // a preparação (clique, microfone) ainda está em andamento: ignora o 2º toque
// O loop só toca no andamento e no compasso em que foi gravado; senão oferece voltar a eles.
function loopTempoOk() {
  if (!looper.layers.length || (looper.bpm === metro.bpm && (looper.meter ?? metro.meter) === metro.meter)) return true;
  const bpm = looper.bpm, meter = looper.meter ?? metro.meter;
  toast(`O loop foi gravado em ${bpm} BPM, ${meter}. Volte o CLICK a esse andamento ou apague o loop.`, { action: { label: `Voltar a ${bpm} BPM`, run: () => {
    if (meter !== metro.meter) { metro.meter = meter; metro.beat = 0; $("#metMeter").value = meter; metSave(); renderMetro(); }
    setBpm(bpm);
  } } });
  return false;
}
async function loopPress() {
  if (loopPending) return;
  if (looper.busy) { looper.cancel(); $("#loopMsg").textContent = "gravação cancelada"; return renderLoop(); }
  if (!loopTempoOk()) return;
  loopPending = true;
  try {
    if (!metro.running) await metroToggle();
    if (!metro.running) return;
    let id = $("#tunInput").value;
    if (!id) {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      id = await fillInputs();
    }
    await looper.open(id, metro.ctx);
    looper.setVolume(looper.vol);
    const m = METERS[metro.meter], at = nextBar();
    if (looper.state === "stopped") looper.play(at);
    const first = !looper.layers.length;
    looper.record({
      seconds: loopSeconds(metro.bpm, m.beats, looper.bars), at,
      onLevel: (pk) => {
        $("#loopLevel").style.transform = `scaleX(${Math.min(1, pk)})`;
        if (looper.state === "recording" && $("#loopState").dataset.s === "arming") { renderLoop(); $("#loopMsg").textContent = first ? "gravando: toque!" : "gravando por cima…"; }
      },
      onDone: () => { $("#loopMsg").textContent = "tocando: pise para pôr outra camada"; renderLoop(); },
    });
    if (first) { looper.bpm = metro.bpm; looper.meter = metro.meter; }
    $("#loopMsg").textContent = first ? "contando até o próximo compasso…" : "grava na próxima volta…";
  } catch (e) { looper.cancel(); toast(`Sem acesso ao áudio: ${e.message}`, true); }
  finally { loopPending = false; }
  renderLoop();
}
$("#loopStart").addEventListener("click", loopPress);
$("#loopBars").addEventListener("change", (e) => { looper.bars = +e.target.value; loopSave(); });
$("#loopVol").addEventListener("input", (e) => { looper.setVolume(e.target.value / 100); loopSave(); });
$("#loopPlay").addEventListener("click", async () => {
  if (looper.state === "playing") { looper.stop(); $("#loopMsg").textContent = "parado"; }
  else if (loopTempoOk()) {
    if (!metro.running) await metroToggle();
    if (metro.running) { looper.play(nextBar()); $("#loopMsg").textContent = "volta no próximo compasso"; }
  }
  renderLoop();
});
$("#loopUndo").addEventListener("click", () => { looper.undo(); $("#loopMsg").textContent = looper.layers.length ? "última camada desfeita" : "loop vazio"; renderLoop(); });
$("#loopClear").addEventListener("click", () => {
  looper.close(); $("#loopMsg").textContent = "pise para gravar no próximo compasso"; renderLoop(); // close = apaga e solta o microfone
});
$("#loopWav").addEventListener("click", () => {
  const w = looper.wav();
  if (!w) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([wavFromChannels([w.samples], w.sr)], { type: "audio/wav" }));
  a.download = "aurora-rig-loop.wav";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
renderLoop();

// ------------------------------------------------------------------ treino com música
// Toca um arquivo de áudio do computador (nada é enviado) mais lento sem mudar o tom
// (preservesPitch do navegador) e repete um trecho A–B. Continua tocando nas outras abas, como o metrônomo.
const jam = { el: new Audio(), a: null, b: null, url: "", raf: 0 };
jam.el.preservesPitch = true;
jam.el.volume = 0.8;

// ------------------------------------------------------------------ pad (fundo de teclado)
const pad = new PAD.Pad((() => {
  const o = store.get("pad", {}) || {}, d = PAD.DEFAULTS;
  const num = (v, def) => (Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : def);
  return {
    key: Number.isInteger(o.key) && o.key >= 0 && o.key < 12 ? o.key : d.key,
    chord: PAD.CHORDS[o.chord] ? o.chord : d.chord,
    sound: PAD.SOUNDS[o.sound] ? o.sound : d.sound,
    bright: num(o.bright, d.bright), space: num(o.space, d.space), shimmer: num(o.shimmer, d.shimmer),
    motion: num(o.motion, d.motion), volume: num(o.volume, d.volume),
  };
})());
const padSave = () => store.set("pad", pad.o);
$("#padKeys").innerHTML = PAD.KEYS.map((k, i) => `<button data-pad-key="${i}" aria-pressed="false" aria-label="${PAD.KEY_NAMES[i]} (${k})">${k}</button>`).join("");
$("#padSound").innerHTML = Object.entries(PAD.SOUNDS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
$("#padChord").innerHTML = Object.entries(PAD.CHORDS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
function renderPad() {
  const o = pad.o, on = pad.playing;
  $("#padBox").classList.toggle("on", on);
  $("#padKeyLcd").textContent = PAD.KEYS[o.key];
  $("#padInfo").textContent = `${PAD.SOUNDS[o.sound].label} · ${PAD.CHORDS[o.chord].label}`;
  $$("#padKeys button").forEach((b) => {
    const me = +b.dataset.padKey === o.key;
    b.setAttribute("aria-pressed", on && me);
    b.classList.toggle("sel", me);
  });
  $("#padSound").value = o.sound;
  $("#padChord").value = o.chord;
  $$("[data-pad]").forEach((r) => { if (document.activeElement !== r) r.value = o[r.dataset.pad]; });
  $("#padStart").setAttribute("aria-pressed", on);
  $("#padStart").setAttribute("aria-label", on ? "Pad: parar" : "Pad: tocar");
  $("#padState").textContent = on ? `TOCANDO EM ${PAD.KEYS[o.key]}` : "PARADO";
  $("#stagePad").setAttribute("aria-pressed", on);
  $("#stagePadKey").textContent = `${PAD.KEYS[o.key]} · ${PAD.SOUNDS[o.sound].label}`;
}
async function padPlay(key) {
  try { await pad.play(key); } catch (e) { toast(`Sem áudio para o pad: ${e.message}`, true); }
  padSave(); renderPad();
}
function padToggle() { if (pad.playing) { pad.stop(); renderPad(); } else padPlay(pad.o.key); }
// clicar num tom toca (ou troca, cruzando os sons); clicar no tom que está tocando para
$("#padKeys").addEventListener("click", (e) => {
  const b = e.target.closest("[data-pad-key]");
  if (!b) return;
  const k = +b.dataset.padKey;
  if (pad.playing && k === pad.o.key) { pad.stop(); renderPad(); } else padPlay(k);
});
$("#padStart").addEventListener("click", padToggle);
$("#stagePad").addEventListener("click", padToggle);
$("#padSound").addEventListener("change", (e) => { pad.set("sound", e.target.value); padSave(); renderPad(); });
$("#padChord").addEventListener("change", (e) => { pad.set("chord", e.target.value); padSave(); renderPad(); });
$$("[data-pad]").forEach((r) => r.addEventListener("input", () => { pad.set(r.dataset.pad, +r.value); padSave(); }));
// Saída do pad: o computador ou o próprio pedal ("Alto-falantes (USB-Audio)"), que junta o pad à guitarra
// no fone e na saída para a mesa. Os nomes só aparecem depois de o sistema liberar o áudio (afinador ou gravador).
async function fillPadOutputs() {
  const sel = $("#padOut"), want = store.get("padOut", {}) || {};
  let devs = [];
  try { devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audiooutput" && d.deviceId && d.deviceId !== "default"); } catch { /* sem lista */ }
  const named = devs.filter((d) => d.label);
  const isPedal = (d) => /usb-?audio|cube/i.test(d.label);
  named.sort((a, b) => isPedal(b) - isPedal(a));
  sel.innerHTML = `<option value="">Computador (padrão)</option>`
    + named.map((d) => `<option value="${esc(d.deviceId)}">${esc(isPedal(d) ? `Pedal (${d.label})` : d.label)}</option>`).join("")
    + (devs.length && !named.length ? `<option value="" disabled>Ligue o afinador uma vez para ver o pedal</option>` : "");
  const hit = named.find((d) => d.deviceId === want.id) || named.find((d) => want.label && d.label === want.label);
  sel.value = hit ? hit.deviceId : "";
  if ((hit?.deviceId || "") !== (pad.sink || "")) await pad.setOutput(hit?.deviceId || "").catch(() => {});
}
$("#padOut").addEventListener("change", async (e) => {
  const opt = e.target.selectedOptions[0];
  try {
    await pad.setOutput(e.target.value);
    store.set("padOut", { id: e.target.value, label: e.target.value ? opt.textContent.replace(/^Pedal \((.*)\)$/, "$1") : "" });
    // pelo pedal, o delay e o reverb da CUBE também pegam o pad: dois reverbs juntos embolam
    const viaPedal = /usb-?audio|cube/i.test(opt.textContent);
    if (viaPedal && pad.o.space > 25) {
      toast(`Pad saindo em ${opt.textContent}. O delay e o reverb do pedal já pegam o pad.`, {
        kind: "ok", action: { label: "Usar só o do pedal", run: () => { pad.set("space", 15); padSave(); renderPad(); } },
      });
    } else toast(e.target.value ? `Pad saindo em ${opt.textContent}.` : "Pad saindo no som do computador.", { kind: "ok" });
  } catch (err) { e.target.value = ""; toast(`Não deu para usar essa saída: ${err.message}. O pad volta para o computador.`, true); }
});
$("#tb-tuner").addEventListener("click", fillPadOutputs); // depois que o afinador libera o áudio, o pedal aparece
navigator.mediaDevices?.addEventListener?.("devicechange", fillPadOutputs);
fillPadOutputs();
renderPad();

// ------------------------------------------------------------------ pitch (protótipo)
// O CUBE não tem pitch: a guitarra entra crua pelo USB, a nota nova é feita aqui e volta pela saída do pedal.
const pitch = new PIT.PitchFx((() => {
  const o = store.get("pitch", {}) || {}, d = PIT.DEFAULTS;
  return {
    st: PIT.INTERVALS.some((i) => i.st === o.st) ? o.st : d.st,
    mode: o.mode === "whammy" ? "whammy" : "fixo",
    glide: Number.isFinite(o.glide) ? Math.max(20, Math.min(1000, o.glide)) : d.glide,
    mix: Number.isFinite(o.mix) ? Math.max(0, Math.min(100, o.mix)) : d.mix,
    resp: PIT.RESPONSE[o.resp] ? o.resp : d.resp,
  };
})());
const pitchSave = () => store.set("pitch", pitch.o);
const pitchChecked = new Set(); // pares entrada→saída já conferidos contra microfonia nesta sessão
let pitchMuted = false;
const semisTxt = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
$("#pitInterval").innerHTML = PIT.INTERVALS.map((i) => `<option value="${i.st}">${semisTxt(i.st)} · ${i.label}</option>`).join("");
function renderPitch() {
  const o = pitch.o, on = pitch.running, whammy = o.mode === "whammy";
  const iv = PIT.INTERVALS.find((i) => i.st === o.st);
  $("#pitBox").classList.toggle("on", on);
  $("#pitBox").classList.toggle("muted", on && pitchMuted);
  $("#pitSemis").textContent = semisTxt(o.st);
  $("#pitName").textContent = iv ? iv.label : "";
  $("#pitInterval").value = String(o.st);
  $("#pitResp").value = o.resp;
  $$("#pitMode [data-pit-mode]").forEach((b) => b.setAttribute("aria-checked", b.dataset.pitMode === o.mode));
  if (document.activeElement !== $("#pitMix")) $("#pitMix").value = o.mix;
  if (document.activeElement !== $("#pitGlide")) $("#pitGlide").value = o.glide;
  $("#pitGlideRow").hidden = !whammy;
  $("#pitWham").hidden = !whammy;
  $("#pitWham").disabled = !on;
  $("#pitWham").textContent = o.st < 0 ? "Segure para descer" : "Segure para subir";
  $("#pitStart").setAttribute("aria-pressed", on);
  $("#pitStart").setAttribute("aria-label", on ? "Pitch: desligar" : "Pitch: ligar");
  $("#pitState").textContent = !on ? "DESLIGADO" : pitchMuted ? "MUDO: MICROFONIA" : whammy ? "WHAMMY" : "LIGADO";
  if (!on) { $("#pitLat").textContent = "atraso: –"; $("#pitNote").textContent = "nota: –"; $("#pitLevel").style.transform = "scaleX(0)"; }
}
// Saída do pitch: de fábrica, o próprio pedal ("Alto-falantes (USB-Audio)"), para a nota nova sair junto com a guitarra.
async function fillPitchOutputs() {
  const sel = $("#pitOut"), want = store.get("pitchOut", null);
  let devs = [];
  try { devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audiooutput" && d.deviceId && d.deviceId !== "default"); } catch { /* sem lista */ }
  const named = devs.filter((d) => d.label);
  const isPedal = (d) => /usb-?audio|cube/i.test(d.label);
  named.sort((a, b) => isPedal(b) - isPedal(a));
  sel.innerHTML = `<option value="">Computador (padrão)</option>`
    + named.map((d) => `<option value="${esc(d.deviceId)}">${esc(isPedal(d) ? `Pedal (${d.label})` : d.label)}</option>`).join("");
  const hit = want ? named.find((d) => d.deviceId === want.id) || named.find((d) => want.label && d.label === want.label) : named.find(isPedal);
  sel.value = hit ? hit.deviceId : "";
  return sel.value;
}
pitch.onLevel = (d) => {
  $("#pitLevel").style.transform = `scaleX(${Math.min(1, d.inPk)})`;
  $("#pitLat").textContent = `atraso: ~${pitch.latencyMs(d.lat)} ms`;
  $("#pitNote").textContent = d.hz ? `nota: ${noteFromFreq(d.hz, 440).name}` : "nota: –";
  if (d.runaway && !pitchMuted) {
    pitchMuted = true; renderPitch();
    toast("O pitch se calou: o som estava voltando pela entrada e virando microfonia. Baixe o volume, use fone ou desligue o USB loopback do pedal, e ligue o pitch de novo.", true);
  }
};
pitch.onProbe = (d) => {
  const key = `${$("#tunInput").value}→${pitch.sink || ""}`;
  if (d.tone > 0.008) {
    pitch.stop(); renderPitch();
    toast("O bipe de checagem voltou pela entrada: o som que sai está entrando de novo (USB loopback do pedal ligado, ou microfone perto da caixa). Assim o pitch microfonaria. Use fone, desligue o loopback ou escolha outra saída.", true);
  } else pitchChecked.add(key);
};
let pitchBusy = false;
async function pitchStart() {
  if (pitchBusy) return;
  pitchBusy = true; pitchMuted = false;
  try {
    let input = $("#tunInput").value, out = await fillPitchOutputs();
    await pitch.start(input, out);
    if (!pitch.running) return;
    // com o áudio liberado, os nomes aparecem: na primeira vez, passa sozinho para a entrada e a saída do pedal
    const in2 = input || (await fillInputs()), out2 = await fillPitchOutputs();
    if (in2 !== input || out2 !== out) {
      input = in2; out = out2;
      await pitch.start(input, out);
      if (!pitch.running) return;
    }
    renderPitch();
    const key = `${input}→${out}`;
    if (!pitchChecked.has(key)) setTimeout(() => pitch.probe(), 300);
    if (!/usb-?audio|cube/i.test($("#tunInput").selectedOptions[0]?.textContent || "")) toast("Entrada não é o pedal: o pitch vai ouvir o microfone. Use fone para não microfonar.", { kind: "ok" });
  } catch (e) { pitch.stop(); toast(`Sem áudio para o pitch: ${e.message}`, true); } finally { pitchBusy = false; }
  renderPitch();
}
$("#pitStart").addEventListener("click", () => { if (pitchBusy) return; if (pitch.running) { pitch.stop(); renderPitch(); } else pitchStart(); });
$("#pitInterval").addEventListener("change", (e) => { pitch.set("st", +e.target.value); pitchSave(); renderPitch(); });
$("#pitResp").addEventListener("change", (e) => { pitch.set("resp", e.target.value); pitchSave(); renderPitch(); });
$("#pitMix").addEventListener("input", (e) => { pitch.set("mix", +e.target.value); pitchSave(); });
$("#pitGlide").addEventListener("input", (e) => { pitch.set("glide", +e.target.value); pitchSave(); });
$("#pitMode").addEventListener("click", (e) => {
  const b = e.target.closest("[data-pit-mode]");
  if (!b) return;
  pitch.hold(false); pitch.set("mode", b.dataset.pitMode); pitchSave(); renderPitch();
});
$("#pitOut").addEventListener("change", async (e) => {
  const opt = e.target.selectedOptions[0];
  store.set("pitchOut", { id: e.target.value, label: e.target.value ? opt.textContent.replace(/^Pedal \((.*)\)$/, "$1") : "" });
  if (pitch.running && !pitchBusy) { pitch.stop(); await pitchStart(); }
});
$("#tunInput").addEventListener("change", () => { if (pitch.running && !pitchBusy) { pitch.stop(); pitchStart(); } });
// Whammy: segurar o botão (mouse, dedo, Espaço ou Enter) leva a nota até o intervalo; soltar volta.
{
  const b = $("#pitWham");
  const down = () => { if (!pitch.running || b.classList.contains("holding")) return; b.classList.add("holding"); pitch.hold(true); };
  const up = () => { if (!b.classList.contains("holding")) return; b.classList.remove("holding"); pitch.hold(false); };
  b.addEventListener("pointerdown", (e) => { if (e.button !== 0) return; e.preventDefault(); b.focus(); b.setPointerCapture?.(e.pointerId); down(); });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => b.addEventListener(t, up));
  b.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); down(); } });
  b.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); up(); } });
  b.addEventListener("blur", up);
  b.addEventListener("contextmenu", (e) => e.preventDefault());
  window.addEventListener("blur", up);
}
$("#tb-tuner").addEventListener("click", () => { if (!pitch.running) fillPitchOutputs(); });
renderPitch();

function renderJam() {
  const el = jam.el, ok = !!jam.url, dur = Number.isFinite(el.duration) ? el.duration : 0;
  const playing = ok && !el.paused;
  $("#jamBox").classList.toggle("on", playing);
  $("#jamStart").disabled = !ok;
  $("#jamStart").setAttribute("aria-pressed", playing);
  $("#jamStart").setAttribute("aria-label", playing ? "Música: pausar" : "Música: tocar");
  $("#jamState").textContent = !ok ? "SEM MÚSICA" : playing ? "TOCANDO" : "PAUSADO";
  ["#jamA", "#jamB", "#jamBack", "#jamSeek"].forEach((s) => ($(s).disabled = !ok));
  $$(".jam-more").forEach((r) => (r.hidden = !ok));
  $("#jamOpen").classList.toggle("primary-soft", !ok); // sem música, abrir é a ação principal; depois vira secundária
  $("#jamOpen").firstChild.textContent = ok ? "Trocar música…" : "Abrir música…";
  $("#jamClear").disabled = jam.a === null && jam.b === null;
  $("#jamPos").textContent = mmss(el.currentTime || 0);
  $("#jamDur").textContent = mmss(dur);
  if (dur && document.activeElement !== $("#jamSeek")) $("#jamSeek").value = Math.round((el.currentTime / dur) * 1000);
  const band = $("#jamLoopBand");
  band.hidden = !(dur && jam.a !== null);
  if (!band.hidden) {
    const b = jam.b ?? dur;
    band.style.left = `${(jam.a / dur) * 100}%`;
    band.style.width = `${Math.max(0.5, ((b - jam.a) / dur) * 100)}%`;
  }
  const t1 = (x) => `${mmss(x)},${Math.floor((x % 1) * 10)}`; // décimos: trechos curtos não aparecem como 0:01–0:01
  $("#jamLoopTxt").textContent = jam.a === null ? "" : jam.b === null ? `A ${t1(jam.a)} · marque o B` : `repetindo ${t1(jam.a)}–${t1(jam.b)}`;
}
function jamLoop() {
  const el = jam.el;
  if (jam.a !== null && jam.b !== null && el.currentTime >= jam.b) el.currentTime = jam.a;
  renderJam();
  jam.raf = el.paused ? 0 : requestAnimationFrame(jamLoop);
}
jam.el.addEventListener("play", () => { cancelAnimationFrame(jam.raf); jam.raf = requestAnimationFrame(jamLoop); });
jam.el.addEventListener("pause", renderJam);
jam.el.addEventListener("timeupdate", () => { if (jam.a !== null && jam.b !== null && jam.el.currentTime >= jam.b) jam.el.currentTime = jam.a; }); // segue com a janela minimizada
jam.el.addEventListener("loadedmetadata", renderJam);
jam.el.addEventListener("ended", () => { if (jam.a !== null && jam.b === null) { jam.el.currentTime = jam.a; jam.el.play(); } else renderJam(); });
$("#jamFile").addEventListener("change", (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  jam.el.pause();
  if (jam.url) URL.revokeObjectURL(jam.url);
  jam.url = URL.createObjectURL(f);
  jam.file = f;
  jam.el.src = jam.url;
  jam.a = jam.b = null;
  $("#jamName").textContent = f.name.replace(/\.[^.]+$/, "");
  $("#jamName").title = f.name;
  jam.el.addEventListener("error", () => { toast(`O navegador não consegue tocar “${f.name}”. Use MP3, WAV, M4A ou OGG.`, true); jam.url = ""; renderJam(); }, { once: true });
  renderJam();
});
// ---- "Quero este som": analisa o trecho e sugere gabinete, EQ e drive para a versão do pedal
async function jamMatch() {
  if (!jam.file) return;
  const M = P.MODELS[state.model], el = jam.el;
  let x, sr;
  try {
    const ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100);
    const buf = await ctx.decodeAudioData(await jam.file.arrayBuffer());
    sr = buf.sampleRate;
    const a = jam.a ?? el.currentTime ?? 0, b = jam.b ?? Math.min(buf.duration, a + 30);
    const i0 = Math.floor(Math.max(0, Math.min(a, buf.duration - 1)) * sr), i1 = Math.max(i0 + 1, Math.floor(Math.min(b, buf.duration) * sr));
    x = new Float32Array(i1 - i0);
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += d[i0 + i] / buf.numberOfChannels; }
  } catch (e) { return toast(`Não deu para ler a música: ${e.message}.`, true); }
  let an;
  try { an = matchAnalyze(x, sr); } catch (e) { return toast(`Não deu para analisar: ${e.message}.`, true); }
  // gabinetes que já dá para usar (lidos do pedal); sem nenhum lido, compara com a base
  const fc = M.factoryCabs || [], all = irStore();
  const onPedal = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => { const s = irSector(n), p = s ? IR.parseSector(s) : null; return p?.samples && !p.blank ? { cab: n, name: `Gabinete ${n}${all[n]?.lib ? ` · ${CABS.find((c) => c.id === all[n].lib)?.name ?? ""}` : fc[n - 1] ? ` · ${fc[n - 1][1]}` : ""}`, balance: balanceOf(IR.response(p.samples, 48)) } : null; }).filter(Boolean);
  const base = CABS.filter((c) => c.model === state.model).map((c) => ({ cab: null, id: c.id, name: c.name, balance: balanceOf(IR.response(cabIr(c), 48)) }));
  const cur = state.edit[state.slot];
  const sg = matchSuggest(state.model, an, onPedal.length ? onPedal : base, { amps: M.amps, max: P.PARAM_MAX, current: cur });
  const sgBase = onPedal.length ? matchSuggest(state.model, an, base, { amps: M.amps, max: P.PARAM_MAX, current: cur }) : sg;
  const next = { ...cur, ...sg.params };
  next.cabinet = sg.cab ?? cur.cabinet; // gabinete da base ainda não está no pedal: fica o atual
  const changes = Object.keys(KNOBS).filter((n) => next[n] !== cur[n]).map((n) => `<li><b>${esc(KNOBS[n][3])}</b> ${esc(KNOBS[n][1](cur[n]))} → ${esc(KNOBS[n][1](next[n]))}</li>`).join("");
  const bar = (label, v) => `<div class="mt-bar"><span>${label}</span><i style="--v:${Math.max(-12, Math.min(12, v)) / 12}"></i><small>${v > 0 ? "+" : ""}${v.toFixed(1)} dB</small></div>`;
  const [lo, hi, mid] = an.balance;
  const v = await ask("Quero este som", `
    <p>Trecho de ${mmss(x.length / sr)}${jam.a !== null && jam.b !== null ? " (o A–B marcado)" : ""}. Som <b>${sg.drive}</b>${state.model === "guitar" ? "" : ""}.</p>
    <div class="mt-bars">${bar("Graves × médios", lo)}${bar("Agudos × médios", hi)}${bar("Médios na frente", mid)}</div>
    <p>Gabinete mais parecido${onPedal.length ? " entre os do seu pedal" : " na base"}: <b>${esc(sg.name || "—")}</b>.${onPedal.length && sgBase.name ? ` Na base, o mais parecido é <b>${esc(sgBase.name)}</b> (aba Gabinetes → Gravar em…).` : !onPedal.length ? " Para usar, grave-o num gabinete na aba Gabinetes (ou leia os 8 do pedal para comparar com os seus)." : ""}</p>
    ${changes ? `<p>No Preset ${state.slot}:</p><ul class="mt-changes">${changes}</ul>` : `<p>O Preset ${state.slot} já está perto disso.</p>`}
    <p class="hint">É um ponto de partida pelo equilíbrio de graves, médios e agudos e pela compressão do som, não uma cópia. Ajuste de ouvido depois; Desfazer volta tudo.</p>`,
  null, [{ value: "cancel", label: "Fechar" }, ...(changes ? [{ value: "ok", label: `Aplicar no Preset ${state.slot}`, primary: true }] : [])]);
  if (v !== "ok") return;
  undoBreak();
  applyParams(state.slot, next);
  toast(`Preset ${state.slot} ajustado para soar perto do trecho. Use Desfazer para voltar.`, { kind: "ok" });
}
$("#jamMatch").addEventListener("click", (e) => busy(e.currentTarget, jamMatch));
$("#jamStart").addEventListener("click", async () => {
  if (!jam.url) return;
  if (jam.el.paused) { try { await jam.el.play(); } catch (e) { toast(`Não tocou: ${e.message}`, true); } }
  else jam.el.pause();
  renderJam();
});
$("#jamSpeed").addEventListener("input", (e) => {
  const v = +e.target.value;
  jam.el.playbackRate = jam.el.defaultPlaybackRate = v / 100; // o padrão vale para o próximo arquivo carregado
  $("#jamSpeedOut").textContent = `${v}%`; $("#jamSpeedLcd").textContent = `${v}%`;
});
$("#jamVol").addEventListener("input", (e) => { jam.el.volume = e.target.value / 100; });
$("#jamSeek").addEventListener("input", (e) => { const d = jam.el.duration; if (d) { jam.el.currentTime = (e.target.value / 1000) * d; renderJam(); } });
$("#jamBack").addEventListener("click", () => { jam.el.currentTime = Math.max(jam.a ?? 0, jam.el.currentTime - 5); renderJam(); });
$("#jamA").addEventListener("click", () => {
  jam.a = jam.el.currentTime;
  if (jam.b !== null && jam.b <= jam.a + 0.3) jam.b = null;
  renderJam();
});
$("#jamB").addEventListener("click", () => {
  const t = jam.el.currentTime, a = jam.a ?? 0;
  if (t <= a + 0.3) return toast("O B precisa vir depois do A. Deixe tocar um pouco e marque de novo.");
  jam.a = a; jam.b = t;
  jam.el.currentTime = jam.a;
  renderJam();
});
$("#jamClear").addEventListener("click", () => { jam.a = jam.b = null; renderJam(); });
renderJam();

// ------------------------------------------------------------------ gabinetes (IR própria)
// Guarda por gabinete: original (a 1ª leitura, nunca sobrescrita), atual (última leitura ou gravação) e nome.
// O Simular tem a sua própria gaveta: IR de mentira nunca vira "original" do pedal de verdade.
// Uma gaveta por versão (Guitarra continua em "ir"): os originais de um Violão nunca servem para uma Guitarra.
const irKey = () => (state.client instanceof SimClient && state.client.connected ? "ir.sim" : state.model === "guitar" ? "ir" : `ir.${state.model}`);
const irStore = () => store.get(irKey(), {});
const irSave = (all) => store.set(irKey(), all);
const irMemAll = {}; // setores lidos nesta sessão, por gaveta: cab → Uint8Array
const irMem = new Proxy({}, { get: (_, k) => (irMemAll[irKey()] ??= {})[k], set: (_, k, v) => (((irMemAll[irKey()] ??= {})[k] = v), true) });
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
// Caráter do som de uma IR em palavras, comparado com a média das caixas da mesma versão
// (toda caixa de guitarra corta agudo; o que importa é se esta corta mais ou menos que as outras).
function irBands(samples) {
  const pts = IR.response(samples, 48);
  const band = (a, b) => { const l = pts.filter((p) => p.f >= a && p.f < b); return l.reduce((s, p) => s + p.db, 0) / (l.length || 1); };
  const lo = band(60, 250), mid = band(250, 2000), hi = band(2000, 8000);
  return [lo - mid, hi - mid, mid - (lo + hi) / 2];
}
const voiceBase = {};
function irVoice(samples) {
  const ref = (voiceBase[state.model] ??= (() => {
    const l = CABS.filter((c) => c.model === state.model).map((c) => irBands(cabIr(c)));
    return l.length ? [0, 1, 2].map((i) => l.reduce((s, x) => s + x[i], 0) / l.length) : [0, 0, 0];
  })());
  const [g, a, m] = irBands(samples).map((v, i) => v - ref[i]);
  const out = [];
  if (g > 2.5) out.push("mais grave"); else if (g < -2.5) out.push("grave enxuto");
  if (m > 2) out.push("médio na frente"); else if (m < -2) out.push("médio cavado");
  if (a > 2.5) out.push("mais brilho"); else if (a < -2.5) out.push("agudo mais escuro");
  return out.length ? out.join(" · ") : "equilibrado";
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
    <div class="irscale" aria-hidden="true"><span>graves</span><span>médios</span><span>agudos</span></div>`;
}
const irReady = () => !!P.MODELS[state.model].irOk;
function irConnected() {
  if (!state.client?.connected) { toast("Conecte o pedal para ler ou trocar os gabinetes.", { kind: "err", action: { label: "Conectar", run: () => connect() } }); return false; }
  if (!(state.client instanceof SimClient) && !/cube/i.test(state.client.name || "")) {
    toast(`O aparelho respondeu como “${state.client.name}”, não como CUBE Baby. Por segurança, nada foi gravado.`, true);
    return false;
  }
  return true;
}
function renderCabsTab() {
  renderCabLib();
  const ok = irReady();
  const community = P.MODELS[state.model].irOk === "community" || P.MODELS[state.model].irOk === "read";
  $("#irBlocked").hidden = ok && !community;
  $("#irBlocked").textContent = !ok
    ? `Troca de IR bloqueada no ${P.MODELS[state.model].name}: o endereço dos gabinetes dessa versão ainda não foi conferido.`
    : P.MODELS[state.model].irOk === "read"
      ? `No ${P.MODELS[state.model].name}, os 8 gabinetes já foram lidos num pedal real (mesmo endereço e formato da Guitarra), mas gravar uma IR nesta versão ainda não foi testado. Leia os 8 e baixe o backup antes de trocar o primeiro.`
      : `No ${P.MODELS[state.model].name}, o endereço dos gabinetes foi confirmado por outro projeto da comunidade, não por nós. Antes de gravar, o app confere o endereço que o próprio pedal informa; leia os 8 e baixe o backup primeiro.`;
  $("#irReadAll").disabled = !ok;
  $("#irFactoryFile").disabled = !ok;
  $("#irFactoryFile").closest("label").setAttribute("aria-disabled", String(!ok));
  const all = irStore();
  const changed = Object.entries(all).filter(([, v]) => v?.original && (v.unsure || (v.current && v.original !== v.current))).map(([k]) => +k);
  $("#irRestoreAll").hidden = !ok || !changed.length;
  $("#irRestoreAll").textContent = changed.length > 1 ? `Restaurar os ${changed.length} originais` : "Restaurar o original";
  const cur = state.edit[state.slot].cabinet;
  $("#irGrid").innerHTML = [1, 2, 3, 4, 5, 6, 7, 8].map((cab) => {
    const sec = irSector(cab);
    const info = all[cab];
    const parsed = sec ? IR.parseSector(sec) : null;
    const custom = info && info.original && (info.unsure || (info.current && info.original !== info.current));
    const fc = P.MODELS[state.model].factoryCabs?.[cab - 1];
    return `<article class="ircard${cur === cab ? " live" : ""}" style="--i:${cab - 1}">
      <header><h3>Gabinete ${cab}</h3>${cur === cab ? `<span class="here">no ${state.slot}</span>` : ""}</header>
      <p class="irname">${sec ? (custom ? `<b>${esc(info.name)}</b>` : "De fábrica") : "Ainda não lido"}${!custom && fc ? ` · ${fc[0]}` : ""}</p>
      ${!custom && fc ? `<p class="irref" title="Segundo o manual do fabricante">${esc(fc[1])}</p>` : ""}
      ${parsed?.samples ? `<p class="irvoice">${esc(irVoice(parsed.samples))}</p>` : ""}
      ${custom && info.lib && CABS.find((x) => x.id === info.lib) ? `<div class="irthumb" aria-hidden="true">${cabSvg(CABS.find((x) => x.id === info.lib), "t" + cab)}</div>` : ""}
      <div class="irplot">${parsed && !parsed.blank ? irCurve(parsed.samples) : `<div class="irempty">${parsed?.blank ? "setor vazio" : "Leia do pedal para ver a curva"}</div>`}</div>
      ${parsed && !parsed.blank ? `<p class="irdistv">Distância ${Math.round(parsed.volume * 100)}%</p>` : ""}
      <p class="irsafe">${info?.original ? `${SAFE_ICON} original guardado${custom ? "" : ""}` : "&nbsp;"}</p>
      <footer>
        <button class="btn small${ok ? "" : ""}" data-ir="swap" data-cab="${cab}" ${ok ? "" : "disabled"}>Trocar…</button>
        <button class="btn small ghost" data-ir="use" data-cab="${cab}" title="Usar o Gabinete ${cab} no Preset ${state.slot}">Usar</button>
        ${sec ? `<button class="icon-btn" data-ir="wav" data-cab="${cab}" aria-label="Baixar a IR do Gabinete ${cab} em WAV" title="Baixar WAV">${DL_ICON}</button>` : ""}
        ${custom && ok ? `<button class="btn small ghost" data-ir="restore" data-cab="${cab}">Restaurar original</button>` : ""}
      </footer>
    </article>`;
  }).join("");
}
const SAFE_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 3l7 3v6c0 4-3 7.5-7 9-4-1.5-7-5-7-9V6z M9 12l2 2 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>';
const DL_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Tela de progresso: gravar na flash não pode ser interrompido.
function irBusy(title) {
  $("#irBusyTitle").textContent = title;
  $("#irBusy").hidden = false;
  $$("header.top, nav.tabs, main").forEach((el) => (el.inert = true)); // nada de mexer no pedal no meio da gravação
  $("#irBusy").focus();
  refreshButtons();
  return {
    step: (text, frac) => { $("#irBusyStep").textContent = text; $("#irBusyBar").style.transform = `scaleX(${Math.max(0.02, frac)})`; },
    done: () => { $("#irBusy").hidden = true; $$("header.top, nav.tabs, main").forEach((el) => (el.inert = false)); refreshButtons(); },
  };
}
const STEP_TEXT = { apagando: "Apagando o setor do gabinete…", gravando: "Gravando a IR nova…", conferindo: "Conferindo o que foi gravado…" };

async function irRead(cab, ui, base = 0, share = 1) {
  const sec = await state.client.readIrSector(cab, (f) => ui?.step(`Lendo o Gabinete ${cab}…`, base + f * share));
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

// Original guardado que vai voltar ao pedal: precisa ser uma IR de verdade (nem vazia nem com lixo).
function validOriginal(cab) {
  const b = irStore()[cab]?.original;
  const s = b ? IR.fromB64(b) : null;
  const p = s ? IR.parseSector(s) : null;
  if (!p || p.blank || p.bad) throw new Error("o original guardado no app não é uma IR válida; nada foi gravado");
  return s;
}
/**
 * Grava um gabinete. `build(atual)` monta o setor a partir do que acabou de ser lido do pedal (cabeçalho e cauda iguais).
 * Sempre lê antes: se o pedal tem outra coisa que não a que o app conhece (outro pedal, ou troca feita no CubeSuite),
 * pergunta antes de seguir. Devolve false se a pessoa cancelou (nada gravado); lança erro se falhou.
 * `locked`: quem chama já segura a trava do pedal (várias gravações seguidas, sem brecha entre elas).
 */
async function irWrite(cab, build, name, verb, { locked = false, restore = false } = {}) {
  if (!irReady()) throw new Error(`a troca de IR está bloqueada no ${P.MODELS[state.model].name}`);
  if (!locked && pedalBusy()) throw new Error("outra operação com o pedal ainda está em andamento");
  opRunning++; // a trava vale desde já: nenhum Ler/Salvar entra entre a leitura e a gravação
  refreshButtons();
  const slot = state.slot;
  let ui = null;
  try {
    await flushDone();
    // 1) lê o que está no pedal agora
    ui = irBusy(`${verb} o Gabinete ${cab}`);
    const fresh = await state.client.readIrSector(cab, (f) => ui.step(`Lendo o Gabinete ${cab}…`, f * 0.2));
    ui.done(); ui = null;
    const info = irStore()[cab];
    if (!info?.original) irRemember(cab, fresh); // primeira vez: o que estava lá vira o original
    else if (!info.unsure && info.current && !IR.sameBytes(fresh, IR.fromB64(info.current))) {
      const v = restore
        ? await ask(`O Gabinete ${cab} mudou fora do app`, `<p>O que está agora no pedal não é o que o app leu ou gravou da última vez. Pode ser <b>outro pedal</b> ou uma troca feita no CubeSuite.</p><p>Restaurar grava o original que o app guardou, que talvez seja de outro pedal.</p>`, null, [{ value: "cancel", label: "Cancelar" }, { value: "go", label: "Restaurar mesmo assim", primary: true }])
        : await ask(`O Gabinete ${cab} mudou fora do app`, `<p>O que está agora no pedal não é o que o app leu ou gravou da última vez. Pode ser <b>outro pedal</b> ou uma troca feita no CubeSuite.</p><p>Para não perder essa IR, o app guarda a de agora como o original deste gabinete antes de gravar. O original antigo fica no arquivo “Baixar os originais”.</p>`, null, [{ value: "cancel", label: "Cancelar" }, { value: "go", label: "Guardar e gravar", primary: true }]);
      if (v !== "go") return false;
      if (!restore) {
        const all = irStore(), b64 = IR.toB64(fresh);
        all[cab] = { ...all[cab], replaced: { original: all[cab].original, originalAt: all[cab].originalAt }, original: b64, originalAt: Date.now(), current: b64, name: "De fábrica", unsure: false };
        delete all[cab].lib;
        irSave(all);
      }
    }
    irMem[cab] = fresh;
    const sector = build(fresh); // pode recusar (ex.: original inválido) antes de apagar qualquer coisa
    // 2) apagar, gravar e conferir
    ui = irBusy(`${verb} o Gabinete ${cab}`);
    const expect = state.client instanceof SimClient ? undefined : state.model;
    let ok;
    try {
      ok = await state.client.writeIrSector(cab, sector, (step, f) => ui.step(STEP_TEXT[step], 0.25 + 0.75 * ({ apagando: 0, gravando: 0.1, conferindo: 0.75 }[step] + f * ({ apagando: 0.1, gravando: 0.65, conferindo: 0.25 }[step]))), expect);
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
      throw new Error("o que voltou do pedal não é igual ao que foi gravado");
    }
    if (state.slot === slot && state.edit[slot].cabinet === cab) { try { await reloadCabinet(); } catch { /* gravado e conferido; o próximo giro do IR CAB recarrega */ } }
    return true;
  } finally { ui?.done(); opRunning--; refreshButtons(); renderCabsTab(); }
}

// Gabinetes de fábrica tirados da pasta do CubeSuite (bin/*.bin): 8 setores de 4096 bytes no formato do pedal.
// 32.768 bytes = começa em 0; 69.632 bytes (BFI.bin) = começa em 0x9000. Qual arquivo é de qual versão não é
// oficial, então o app compara com os originais lidos do pedal e pede para ouvir antes de gravar.
function factoryFileSectors(bytes) {
  const off = bytes.length === 32768 ? 0 : bytes.length === 69632 ? 0x9000 : -1;
  if (off < 0) throw new Error("o tamanho não é de um arquivo de gabinetes do CubeSuite (32.768 ou 69.632 bytes)");
  const out = [];
  for (let i = 0; i < 8; i++) {
    const sec = bytes.slice(off + i * IR.IR_SECTOR, off + (i + 1) * IR.IR_SECTOR);
    const p = IR.parseSector(sec);
    if (p.blank || p.bad) throw new Error(`o gabinete ${i + 1} do arquivo não é uma IR válida`);
    out.push({ sec, p });
  }
  return out;
}
$("#irFactoryFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  if (!irReady()) return toast(`A troca de IR está bloqueada no ${P.MODELS[state.model].name}.`, true);
  if (!irConnected() || pedalBusy()) return;
  let list;
  try { list = factoryFileSectors(new Uint8Array(await file.arrayBuffer())); }
  catch (err) { return toast(`Não deu para usar “${file.name}”: ${err.message}.`, true); }
  const all = irStore();
  // confere com o que o app já leu deste pedal: mesmas amostras = mesmo gabinete de fábrica
  const same = (a, b) => a && b && a.samples.every((x, i) => x === b.samples[i]);
  const known = [1, 2, 3, 4, 5, 6, 7, 8].filter((n) => all[n]?.original);
  const matches = known.filter((n) => list.some((f) => same(f.p, IR.parseSector(IR.fromB64(all[n].original)))));
  const verdict = !known.length
    ? `<p class="warnbox">O app ainda não leu os gabinetes deste pedal, então não dá para conferir se o arquivo é da mesma versão. Use “Ler os 8 do pedal” antes, ou ouça cada um.</p>`
    : matches.length
      ? `<p class="okbox">${matches.length} de ${known.length} originais lidos deste pedal são iguais aos do arquivo: é o arquivo certo.</p>`
      : `<p class="warnbox">Nenhum original lido deste pedal é igual aos do arquivo. Pode ser de outra versão do pedal (o do Violão costuma ser BCIF.bin). Ouça antes de gravar.</p>`;
  const changed = (n) => all[n]?.original && (all[n].unsure || (all[n].current && all[n].current !== all[n].original));
  const pre = (n) => matches.length ? changed(n) || !all[n]?.original : false;
  let playing = 0;
  const keep = new Set([1, 2, 3, 4, 5, 6, 7, 8].filter(pre));
  for (;;) {
    const choice = ask(`Gabinetes de fábrica: ${file.name}`, `${verdict}
      <p>Marque os gabinetes que voltam para o de fábrica do arquivo. Cada um é apagado, regravado e conferido.</p>
      <div class="facpick">${list.map((f, i) => `<label class="chk"><input type="checkbox" name="facCab" value="${i + 1}" ${keep.has(i + 1) ? "checked" : ""}>
        Gabinete ${i + 1} <span class="hint">distância ${Math.round(f.p.volume * 100)}% · agora: ${esc(all[i + 1]?.original ? (changed(i + 1) ? all[i + 1].name : "de fábrica") : "não lido")}</span></label>`).join("")}</div>
      <label>Ouvir no pedal, sem gravar <select id="facListen">${list.map((_, i) => `<option value="${i + 1}" ${playing === i + 1 ? "selected" : ""}>Gabinete ${i + 1} do arquivo</option>`).join("")}</select></label>
      ${playing ? `<p class="hint"><b>Tocando o Gabinete ${playing} do arquivo</b>, sem gravar.</p>` : ""}`,
      null, [{ value: "cancel", label: "Cancelar" }, { value: "listen", label: "Ouvir" }, { value: "write", label: "Gravar os marcados", primary: true }]);
    const checked = () => $$("#dlg input[name=facCab]:checked").map((x) => +x.value);
    const v = await choice;
    const sel = checked(), lis = +($("#facListen")?.value || 1);
    if (v === "listen") {
      await pedalOp(async () => {
        try {
          await flushDone();
          if (state.edit[state.slot].irSection === 0) setParam("irSection", 1);
          const f = list[lis - 1].p;
          await state.client.auditionIr(f.samples, f.volume);
          playing = lis;
        } catch (err) { toast(`Não tocou: ${err.message}.`, true); }
      });
      keep.clear(); sel.forEach((n) => keep.add(n)); // mantém as marcações ao reabrir
      continue;
    }
    if (v !== "write") { if (playing) { try { await reloadCabinet(); } catch { /* o próximo giro recarrega */ } } return; }
    if (!sel.length) return toast("Nenhum gabinete marcado: nada foi gravado.");
    let done = 0, stop = "", ran = false;
    await pedalOp(async () => {
      ran = true;
      for (const cab of sel) {
        try {
          const f = list[cab - 1].p;
          if (!(await irWrite(cab, (old) => IR.buildSector(f.samples, headerFor(old, clampDist(f.volume * 100))), "De fábrica (CubeSuite)", `Gravando o de fábrica (${done + 1} de ${sel.length})`, { locked: true }))) { stop = "cancel"; return; }
          const a = irStore(); delete a[cab].lib; irSave(a);
          done++;
        } catch (err) { stop = `Parei no Gabinete ${cab}: ${err.message}. ${done ? `${done} já foram gravados. ` : ""}Os originais continuam guardados no app.`; return; }
      }
    });
    if (!ran) return;
    renderCabsTab();
    if (stop && stop !== "cancel") return toast(stop, true);
    return toast(done ? `${done} gabinete(s) de fábrica gravado(s) e conferido(s).` : "Nada foi gravado.", { kind: done ? "ok" : "info" });
  }
});

// Volta todos os gabinetes trocados ao original guardado, um por vez (cada um conferido byte a byte).
$("#irRestoreAll").addEventListener("click", async () => {
  if (!irConnected() || pedalBusy()) return;
  const all = irStore();
  const list = Object.entries(all).filter(([, v]) => v?.original && (v.unsure || (v.current && v.original !== v.current))).map(([k]) => +k).sort();
  if (!list.length) return;
  const go = await ask(list.length > 1 ? `Restaurar ${list.length} gabinetes?` : `Restaurar o Gabinete ${list[0]}?`,
    `<p>Volta a IR que estava no pedal antes da troca em: ${list.map((n) => `<b>${n}</b> (${esc(all[n].name)})`).join(", ")}.</p><p class="hint">Cada gabinete é apagado, regravado e conferido. Se um falhar, o app para e os outros ficam como estão.</p>`, "Restaurar");
  if (!go) return;
  let done = 0, stop = "", ran = false;
  await pedalOp(async () => {
    ran = true;
    for (const cab of list) {
      try {
        if (!(await irWrite(cab, () => validOriginal(cab), "De fábrica", `Restaurando (${done + 1} de ${list.length})`, { locked: true, restore: true }))) { stop = "cancel"; return; }
        const a = irStore(); a[cab].name = "De fábrica"; delete a[cab].lib; irSave(a);
        done++;
      } catch (err) { stop = `Parei no Gabinete ${cab}: ${err.message}. ${done ? `${done} já foram restaurados. ` : ""}Os originais continuam guardados no app.`; return; }
    }
  });
  if (!ran) return;
  renderCabsTab();
  if (stop && stop !== "cancel") return toast(stop, true);
  if (!done) return toast("Nada foi restaurado.");
  toast(done > 1 ? `${done} gabinetes restaurados e conferidos.` : "Gabinete restaurado e conferido.", { kind: "ok" });
});
$("#irReadAll").addEventListener("click", async () => {
  if (!irConnected() || pedalBusy()) return;
  await pedalOp(async () => {
    await flushDone();
    const ui = irBusy("Lendo os gabinetes");
    try {
      for (let cab = 1; cab <= 8; cab++) await irRead(cab, ui, (cab - 1) / 8, 1 / 8);
      toast("Os 8 gabinetes foram lidos e os originais estão guardados no app.", { kind: "ok" });
    } catch (e) { toast(`Não consegui ler os gabinetes: ${e.message}.`, true); }
    finally { ui.done(); renderCabsTab(); }
  });
});

// Backup em arquivo: os originais (setores inteiros) para guardar fora do app.
$("#irExport").addEventListener("click", () => {
  const all = irStore();
  const cabs = Object.fromEntries(Object.entries(all).filter(([, v]) => v.original).map(([k, v]) => [k, { original: v.original, originalAt: v.originalAt, current: v.current, name: v.name, ...(v.replaced ? { replaced: v.replaced } : {}) }]));
  if (!Object.keys(cabs).length) return toast("Ainda não há originais guardados. Use “Ler os 8 do pedal” primeiro.", true);
  const sim = state.client instanceof SimClient && state.client.connected;
  download(`cube-baby-gabinetes-${new Date().toISOString().slice(0, 10)}.json`, { app: "aurora-rig", kind: "ir-backup", model: state.model, ...(sim ? { sim: true } : {}), format: "setor 4096 bytes base64", cabs });
});
$("#irImport").addEventListener("change", async (e) => {
  try {
    const data = await readJsonFile(e.target.files[0]);
    if (!(data.kind === "ir-backup" || data.kind === "full-backup") || !data.cabs) throw new Error("não é um backup de gabinetes do Aurora RIG");
    if (data.sim) throw new Error("o arquivo foi feito no Simular: as IRs dele não são do pedal");
    const fileModel = data.model || "guitar"; // arquivos sem versão são da 1.1 (troca de IR só na Guitarra)
    if (fileModel !== state.model) throw new Error(`o arquivo é de um ${P.MODELS[fileModel]?.name ?? fileModel}; escolha essa versão no topo antes`);
    const { n, skipped } = importIrOriginals(data.cabs);
    renderCabsTab();
    toast(`${n} original(is) importado(s).${skipped ? ` ${skipped} não foram trocados porque o app já guarda um original diferente para esse gabinete (outro pedal?).` : ""}`, { kind: skipped ? "err" : "ok" });
  } catch (err) { toast(`Não importou: ${err.message}.`, true); }
  e.target.value = "";
});

function importIrOriginals(cabs) { return importIrOriginalsInto(irKey(), cabs); }
function importIrOriginalsInto(key, cabs) {
  const all = store.get(key, {});
  let n = 0, skipped = 0;
  // só entra setor inteiro que seja uma IR de verdade (vazio ou com lixo nunca vira original)
  const okSec = (b) => { try { if (typeof b !== "string") return false; const s = IR.fromB64(b); if (s.length !== IR.IR_SECTOR) return false; const p = IR.parseSector(s); return !p.blank && !p.bad; } catch { return false; } };
  for (const [k, v] of Object.entries(cabs || {})) {
    const cab = +k;
    if (!(cab >= 1 && cab <= 8) || !v || !okSec(v.original)) continue;
    const current = v.current && okSec(v.current) ? v.current : null;
    if (all[cab]?.original && all[cab].original !== v.original) { skipped++; continue; } // o original já guardado nunca é trocado
    all[cab] = { ...(all[cab] || {}), original: v.original, originalAt: v.originalAt || Date.now(), current: all[cab]?.current || current || v.original, name: all[cab]?.name || (typeof v.name === "string" ? v.name.slice(0, 80) : "") || "De fábrica" };
    n++;
  }
  store.set(key, all);
  return { n, skipped };
}

// ---- base de gabinetes: IRs geradas por curva, com desenho próprio
let cabSize = "all";
const cabIrCache = {};
const cabIr = (c) => (cabIrCache[c.id] ??= makeIr(c.curve));
function renderCabLib() {
  const list = CABS.filter((c) => c.model === state.model);
  const ac = state.model === "acoustic";
  $("#cablibTitle").textContent = ac ? "Base de violões" : "Base de gabinetes";
  $("#cablibHint").textContent = ac
    ? "No CUBE Baby AC, o gabinete é o corpo do violão: a IR troca o som seco do captador pelo de um violão microfonado. Estes são formatos e madeiras dos violões mais conhecidos, recriados pela curva típica de cada um (aproximação, não gravação do original). Ouça no pedal antes de gravar."
    : "Caixas famosas recriadas a partir da curva de resposta típica de cada uma. É aproximação, não a gravação do gabinete original. Ouça no pedal antes de gravar.";
  $("#cablibSize").setAttribute("aria-label", ac ? "Formato do violão" : "Tamanho da caixa");
  const sizes = ["all", ...new Set(list.map((c) => c.size))];
  if (!sizes.includes(cabSize)) cabSize = "all";
  $("#cablibSize").innerHTML = list.length > 1 ? sizes.map((z) => `<button role="radio" data-size="${z}" aria-checked="${z === cabSize}">${z === "all" ? "Todos" : z}<small>${z === "all" ? list.length : list.filter((c) => c.size === z).length}</small></button>`).join("") : "";
  const ok = irReady();
  const used = Object.fromEntries(Object.entries(irStore()).filter(([, v]) => v.lib).map(([k, v]) => [v.lib, k]));
  $("#cablib").innerHTML = list.length ? list.filter((c) => cabSize === "all" || c.size === cabSize).map((c, i) => `
    <article class="cabcard" style="--i:${i}">
      <div class="cabart">${cabSvg(c)}<span class="cabsize">${c.size}</span>
        <button class="icon-btn cabdl" data-cl="wav" data-id="${c.id}" aria-label="Baixar ${esc(c.name)} em WAV" title="Baixar WAV">${DL_ICON}</button></div>
      <div class="cabinfo">
        <h3>${esc(c.name)}${used[c.id] ? `<span class="here">no Gab. ${used[c.id]}</span>` : ""}</h3>
        <p class="ref">${esc(c.ref)}</p>
        <p class="meta">${esc(c.speaker)} · ${c.kind === "body" ? esc(c.back) : `caixa ${esc(c.back)}`}</p>
        <p class="desc">${esc(c.desc)}</p>
        <div class="irplot mini">${irCurve(cabIr(c))}</div>
        <footer>
          <button class="btn small" data-cl="listen" data-id="${c.id}" ${ok ? "" : "disabled"}>Ouvir no pedal</button>
          <button class="btn small primary-soft" data-cl="write" data-id="${c.id}" ${ok ? "" : "disabled"}>Gravar em…</button>
        </footer>
      </div>
    </article>`).join("") : `<p class="hint">Ainda não há gabinetes prontos para ${esc(P.MODELS[state.model].label)}.</p>`;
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
        toast(`Tocando ${c.name} no pedal, sem gravar. Girar o IR CAB ou voltar volta ao gabinete gravado.`, { kind: "ok", action: { label: "Voltar", run: () => pedalOp(async () => { try { await reloadCabinet(); } catch { /* o próximo giro recarrega */ } }) } });
      } catch (err) { toast(`Não tocou: ${err.message}.`, true); }
    }));
    return;
  }
  // gravar: escolher o gabinete de destino
  const all = irStore();
  const cur = state.edit[state.slot].cabinet;
  const o = { dist: distOf(irSector(cur || 8)), pos: 50, room: 0 };
  const choice = ask(`Gravar ${c.name}`, `
    <p>Em qual gabinete? A IR que está lá sai do pedal; ${"o original fica guardado no app para restaurar"}.</p>
    <div class="cabpick" role="radiogroup" aria-label="Gabinete de destino">
      ${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<label><input type="radio" name="cabdest" value="${n}" ${n === (cur || 8) ? "checked" : ""}><span><b>${n}</b><small>${esc(all[n]?.name && all[n].original !== all[n].current ? all[n].name : all[n] ? "de fábrica" : "não lido")}</small></span></label>`).join("")}
    </div>${distHtml(o)}`, null, [{ value: "cancel", label: "Cancelar" }, { value: "ok", label: "Gravar", primary: true }]);
  bindDist(o);
  $$("#dlg input[name=cabdest]").forEach((r) => r.addEventListener("change", () => { // a distância segue a do gabinete escolhido
    o.dist = distOf(irSector(+r.value)); $("#irDist").value = o.dist; $("#irDistOut").textContent = `${o.dist}%`;
  }));
  if ((await choice) !== "ok") return;
  const dest = +($("#dlg input[name=cabdest]:checked")?.value || 0);
  if (!dest) return;
  try {
    if (!(await irWrite(dest, (old) => IR.buildSector(micOf(o, ir), headerFor(old, o.dist)), c.name, "Gravando"))) return;
    const s2 = irStore(); s2[dest].lib = c.id; irSave(s2);
    renderCabsTab();
    toast(`${c.name} gravado no Gabinete ${dest} e conferido.`, { kind: "ok", action: state.edit[state.slot].cabinet === dest ? undefined : { label: "Usar agora", run: () => { setParam("cabinet", dest); renderCabsTab(); } } });
  } catch (err) { toast(`A gravação falhou: ${err.message}. O original está guardado: use “Restaurar original”.`, true); }
});

let irTarget = 0;
$("#irGrid").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-ir]");
  if (!b) return;
  const cab = +b.dataset.cab;
  const act = b.dataset.ir;
  if (act === "use") { setParam("cabinet", cab); if (state.edit[state.slot].irSection === 0) setParam("irSection", 1); renderCabsTab(); toast(`Preset ${state.slot} agora usa o Gabinete ${cab}.`, { kind: "ok" }); return; }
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
    const go = await ask(`Restaurar o Gabinete ${cab}?`, `<p>Volta a IR que estava no pedal antes da troca (guardada em ${new Date(info.originalAt).toLocaleString("pt-BR")}). A IR “${esc(info.name)}” sai do pedal.</p>`, "Restaurar");
    if (!go) return;
    try {
      if (!(await irWrite(cab, () => validOriginal(cab), "De fábrica", "Restaurando", { restore: true }))) return;
      const all = irStore(); all[cab].name = "De fábrica"; delete all[cab].lib; irSave(all); renderCabsTab();
      toast(`Gabinete ${cab} restaurado e conferido.`, { kind: "ok" });
    } catch (err) { toast(`Não restaurou: ${err.message}. Tente de novo; o original continua guardado no app.`, true); }
  }
});

// Distância do mic (o float do cabeçalho, como no CubeSuite) e opções de preparo, no diálogo.
// Manual: mais perto = mais alto; em 100% não se ouve nada. Gabinetes de fábrica ficam entre 52% e 80%.
// A faixa fica em 5–95% para nunca gravar um gabinete mudo.
const DIST_MIN = 5, DIST_MAX = 95;
const clampDist = (d) => Math.max(DIST_MIN, Math.min(DIST_MAX, Math.round(d)));
const distOf = (sec) => { const p = sec ? IR.parseSector(sec) : null; return p && !p.blank ? clampDist(p.volume * 100) : 50; };
const headerFor = (old, dist) => {
  const p = old ? IR.parseSector(old) : null;
  return { presence: p && !p.blank ? p.presence : [1, 0, 0, 0], volume: clampDist(dist) / 100, tail: IR.tailOf(old) };
};
const distHtml = (o) => `
  <div class="irmic">
  <label class="irdist">Distância do mic <span class="hint">mais longe = mais baixo (os de fábrica ficam entre 52% e 80%). Use “Ouvir” antes de gravar.</span>
    <span class="irdist-row"><input type="range" id="irDist" min="${DIST_MIN}" max="${DIST_MAX}" step="1" value="${o.dist}" aria-describedby="irDistOut"><output id="irDistOut">${o.dist}%</output></span></label>
  <label class="irdist">Posição no cone <span class="hint">centro = mais brilho e ataque; borda = mais escuro e macio; no meio fica como veio</span>
    <span class="irdist-row"><span class="irend">centro</span><input type="range" id="irPos" min="0" max="100" step="5" value="${o.pos}" aria-describedby="irPosOut"><span class="irend">borda</span><output id="irPosOut">${posText(o.pos)}</output></span></label>
  <label class="irdist">Ambiente <span class="hint">reflexões curtas da sala perto do gabinete: o som fica menos “colado” no alto-falante</span>
    <span class="irdist-row"><input type="range" id="irRoom" min="0" max="100" step="5" value="${o.room}" aria-describedby="irRoomOut"><output id="irRoomOut">${o.room ? `${o.room}%` : "seco"}</output></span></label>
  </div>`;
const posText = (p) => (p === 50 ? "como veio" : p < 50 ? `centro ${50 - p}` : `borda ${p - 50}`);
const micOf = (o, samples) => (o.pos === 50 && !o.room ? samples : IR.micShape(samples, o));
function bindDist(o, onChange) {
  const r = $("#irDist"), pos = $("#irPos"), room = $("#irRoom");
  r?.addEventListener("input", () => { o.dist = +r.value; $("#irDistOut").textContent = `${o.dist}%`; });
  pos?.addEventListener("input", () => { o.pos = +pos.value; $("#irPosOut").textContent = posText(o.pos); onChange?.(); });
  room?.addEventListener("input", () => { o.room = +room.value; $("#irRoomOut").textContent = o.room ? `${o.room}%` : "seco"; onChange?.(); });
}

$("#irFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file || !irTarget) return;
  if (file.size > 50 * 1024 * 1024) return toast(`“${file.name}” é grande demais para uma IR (mais de 50 MB).`, true);
  irImport(irTarget, new Uint8Array(await file.arrayBuffer()), file.name);
});
// ---- capturar o próprio gabinete: sweep pelo amplificador, microfone na caixa, deconvolução no computador
async function irCaptureDialog() {
  let inputs = [], outputs = [];
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true }); // libera os nomes dos aparelhos
    s.getTracks().forEach((t) => t.stop());
    const devs = await navigator.mediaDevices.enumerateDevices();
    inputs = devs.filter((d) => d.kind === "audioinput" && d.deviceId !== "default" && d.deviceId !== "communications");
    outputs = devs.filter((d) => d.kind === "audiooutput" && d.deviceId !== "default" && d.deviceId !== "communications");
  } catch (e) { return toast(`Sem acesso ao microfone: ${e.message}.`, true); }
  const pedalIn = (d) => /usb-?audio|cube/i.test(d.label);
  const last = store.get("capture", {}) || {};
  const cur = state.edit[state.slot].cabinet || 8, all = irStore();
  const connected = state.client?.connected;
  const v = await ask("Capturar meu gabinete", `
    <ol class="cal-steps">
      <li>Ligue a <b>saída de fone do computador</b> na entrada do amplificador (ou no retorno do loop de efeitos) com o volume <b>baixo</b>, EQ no meio e sem efeitos.</li>
      <li>Ponha o <b>microfone</b> a 2–5 cm da tela do alto-falante, apontado para onde quer o som (centro = mais brilho).</li>
      <li>Silêncio na sala. Ao clicar em Capturar, o computador toca uma varredura de ${SWEEP.seconds} s do grave ao agudo.</li>
    </ol>
    <label>Microfone<select id="capIn">${inputs.map((d) => `<option value="${esc(d.deviceId)}" ${d.deviceId === last.in ? "selected" : ""}>${esc(d.label || "Entrada")}${pedalIn(d) ? " (é o pedal, não serve)" : ""}</option>`).join("") || `<option value="">Padrão do sistema</option>`}</select></label>
    <label>Saída para o amplificador<select id="capOut"><option value="">Padrão do sistema</option>${outputs.map((d) => `<option value="${esc(d.deviceId)}" ${d.deviceId === last.out ? "selected" : ""}>${esc(d.label || "Saída")}</option>`).join("")}</select></label>
    <label class="irdist">Volume da varredura <span class="irdist-row"><input type="range" id="capLvl" min="5" max="90" value="${last.lvl ?? 35}"><output id="capLvlOut">${last.lvl ?? 35}%</output></span></label>
    ${connected ? `<fieldset class="irops"><legend>Gravar no gabinete</legend><div class="cabpick" role="radiogroup" aria-label="Gabinete de destino">
      ${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<label><input type="radio" name="capdest" value="${n}" ${n === cur ? "checked" : ""}><span><b>${n}</b><small>${esc(all[n]?.name && all[n].original !== all[n].current ? all[n].name : all[n] ? "de fábrica" : "não lido")}</small></span></label>`).join("")}
    </div></fieldset>` : `<p class="hint">Sem o pedal conectado, a captura vira um arquivo WAV para gravar depois.</p>`}
    <p class="hint">Proteja os ouvidos: a varredura passa por todas as frequências. Comece baixo e suba se a captura sair fraca.</p>`,
  null, [{ value: "cancel", label: "Cancelar" }, { value: "ok", label: "Capturar", primary: true }]);
  $("#capLvl")?.addEventListener("input", (e) => { $("#capLvlOut").textContent = `${e.target.value}%`; });
  if (pedalIn(inputs.find((d) => d.deviceId === $("#capIn")?.value) || {}) ) {
    const alt = inputs.find((d) => !pedalIn(d));
    if (alt) $("#capIn").value = alt.deviceId;
  }
  if ((await v) !== "ok") return;
  const cfg = { in: $("#capIn").value, out: $("#capOut").value, lvl: +$("#capLvl").value };
  const dest = +($("#dlg input[name=capdest]:checked")?.value || 0);
  store.set("capture", cfg);
  toast("Capturando: silêncio por 5 segundos…");
  let res;
  try {
    const got = await captureSweep({ deviceId: cfg.in, sinkId: cfg.out, level: cfg.lvl / 100 });
    res = deconvolve(got.rec, got.sweep, got.sr);
    res.sr = got.sr;
  } catch (e) { return toast(`A captura não deu certo: ${e.message}.`, true); }
  hideToast();
  const weak = res.snrDb < 25 || res.clipped;
  if (weak) {
    const again = await ask("Captura com problema", `<p>${res.clipped ? "O microfone <b>saturou</b> (som alto demais): baixe o volume da varredura ou do amplificador." : `O som chegou <b>fraco</b> (${Math.round(res.snrDb)} dB acima do ruído; o bom é passar de 30): suba o volume da varredura ou aproxime o microfone.`}</p>`,
      null, [{ value: "cancel", label: "Cancelar" }, { value: "use", label: "Usar assim mesmo" }, { value: "again", label: "Tentar de novo", primary: true }]);
    if (again === "again") return irCaptureDialog();
    if (again !== "use") return;
  }
  const bytes = IR.encodeWav(res.ir, res.sr);
  const name = `Meu gabinete ${new Date().toLocaleDateString("pt-BR")}`;
  if (!connected || !dest || !irReady() || !state.client?.connected) { // o pedal pode ter caído durante a captura: o WAV não se perde
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
    a.download = `aurora-rig-captura-${new Date().toISOString().slice(0, 10)}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return toast(`Captura salva em WAV (${Math.round(res.snrDb)} dB acima do ruído). Conecte o pedal e use “Trocar” num gabinete para gravar.`, { kind: "ok" });
  }
  if (!irConnected()) return;
  irImport(dest, bytes, name);
}
$("#irCapture").addEventListener("click", (e) => busy(e.currentTarget, irCaptureDialog)); // um clique por vez: duas varreduras juntas se atrapalham

// ---- captura NAM → gabinete: a rede roda no computador, o timbre vira uma IR e a distorção vira a sugestão de amp
function namAnalyze(text, onProgress) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL("./nam-worker.js", import.meta.url), { type: "module" });
    const end = (fn, v) => { w.terminate(); fn(v); };
    w.onmessage = ({ data }) => (data.error ? end(reject, new Error(data.error)) : data.tone ? end(resolve, data) : onProgress?.(data.progress));
    w.onerror = () => end(reject, new Error("a análise parou no meio"));
    w.postMessage(text);
  });
}
async function namImport(file) {
  if (file.size > 30 * 1024 * 1024) return toast(`“${file.name}” é grande demais para uma captura NAM (mais de 30 MB).`, true);
  const model = state.model, slot = state.slot, M = P.MODELS[model];
  let res, shown = -1;
  toast("Analisando a captura…");
  try {
    res = await namAnalyze(await file.text(), (p) => { const n = Math.floor(p * 10) * 10; if (n > shown && n < 100) { shown = n; toast(`Analisando a captura… ${n}%`); } });
  } catch (err) { return toast(`Não deu para usar “${file.name}”: ${err.message}.`, true); }
  hideToast();
  if (state.model !== model) return toast("A versão do pedal mudou durante a análise. Abra a captura de novo.", true);
  const { tone, meta } = res;
  const list = CABS.filter((c) => c.model === model);
  const o = { box: tone.hasCab ? "" : list[0]?.id ?? "" };
  const samples = () => {
    const c = list.find((x) => x.id === o.box);
    return makeIr(cabCurve(tone.curve, c ? IR.response(cabIr(c), 96) : null));
  };
  const amp = model === "guitar" ? ampFor(tone, M.amps, { gainMax: P.PARAM_MAX.gain, current: state.edit[slot].type }) : null;
  const base = file.name.replace(/\.(nam|json)$/i, "");
  const gear = [meta?.gear_make, meta?.gear_model].filter((v) => typeof v === "string" && v).join(" ");
  const connected = state.client?.connected && irReady();
  const cur = state.edit[slot].cabinet || 8, all = irStore();
  const p = ask("Captura NAM no pedal", `
    <p><b>${esc(base)}</b>${gear ? ` · ${esc(gear)}` : ""}</p>
    <div class="irplot dlgplot" id="namPlot">${irCurve(samples())}</div>
    <p class="hint" id="namVoice">${esc(irVoice(samples()))}</p>
    <label>Caixa<select id="namBox"><option value="">Nenhuma, só a captura</option>${list.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></label>
    <p class="hint">${tone.hasCab ? "Os agudos caem como numa caixa de guitarra: a captura parece já ter uma." : "A captura parece ser só do amp ou do pedal. Sem uma caixa junto, o som fica áspero."}</p>
    ${amp ? `<label class="chk"><input type="checkbox" id="namAmp" checked> Ajustar também o amp do Preset ${slot} <span class="hint">${esc(M.amps[amp.type][0])}, GAIN ${amp.gain}</span></label>` : ""}
    ${connected ? `<fieldset class="irops"><legend>Gravar no gabinete</legend><div class="cabpick" role="radiogroup" aria-label="Gabinete de destino">
      ${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<label><input type="radio" name="namdest" value="${n}" ${n === cur ? "checked" : ""}><span><b>${n}</b><small>${esc(all[n]?.name && all[n].original !== all[n].current ? all[n].name : all[n] ? "de fábrica" : "não lido")}</small></span></label>`).join("")}
    </div></fieldset>` : ""}
    <p class="hint"><b>Função em teste:</b> ainda não foi ouvida numa CUBE ligada.</p>
    <p class="hint">É uma aproximação: o timbre da captura vira o gabinete, mas a distorção continua sendo a da CUBE. ${connected ? "Na próxima tela você ouve antes de gravar." : "Sem o pedal conectado, o resultado vira um arquivo WAV para gravar depois."}</p>`,
  null, [{ value: "cancel", label: "Cancelar" }, { value: "wav", label: "Baixar WAV", primary: !connected }, ...(connected ? [{ value: "ok", label: "Continuar", primary: true }] : [])]);
  $("#namBox").value = o.box;
  $("#namBox").addEventListener("change", (e) => { o.box = e.target.value; const s = samples(); $("#namPlot").innerHTML = irCurve(s); $("#namVoice").textContent = irVoice(s); });
  const choice = await p;
  if (choice !== "ok" && choice !== "wav") return;
  const useAmp = !!amp && $("#namAmp").checked, dest = +($("#dlg input[name=namdest]:checked")?.value || 0);
  const bytes = IR.encodeWav(samples());
  const setAmp = () => { undoBreak(); applyParams(slot, { ...state.edit[slot], type: amp.type, gain: amp.gain, toneSection: 1 }); };
  if (choice === "wav" || !dest || !state.client?.connected) { // o pedal pode ter caído com a janela aberta: o resultado não se perde
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
    a.download = `${base.replace(/[^\p{L}\p{N} ._+-]/gu, "-")}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    if (useAmp) setAmp();
    return toast(useAmp ? `WAV baixado e amp do Preset ${slot} ajustado. Use “Trocar” num gabinete para gravar o WAV.` : "WAV baixado. Use “Trocar” num gabinete para gravar.", { kind: "ok" });
  }
  if (!irConnected()) return;
  // o amp muda antes, para “Ouvir” já soar como vai ficar; quem desiste volta ao que estava
  const before = { ...state.edit[slot] };
  if (useAmp) setAmp();
  if (!(await irImport(dest, bytes, base)) && useAmp) applyParams(slot, { ...state.edit[slot], type: before.type, gain: before.gain, toneSection: before.toneSection });
}
$("#namOpen").addEventListener("click", () => { $("#namFile").value = ""; $("#namFile").click(); });
$("#namFile").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) busy($("#namOpen"), () => namImport(f)); });

// Trocar um gabinete por uma IR em WAV (arquivo do usuário ou captura): curva, preparo, ouvir e gravar.
// Devolve true só quando gravou.
async function irImport(cab, bytes, fileName) {
  const old = irSector(cab);
  const o = { channel: "mix", trimSilence: true, minPhase: false, dist: distOf(old), pos: 50, room: 0 };
  const build = () => IR.prepareIr(IR.decodeWav(bytes, { channel: o.channel }), { trimSilence: o.trimSilence, minPhase: o.minPhase });
  let prep;
  try {
    prep = build();
    if (prep.cut && prep.keptLinear < 95) { o.minPhase = true; prep = build(); } // IR longa: fase mínima concentra o som nos 10,7 ms
  } catch (err) { toast(`Não deu para usar “${fileName}”: ${err.message}.`, true); return; }
  const name = fileName.replace(/\.wav$/i, "");
  const num = (v, d = 1) => v.toLocaleString("pt-BR", { maximumFractionDigits: d });
  const notesOf = (p) => [
    `${num(p.sampleRate / 1000)} kHz · ${p.channels === 1 ? "mono" : `${p.channels} canais`} · ${num(p.lengthMs)} ms${p.sampleRate !== IR.IR_SR ? " · reamostrada para 48 kHz" : ""}`,
    p.trimmedMs >= 0.05 ? `${num(p.trimmedMs, 2)} ms de silêncio cortados do início.` : "Sem silêncio no início.",
    p.cut ? (p.minPhase ? `Mais longa que os 10,7 ms do pedal: com fase mínima ficam ${p.keptPct}% da energia (sem ela, ${p.keptLinear}%).` : `Mais longa que os 10,7 ms do pedal: ${p.keptPct}% da energia fica; a cauda é cortada com final suave.`) : "Cabe inteira no pedal.",
  ];
  const refresh = () => {
    try { prep = build(); } catch (err) { $("#irNotes").innerHTML = `<li class="err">${esc(err.message)}</li>`; return; }
    $("#irPlot").innerHTML = irCurve(micOf(o, prep.samples));
    $("#irNotes").innerHTML = notesOf(prep).map((n) => `<li>${esc(n)}</li>`).join("");
  };
  let auditioned = false, playing = ""; // "new" | "old"
  const oldP = old ? IR.parseSector(old) : null;
  const canOld = !!oldP && !oldP.blank;
  for (;;) {
    const p = ask(`Trocar o Gabinete ${cab}`, `
      <p><b>${esc(name)}</b></p>
      <div class="irplot dlgplot" id="irPlot">${irCurve(micOf(o, prep.samples))}</div>
      <ul class="irnotes" id="irNotes">${notesOf(prep).map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
      <fieldset class="irops"><legend>Preparo</legend>
        <label class="chk"><input type="checkbox" id="irMin" ${o.minPhase ? "checked" : ""}> Fase mínima <span class="hint">põe o corpo da IR no começo; bom para IR longa</span></label>
        <label class="chk"><input type="checkbox" id="irTrim" ${o.trimSilence ? "checked" : ""}> Cortar o silêncio do início</label>
        ${prep.channels > 1 ? `<label>Canal <select id="irCh"><option value="mix">Os dois misturados</option><option value="left">Só o esquerdo</option><option value="right">Só o direito</option></select></label>` : ""}
        ${distHtml(o)}
      </fieldset>
      <p class="hint">${playing ? `<b>Tocando no pedal agora: ${playing === "new" ? "a IR nova" : `a do Gabinete ${cab}`}</b>, sem gravar. ` : ""}“Ouvir” toca a IR no lugar do gabinete atual sem gravar nada; alterne entre a nova e a atual para comparar. “Gravar” apaga e regrava o Gabinete ${cab}; ${irStore()[cab]?.original ? "o original já está guardado no app" : "antes disso o app lê e guarda o original"}.</p>`,
      null, [{ value: "cancel", label: "Cancelar" }, ...(canOld ? [{ value: "listenOld", label: playing === "old" ? "Tocando a atual" : "Ouvir a atual" }] : []), { value: "listen", label: playing === "new" ? "Ouvir a nova de novo" : "Ouvir a nova" }, { value: "write", label: `Gravar no Gabinete ${cab}`, primary: true }]);
    if ($("#irCh")) $("#irCh").value = o.channel;
    $("#irMin").addEventListener("change", (ev) => { o.minPhase = ev.target.checked; refresh(); });
    $("#irTrim").addEventListener("change", (ev) => { o.trimSilence = ev.target.checked; refresh(); });
    $("#irCh")?.addEventListener("change", (ev) => { o.channel = ev.target.value; refresh(); });
    bindDist(o, () => { $("#irPlot").innerHTML = irCurve(micOf(o, prep.samples)); });
    const choice = await p;
    if (choice === "listen" || choice === "listenOld") {
      await pedalOp(async () => {
        try {
          await flushDone();
          if (state.edit[state.slot].irSection === 0) setParam("irSection", 1);
          if (choice === "listen") await state.client.auditionIr(micOf(o, prep.samples), o.dist / 100);
          else await state.client.auditionIr(oldP.samples, oldP.volume);
          auditioned = true;
          playing = choice === "listen" ? "new" : "old";
        } catch (err) { toast(`Não tocou: ${err.message}.`, true); }
      });
      continue;
    }
    if (choice === "write") {
      try {
        if (!(await irWrite(cab, (old) => IR.buildSector(micOf(o, prep.samples), headerFor(old, o.dist)), name, "Gravando"))) return;
        { const s2 = irStore(); delete s2[cab].lib; irSave(s2); renderCabsTab(); }
        toast(`“${name}” gravado no Gabinete ${cab} e conferido.${state.edit[state.slot].cabinet === cab ? "" : " Toque em Usar para ouvir."}`, { kind: "ok", action: state.edit[state.slot].cabinet === cab ? undefined : { label: "Usar agora", run: () => { setParam("cabinet", cab); renderCabsTab(); } } });
        return true;
      } catch (err) {
        toast(`A gravação falhou: ${err.message}. O original está guardado: use “Restaurar original”.`, true);
      }
      return;
    }
    // cancelou: se tocou a IR nova na RAM, o pedal volta ao gabinete gravado
    if (auditioned) { try { await reloadCabinet(); } catch { /* o próximo giro do IR CAB recarrega */ } }
    return;
  }
}

// ------------------------------------------------------------------ pedaleira virtual
// Um pedal da prateleira por função, na ordem do sinal, mais o gabinete. Cada função "é dona" de
// alguns bytes do preset (o drive manda em TYPE/GAIN/TONE, a modulação no MOD…); o resto vem do padrão.
// soft: bytes que o pedal só preenche quando a função dona está vazia (ex.: o gabinete sugerido pelo drive).
const DECK_ROLES = {
  guitar: [
    { id: "drive", stage: 2, label: "Drive", hint: "boost, drive, distorção ou fuzz", kinds: ["boost", "drive", "fuzz", "dist"], sec: "toneSection", own: ["type", "gain", "tone", "volume"], soft: ["cabinet", "reverb"] },
    { id: "mod", stage: 3, label: "Modulação", hint: "chorus, phaser ou vibe", kinds: ["mod"], sec: "delaySection", own: ["modulation"] },
    { id: "space", stage: 3, label: "Eco e reverb", hint: "delay e ambiência", kinds: ["space"], sec: "delaySection", own: ["time", "feedback", "mix", "reverb"], wet: "irSection" },
  ],
  bass: [
    { id: "comp", stage: 1, label: "Compressor", hint: "compressão", kinds: ["comp"], sec: "toneSection", own: ["time"], soft: ["type", "gain", "tone", "modulation", "volume", "cabinet"] },
    { id: "drive", stage: 2, label: "Drive e EQ", hint: "boost, drive, fuzz ou equalizador", kinds: ["boost", "drive", "fuzz", "eq"], sec: "toneSection", own: ["type", "gain", "tone", "modulation", "volume"], soft: ["cabinet"] },
    { id: "space", stage: 3, label: "Ambiência", hint: "reverb e eco", kinds: ["space"], sec: "delaySection", own: ["reverb", "mix", "feedback"] },
  ],
  acoustic: [
    { id: "pre", stage: 1, label: "Pré e EQ", hint: "equalizador ou compressor", kinds: ["eq", "comp"], sec: "toneSection", own: ["time", "modulation", "tone", "gain", "type", "volume"], soft: ["cabinet"] },
    { id: "space", stage: 3, label: "Ambiência", hint: "reverb e eco", kinds: ["space"], sec: "delaySection", own: ["reverb", "mix", "feedback"] },
  ],
};
const classicById = (id) => CLASSICS.find((c) => c.id === id && c.model === state.model);
const deckAll = () => { const d = store.get("deck", {}); return d && typeof d === "object" && !Array.isArray(d) ? d : {}; };
const deckOf = () => deckAll()[state.model]?.[state.slot] ?? {};
function deckStore(d, slot = state.slot, model = state.model) {
  const all = deckAll();
  (all[model] ??= {})[slot] = d;
  store.set("deck", all);
}
const roleOf = (c) => DECK_ROLES[state.model].find((r) => r.kinds.includes(c.kind));
const deckHasPedal = (d) => DECK_ROLES[state.model].some((r) => d[r.id] && classicById(d[r.id].id));
const deckEmpty = (d) => !d.cab && !deckHasPedal(d);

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

// O que "aplicar a pedaleira" deixa no preset: só com o gabinete escolhido, sem pedal, o resto do timbre fica como está.
const deckTarget = (d, cur) => (deckHasPedal(d) ? deckParams(d) : { ...cur, cabinet: d.cab || cur.cabinet, irSection: d.cab ? 1 : cur.irSection });

function cabInfo(n) {
  const s = irStore()[n];
  const custom = s && s.original && s.current && s.original !== s.current;
  const lib = custom && s.lib && CABS.find((x) => x.id === s.lib);
  return { name: lib ? lib.name : custom ? s.name : "de fábrica", lib };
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
  const key = state.model + state.slot + JSON.stringify(d) + JSON.stringify(irStore());
  if (key !== deckKey) {
    deckKey = key;
    const roles = DECK_ROLES[state.model];
    // Etiqueta da etapa só no primeiro pedal de cada etapa (o afinador abre a etapa 1).
    const STAGES = { 1: "1 · prepara o sinal", 2: "2 · cria o som", 3: "3 · coloca espaço" };
    const seen = new Set([1]);
    const eyebrow = (st) => {
      if (!st || seen.has(st)) return `<span class="dstage" aria-hidden="true"></span>`;
      seen.add(st);
      return `<span class="dstage s${st}">${STAGES[st]}</span>`;
    };
    const tunerSlot = `<div class="dslot tunslot"><span class="dstage s1">${STAGES[1]}</span>
      <button class="dtun" data-deck-tuner aria-label="Afinador: abrir o pedal afinador">
        <span class="dtun-brand">TUNE</span><span class="dtun-lcd">E</span>
        <span class="dtun-leds" aria-hidden="true">${"<i></i>".repeat(4)}<i class="g"></i>${"<i></i>".repeat(4)}</span><span class="dtun-pad"></span></button>
      <span class="dlabel">Afinador · abrir</span></div>`;
    const pedal = (r) => {
      const x = d[r.id], c = x && classicById(x.id);
      if (!c) {
        return `<div class="dslot" data-role="${r.id}">${eyebrow(r.stage)}
          <button class="dempty" data-deck-pick="${r.id}" aria-label="Escolher ${esc(r.label)}: ${esc(r.hint)}">
            <span class="plus" aria-hidden="true">+</span><b>${esc(r.label)}</b><small>${esc(r.hint)}</small></button>
          <span class="dlabel">${state.model === "guitar" && r.id === "drive" ? "vazio: amp limpo" : "vazio"}</span></div>`;
      }
      const [ink, ink2] = inkFor(c.color), on = x.on !== false;
      const a = (n) => Math.round(-135 + (P.clampParams(c.params)[n] / P.PARAM_MAX[n]) * 270);
      return `<div class="dslot" data-role="${r.id}">${eyebrow(r.stage)}
        <div class="mini dk${on ? "" : " off"}" style="--c:${c.color};--ink:${ink};--ink-2:${ink2};--i:0">
          <span class="box">
            <span class="dots" aria-hidden="true">${SHELF_DOTS[state.model].map((n) => `<i style="--a:${a(n)}deg"></i>`).join("")}</span>
            <span class="name">${esc(c.name)}</span>
            <span class="ref">${esc(c.ref)}</span>
            <button class="foot dfoot" data-deck-foot="${r.id}" aria-pressed="${on}" aria-label="${esc(c.name)} ${on ? "ligado" : "desligado"}: pisar para ${on ? "desligar" : "ligar"}">
              <i class="led"></i><span class="metal"></span></button>
          </span>
        </div>
        <span class="dlabel">${esc(r.label)}${on ? "" : " · desligado"}</span>
        <span class="dacts">
          <button class="icon-btn" data-deck-pick="${r.id}" aria-label="Trocar ${esc(c.name)}" title="Trocar">${SWAP_ICON}</button>
          <button class="icon-btn" data-deck-rm="${r.id}" aria-label="Tirar ${esc(c.name)} da pedaleira" title="Tirar">${X_ICON}</button>
        </span></div>`;
    };
    const cabN = Math.max(0, Math.min(8, Math.round(+d.cab || 0)));
    const sugg = deckParams({ ...d, cab: 0 }).cabinet;
    const ci = cabN ? cabInfo(cabN) : null;
    const cab = `<div class="dslot cabslot" data-role="cab"><span class="dstage" aria-hidden="true"></span>
      <button class="dcab${cabN ? "" : " auto"}" data-deck-cab aria-label="Gabinete: ${cabN ? `Gabinete ${cabN}, ${esc(ci.name)}` : `automático, Gabinete ${sugg}`}. Trocar">
        ${cabN ? (ci.lib ? cabSvg(ci.lib, "dk" + cabN) : GENERIC_CAB(cabN)) : GENERIC_CAB(sugg)}
      </button>
      <span class="dlabel">${cabN ? `Gab. ${cabN} · ${esc(ci.name)}` : `Gab. ${sugg} · automático`}</span></div>`;
    $("#deckBoard").innerHTML = `<div class="jack" aria-hidden="true"><i></i><span>Instrumento</span></div>
      ${deckCable(0)}${tunerSlot}
      ${roles.map((r, i) => deckCable(i + 1) + pedal(r)).join("")}
      ${deckCable(roles.length + 1)}${cab}${deckCable(roles.length + 2)}
      <div class="jack" aria-hidden="true"><i></i><span>Saída</span></div>`;
  }
  // a pedaleira está tocando? (se os knobs mudaram depois, avisa e oferece aplicar de novo)
  const empty = deckEmpty(d);
  const synced = !empty && sameParams(state.edit[state.slot], deckTarget(d, state.edit[state.slot]));
  $("#deckState").textContent = empty ? "" : synced ? `● tocando no Preset ${state.slot}` : `O Preset ${state.slot} mudou depois`;
  $("#deckState").classList.toggle("warn", !empty && !synced);
  $("#deckReapply").hidden = empty || synced;
  $("#deckClear").hidden = empty;
}

// Toda mudança na tábua vai ao pedal na hora, com Desfazer.
// params: quando a mudança não refaz o preset inteiro (gabinete). Refazendo tudo, os ajustes guardados nos pedais saem.
function deckApply(d, msg, params) {
  const before = snapshot(), prev = deckOf();
  if (!params) { params = deckParams(d); d = withoutHand(d); }
  deckStore(d);
  const slot = state.slot;
  applyParams(slot, params);
  const where = state.client?.connected ? "" : " Conecte e salve para levar ao pedal.";
  toast(`${msg}${where}`, { kind: "ok", action: { label: "Desfazer", run: ((sl, md) => () => { deckStore(prev, sl, md); restoreSnapshot(before); })(state.slot, state.model) } });
}
function deckPlace(c, { stomp = true } = {}) {
  const r = roleOf(c);
  if (!r) return toast(`${c.name} não tem lugar na pedaleira desta versão.`);
  const d = { ...deckOf(), [r.id]: { id: c.id, on: true } };
  deckApply(d, `${c.name} entrou como ${r.label} no Preset ${state.slot}.`);
  if (stomp) {
    const el = $(`#deckBoard [data-role="${r.id}"] .mini`);
    el?.classList.add("stomped");
  }
}

// Valores que o pedal muda nos knobs da sua função (ex.: COMP 6/8 · TREB 72%): o detalhe do timbre.
function pickVals(c, r) {
  const v = P.clampParams(c.params);
  const chips = r.own.filter((n) => KNOBS[n]).map((n) => `<i><span>${esc(KNOBS[n][3])}</span> ${esc(KNOBS[n][1](v[n]))}</i>`);
  return chips.length ? `<span class="dvals">${chips.join("")}</span>` : "";
}
async function deckPick(roleId) {
  const r = DECK_ROLES[state.model].find((x) => x.id === roleId);
  const cur = deckOf()[roleId]?.id;
  const list = CLASSICS.filter((c) => c.model === state.model && r.kinds.includes(c.kind));
  const html = `<p class="hint">${esc(r.label)}: ${esc(r.hint)}. O resto da pedaleira continua como está.</p>
    <div class="dpick dpick-x" role="radiogroup" aria-label="${esc(r.label)}">
      ${list.map((c) => `<label style="--c:${c.color}"><input type="radio" name="dpick" value="${c.id}" ${c.id === cur ? "checked" : ""}>
        <i class="sw" aria-hidden="true"></i><span><b>${esc(c.name)}</b><small>${esc(c.ref)}</small>
        ${c.desc ? `<em class="ddesc">${esc(c.desc)}</em>` : ""}${pickVals(c, r)}</span></label>`).join("")}
      <label class="none"><input type="radio" name="dpick" value="" ${cur ? "" : "checked"}><i class="sw" aria-hidden="true"></i><span><b>Nenhum</b><small>espaço vazio</small></span></label>
    </div>`;
  const dlg = await ask(`Escolher ${r.label.toLowerCase()}`, html, "Colocar na pedaleira");
  if (!dlg) return;
  const id = $("input[name=dpick]:checked", dlg)?.value ?? "";
  if (id === (cur ?? "")) return;
  const d = { ...deckOf() };
  if (!id) { delete d[roleId]; return deckApply(d, `${r.label} saiu da pedaleira.`); }
  deckPlace(classicById(id));
}
async function deckPickCab() {
  const d = deckOf();
  const sugg = deckParams({ ...d, cab: 0 }).cabinet;
  const fcs = P.MODELS[state.model].factoryCabs;
  const opt = (n) => {
    const info = n ? cabInfo(n) : null;
    const fc = n && !info.lib && info.name === "de fábrica" ? fcs?.[n - 1] : null;
    const sub = !n ? `o que combina com o drive (hoje o Gab. ${sugg})` : info.lib ? `${info.lib.size} · ${info.lib.ref}` : fc ? `de fábrica · ${fc[0]} ${fc[1]}` : info.name;
    const sec = n ? irSector(n) : null, parsed = sec ? IR.parseSector(sec) : null;
    const desc = info?.lib?.desc || (parsed?.samples ? `Som: ${irVoice(parsed.samples)}.` : n ? "Leia os 8 na aba Gabinetes para ver o som deste." : "");
    return `<label${info?.lib ? ' class="withart"' : ""}><input type="radio" name="dcab" value="${n}" ${(d.cab || 0) === n ? "checked" : ""}>
      ${info?.lib ? `<span class="dart" aria-hidden="true">${cabSvg(info.lib, "pk" + n)}</span>` : ""}
      <span><b>${n ? `Gabinete ${n}${info.lib ? ` · ${esc(info.lib.name)}` : ""}` : "Automático"}</b><small>${esc(sub)}</small>${desc ? `<em class="ddesc">${esc(desc)}</em>` : ""}${parsed?.samples ? `<span class="irplot micro">${irCurve(parsed.samples)}</span>` : ""}</span></label>`;
  };
  const html = `<p class="hint">Os nomes vêm da aba Gabinetes: se você gravou uma caixa da base num gabinete, ela aparece aqui com o desenho e o som dela.${fcs ? " Os de fábrica seguem o manual do fabricante." : ""}</p>
    <div class="dpick cabpick2" role="radiogroup" aria-label="Gabinete">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map(opt).join("")}</div>`;
  const dlg = await ask("Escolher gabinete", html, "Usar este");
  if (!dlg) return;
  const n = +($("input[name=dcab]:checked", dlg)?.value ?? 0);
  // só o gabinete muda: amp, drive, delay e o que foi girado à mão ficam como estão
  const cur = state.edit[state.slot], params = { ...cur, cabinet: n || sugg, irSection: 1 };
  if (n === (d.cab || 0) && sameParams(cur, params)) return;
  const next = { ...d };
  if (n) next.cab = n; else delete next.cab;
  deckApply(next, n ? `Gabinete ${n} na pedaleira do Preset ${state.slot}.` : "Gabinete automático (o do drive).", params);
}

$("#deckBoard").addEventListener("click", (e) => {
  if (e.target.closest("[data-deck-tuner]")) return $("#tb-tuner").click();
  const pick = e.target.closest("[data-deck-pick]");
  if (pick) return deckPick(pick.dataset.deckPick);
  if (e.target.closest("[data-deck-cab]")) return deckPickCab();
  const rm = e.target.closest("[data-deck-rm]");
  if (rm) {
    const d = { ...deckOf() }, c = classicById(d[rm.dataset.deckRm]?.id);
    delete d[rm.dataset.deckRm];
    return deckApply(d, `${c?.name ?? "Pedal"} saiu da pedaleira.`);
  }
  const foot = e.target.closest("[data-deck-foot]");
  if (foot) {
    const id = foot.dataset.deckFoot, slot = state.slot;
    const { params, deck } = stomp({ cur: state.edit[slot], prev: deckOf(), id, roles: DECK_ROLES[state.model], calc: deckParams });
    deckStore(deck);
    applyParams(slot, params); // pisar não pede Desfazer: é só pisar de novo, e o que foi girado à mão volta junto
    $(`#deckBoard [data-role="${id}"] .mini`)?.classList.add("stomped");
  }
});
$("#deckClear").addEventListener("click", () => {
  const before = snapshot(), prev = deckOf();
  deckStore({});
  undoBreak(); undoTrack();
  renderDeck();
  toast(`Pedaleira do Preset ${state.slot} esvaziada. O som do preset não mudou.`, { action: { label: "Desfazer", run: ((sl, md) => () => { deckStore(prev, sl, md); restoreSnapshot(before); })(state.slot, state.model) } });
});
$("#deckReapply").addEventListener("click", () => { const d = deckOf(); deckApply(d, `Pedaleira aplicada de novo no Preset ${state.slot}.`, deckHasPedal(d) ? undefined : deckTarget(d, state.edit[state.slot])); });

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
// Celular: a Pedaleira é a tela inicial, 4 abas ficam na barra de baixo e as outras abrem em "Mais".
const homeTab = () => $(matchMedia("(max-width: 720px)").matches ? "#tb-board" : "#tb-editor");
const EXTRA_TABS = ["editor", "cabs", "backup", "log"]; // as mesmas do bloco "celular" no app.css
function openMore(on) {
  $(".tabs").classList.toggle("more", on);
  $("#tabMore").setAttribute("aria-expanded", on);
}
function openOpt(on) {
  $(".top").classList.toggle("open", on);
  $("#btnOpt").setAttribute("aria-expanded", on);
}
$("#tabMore").addEventListener("click", () => openMore(!$(".tabs").classList.contains("more")));
$("#btnOpt").addEventListener("click", () => openOpt(!$(".top").classList.contains("open")));
document.addEventListener("click", (e) => { if (!e.target.closest(".tabs, #tabMore")) openMore(false); });
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !$(".tabs").classList.contains("more")) return;
  openMore(false);
  $("#tabMore").focus();
});
$(".tabs").addEventListener("keydown", (e) => {
  const tabs = $$(".tabs [role=tab]").filter((t) => t.offsetParent), i = tabs.indexOf(document.activeElement);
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
  document.body.dataset.tab = b.dataset.tab;
  $("#tabMore").classList.toggle("on", EXTRA_TABS.includes(b.dataset.tab));
  openMore(false);
  if (b.dataset.tab === "log") renderLog();
  if (b.dataset.tab === "backup") renderBackups();
  if (b.dataset.tab === "cabs") renderCabsTab();
  if (b.dataset.tab === "library") renderLibrary();
  if (b.dataset.tab === "stage") renderStage();
  if (b.dataset.tab !== "tuner" && tuner.running) { tuner.stop(); setTunerOn(false); }
  if (b.dataset.tab !== "tuner" && recorder.recording) { recStop(true); toast("A gravação parou ao sair da aba Ensaio; o take foi guardado."); }
  moveTabInk();
  closeHelp(); closeMenus();
}));
// Traço da aba escolhida desliza até ela (orientação: mostra de onde para onde mudou).
function moveTabInk() {
  const t = $(".tabs [aria-selected=true]"), bar = $(".tabs");
  if (!t) return;
  bar.style.setProperty("--ink-x", `${t.offsetLeft}px`);
  bar.style.setProperty("--ink-w", `${t.offsetWidth}px`);
  // a aba escolhida nunca fica escondida atrás da borda (ex.: Backup em 768 px)
  const pad = 48, l = t.offsetLeft - pad, r = t.offsetLeft + t.offsetWidth + pad - bar.clientWidth;
  if (bar.scrollLeft > l) bar.scrollTo({ left: Math.max(0, l), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  else if (bar.scrollLeft < r) bar.scrollTo({ left: r, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
// Quando as abas não cabem, um degradê na borda mostra que há mais para o lado (e some no fim).
function tabFade() {
  const bar = $(".tabs");
  bar.classList.toggle("fade-l", bar.scrollLeft > 2);
  bar.classList.toggle("fade-r", bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 2);
}
$(".tabs").addEventListener("scroll", tabFade, { passive: true });
// sem barra de rolagem visível: a roda do mouse comum também anda pelas abas
$(".tabs").addEventListener("wheel", (e) => {
  const bar = e.currentTarget;
  if (bar.scrollWidth <= bar.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  const max = bar.scrollWidth - bar.clientWidth;
  if ((e.deltaY < 0 && bar.scrollLeft <= 0) || (e.deltaY > 0 && bar.scrollLeft >= max)) return; // no fim, a página rola
  e.preventDefault();
  bar.scrollLeft += e.deltaY;
}, { passive: false });
addEventListener("resize", () => { moveTabInk(); tabFade(); });
requestAnimationFrame(tabFade);
document.body.dataset.tab = "editor";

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
["#slots", "#amps", "#cabs", "#model", "#picks", "#mbSlots", "#shelfKinds", "#recSlot"].forEach((s) => radioKeys($(s)));
function rovingTabindex() {
  ["#slots", "#amps", "#cabs", "#model", "#picks", "#mbSlots", "#shelfKinds", "#recSlot"].forEach((s) => {
    const items = $$("[role=radio]", $(s));
    const sel = items.find((b) => b.getAttribute("aria-checked") === "true") || items[0];
    items.forEach((b) => (b.tabIndex = b === sel ? 0 : -1));
  });
}
// Atalhos das ações mais frequentes: 1/2/3 trocam o preset, Ctrl+S salva.
// Campo de digitação = onde a tecla escreve; a luz de um bloco (checkbox) não conta.
const typingIn = (el) => /^(SELECT|TEXTAREA)$/.test(el?.tagName) || (el?.tagName === "INPUT" && !/^(checkbox|radio|button|range)$/.test(el.type));
document.addEventListener("keydown", (e) => {
  if (!e.key) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (!e.repeat) saveToPedal(); return; }
  // Ctrl+Z / Ctrl+Y (ou Ctrl+Shift+Z): no campo de texto fica o desfazer do próprio campo.
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === "z" || k === "y")) {
    if (typingIn(document.activeElement) || $("#dlg").open || pedalBusy()) return;
    e.preventDefault();
    undoStep(k === "y" || e.shiftKey ? 1 : -1);
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || $("#dlg").open || pedalBusy()) return;
  if (typingIn(document.activeElement)) return;
  const slot = { 1: "A", 2: "B", 3: "C" }[e.key];
  if (slot && (!$("#tab-editor").hidden || !$("#tab-board").hidden)) { state.slot = slot; renderUnit(); }
});

// ------------------------------------------------------------------ palco (modo ao vivo pela tela)
// O pedal não aceita trocar de preset por USB (ninguém achou comando para isso e Program Change é ignorado).
// O que ele aceita, e rápido, é receber os valores ao vivo no preset em que está. Então uma "cena" é um timbre
// guardado no app: clicar nela (ou apertar a tecla dela) manda só os valores que mudam para o preset em que o
// pedal está. Nada é gravado: o preset volta ao que está salvo quando o pedal é desligado ou trocado no pé.
const STAGE_MAX = 12;
const DEFAULT_KEYS = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0", "Minus", "Equal"];
const KEY_NAMES = { Space: "Espaço", PageUp: "Page Up", PageDown: "Page Down", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Minus: "-", Equal: "=", Home: "Home", End: "End", Insert: "Insert", Delete: "Delete", Backquote: "'", BracketLeft: "[", BracketRight: "]", Semicolon: "Ç", Quote: "~", Comma: ",", Period: ".", Slash: ";", Backslash: "\\", IntlBackslash: "\\", IntlRo: "/", NumpadAdd: "+ (num)", NumpadSubtract: "- (num)", NumpadMultiply: "* (num)", NumpadDivide: "/ (num)", NumpadDecimal: ", (num)" };
// Teclas do número do teclado numérico valem como as de cima (1 = 1); controladoras de pé que imitam teclado
// costumam mandar Page Up/Page Down, setas ou Espaço.
const normCode = (c) => (/^Numpad\d$/.test(c) ? "Digit" + c.slice(6) : c);
const keyName = (c) => (!c ? "" : /^Digit\d$/.test(c) ? c.slice(5) : /^Key[A-Z]$/.test(c) ? c.slice(3) : /^F\d{1,2}$/.test(c) ? c : KEY_NAMES[c] || c);
const keyOk = (c) => /^(Digit\d|Key[A-Z]|F([1-9]|1[0-2])|Numpad\d)$/.test(c) || c in KEY_NAMES;

function stageAll() {
  const all = store.get("stage", {});
  return all && typeof all === "object" && !Array.isArray(all) ? all : {};
}
// Limpa o que veio do armazenamento ou de arquivo: id só com letras/números (vai para atributos e seletores),
// sem ids repetidos, e "" em próxima/anterior quer dizer "sem tecla" (só ausente vira o padrão).
// Desde a 1.8 o Palco é um repertório: cada música tem as suas cenas, o andamento, o compasso e o tom.
function cleanScenes(list, model) {
  const seen = new Set();
  return list
    .filter((x) => x && typeof x.name === "string" && x.params && typeof x.params === "object")
    .slice(0, STAGE_MAX)
    .map((x, i) => {
      let id = String(x.id ?? "").replace(/[^a-z0-9]/gi, "").slice(0, 16) || `c${i}`;
      while (seen.has(id)) id += "x";
      seen.add(id);
      return { id, name: x.name.slice(0, 40), params: P.clampParamsFor(x.params, model), key: keyOk(x.key || "") ? normCode(x.key) : "", midi: sigOk(x.midi) ? x.midi : "", genre: typeof x.genre === "string" ? x.genre.slice(0, 30) : "" };
    });
}
const cleanStage = (s, model = state.model) => normalizeStage(s, (l) => cleanScenes(l, model), keyOk);
// st.scenes e st.song são a música atual (o mesmo objeto que está em st.songs)
function stageGet() {
  const st = cleanStage(stageAll()[state.model] || {});
  st.song = st.songs.find((x) => x.id === st.cur);
  st.scenes = st.song.scenes;
  return st;
}
function stageSet(st) {
  if (st.song) st.song.scenes = st.scenes;
  const all = stageAll();
  all[state.model] = { songs: st.songs, cur: st.cur, next: st.next, prev: st.prev, songNext: st.songNext, songPrev: st.songPrev };
  store.set("stage", all);
}
let stageActive = ""; // id da última cena enviada
let stageEditing = false;
let stageSel = ""; // chave escolhida no modo de edição

function freeKey(st) {
  const used = new Set([...st.scenes.map((x) => x.key), st.next, st.prev, st.songNext, st.songPrev]);
  return DEFAULT_KEYS.find((k) => !used.has(k)) || "";
}
function stageAddScenes(list) {
  const st = stageGet();
  const room = STAGE_MAX - st.scenes.length;
  if (room <= 0) { toast(`“${st.song.name}” já tem ${STAGE_MAX} cenas. Remova uma para pôr outra.`, true); return 0; }
  for (const x of list.slice(0, room)) {
    st.scenes.push({ id: Math.random().toString(36).slice(2), name: x.name, params: P.clampParams(x.params), key: freeKey(st), genre: x.genre || "" });
  }
  stageSet(st);
  renderStage();
  return Math.min(list.length, room);
}

const sceneMatches = (x) => sameParams(state.edit[state.slot], x.params);
function stageApply(id) {
  const st = stageGet(), x = st.scenes.find((s) => s.id === id);
  if (!x) return;
  const slot = state.slot, cur = state.edit[slot];
  const diff = P.PARAMS.filter((n) => cur[n] !== x.params[n]);
  stageActive = id;
  if (diff.length) {
    undoBreak(); // cada troca de cena é um passo do Ctrl+Z
    state.edit[slot] = { ...x.params };
    diff.forEach((n) => sendLive(slot, n, x.params[n]));
    persistEdit();
    renderUnit();
    delaySync(); // a cena traz o TIME gravado nela; o delay continua no andamento da música
  }
  renderStage();
  if (!state.client?.connected) toast(`“${x.name}” no Preset ${slot} do app. Conecte o pedal para tocar.`);
}
function stageStep(dir) {
  const st = stageGet();
  if (!st.scenes.length) return;
  const i = st.scenes.findIndex((s) => s.id === stageActive);
  const next = st.scenes[i < 0 ? (dir > 0 ? 0 : st.scenes.length - 1) : (i + dir + st.scenes.length) % st.scenes.length];
  stageApply(next.id);
}

// ---- repertório: trocar de música leva o CLICK ao andamento dela, o PAD ao tom dela e toca a cena 1
function songGo(id) {
  const st = stageGet(), x = st.songs.find((s) => s.id === id);
  if (!x) return;
  st.cur = id; st.song = x; st.scenes = x.scenes;
  stageSet(st);
  stageActive = ""; stageSel = "";
  if (x.meter && x.meter !== metro.meter) { metro.meter = x.meter; metro.beat = 0; metSave(); renderMetro(); loopTempoChanged(); }
  if (x.bpm) setBpm(x.bpm);
  if (x.key !== null && x.key !== pad.o.key) { if (pad.playing) padPlay(x.key); else { pad.o.key = x.key; padSave(); renderPad(); } }
  if (x.scenes.length && !stageEditing) stageApply(x.scenes[0].id); else renderStage();
}
function songStepGo(dir) {
  const st = stageGet(), n = songStep(st.songs, st.cur, dir);
  if (n && n.id !== st.cur) songGo(n.id);
}
async function songDialog(edit) {
  const st = stageGet(), x = edit ? st.song : null, i = x ? st.songs.indexOf(x) : -1;
  if (!x && st.songs.length >= SONG_MAX) return toast(`O repertório já tem ${SONG_MAX} músicas. Remova uma para pôr outra.`, true);
  const keyOpts = `<option value="">Não muda</option>` + PAD.KEY_NAMES.map((k, j) => `<option value="${j}" ${x?.key === j ? "selected" : ""}>${k} (${PAD.KEYS[j]})</option>`).join("");
  const meterOpts = `<option value="">Não muda</option>` + Object.keys(METERS).map((m) => `<option ${x?.meter === m ? "selected" : ""}>${m}</option>`).join("");
  const v = await ask(x ? "Editar música" : "Nova música", `
    <label>Nome<input type="text" id="sgName" maxlength="50" value="${esc(x?.name || "")}" placeholder="ex.: Oceans, Hino 15, Abertura"></label>
    <div class="row3">
      <label>Andamento<span class="suffix"><input type="number" id="sgBpm" min="30" max="250" value="${x?.bpm ?? ""}" placeholder="—"><span>BPM</span></span></label>
      <label>Compasso<select id="sgMeter">${meterOpts}</select></label>
      <label>Tom do pad<select id="sgKey">${keyOpts}</select></label>
    </div>
    ${x ? (st.songs.length > 1 ? `<label>Posição no repertório<select id="sgPos">${st.songs.map((_, j) => `<option value="${j}" ${j === i ? "selected" : ""}>${j + 1}ª</option>`).join("")}</select></label>` : "")
      : `<label class="chk"><input type="checkbox" id="sgCopy"> Começar com as cenas de “${esc(st.song.name)}”</label>`}
    <p class="hint">Ao entrar na música, o CLICK vai para o andamento e o compasso dela, o PAD para o tom dela e a cena 1 toca no pedal. Campo em branco não muda nada.</p>`,
  null, [{ value: "cancel", label: "Cancelar" }, ...(x && st.songs.length > 1 ? [{ value: "del", label: "Remover música" }] : []), { value: "ok", label: x ? "Salvar" : "Criar música", primary: true }]);
  if (v === "del") {
    const s2 = stageGet(), j = s2.songs.findIndex((s) => s.id === x.id), gone = s2.songs[j];
    s2.songs.splice(j, 1);
    s2.cur = s2.songs[Math.min(j, s2.songs.length - 1)].id; s2.song = null;
    stageSet(s2); stageActive = ""; renderStage();
    toast(`“${gone.name}” saiu do repertório.`, { action: { label: "Desfazer", run: () => { const s3 = stageGet(); s3.songs.splice(j, 0, gone); s3.cur = gone.id; s3.song = null; stageSet(s3); renderStage(); } } });
    return;
  }
  if (v !== "ok") return;
  const num = +$("#sgBpm").value;
  const data = {
    name: $("#sgName").value.trim() || x?.name || `Música ${st.songs.length + 1}`,
    bpm: $("#sgBpm").value && Number.isFinite(num) ? Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(num))) : null,
    meter: $("#sgMeter").value || null,
    key: $("#sgKey").value === "" ? null : +$("#sgKey").value,
  };
  const s2 = stageGet();
  if (x) {
    const j = s2.songs.findIndex((s) => s.id === x.id);
    Object.assign(s2.songs[j], data);
    const to = $("#sgPos") ? +$("#sgPos").value : j;
    if (to !== j) { const [m] = s2.songs.splice(j, 1); s2.songs.splice(to, 0, m); }
    stageSet(s2);
    songGo(x.id);
  } else {
    const id = "s" + Math.random().toString(36).slice(2, 10);
    const scenes = $("#sgCopy")?.checked ? s2.scenes.map((c) => ({ ...c, id: Math.random().toString(36).slice(2), params: { ...c.params } })) : [];
    s2.songs.splice(s2.songs.indexOf(s2.song) + 1, 0, { id, ...data, scenes });
    s2.song = null;
    stageSet(s2);
    songGo(id);
    toast(`“${data.name}” entrou no repertório${scenes.length ? ` com ${scenes.length} cena(s)` : ""}. ${scenes.length ? "" : "Adicione as cenas dela."}`, { kind: "ok" });
  }
}
function renderSongBar(st) {
  const sel = $("#songSel");
  sel.innerHTML = st.songs.map((x, i) => `<option value="${x.id}">${i + 1}. ${esc(x.name)}</option>`).join("");
  sel.value = st.cur;
  $("#songInfo").textContent = songInfo(st.song, PAD.KEY_NAMES) || "sem andamento nem tom";
  $("#songPrev").disabled = $("#songNext").disabled = st.songs.length < 2;
  $("#songPrev").title = `Música anterior${st.songPrev ? ` (${keyName(st.songPrev)})` : ""}`;
  $("#songNext").title = `Próxima música${st.songNext ? ` (${keyName(st.songNext)})` : ""}`;
  $("#stageSongPrevBtn").hidden = $("#stageSongNextBtn").hidden = !stageEditing;
  $("#stageSongPrevKey").textContent = keyName(st.songPrev) || "sem tecla";
  $("#stageSongNextKey").textContent = keyName(st.songNext) || "sem tecla";
}

function renderStage() {
  const box = $("#stage");
  if (!box) return;
  const st = stageGet(), M = P.MODELS[state.model];
  renderSongBar(st);
  $$("#stageSlot button").forEach((b) => { b.setAttribute("aria-checked", b.dataset.slot === state.slot); b.tabIndex = b.dataset.slot === state.slot ? 0 : -1; });
  $("#stageEdit").setAttribute("aria-pressed", stageEditing);
  $("#stageEdit").textContent = stageEditing ? "Pronto" : "Editar cenas";
  // as teclas de próxima/anterior já aparecem em cima das chaves: os botões para trocá-las só no modo de edição
  $("#stagePrevBtn").hidden = $("#stageNextBtn").hidden = !stageEditing;
  $("#stageNextKey").textContent = keyName(st.next) || "sem tecla";
  $("#stagePrevKey").textContent = keyName(st.prev) || "sem tecla";
  const active = st.scenes.find((s) => s.id === stageActive);
  const live = active && sceneMatches(active);
  const ai = active ? st.scenes.indexOf(active) : -1;
  const amp = (x) => M.amps[x.params.type]?.[0] ?? "";
  // visor: preset do pedal, número da cena, nome grande e o amp
  const si2 = st.songs.indexOf(st.song);
  $("#stageNow").innerHTML = `<span class="lcd-top"><span class="lcd-song">${st.songs.length > 1 ? `${si2 + 1}/${st.songs.length} · ` : ""}${esc(st.song.name)}</span><span>PRESET ${state.slot} · ${active ? `CENA ${ai + 1}/${st.scenes.length}` : st.scenes.length ? `${st.scenes.length} CENAS` : "SEM CENAS"}</span></span>
    <b class="lcd-name">${active ? esc(active.name) : st.scenes.length ? "Escolha uma cena" : "Monte o seu palco"}</b>
    <span class="lcd-sub">${active ? esc([amp(active), active.genre].filter(Boolean).join(" · ")) + (live ? "" : " · alterado depois de escolher") : stageEditing ? "editando: pise numa chave para escolher" : "&nbsp;"}</span>`;
  $("#stageDeck").classList.toggle("editing", stageEditing);
  if (!st.scenes.length) {
    $("#stageTools").hidden = true;
    box.innerHTML = `<div class="stage-empty">
      <p>Cada chave desta pedaleira é uma cena de “${esc(st.song.name)}”: um timbre guardado no app para trocar na hora, pela tela, pelo teclado ou pelo pé.</p>
      <div class="actions"><button class="btn primary" data-stage="fromBank">Usar A, B e C como cenas 1, 2 e 3</button><button class="btn" data-stage="add">Escolher da biblioteca…</button></div></div>`;
    return;
  }
  if (stageEditing && !st.scenes.some((s) => s.id === stageSel)) stageSel = (active || st.scenes[0]).id;
  const nav = (dir) => `<div class="fsw nav">
      <span class="fsw-key" aria-hidden="true">${esc(keyName(dir < 0 ? st.prev : st.next)) || "—"}</span>
      <button class="scene-hit" data-stage="${dir < 0 ? "prev" : "next"}" aria-label="${dir < 0 ? "Cena anterior" : "Próxima cena"}" ${stageEditing ? "disabled" : ""}><i class="metal" aria-hidden="true"></i></button>
      <span class="fsw-strip nav-strip" aria-hidden="true">${dir < 0 ? "◀ ANTERIOR" : "PRÓXIMA ▶"}</span>
    </div>`;
  box.innerHTML = nav(-1) + st.scenes.map((x, i) => {
    const on = x.id === stageActive && sceneMatches(x);
    const sel = stageEditing && x.id === stageSel;
    return `<div class="fsw scene${on ? " on" : ""}${sel ? " sel" : ""}" data-id="${x.id}" style="--i:${i}">
      <i class="fsw-led" aria-hidden="true"></i>
      <span class="fsw-key" aria-hidden="true">${x.key ? esc(keyName(x.key)) : "—"}</span>
      <button class="scene-hit" data-stage="play" aria-pressed="${stageEditing ? sel : on}" aria-label="${esc(x.name)}${x.key ? `, tecla ${esc(keyName(x.key))}` : ""}" ${x.key ? `aria-keyshortcuts="${esc(keyName(x.key))}"` : ""}><i class="metal" aria-hidden="true"></i></button>
      <span class="fsw-strip"><b>${esc(x.name)}</b><small>${esc(amp(x))}</small></span>
    </div>`;
  }).join("") + nav(1);
  // ferramentas da cena escolhida (só no modo de edição), abaixo da pedaleira
  const tools = $("#stageTools");
  const si = st.scenes.findIndex((s) => s.id === stageSel), sx = st.scenes[si];
  tools.hidden = !stageEditing || !sx;
  tools.innerHTML = sx ? `<span class="stage-tools-name">Chave ${si + 1}: <b>${esc(sx.name)}</b></span>
    <span class="actions" data-id="${sx.id}">
      <button class="btn small" data-stage="key" title="Definir a tecla desta cena">Tecla: ${sx.key ? esc(keyName(sx.key)) : "nenhuma"}</button>
      <button class="btn small" data-stage="midi" title="Definir a chave do pedal MIDI de pé que chama esta cena">Pedal MIDI: ${sx.midi ? esc(sigName(sx.midi)) : `Program ${si + 1}`}</button>
      <button class="btn small ghost" data-stage="rename">Renomear</button>
      <button class="btn small ghost" data-stage="grab" title="Troca os valores desta cena pelo som atual do Preset ${state.slot}">Usar som atual</button>
      <button class="btn small ghost" data-stage="up" ${si === 0 ? "disabled" : ""} aria-label="Mover para a esquerda">←</button>
      <button class="btn small ghost" data-stage="down" ${si === st.scenes.length - 1 ? "disabled" : ""} aria-label="Mover para a direita">→</button>
      <button class="btn small ghost danger" data-stage="del">Remover</button>
    </span>` : "";
}

// Espera uma tecla para virar atalho. Esc cancela; Backspace tira o atalho.
function captureKey(title, current) {
  return new Promise((resolve) => {
    const html = `<p>Aperte a tecla que vai chamar <b>${esc(title)}</b>.</p>
      <p class="keycap" id="keyCap" aria-live="polite">${current ? esc(keyName(current)) : "…"}</p>
      <p class="hint">Vale número, letra, F1 a F12, setas, Page Up/Down e Espaço (controladoras de pé USB que imitam teclado também servem). <kbd>Backspace</kbd> tira o atalho, <kbd>Esc</kbd> cancela.</p>`;
    let got = null;
    const onKey = (e) => {
      if (e.key === "Escape" || e.key === "Tab" || e.key === "Enter") return;
      e.preventDefault(); e.stopPropagation();
      if (e.ctrlKey || e.altKey || e.metaKey) { $("#keyCap").textContent = `Sem ${MOD}/Alt: escolha uma tecla sozinha`; return; }
      if (e.key === "Backspace") { got = ""; $("#keyCap").textContent = "sem tecla"; return; }
      if (!keyOk(e.code)) { $("#keyCap").textContent = "Essa tecla não pode ser usada"; return; }
      got = normCode(e.code);
      $("#keyCap").textContent = keyName(got);
    };
    ask("Tecla de atalho", html, "Usar esta tecla").then((d) => {
      document.removeEventListener("keydown", onKey, true);
      resolve(d && got !== null ? got : null);
    });
    document.addEventListener("keydown", onKey, true);
  });
}
// Uma tecla só chama uma coisa: se já era de outra cena (ou de próxima/anterior), passa para a nova.
function assignKey(st, code, setter) {
  let taken = "";
  if (code) {
    st.scenes.forEach((s) => { if (s.key === code) { s.key = ""; taken = `“${s.name}”`; } });
    if (st.next === code) { st.next = ""; taken = "Próxima cena"; }
    if (st.prev === code) { st.prev = ""; taken = "Cena anterior"; }
    if (st.songNext === code) { st.songNext = ""; taken = "Próxima música"; }
    if (st.songPrev === code) { st.songPrev = ""; taken = "Música anterior"; }
  }
  setter(code);
  stageSet(st);
  renderStage();
  if (taken) toast(`A tecla ${keyName(code)} era de ${taken} e passou para cá.`);
}

async function stageAddDialog() {
  const M = P.MODELS[state.model];
  const lib = [...userLib().map((x) => ({ ...x, genre: "Meus timbres" })), ...STARTER].filter((x) => x.model === state.model);
  const groups = {};
  lib.forEach((x, i) => (groups[x.genre || "Outros"] ??= []).push([i, x]));
  const opts = Object.entries(groups).map(([g, l]) => `<optgroup label="${esc(g)}">${l.map(([i, x]) => `<option value="${i}">${[x.name, M.amps[x.params.type]?.[0]].filter(Boolean).map(esc).join(" · ")}</option>`).join("")}</optgroup>`).join("");
  const d = await ask("Adicionar cena", `<fieldset class="radios"><legend class="sr-only">De onde vem a cena</legend>
      <label><input type="radio" name="scSrc" value="cur" checked> O som atual do Preset ${state.slot}</label>
      <label><input type="radio" name="scSrc" value="lib"> Um timbre da biblioteca</label></fieldset>
    <label>Timbre da biblioteca<select id="scLib">${opts}</select></label>
    <label>Nome da cena<input type="text" id="scName" maxlength="40" placeholder="ex.: Intro limpo, Solo, Refrão"></label>`, "Adicionar");
  if (!d) return;
  const src = $("input[name=scSrc]:checked", d).value;
  const item = src === "lib" ? lib[+$("#scLib", d).value] : { name: `Preset ${state.slot}`, params: { ...state.edit[state.slot] } };
  if (!item) return;
  const name = $("#scName", d).value.trim() || item.name;
  if (stageAddScenes([{ name, params: item.params, genre: src === "lib" && item.genre !== "Meus timbres" ? item.genre : "" }])) toast(`Cena “${name}” adicionada.`, { kind: "ok" });
}

async function onStageClick(e) {
  const b = e.target.closest("[data-stage]");
  if (!b) return;
  const act = b.dataset.stage, id = b.closest("[data-id]")?.dataset.id;
  if (act === "prev" || act === "next") { if (!stageEditing) { stageStep(act === "next" ? 1 : -1); pressFx(stageActive); } return; }
  const st = stageGet(), i = st.scenes.findIndex((s) => s.id === id), x = st.scenes[i];
  if (act === "fromBank") {
    const src = state.bank || state.edit;
    stageAddScenes(P.SLOTS.map((s) => ({ name: `Preset ${s}${state.bank ? "" : " (do app)"}`, params: src[s] })));
    toast(state.bank ? "Cenas 1, 2 e 3 = os presets A, B e C lidos do pedal." : "Cenas 1, 2 e 3 = os presets A, B e C do app (o pedal ainda não foi lido).", { kind: "ok" });
    return;
  }
  if (act === "add") return stageAddDialog();
  if (!x) return;
  if (act === "play") {
    if (stageEditing) { stageSel = id; renderStage(); $(`.scene[data-id="${id}"] .scene-hit`)?.focus(); }
    else { stageApply(id); pressFx(id); }
    return;
  }
  if (act === "key") { const code = await captureKey(x.name, x.key); if (code !== null) assignKey(st, code, (c) => (st.scenes[i].key = c)); return; }
  if (act === "midi") {
    if (!foot.name) { toast("Escolha primeiro a pedaleira em “Pedal MIDI”."); return footDialog(); }
    const sig = await captureFoot(x.name, x.midi);
    if (sig !== null) { const s2 = stageGet(); footAssign(sig, { scene: id }, s2); }
    return;
  }
  if (act === "rename") {
    const d = await ask("Renomear cena", `<label>Nome<input type="text" id="scRename" maxlength="40" value="${esc(x.name)}"></label>`, "Renomear");
    const name = d && $("#scRename", d).value.trim();
    if (name) { x.name = name; stageSet(st); renderStage(); }
    return;
  }
  if (act === "grab") {
    const before = { ...x.params };
    x.params = { ...state.edit[state.slot] };
    stageSet(st); renderStage();
    toast(`“${x.name}” agora tem o som atual do Preset ${state.slot}.`, { kind: "ok", action: { label: "Desfazer", run: () => { const s2 = stageGet(), y = s2.scenes.find((s) => s.id === id); if (y) { y.params = before; stageSet(s2); renderStage(); } } } });
    return;
  }
  if (act === "up" || act === "down") {
    const j = i + (act === "up" ? -1 : 1);
    if (j < 0 || j >= st.scenes.length) return;
    [st.scenes[i], st.scenes[j]] = [st.scenes[j], st.scenes[i]];
    stageSet(st); renderStage();
    $(`#stageTools [data-stage="${act}"]`)?.focus();
    return;
  }
  if (act === "del") {
    st.scenes.splice(i, 1);
    stageSet(st); renderStage();
    const songId = st.cur; // a música pode ter mudado (pedal de pé) antes do Desfazer
    toast(`Cena “${x.name}” removida.`, { action: { label: "Desfazer", run: () => { const s2 = stageGet(), song = s2.songs.find((s) => s.id === songId); if (!song) return; song.scenes.splice(i, 0, x); stageSet(s2); renderStage(); } } });
  }
}
// ---- pedal MIDI de pé: outra pedaleira (USB ou Bluetooth) que manda Program Change, CC ou nota ----
// Vale em qualquer aba e com a janela em segundo plano, ao contrário das teclas.
const footCfg = () => {
  const f = store.get("foot", {}), map = {};
  FOOT_ACTIONS.forEach((a) => { if (sigOk(f?.map?.[a])) map[a] = f.map[a]; });
  return { port: typeof f?.port === "string" ? f.port.slice(0, 120) : "", map };
};
let footLearn = null; // enquanto um diálogo espera uma pisada, ela vai para cá
const foot = new FootCtl((m) => {
  if (!m.press) return;
  if (footLearn) return footLearn(m.sig);
  if ($("#dlg").open || pedalBusy() || stageEditing) return;
  const r = resolveAction(m.sig, footCfg().map, stageGet().scenes);
  if (!r) return;
  if (r.act === "scene") { stageApply(r.id); pressFx(r.id); }
  else if (r.act === "next" || r.act === "prev") { stageStep(r.act === "next" ? 1 : -1); pressFx(stageActive); }
  else if (r.act === "songNext" || r.act === "songPrev") { songStepGo(r.act === "songNext" ? 1 : -1); pressFx(stageActive); }
  else if (r.act === "click") metroToggle();
  else if (r.act === "pad") padToggle();
  else if (r.act === "loop") loopPress();
});
function renderFoot() {
  const cfg = footCfg(), live = !!cfg.port && foot.live;
  $("#stageFoot").classList.toggle("live", live);
  $("#stageFootTxt").textContent = cfg.port ? `Pedal MIDI: ${cfg.port}${live ? "" : " (desligado)"}` : "Pedal MIDI";
}
async function footUse(name) {
  const cfg = footCfg();
  cfg.port = name;
  store.set("foot", cfg);
  try { await foot.init(); await foot.use(name); } catch (e) { if (name) toast(`Sem acesso ao MIDI: ${e.message}.`, true); }
  renderFoot();
}
foot.onPorts = () => { const cfg = footCfg(); if (cfg.port && !foot.live) foot.use(cfg.port).then(renderFoot, renderFoot); else renderFoot(); $("#footPort") && fillFootPorts(); };
// Um sinal só chama uma coisa: tira de onde estava e põe no destino ({ scene: id } ou { act }).
function footAssign(sig, dest, st = stageGet()) {
  const cfg = footCfg();
  if (sig) { FOOT_ACTIONS.forEach((a) => { if (cfg.map[a] === sig) delete cfg.map[a]; }); st.scenes.forEach((s) => { if (s.midi === sig) s.midi = ""; }); }
  if (dest.act) { if (sig) cfg.map[dest.act] = sig; else delete cfg.map[dest.act]; }
  if (dest.scene) { const s = st.scenes.find((y) => y.id === dest.scene); if (s) s.midi = sig; }
  store.set("foot", cfg);
  stageSet(st);
  renderStage();
}
function fillFootPorts() {
  const sel = $("#footPort"), cfg = footCfg(), list = foot.inputs();
  const names = [...new Set([...list.map((p) => p.name), ...(cfg.port ? [cfg.port] : [])])];
  sel.innerHTML = `<option value="">Nenhuma</option>` + names.map((n) => `<option value="${esc(n)}">${esc(n)}${list.some((p) => p.name === n && p.on) ? "" : " (desligada)"}</option>`).join("");
  sel.value = cfg.port;
}
const FOOT_LABELS = { next: "Próxima cena", prev: "Cena anterior", songNext: "Próxima música", songPrev: "Música anterior", click: "CLICK (metrônomo)", pad: "PAD", loop: "LOOP (gravar/tocar)" };
async function footDialog() {
  try { await foot.init(); } catch (e) { return toast(`Sem acesso ao MIDI: ${e.message}.`, true); }
  const rows = () => FOOT_ACTIONS.map((a) => { const s = footCfg().map[a]; return `<span>${FOOT_LABELS[a]}</span><span class="sig${s ? " set" : ""}" data-sig="${a}">${s ? esc(sigName(s)) : "sem chave"}</span><span><button type="button" class="btn small" data-foot-learn="${a}">Aprender</button>${s ? ` <button type="button" class="btn small ghost" data-foot-clear="${a}" aria-label="Tirar a chave de ${FOOT_LABELS[a]}">Tirar</button>` : ""}</span>`; }).join("");
  const p = ask("Pedal MIDI de pé", `<p>Uma pedaleira MIDI ligada ao computador (USB ou Bluetooth) troca as cenas do Palco sem tirar a mão da guitarra. Vale em qualquer aba.</p>
    <label>Pedaleira<select id="footPort"></select></label>
    <p class="foot-last" id="footLast" aria-live="polite">Pise numa chave para testar.</p>
    <div class="foot-rows" id="footRows">${rows()}</div>
    <p class="hint">Sem nada aprendido, <b>Program 1, 2, 3…</b> chamam as cenas 1, 2, 3. Para dar outra chave a uma cena: Editar cenas → Pedal MIDI.</p>`, null, [{ value: "ok", label: "Pronto", primary: true }]);
  fillFootPorts();
  if (!foot.inputs().length) $("#footLast").textContent = "Nenhuma pedaleira MIDI encontrada. Ligue a sua e ela aparece na lista.";
  let learning = "";
  footLearn = (sig) => {
    if (!$("#footRows")) return;
    if (learning) { footAssign(sig, { act: learning }); $("#footLast").textContent = `${FOOT_LABELS[learning]} = ${sigName(sig)}`; learning = ""; $("#footRows").innerHTML = rows(); }
    else { const r = resolveAction(sig, footCfg().map, stageGet().scenes), sc = r?.act === "scene" && stageGet().scenes.find((s) => s.id === r.id); $("#footLast").textContent = `Recebido: ${sigName(sig)}${r ? ` → ${sc ? `cena “${sc.name}”` : FOOT_LABELS[r.act]}` : " (sem função)"}`; }
  };
  $("#footPort").addEventListener("change", (e) => footUse(e.target.value));
  $("#footRows").addEventListener("click", (e) => {
    const l = e.target.closest("[data-foot-learn]"), c = e.target.closest("[data-foot-clear]");
    if (c) { footAssign("", { act: c.dataset.footClear }); learning = ""; $("#footRows").innerHTML = rows(); $(`[data-foot-learn="${c.dataset.footClear}"]`)?.focus(); }
    if (l) {
      if (!foot.name) { $("#footLast").textContent = "Escolha a pedaleira na lista acima primeiro."; return; }
      learning = l.dataset.footLearn; $("#footLast").textContent = `Pise na chave que vai chamar “${FOOT_LABELS[learning]}”…`;
    }
  });
  await p;
  footLearn = null;
  renderFoot();
}
// Espera uma pisada para virar a chave de uma cena. Devolve o sinal, "" (tirar) ou null (cancelou).
function captureFoot(title, current) {
  return new Promise((resolve) => {
    let got = null;
    footLearn = (sig) => { got = sig; if ($("#footCap")) $("#footCap").textContent = sigName(sig); };
    ask("Chave do pedal MIDI", `<p>Pise na chave que vai chamar <b>${esc(title)}</b>.</p>
      <p class="keycap" id="footCap" aria-live="polite">${current ? esc(sigName(current)) : "…"}</p>
      <p class="hint">Serve Program Change, Control Change (CC) ou nota.</p>`, null,
      [{ value: "cancel", label: "Cancelar" }, ...(current ? [{ value: "clear", label: "Tirar a chave" }] : []), { value: "ok", label: "Usar esta chave", primary: true }]).then((v) => {
      footLearn = null;
      resolve(v === "clear" ? "" : v === "ok" && got !== null ? got : null);
    });
  });
}
$("#stageFoot").addEventListener("click", footDialog);
// Conexão automática: ao abrir o app e quando o cabo do pedal é ligado (Desconectar desliga até o próximo Conectar).
const PEDAL_PORT_NAME = /cube|usb.?midi|sinco|m-?vave|cuvave/i;
const autoConn = { access: null, off: false, last: 0 };
async function autoConnect() {
  if (!navigator.requestMIDIAccess || autoConn.off || state.client?.connected || connecting) return;
  const wait = 3000 - (Date.now() - autoConn.last);
  if (wait > 0) { clearTimeout(autoConn.retry); autoConn.retry = setTimeout(autoConnect, wait + 50); return; }
  try {
    if (!autoConn.access) {
      const perm = await navigator.permissions?.query({ name: "midi", sysex: true }).catch(() => null);
      if (perm?.state === "denied") return;
      if (perm?.state !== "granted" && !store.get("connectedOnce", false)) return; // 1ª vez: espera o clique em Conectar
      autoConn.access = await navigator.requestMIDIAccess({ sysex: true });
      autoConn.access.addEventListener("statechange", (e) => {
        if (e.port.state === "connected" && PEDAL_PORT_NAME.test(e.port.name || "")) setTimeout(autoConnect, 700);
      });
    }
    // a pedaleira MIDI de pé (aba Palco) nunca é tomada pelo pedal
    const has = (m) => [...m.values()].some((p) => PEDAL_PORT_NAME.test(p.name || "") && p.state !== "disconnected" && p.name !== foot.name);
    if (!has(autoConn.access.inputs) || !has(autoConn.access.outputs)) return;
    if (autoConn.off || state.client?.connected || connecting) return; // mudou durante a espera
    autoConn.last = Date.now();
    await connect(false, true);
  } catch { /* sem permissão ou sem pedal: fica o botão Conectar */ }
}
autoConnect();

if (footCfg().port) foot.init().then(() => foot.use(footCfg().port)).then(renderFoot, renderFoot);
$("#stage").addEventListener("click", onStageClick);
$("#stageTools").addEventListener("click", onStageClick);
// pisar: a chave afunda e o LED pisca (também pelo teclado)
function pressFx(id) {
  const el = id && $(`.scene[data-id="${id}"]`);
  if (!el) return;
  el.classList.remove("pressed"); void el.offsetWidth; el.classList.add("pressed");
}
$("#stageAdd").addEventListener("click", stageAddDialog);
$("#stageEdit").addEventListener("click", () => { stageEditing = !stageEditing; renderStage(); });
$("#stageSlot").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-slot]");
  if (!b) return;
  state.slot = b.dataset.slot;
  stageActive = "";
  renderUnit();
  renderStage();
});
radioKeys($("#stageSlot"));
$("#stageNextBtn").addEventListener("click", async () => { const st = stageGet(); const c = await captureKey("Próxima cena", st.next); if (c !== null) assignKey(st, c, (k) => (st.next = k)); });
$("#stagePrevBtn").addEventListener("click", async () => { const st = stageGet(); const c = await captureKey("Cena anterior", st.prev); if (c !== null) assignKey(st, c, (k) => (st.prev = k)); });
$("#stageSongNextBtn").addEventListener("click", async () => { const st = stageGet(); const c = await captureKey("Próxima música", st.songNext); if (c !== null) assignKey(st, c, (k) => (st.songNext = k)); });
$("#stageSongPrevBtn").addEventListener("click", async () => { const st = stageGet(); const c = await captureKey("Música anterior", st.songPrev); if (c !== null) assignKey(st, c, (k) => (st.songPrev = k)); });
$("#songSel").addEventListener("change", (e) => { songGo(e.target.value); e.target.blur(); }); // com foco, PageDown e "2" trocariam de música em vez de cena
$("#songPrev").addEventListener("click", () => songStepGo(-1));
$("#songNext").addEventListener("click", () => songStepGo(1));
$("#songEdit").addEventListener("click", () => songDialog(true));
$("#songNew").addEventListener("click", () => songDialog(false));

// Atalhos do palco: valem com a aba Palco aberta (nas outras abas 1, 2 e 3 continuam escolhendo o preset).
document.addEventListener("keydown", (e) => {
  if ($("#tab-stage").hidden || stageEditing || e.repeat) return;
  if (e.ctrlKey || e.metaKey || e.altKey || $("#dlg").open || pedalBusy()) return;
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
  const code = normCode(e.code), st = stageGet();
  if (!code) return;
  if (/^(Space|Arrow\w+|Home|End)$/.test(code) && document.activeElement?.closest?.("button, a, label, [role=tab], [role=radio], [role=menuitem]")) return;
  if (code && (code === st.next || code === st.prev)) { e.preventDefault(); e.stopImmediatePropagation(); stageStep(code === st.next ? 1 : -1); pressFx(stageActive); return; }
  if (code && (code === st.songNext || code === st.songPrev)) { e.preventDefault(); e.stopImmediatePropagation(); songStepGo(code === st.songNext ? 1 : -1); pressFx(stageActive); return; }
  const x = st.scenes.find((s) => s.key === code);
  if (x) {
    e.preventDefault(); e.stopImmediatePropagation();
    stageApply(x.id);
    pressFx(x.id);
  }
}, true);

// ------------------------------------------------------------------ atalhos no Mac
if (IS_MAC) {
  $("#btnUndo").title = "Desfazer (⌘Z)"; $("#btnUndo").setAttribute("aria-keyshortcuts", "Meta+Z");
  $("#btnRedo").title = "Refazer (⌘⇧Z)"; $("#btnRedo").setAttribute("aria-keyshortcuts", "Meta+Shift+Z");
  $("#knobResetHint").innerHTML = "<kbd>⌥</kbd>+clique ou <kbd>⌫</kbd> volta o knob ao padrão.";
}

// ------------------------------------------------------------------ idioma
$("#lang").value = lang;
for (const o of $("#lang").options) o.title = LANGS[o.value];
$("#lang").addEventListener("change", async (e) => {
  if (isDirty() && (await ask("Trocar o idioma?", "<p>O app recarrega a tela. As alterações que ainda não foram salvas no pedal continuam guardadas no app.</p>", "Trocar")) === null) { e.target.value = lang; return; }
  setLang(e.target.value);
});

// ------------------------------------------------------------------ janela do app (Windows)
// O AuroraRIG.exe abre a interface numa janela própria sem barra de título e expõe estas duas funções.
if (typeof window.janelaMinimizar === "function") {
  $("#winctl").hidden = false;
  $("#winMin").addEventListener("click", () => window.janelaMinimizar());
  $("#winClose").addEventListener("click", async () => {
    if (isDirty() && (await ask("Fechar o Aurora RIG?", "<p>Há alterações que ainda não foram salvas no pedal. Elas continuam guardadas no app.</p>", "Fechar")) === null) return;
    window.janelaFechar();
  });
}

// ------------------------------------------------------------------ legendas (ajuda "?")
// Textos curtos onde costuma surgir dúvida antes de mexer no pedal.
const HELP = {
  model: ["Qual versão escolher?", "<p>Escolha a versão do <b>seu</b> pedal: Guitarra, Baixo ou Violão (AC). Cada uma tem outros knobs na mesma memória.</p><p>Com a versão errada, os valores aparecem trocados e salvar grava números sem sentido para o seu pedal. Ao conectar, o app avisa se o pedal se identificar como outra versão.</p>"],
  save: ["Ler, descartar e salvar", `<p><b>Mexer num knob</b> já toca no pedal, mas só fica até ele ser desligado.</p><p><b>Salvar no pedal</b> grava A, B e C na memória (antes guarda um backup). <b>Ler do pedal</b> traz o que está gravado. <b>Descartar</b> volta ao último que foi lido, sem mexer no pedal.</p><p>Errou? <kbd>${MOD}</kbd>+<kbd>Z</kbd> desfaz.</p>`],
  cabs: ["Gabinetes com segurança", "<p>1. <b>Ler os 8 do pedal</b>: guarda as IRs originais no app (não grava nada).</p><p>2. <b>Backup completo</b> (aba Backup): um arquivo seu com presets e gabinetes.</p><p>3. Ao trocar, use <b>Ouvir</b> antes de <b>Gravar</b>: ouvir não grava. Cada gravação é conferida byte a byte e o original sempre pode voltar.</p><p>4. <b>Usar captura NAM</b> (em teste): abra um arquivo .nam e o timbre dele vira um gabinete. A distorção continua sendo a da CUBE.</p>"],
  order: ["A ordem dos pedais", "<p>Uma regra resolve quase tudo: <b>1. prepara o sinal</b> (afinador, wah, compressor), <b>2. cria o som</b> (drive, fuzz, distorção) e <b>3. coloca espaço</b> (modulação, delay e reverb). Um delay antes do drive é distorcido junto e as repetições embolam.</p><p>Na CUBE Baby a ordem dos efeitos é fixa: na tábua você escolhe o som de cada etapa, e ela já mostra cada pedal no lugar certo.</p><p><b>Amp com loop de efeitos:</b> o afinador, o wah e o ganho ficam na frente do amp; equalizador, modulação, delay e reverb vão no loop (send/return), depois do pré, e soam limpos.</p><p><b>Exceções que funcionam:</b> fuzz vintage antes do wah, porque reage melhor direto da guitarra. Boost antes do drive dá mais ganho; depois dele, só sobe o volume do solo. Pedal de volume antes do drive age como o volume da guitarra; depois, baixa o volume sem mudar o timbre.</p>"],
  stage: ["Palco: trocar de som sem pisar no pedal", "<p>O pedal não deixa o computador trocar de preset (A, B, C). Então o app manda o <b>timbre inteiro</b> da cena para o preset em que o pedal está: diga qual é ali ao lado.</p><p>Cada cena tem uma tecla (1, 2, 3…) que você escolhe em <b>Editar cenas → Tecla</b>. Page Up/Page Down passam de cena, e controladoras de pé USB que imitam teclado também funcionam.</p><p><b>Pedal MIDI</b>: uma pedaleira MIDI de pé ligada ao computador chama as cenas por Program Change, CC ou nota, em qualquer aba.</p><p>Nada é gravado. Ao desligar o pedal ou trocar de preset no pé, volta o que está salvo. As teclas só valem com esta aba aberta e a janela do app em primeiro plano.</p>"],
  backup: ["Que backup usar?", "<p><b>Histórico</b>: só presets, automático. “Abrir no editor” mostra o que muda e não grava.</p><p><b>Backup completo</b>: presets + 8 gabinetes, direto do pedal.</p><p><b>Dados do app</b>: biblioteca, pedaleiras, cenas do Palco e originais, para outro computador. Importar junta sem apagar nada.</p>"],
};
let helpFor = null;
$$(".help").forEach((b) => { b.setAttribute("aria-expanded", "false"); b.setAttribute("aria-controls", "helpPop"); b.setAttribute("aria-haspopup", "dialog"); });
$("#helpPop").tabIndex = -1;
function closeHelp() { if (!helpFor) return; $("#helpPop").hidden = true; helpFor.setAttribute("aria-expanded", "false"); helpFor = null; }
document.addEventListener("click", (e) => {
  const b = e.target.closest(".help");
  if (!b) { if (helpFor && !e.target.closest("#helpPop")) closeHelp(); return; }
  e.preventDefault();
  if (helpFor === b) return closeHelp();
  closeHelp();
  const [t, html] = HELP[b.dataset.help] || ["Ajuda", ""];
  $("#helpTitle").textContent = t;
  $("#helpBody").innerHTML = html;
  const pop = $("#helpPop");
  pop.hidden = false;
  const r = b.getBoundingClientRect(), w = pop.offsetWidth, hh = pop.offsetHeight;
  const left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2));
  const top = r.bottom + 8 + hh > innerHeight ? Math.max(12, r.top - hh - 8) : r.bottom + 8;
  pop.style.left = `${left}px`; pop.style.top = `${top}px`;
  b.setAttribute("aria-expanded", "true");
  helpFor = b;
  if (e.detail === 0) pop.focus(); // aberto pelo teclado: o leitor de tela lê o texto
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && helpFor) { const b = helpFor; closeHelp(); b.focus(); } });
addEventListener("resize", closeHelp);
addEventListener("scroll", closeHelp, true);

// ------------------------------------------------------------------ menus suspensos
// Padrão ARIA de menu: abre com clique, Enter ou seta para baixo; setas navegam; Esc fecha e devolve o foco.
function setupMenu(btnSel) {
  const btn = $(btnSel), menu = $("#" + btn.getAttribute("aria-controls"));
  const items = () => $$("[role=menuitem]", menu);
  const open = (focusFirst) => {
    closeMenus(menu);
    menu.hidden = false; btn.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => menu.classList.add("open"));
    if (focusFirst) items()[0]?.focus();
  };
  const close = (refocus) => { if (menu.hidden) return; menu.classList.remove("open"); menu.hidden = true; btn.setAttribute("aria-expanded", "false"); if (refocus) btn.focus(); };
  menu._close = close;
  btn.addEventListener("click", (e) => (menu.hidden ? open(e.detail === 0) : close(false))); // detail 0 = Enter/Espaço
  btn.addEventListener("keydown", (e) => { if (e.key === "ArrowDown") { e.preventDefault(); open(true); } else if (e.key === "Tab") close(false); });
  items().forEach((x) => (x.tabIndex = -1)); // dentro do menu, setas; fora dele, uma parada de Tab só
  menu.addEventListener("keydown", (e) => {
    const list = items(), i = list.indexOf(document.activeElement);
    const k = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (k) { e.preventDefault(); list[(i + k + list.length) % list.length]?.focus(); }
    else if (e.key === "Home" || e.key === "End") { e.preventDefault(); list[e.key === "Home" ? 0 : list.length - 1]?.focus(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === "Tab") close(false);
    else if ((e.key === "Enter" || e.key === " ") && document.activeElement?.tagName === "LABEL") { e.preventDefault(); document.activeElement.click(); }
  });
  menu.addEventListener("click", (e) => { if (e.target.closest("[role=menuitem]")) setTimeout(() => close(false), 0); });
}
// Arquivo solto fora da pedaleira: o navegador abriria o arquivo no lugar do app.
addEventListener("dragover", (e) => { if (!e.defaultPrevented) { e.preventDefault(); e.dataTransfer.dropEffect = "none"; } });
addEventListener("drop", (e) => {
  if (e.defaultPrevented) return;
  e.preventDefault();
  if (e.dataTransfer?.files?.length) toast("Para usar um arquivo, clique em “Trocar…” no gabinete ou em Importar. Soltar na janela não abre nada.");
});
function closeMenus(except) { $$(".menu").forEach((m) => { if (m !== except) m._close?.(false); }); }
document.addEventListener("pointerdown", (e) => { if (!e.target.closest(".menu-wrap")) closeMenus(); });
setupMenu("#btnMore");
setupMenu("#irMore");

// ------------------------------------------------------------------ início
fillTunings();
undoReset();
$$(".tabs button").forEach((x) => (x.tabIndex = x.getAttribute("aria-selected") === "true" ? 0 : -1));
renderAll();
renderBackups();
setConn("");
moveTabInk();
requestAnimationFrame(() => $(".tabs").classList.add("ink-ready"));
// Com o lançador Go: avisa que a janela segue aberta (ele encerra quando ela fecha).
if (location.hostname === "127.0.0.1") setInterval(() => fetch("/ping").catch(() => {}), 4000);
// Versão publicada (GitHub Pages, Android): instalável e abre sem internet. O app instalado no computador não usa.
if (location.protocol === "https:" && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
// Aviso de versão nova: uma consulta por dia ao GitHub, só no app instalado (a página publicada já é a nova).
// "Agora não" cala o aviso daquela versão; a próxima avisa de novo.
const openPage = (url) => (window.abrirPagina ? window.abrirPagina(url) : window.open(url, "_blank", "noopener"));
function showUpdate(r) {
  toast(`Saiu a versão ${r.version} do Aurora RIG (a sua é a ${VERSION}).`, { kind: "ok", action: { label: "Ver e baixar", run: () => openPage(r.url) } });
  const u = store.get("update", {});
  store.set("update", { ...u, shown: r.version });
}
async function updateCheck(force = false) {
  const u = store.get("update", {}) || {};
  if (!force && Date.now() - (u.at || 0) < CHECK_EVERY) {
    if (u.found && newer(u.found.version, VERSION) && u.shown !== u.found.version) showUpdate(u.found);
    return;
  }
  const r = await checkLatest(VERSION);
  if (!r) { if (force) toast("O GitHub não respondeu. Confira a internet e tente de novo.", true); return; }
  const found = r.version ? r : null;
  store.set("update", { ...u, at: Date.now(), found });
  if (found && (force || u.shown !== found.version)) showUpdate(found);
  else if (force && !found) toast(`Você já está na versão mais nova (${VERSION}).`, { kind: "ok" });
}
$("#logUpdate").addEventListener("click", (e) => busy(e.currentTarget, () => updateCheck(true)));
if (location.protocol !== "https:" && navigator.onLine !== false) setTimeout(() => updateCheck(false), 4000);
// Tela de abertura: fica pelo menos ~0,9 s (dá para ler o nome) e sai com fade.
{
  const sp = $("#splash");
  if (sp) {
    const fast = matchMedia("(prefers-reduced-motion: reduce)").matches;
    $("#splashStep").textContent = "pronto";
    setTimeout(() => { sp.classList.add("out"); setTimeout(() => sp.remove(), 400); }, Math.max(0, (fast ? 200 : 900) - performance.now()));
  }
}

// no celular o app abre na Pedaleira (só aqui no fim: a troca de aba usa quase tudo que vem acima)
if (homeTab().id !== "tb-editor") homeTab().click();
