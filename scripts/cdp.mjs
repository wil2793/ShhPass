// Utilidad de depuración: ejecuta JS en la ventana de ShhPass vía WebView2 (puerto 9222).
// Uso: node scripts/cdp.mjs "expresión JS" [captura.png]
import fs from "node:fs";

const [expr, shot] = process.argv.slice(2);
const port = process.env.CDP_PORT || "9222";
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === "page");
if (!page) throw new Error("No hay ventana con depuración remota");
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) {
    pending.get(d.id)(d);
    pending.delete(d.id);
  }
};
const send = (method, params = {}) =>
  new Promise((res) => {
    const i = ++id;
    pending.set(i, res);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
await new Promise((r) => (ws.onopen = r));
if (expr?.startsWith("KEY:")) {
  // Teclas reales: KEY:Enter, KEY:ArrowDown ...
  const key = expr.slice(4);
  const codes = { Enter: 13, ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37, Escape: 27, Tab: 9, Delete: 46, Insert: 45, Home: 36, End: 35, F2: 113, F5: 116, F6: 117, F9: 120 };
  const vk = codes[key] ?? key.toUpperCase().charCodeAt(0);
  const text = key === "Enter" ? "\r" : key.length === 1 ? key : undefined;
  await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key, code: key, windowsVirtualKeyCode: vk, text });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: vk });
} else if (expr) {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  console.log(JSON.stringify(r.result?.exceptionDetails ?? r.result?.result?.value ?? r.result?.result, null, 1));
}
if (shot) {
  const r = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(shot, Buffer.from(r.result.data, "base64"));
}
ws.close();
