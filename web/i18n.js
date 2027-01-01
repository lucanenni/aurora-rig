// Idioma da interface: português (o texto do código), inglês, espanhol ou italiano.
// O app é escrito em português; aqui cada texto que aparece na tela é trocado pela tradução
// (web/i18n/en.js, es.js e it.js, gerados por tools/i18n-juntar.mjs). Textos montados com valores
// (`Preset ${x} salvo`) viram padrões "Preset {0} salvo" e são reconhecidos pelo formato.
export const LANGS = { pt: "Português", en: "English", es: "Español", it: "Italiano" };
const KEY = "cc.lang";

/** Idioma escolhido; na primeira vez, o do sistema (português, espanhol, italiano ou, para o resto, inglês). */
export function pickLang(saved = safeGet(), nav = globalThis.navigator?.languages || []) {
  if (LANGS[saved]) return saved;
  for (const l of nav) { const b = String(l).slice(0, 2).toLowerCase(); if (LANGS[b]) return b; }
  return nav.length ? "en" : "pt";
}
function safeGet() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }
export function setLang(l) { localStorage.setItem(KEY, JSON.stringify(l)); location.reload(); }

/** Tradutor a partir de um dicionário { "texto em português": "tradução" }. */
export function makeTranslator(dict) {
  const exact = new Map(), buckets = new Map(), loose = [];
  for (let [src, dst] of Object.entries(dict)) {
    src = src.replace(/\s+/g, " ").trim(); dst = dst?.trim(); // o DOM é comparado já sem os espaços das pontas
    if (!dst || dst === src) continue;
    if (!/\{\d+\}/.test(src)) { exact.set(src, dst); continue; }
    const parts = src.split(/\{(\d+)\}/); // texto, nº, texto, nº, …
    let re = "^", order = [];
    parts.forEach((p, i) => { if (i % 2) { re += "(.+?)"; order.push(+p); } else re += p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); });
    const pat = { re: new RegExp(re + "$", "s"), order, dst, len: src.replace(/\{\d+\}/g, "").length }; // mais texto fixo = mais específico
    const head = parts[0];
    if (head.length >= 3) { const k = head.slice(0, 3); (buckets.get(k) || buckets.set(k, []).get(k)).push(pat); } else loose.push(pat);
  }
  for (const list of [...buckets.values(), loose]) list.sort((a, b) => b.len - a.len); // o padrão mais específico primeiro
  function tr(s, depth = 0, withLoose = true) {
    if (!s || !/[A-Za-zÀ-ú]/.test(s)) return null;
    const hit = exact.get(s);
    if (hit !== undefined) return hit;
    for (const list of [buckets.get(s.slice(0, 3)), withLoose && loose]) {
      if (!list) continue;
      for (const p of list) {
        const m = p.re.exec(s);
        if (!m) continue;
        const vals = []; p.order.forEach((n, i) => { vals[n] = m[i + 1]; });
        return p.dst.replace(/\{(\d+)\}/g, (_, n) => { const v = vals[n] ?? ""; return exact.get(v) ?? (depth < 2 ? tr(v, depth + 1) : null) ?? v; });
      }
    }
    return null;
  }
  // Texto juntado de vários pedaços ("Nome, descrição", "Ainda não lido · 1x12", "Marcar como favorito: Rock"):
  // traduz pedaço por pedaço entre os separadores.
  const SEP = /(\s*(?:[.:,;·→—]|\s\()\s+|\s\(|\)\s*)/;
  // Junta pedaços vizinhos enquanto houver tradução para o trecho maior ("Boost limpo, sem mudar o timbre." inteiro
  // em vez de "Boost limpo" + "sem mudar o timbre.").
  function bySegments(s) {
    const parts = s.split(SEP); // texto, separador, texto, …
    if (parts.length < 3) return null;
    const words = parts.filter((_, i) => i % 2 === 0), seps = parts.filter((_, i) => i % 2);
    let out = "", hit = false, miss = false;
    for (let i = 0; i < words.length;) {
      let found = null, j = words.length - 1;
      for (; j >= i; j--) {
        let chunk = words[i]; for (let k = i; k < j; k++) chunk += seps[k] + words[k + 1];
        if (j > i || words[i]) { const v = j === words.length - 1 && i === 0 ? null : j > i ? (exact.get(chunk.trim()) ?? null) : tr(chunk.trim()); if (v !== null) { found = v; break; } } // vários pedaços juntos: só tradução exata
      }
      if (found !== null) { out += found; hit = true; } else { out += words[i]; j = i; if (/\p{L}/u.test(words[i])) miss = true; }
      if (j < seps.length) out += seps[j];
      i = j + 1;
    }
    return hit ? { out, miss } : null;
  }
  /** Traduz mantendo os espaços das pontas (no DOM, " de " e "de" são o mesmo texto). */
  return function t(s) {
    if (typeof s !== "string") return s;
    const core = s.replace(/\s+/g, " ").trim();
    // padrões que começam com valor ("{0}, estilo {1}") pegam quase tudo: só depois de tentar por pedaços
    // se sobrar pedaço sem tradução, um padrão que cubra a frase inteira ganha
    let out = tr(core, 0, false);
    if (out === null) { const seg = bySegments(core); out = seg && !seg.miss ? seg.out : tr(core) ?? seg?.out ?? null; }
    if (out === null) return s;
    const lead = /^\s/.test(s) ? " " : "", trail = /\s$/.test(s) ? " " : "";
    return lead + out + trail;
  };
}

