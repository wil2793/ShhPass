import ReactDOM from "react-dom/client";
import "./i18n";
import App from "./App";
import "./styles.css";

// Sin StrictMode: initApp registra oyentes globales una sola vez.
ReactDOM.createRoot(document.getElementById("root")!).render(<App />);

// Solo en desarrollo: expone utilidades para depurar la interfaz.
if (import.meta.env.DEV) {
  Promise.all([import("./actions"), import("./store"), import("./api")]).then(([a, s, p]) => {
    (window as any).__shh = { ...a, ...s, api: p.api };
  });
}
