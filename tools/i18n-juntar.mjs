// Junta as traduções (tools/i18n/trad-*.json: { "pt": { en, es, it } }) em web/i18n/en.js, es.js e it.js.
// Confere que cada tradução tem os mesmos {0}, {1}… do original.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
const DIR = new URL("./i18n/", import.meta.url), OUT = new URL("../web/i18n/", import.meta.url);
const all = {};
for (const f of readdirSync(DIR).filter((x) => /^trad-.*\.json$/.test(x)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) Object.assign(all, JSON.parse(readFileSync(new URL(f, DIR), "utf8")));
const ph = (s) => (s.match(/\{\d+\}/g) || []).sort().join();
const bad = [];
mkdirSync(OUT, { recursive: true });
for (const lang of ["en", "es", "it"]) {
  const d = {};
  for (const [pt, tr] of Object.entries(all)) {
    const v = tr?.[lang];
    if (typeof v !== "string" || !v.trim()) { bad.push(`${lang} sem tradução: ${pt}`); continue; }
    if (ph(v) !== ph(pt)) { bad.push(`${lang} {n} diferente: ${pt}`); continue; }
    if (v !== pt) d[pt] = v;
  }
  writeFileSync(new URL(`${lang}.js`, OUT), `// Gerado por tools/i18n-juntar.mjs: não edite aqui, edite tools/i18n/trad-*.json\nexport default ${JSON.stringify(d, null, 0).replace(/","/g, '",\n"')};\n`);
  console.log(lang, Object.keys(d).length, "textos");
}
const textos = JSON.parse(readFileSync(new URL("textos.json", DIR), "utf8"));
const falta = textos.filter((s) => !(s in all));
if (falta.length) console.log(`${falta.length} textos sem tradução (rode a tradução deles):`, falta.slice(0, 10));
if (bad.length) { console.log(bad.join("\n")); process.exitCode = 1; }
