// Junta os textos em português da interface (web/*.js e web/index.html) para traduzir.
// Uso: node tools/i18n-extrair.mjs  →  escreve tools/i18n/textos.json (lista ordenada, sem repetição)
//
// Strings simples entram como estão. Template literals viram padrões: cada ${…} vira {0}, {1}…
// e o texto é cortado nas tags HTML, porque no DOM cada pedaço entre tags vira um nó de texto separado.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";

const WEB = new URL("../web/", import.meta.url);
const OUT = new URL("./i18n/", import.meta.url);

/** Lista os literais de um arquivo JS: { kind: "str" | "tpl", parts: [texto, expr, texto, …] }. */
export function literals(src) {
  const out = [];
  let i = 0, prev = ""; // prev: último caractere significativo (decide se "/" abre regex)
  const regexOk = () => prev === "" || "(,=:[!&|?{};+-*%~^<>".includes(prev) || /\b(return|typeof|case|in|of)$/.test(src.slice(Math.max(0, i - 7), i).trimEnd());
  function readTemplate() { // i aponta depois da crase de abertura
    const parts = [""];
    while (i < src.length) {
      const c = src[i];
      if (c === "\\") { parts[parts.length - 1] += unescape(src.slice(i, i + 2)); i += 2; continue; }
      if (c === "`") { i++; return parts; }
      if (c === "$" && src[i + 1] === "{") {
        i += 2; const start = i; let depth = 1;
        while (i < src.length && depth) {
          const d = src[i];
          if (d === "{") depth++;
          else if (d === "}") { depth--; if (!depth) break; }
          else if (d === "`") { i++; const inner = readTemplate(); out.push({ kind: "tpl", parts: inner }); continue; }
          else if (d === '"' || d === "'") { i++; const s = readQuoted(d); out.push({ kind: "str", parts: [s] }); continue; }
          i++;
        }
        parts.push(src.slice(start, i), ""); i++; continue;
      }
      parts[parts.length - 1] += c; i++;
    }
    return parts;
  }
  function readQuoted(q) {
    let s = "";
    while (i < src.length && src[i] !== q) {
      if (src[i] === "\\") { s += unescape(src.slice(i, i + 2), src.slice(i, i + 6)); i += src[i + 1] === "u" ? 6 : 2; continue; }
      s += src[i++];
    }
    i++; return s;
  }
  while (i < src.length) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") { i = src.indexOf("*/", i + 2) + 2; continue; }
    if (c === '"' || c === "'") { i++; out.push({ kind: "str", parts: [readQuoted(c)] }); prev = "a"; continue; }
    if (c === "`") { i++; out.push({ kind: "tpl", parts: readTemplate() }); prev = "a"; continue; }
    if (c === "/" && regexOk()) { // regex literal: pula até a barra final (fora de classes [])
      i++; let cls = false;
      while (i < src.length) { const d = src[i]; if (d === "\\") { i += 2; continue; } if (d === "[") cls = true; else if (d === "]") cls = false; else if (d === "/" && !cls) break; i++; }
      i++; while (/[a-z]/.test(src[i])) i++; prev = "a"; continue;
    }
    if (!/\s/.test(c)) prev = /[\w$)\]]/.test(c) ? "a" : c;
    i++;
  }
  return out;
}
function unescape(two, six) {
  const m = { n: "\n", t: "\t", "\\": "\\", "'": "'", '"': '"', "`": "`", $: "$" };
  if (two[1] === "u" && six) return String.fromCharCode(parseInt(six.slice(2), 16));
  return m[two[1]] ?? two[1];
}

/** Um literal → pedaços de texto (já como padrão {0}…), cortados nas tags HTML. */
export function chunks(lit) {
  let s = "", n = 0;
  lit.parts.forEach((p, k) => { s += k % 2 ? `\u0000${n++}\u0000` : p; });
  const res = [];
  for (let piece of s.split(/<[^>]*>/)) {
    // atributos com texto visível (title="…", aria-label="…", placeholder="…") também contam
    piece = piece.replace(/\s+/g, " ").trim();
    if (piece) res.push(renumber(piece));
  }
  for (const m of s.matchAll(/\b(?:title|aria-label|placeholder|alt)="([^"]*)"/g)) if (m[1].trim()) res.push(renumber(m[1].trim()));
  return res;
}
function renumber(p) { let n = 0; return p.replace(/\u0000\d+\u0000/g, () => `{${n++}}`); }

/** Parece texto para gente (português), não código? */
export function isText(s) {
  const bare = s.replace(/\{\d+\}/g, "").trim();
  if (!/[A-Za-zÀ-ú]{2}/.test(bare)) return false;
  if (/^(?!\. )[#.\[]|^[a-z][\w-]*(\s*[>+~]\s*[\w.#-]+)+$|^[\w-]+\.(js|css|json|wav|png|svg|html)$|^https?:|^(data|blob):|^[\w-]+:[\w-]+$|=>|^\((max|min)-width|\bfunction\b|^[\w.$]+\(/.test(bare)) return false;
  if (/[À-ú]/.test(bare)) return true; // acento: português
  if (/\s/.test(s.trim())) return /[a-zA-Z]{3}/.test(bare) && !/^[\w-]+( [\w-]+)*$/.test(bare) ? true : /^[A-ZÀ-Ú]/.test(bare) || /\b(de|do|da|dos|das|o|a|e|no|na|nos|nas|com|para|sem|um|uma|não|os|as|ou|ao|aos|em|que|se|mais|muito|pelo|pela|só|até)\b/.test(bare);
  return /^[A-ZÀ-Ú][a-zà-ú]+(…|\.\.\.|:)?$/.test(bare) || /^[A-ZÀ-Ú]{3,}$/.test(bare); // Palavra / PALAVRA (rótulos de LCD)
}

if (process.argv[1]?.endsWith("i18n-extrair.mjs")) {
  const all = new Map(); // texto → arquivos
  const add = (t, f) => { if (!isText(t)) return; if (!all.has(t)) all.set(t, new Set()); all.get(t).add(f); };
  for (const f of readdirSync(WEB).filter((x) => x.endsWith(".js") && !["sw.js", "i18n.js"].includes(x))) {
    for (const lit of literals(readFileSync(new URL(f, WEB), "utf8"))) for (const c of chunks(lit)) add(c, f);
  }
  const html = readFileSync(new URL("index.html", WEB), "utf8").replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, "");
  for (const c of chunks({ parts: [html] })) add(c.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"'), "index.html");
  mkdirSync(OUT, { recursive: true });
  const list = [...all.keys()].sort((a, b) => a.localeCompare(b, "pt"));
  writeFileSync(new URL("textos.json", OUT), JSON.stringify(list, null, 1));
  console.log(`${list.length} textos`);
}
