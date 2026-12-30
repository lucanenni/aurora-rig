// Idiomas: o tradutor reconhece textos fixos e montados, e todo texto da tela tem tradução.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { makeTranslator, pickLang } from "../web/i18n.js";
import { literals, chunks, isText } from "../tools/i18n-extrair.mjs";

const t = makeTranslator({
  "Conectar": "Connect",
  "Preset {0} salvo no pedal.": "Preset {0} saved to the pedal.",
  "{0} de {1}": "{1} of {0}",
  "Trecho de {0}. Som ": "Excerpt of {0}. Sound ",
  "limpo": "clean",
  "Som {0}": "Sound {0}",
});
assert.equal(t("Conectar"), "Connect");
assert.equal(t("  Conectar "), " Connect ", "mantém os espaços das pontas");
assert.equal(t("Preset A salvo no pedal."), "Preset A saved to the pedal.");
assert.equal(t("3 de 8"), "8 of 3", "a ordem dos valores pode mudar");
assert.equal(t("Trecho de 0:08. Som "), "Excerpt of 0:08. Sound ");
assert.equal(t("Som limpo"), "Sound clean", "valor que também é texto conhecido é traduzido");
assert.equal(t("Gabinete 3"), "Gabinete 3", "sem tradução fica como está");
assert.equal(t("120"), "120");
console.log("ok  tradutor");

assert.equal(pickLang(null, ["pt-BR", "en"]), "pt");
assert.equal(pickLang(null, ["es-AR"]), "es");
assert.equal(pickLang(null, ["it-IT", "en"]), "it");
assert.equal(pickLang(null, ["de-DE", "fr"]), "en");
assert.equal(pickLang("es", ["pt-BR"]), "es", "a escolha guardada vale mais que o sistema");
console.log("ok  idioma inicial");

const lits = literals("const a = `Preset ${x} <b>${y}</b> Salvo`; // comentário 'x'\nconst r = /a'b/g; toast(\"Olá, \\\"mundo\\\"\");");
assert.deepEqual(lits.flatMap(chunks).filter(isText), ["Preset {0}", "Salvo", 'Olá, "mundo"']);
console.log("ok  extrator");

// todo texto da tela tem tradução nas três línguas (rode tools/i18n-extrair.mjs e traduza os novos)
const web = new URL("../web/", import.meta.url);
const found = new Set();
for (const f of readdirSync(web).filter((x) => x.endsWith(".js") && !["sw.js", "i18n.js"].includes(x)))
  for (const l of literals(readFileSync(new URL(f, web), "utf8"))) for (const c of chunks(l)) if (isText(c)) found.add(c);
for (const lang of ["en", "es", "it"]) {
  const d = (await import(`../web/i18n/${lang}.js`)).default;
  const tr = JSON.parse(JSON.stringify(d));
  const ph = (s) => (s.match(/\{\d+\}/g) || []).sort().join();
  for (const [k, v] of Object.entries(tr)) assert.equal(ph(v), ph(k), `${lang}: {n} diferentes em “${k}”`);
  const known = new Set(Object.keys(tr));
  // os dicionários omitem o que fica igual; as traduções revisadas ficam em tools/i18n/trad-*.json
  const dir = new URL("../tools/i18n/", import.meta.url);
  const all = readdirSync(dir).filter((x) => /^trad-\d+\.json$/.test(x)).flatMap((x) => Object.keys(JSON.parse(readFileSync(new URL(x, dir), "utf8"))).map((k) => k.replace(/\s+/g, " ").trim()));
  const missing = [...found].filter((s) => !known.has(s) && !all.includes(s.replace(/\s+/g, " ").trim()));
  assert.deepEqual(missing.slice(0, 15), [], `${lang}: textos novos sem tradução (rode tools/i18n-extrair.mjs e traduza)`);
}
console.log("ok  dicionários");