const ATTRS = ["title", "aria-label", "placeholder", "alt"];

/** Traduz a página agora e tudo que entrar depois (textos, títulos, rótulos de acessibilidade). */
export function translateDom(t, root = document.body) {
  const done = new WeakMap(); // nó → último texto que pusemos (para não traduzir de novo o que já traduzimos)
  const text = (n) => {
    if (done.get(n) === n.data) return;
    const p = n.parentNode?.nodeName;
    if (p === "SCRIPT" || p === "STYLE" || p === "TEXTAREA") return;
    const out = t(n.data);
    if (out !== n.data) n.data = out;
    done.set(n, n.data);
  };
  const attrs = (el) => {
    for (const a of ATTRS) {
      const v = el.getAttribute?.(a);
      if (!v) continue;
      const out = t(v);
      if (out !== v) el.setAttribute(a, out);
    }
  };
  const walk = (node) => {
    if (node.nodeType === 3) return text(node);
    if (node.nodeType !== 1) return;
    if (node.nodeName === "SCRIPT" || node.nodeName === "STYLE" || node.nodeName === "TEXTAREA" || node.isContentEditable) return;
    attrs(node);
    for (let c = node.firstChild; c; c = c.nextSibling) walk(c);
  };
  walk(root);
  document.title = t(document.title);
  const mo = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "childList") m.addedNodes.forEach(walk);
      else if (m.type === "characterData") text(m.target);
      else if (m.type === "attributes") attrs(m.target);
    }
  });
  mo.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  // o título da janela muda pelo código (versão do pedal)
  const ti = document.querySelector("title");
  if (ti) new MutationObserver(() => { const out = t(document.title); if (out !== document.title) document.title = out; }).observe(ti, { childList: true, characterData: true, subtree: true });
  return mo;
}

// ---- liga ao carregar (o app.js importa este módulo primeiro; o await segura o app até o dicionário chegar)
export const lang = typeof document === "undefined" ? "pt" : pickLang();
export let t = (s) => s;
if (typeof document !== "undefined") {
  document.documentElement.lang = { pt: "pt-BR", en: "en", es: "es", it: "it" }[lang];
  if (lang !== "pt") {
    try {
      const dict = (await import(`./i18n/${lang}.js`)).default;
      t = makeTranslator(dict);
      translateDom(t, document.documentElement);
      document.documentElement.style.setProperty("--t-edited", JSON.stringify(t("editado"))); // selo do knob editado (CSS)
    } catch (e) { console.error("idioma", e); }
  }
}
