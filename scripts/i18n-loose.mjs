// Lista textos que parecen frases para el usuario y no pasan por t("…") ni por /* i18n */.
// Ayuda a encontrar lo que falta traducir; puede dar falsos positivos (clases CSS, ids…).
// Uso: node scripts/i18n-loose.mjs [archivo…]   (sin argumentos revisa todo src/)
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
const args = process.argv.slice(2);
const files = [];
const walk = (d) => {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) { if (f.name !== "i18n") walk(p); }
    else if (/\.(ts|tsx)$/.test(f.name)) files.push(p);
  }
};
if (args.length) files.push(...args.map((a) => path.resolve(a)));
else walk(path.join(root, "src"));

let found = 0;
for (const f of files) {
  const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (/^(\/\/|\*|\/\*)/.test(trimmed)) return;
    let s = line
      .replace(/\bt\(\s*"(?:[^"\\]|\\.)*"/g, "")
      .replace(/\bt\(\s*'(?:[^'\\]|\\.)*'/g, "")
      .replace(/\/\*\s*i18n\s*\*\/\s*"(?:[^"\\]|\\.)*"/g, "")
      .replace(/\/\/.*$/, "");
    // Texto JSX entre etiquetas: >Algo con palabras<
    const jsx = [...s.matchAll(/>([^<>{}]*[A-Za-zÁÉÍÓÚáéíóúñ]{2,}[^<>{}]*)</g)].map((m) => m[1].trim()).filter(Boolean);
    // Literales con al menos dos palabras o con acentos
    const lits = [...s.matchAll(/(["`])((?:(?!\1)[^\\]|\\.)*)\1/g)]
      .map((m) => m[2])
      .filter((v) => /[áéíóúñ¿¡]/i.test(v) || /[A-Za-z]{3,}\s+[a-z]{2,}/.test(v))
      .filter((v) => !/^[\w\s:./#%-]*$/.test(v) || /[áéíóúñ¿¡]/i.test(v));
    for (const v of [...jsx, ...lits]) {
      found++;
      console.log(`${path.relative(root, f)}:${i + 1}  ${v}`);
    }
  });
}
console.log(`${found} posibles textos sin traducir`);
