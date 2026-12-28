// Verifica que todo texto usado con t("…") en src/ tenga traducción en src/i18n/en/*.json.
// También avisa de traducciones que ya nadie usa y de t(`…${x}…`) (prohibido: usar {{x}}).
// Uso: node scripts/i18n-check.mjs   (código de salida 1 si falta algo)
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
const srcDir = path.join(root, "src");
const enDir = path.join(srcDir, "i18n", "en");

const files = [];
const walk = (d) => {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) { if (f.name !== "i18n") walk(p); }
    else if (/\.(ts|tsx)$/.test(f.name)) files.push(p);
  }
};
walk(srcDir);

const en = {};
for (const f of fs.readdirSync(enDir).filter((f) => f.endsWith(".json"))) {
  Object.assign(en, JSON.parse(fs.readFileSync(path.join(enDir, f), "utf8")));
}

const used = new Map();
const problems = [];
// t("…"), t('…'), t(`…`) e i18n.t(…). Las claves del núcleo (Rust) se marcan con /* i18n */ "…"
const re = /\b(?:t|tr)\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`)/g;
const marked = /\/\*\s*i18n\s*\*\/\s*"((?:[^"\\]|\\.)*)"/g;
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  const rel = path.relative(root, f);
  for (const m of src.matchAll(re)) {
    if (m[3] !== undefined && m[3].includes("${")) problems.push(`${rel}: t(\`…\${}…\`) no permitido: ${m[3]}`);
    const key = m[1] !== undefined ? JSON.parse(`"${m[1]}"`) : (m[2] ?? m[3]).replace(/\\(['`\\])/g, "$1");
    if (!used.has(key)) used.set(key, rel);
  }
  for (const m of src.matchAll(marked)) {
    const key = JSON.parse(`"${m[1]}"`);
    if (!used.has(key)) used.set(key, rel);
  }
}

const missing = [...used.keys()].filter((k) => !(k in en));
const empty = Object.entries(en).filter(([, v]) => !String(v).trim()).map(([k]) => k);
for (const k of missing) problems.push(`falta traducción: ${JSON.stringify(k)}  (${used.get(k)})`);
for (const k of empty) problems.push(`traducción vacía: ${JSON.stringify(k)}`);

// Las interpolaciones deben coincidir entre español e inglés
for (const [k, v] of Object.entries(en)) {
  const vars = (s) => [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((x) => x[1]).sort().join(",");
  if (vars(k) !== vars(String(v))) problems.push(`variables distintas: ${JSON.stringify(k)} → ${JSON.stringify(v)}`);
}

// Los mensajes del núcleo (Rust) se traducen al llegar, no aparecen como t("…") en el código
const backendFile = path.join(enDir, "backend.json");
const backendKeys = new Set(fs.existsSync(backendFile) ? Object.keys(JSON.parse(fs.readFileSync(backendFile, "utf8"))) : []);
const unused = Object.keys(en).filter((k) => !used.has(k) && !backendKeys.has(k));

console.log(`Textos usados: ${used.size} · traducciones: ${Object.keys(en).length} · sin uso: ${unused.length}`);
if (unused.length && process.argv.includes("--unused")) for (const k of unused) console.log(`  sin uso: ${JSON.stringify(k)}`);
for (const p of problems) console.log(p);
process.exit(problems.length ? 1 : 0);
