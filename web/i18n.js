// Traduções da interface. O texto em português é a chave (como no gettext): o código continua legível
// em pt e cada idioma novo é só uma coluna no dicionário (i18n-dict.js). Sem tradução, mostra o original.
import { DICT } from "./i18n-dict.js";

export const LANGS = {
  pt: { name: "Português", locale: "pt-BR", col: -1 },
  en: { name: "English", locale: "en-US", col: 0 },
  it: { name: "Italiano", locale: "it-IT", col: 1 },
};

function initialLang() {
  try {
    const saved = JSON.parse(localStorage.getItem("cc.lang"));
    if (LANGS[saved]) return saved;
  } catch { /* sem localStorage */ }
  for (const l of navigator.languages || [navigator.language || ""]) {
    const code = String(l).slice(0, 2).toLowerCase();
    if (LANGS[code]) return code;
  }
  return "en";
}

export let lang = initialLang();
export const locale = () => LANGS[lang].locale;

export function setLang(l) {
  if (!LANGS[l]) return;
  lang = l;
  try { localStorage.setItem("cc.lang", JSON.stringify(l)); } catch { /* ignora */ }
  document.documentElement.lang = locale();
}

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);

// t("Gabinete {n}", { n: 3 }) → "Cabinet 3"
export function t(s, vars) {
  const col = LANGS[lang].col;
  const out = col < 0 ? s : DICT[s]?.[col] || s;
  return fill(out, vars);
}

// Texto que já chegou montado (mensagem de erro, dado com prefixo): tenta a frase exata e depois
// os modelos com {variável} do dicionário, ex.: "estilo Big Muff" casa com "estilo {x}".
let patterns = null;
export function tr(s) {
  if (s == null) return s;
  s = String(s);
  if (LANGS[lang].col < 0 || DICT[s]) return t(s);
  patterns ??= Object.keys(DICT).filter((k) => /\{\w+\}/.test(k)).map((k) => {
    const names = [];
    const rx = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{(\w+)\\\}/g, (_, n) => { names.push(n); return "(.+?)"; });
    return { k, names, rx: new RegExp("^" + rx + "$") };
  });
  for (const p of patterns) {
    const m = s.match(p.rx);
    if (m) return t(p.k, Object.fromEntries(p.names.map((n, i) => [n, tr(m[i + 1])])));
  }
  return s;
}

// ---------------------------------------------------------------- HTML estático
// Na primeira chamada guarda o texto original (pt) de cada nó; nas seguintes, traduz a partir dele.
// [data-i18n]: o conteúdo inteiro (com <b>, <kbd>…) é uma frase só. [data-i18n-skip]: fica como está.
const ATTRS = ["title", "aria-label", "placeholder"];
let captured = null;
const norm = (s) => s.replace(/\s+/g, " ").trim();

function capture(root) {
  const list = [];
  const walk = (el) => {
    if (el.nodeType === 3) {
      if (norm(el.nodeValue)) list.push({ node: el, src: el.nodeValue });
      return;
    }
    if (el.nodeType !== 1 || /^(SCRIPT|STYLE|svg)$/i.test(el.tagName) || el.hasAttribute("data-i18n-skip")) return;
    for (const a of ATTRS) if (el.hasAttribute(a)) list.push({ node: el, attr: a, src: el.getAttribute(a) });
    if (el.hasAttribute("data-i18n")) { list.push({ node: el, html: true, src: el.innerHTML }); return; }
    el.childNodes.forEach(walk);
  };
  walk(root);
  return list;
}

export function translateStatic(root = document.body) {
  captured ??= [...capture(root), { node: document, title: true, src: document.title }];
  for (const x of captured) {
    if (x.title) continue; // o título da aba é montado pelo app
    const tx = t(norm(x.src));
    if (x.attr) x.node.setAttribute(x.attr, tx);
    else if (x.html) x.node.innerHTML = tx;
    else {
      const [, lead, , trail] = x.src.match(/^(\s*)([\s\S]*?)(\s*)$/);
      x.node.nodeValue = lead + tx + trail;
    }
  }
  document.documentElement.lang = locale();
}
