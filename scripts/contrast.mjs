// Revisa el contraste WCAG de todas las paletas de src/themes.ts.
// Uso: node scripts/contrast.mjs
import fs from "node:fs";

const src = fs.readFileSync(new URL("../src/themes.ts", import.meta.url), "utf8");
const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// Pares que importan: texto normal, texto atenuado, texto sobre botones, estados sobre el fondo
const checks = [
  ["fg", "bg", 4.5], ["fg", "panel", 4.5], ["fg", "sel", 4.5], ["muted", "bg", 3.5],
  ["accentFg", "accent", 3], ["danger", "bg", 3], ["ok", "bg", 3], ["accent", "bg", 3],
];
let fails = 0;
const re = /id: "([^"]+)"[\s\S]*?dark: (\{[^}]+\}),\s*light: (\{[^}]+\})/g;
for (const m of src.matchAll(re)) {
  for (const [mode, body] of [["dark", m[2]], ["light", m[3]]]) {
    const p = Object.fromEntries([...body.matchAll(/(\w+): "(#[0-9a-fA-F]{6})"/g)].map((x) => [x[1], x[2]]));
    const bad = checks
      .map(([a, b, min]) => [a, b, min, ratio(p[a], p[b])])
      .filter(([, , min, r]) => r < min)
      .map(([a, b, min, r]) => `${a}/${b} ${r.toFixed(2)} (mín ${min})`);
    if (bad.length) fails++;
    console.log(`${(m[1] + " " + mode).padEnd(18)} ${bad.length ? "REVISAR: " + bad.join(", ") : "ok"}`);
  }
}
process.exit(fails ? 1 : 0);
