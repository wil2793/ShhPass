import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { t as tr } from "./i18n";
import { api, errText } from "./api";
import {
  activate, applySettings, clearSearch, closeVaultFlow, copyField, currentEntries, duplicateSelected, focusSearch, initApp, loadTree, lockAllNow,
  lockVault, newEntry, newVaultFlow, openEntryUrl, openGenerator, openRecent, openVaultFlow, refreshVaults, testConnection, reloadEntries, runSearch, saveActive,
} from "./actions";
import { Grid } from "./components/Grid";
import { MenuBar } from "./components/MenuBar";
import { ModalHost } from "./components/Modals";
import { Sidebar } from "./components/Sidebar";
import { TabBar } from "./components/TabBar";
import { VaultSwitcher } from "./components/VaultSwitcher";
import { NotesPanel } from "./components/Notes";
import { Icon } from "./components/ui";
import { Logo } from "./components/Logo";
import { isAllView, openModal, patch, st, toast, useStore } from "./store";

export default function App() {
  const { t } = useTranslation();
  const ready = useStore((s) => s.ready);
  // El buscador solo aparece dentro de una bóveda desbloqueada; el generador siempre está disponible.
  const canSearch = useStore((s) => s.vaults.some((v) => v.id === s.active && !v.locked));
  // Las carpetas (barra lateral o pestañas) solo se muestran con una bóveda desbloqueada
  const viewMode = useStore((s) => s.settings.viewMode);
  const collapsed = useStore((s) => s.settings.sidebarCollapsed);
  const hasVaults = useStore((s) => s.vaults.length > 0);
  const sidebarVisible = canSearch && viewMode === "sidebar";
  const tabsVisible = canSearch && viewMode === "tabs";
  // El selector de bóvedas de la barra superior reemplaza a la lista de la barra lateral cuando esta no se ve
  const showSwitcher = hasVaults && !(sidebarVisible && !collapsed)

  useEffect(() => {
    initApp().catch((e) => toast(errText(e), "error"));
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const s = st();
      if (s.modals.length) return;
      const t = e.target as HTMLElement;
      const inText = !!t?.matches?.("input, textarea, select");
      const k = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;

      if (e.key === "F5") { e.preventDefault(); reloadEntries(); return; }
      if (e.key === "F9") {
        // Contraer o expandir la barra lateral
        e.preventDefault();
        const unlocked = s.vaults.some((v) => v.id === s.active && !v.locked);
        if (unlocked && s.settings.viewMode === "sidebar") applySettings({ sidebarCollapsed: !s.settings.sidebarCollapsed });
        return;
      }
      if (e.key === "F6") {
        e.preventDefault();
        const toTree = s.focus === "grid";
        document.getElementById(toTree ? "tree" : "grid")?.focus();
        return;
      }
      if (e.key === "Escape" && t?.id === "search-box") {
        e.preventDefault();
        (t as HTMLInputElement).blur();
        clearSearch();
        document.getElementById("grid")?.focus();
        return;
      }
      if (!ctrl) return;
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      const first = () => currentEntries()[0];
      switch (k) {
        case "n": stop(); e.shiftKey ? newVaultFlow() : newEntry(); break;
        case "i": stop(); newEntry(); break;
        case "s": stop(); saveActive(); break;
        case "f": stop(); focusSearch(e.shiftKey ? "global" : "group"); break;
        case "o": stop(); openVaultFlow(); break;
        case "l": stop(); e.shiftKey ? lockAllNow() : s.active && lockVault(s.active); break;
        case "w": stop(); s.active && closeVaultFlow(s.active); break;
        case "g": stop(); openGenerator(false); break;
        case "t": if (!inText && first()) { stop(); testConnection(first()); } break;
        case ",": stop(); openModal("settings"); break;
        case "k": if (!inText) { stop(); duplicateSelected(); } break;
        case "b": if (!inText) { stop(); copyField(first(), "UserName", tr("Usuario")); } break;
        case "c":
          if (!inText && !window.getSelection()?.toString()) { stop(); copyField(first(), "Password", tr("Contraseña")); }
          break;
        case "u":
          if (!inText) { stop(); e.altKey ? copyField(first(), "URL", "URL") : openEntryUrl(first()); }
          break;
      }
    };
    window.addEventListener("keydown", h, true);
    // Bloquea el menú contextual nativo (se usa uno propio)
    const noCtx = (e: MouseEvent) => e.preventDefault();
    window.addEventListener("contextmenu", noCtx);
    return () => { window.removeEventListener("keydown", h, true); window.removeEventListener("contextmenu", noCtx); };
  }, []);

  if (!ready) return <div className="boot">{t("Cargando…")}</div>;

  return (
    <div className="app">
      <header className="topbar">
        <span className="logo-chip"><Logo height={26} /></span>
        <MenuBar />
        {showSwitcher && <VaultSwitcher />}
        {canSearch ? <SearchBox /> : <span className="top-spacer" />}
        <button className="gen-top" title={t("Generador de contraseñas (Ctrl+G)")} onClick={() => openGenerator(false)}><Icon name="dice" size={17} /> {t("Generador")}</button>
        <button className="icon-btn" title={t("Configuración (Ctrl+,)")} onClick={() => openModal("settings")}><Icon name="gear" size={18} /></button>
      </header>
      <div className="body">
        {sidebarVisible && <Sidebar />}
        <div className="content">
          {tabsVisible && <TabBar />}
          <main className="main">
            <div className="main-col"><MainArea /></div>
            <NotesPanel />
          </main>
        </div>
      </div>
      <StatusBar />
      <ModalHost />
      <Toasts />
    </div>
  );
}

function SearchBox() {
  const { t } = useTranslation();
  const search = useStore((s) => s.search);
  const active = useStore((s) => s.active);
  const timer = useRef<number>(0);
  const [local, setLocal] = useState("");
  useEffect(() => { setLocal(search?.query ?? ""); }, [search?.query]);
  const scope = search?.scope ?? "group";
  const change = (v: string, sc = scope) => {
    setLocal(v);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => runSearch(v, sc), 150);
  };
  return (
    <div className="searchbox">
      <Icon name="search" size={15} />
      <input id="search-box" value={local} disabled={!active} placeholder={scope === "global" ? t("Buscar en todas las bóvedas (Ctrl+Shift+F)") : t("Buscar en este grupo (Ctrl+F)")}
        onChange={(e) => change(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") document.getElementById("grid")?.focus(); }} />
      <select value={scope} onChange={(e) => change(local, e.target.value as "group" | "global")} aria-label={t("Ámbito de búsqueda")}>
        <option value="group">{t("Este grupo")}</option>
        <option value="global">{t("Todas las bóvedas")}</option>
      </select>
    </div>
  );
}

function MainArea() {
  const vaults = useStore((s) => s.vaults);
  const active = useStore((s) => s.active);
  const v = vaults.find((x) => x.id === active);
  if (!v) return <Welcome />;
  if (v.locked) return <UnlockView key={v.id} />;
  return <Grid />;
}

function Welcome() {
  const { t } = useTranslation();
  const recent = useStore((s) => s.settings.recent);
  const keyfiles = useStore((s) => s.settings.keyfiles);
  const last = recent[0];
  const [chosen, setChosen] = useState<string | undefined>(last);
  const path = chosen ?? last;
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const name = path ? (path.split(/[\\/]/).pop() ?? path).replace(/\.kdbx$/i, "") : "";

  const submit = async () => {
    if (!path) return;
    setBusy(true);
    setErr("");
    const e = await openRecent(path, pw, keyfiles[path] ?? "");
    setBusy(false);
    if (e) setErr(e);
    else setPw("");
  };

  return (
    <div className="center-card">
      <div className="logo-chip big"><Logo height={64} /></div>
      {path ? (
        <>
          <p className="muted" style={{ marginBottom: 4 }}>{t("Última bóveda abierta")}</p>
          <h2 style={{ margin: "0 0 2px" }}>{name}</h2>
          <div className="muted path">{path}</div>
          <input type="password" autoFocus placeholder={t("Contraseña maestra")} value={pw} style={{ width: 300 }}
            onChange={(e) => { setPw(e.target.value); setErr(""); }} onKeyDown={(e) => e.key === "Enter" && submit()} />
          <div className="row" style={{ justifyContent: "center", marginTop: 10 }}>
            <button className="primary" onClick={submit} disabled={busy}>{busy ? t("Abriendo…") : t("Desbloquear")}</button>
          </div>
          {keyfiles[path] && <div className="muted" style={{ marginTop: 6, fontSize: "0.88em" }}>{t("Usa el archivo llave: {{path}}", { path: keyfiles[path] })}</div>}
          {err && <div className="error" style={{ marginTop: 10 }}>{err}</div>}
          <div className="row" style={{ justifyContent: "center", marginTop: 18 }}>
            <button onClick={() => openVaultFlow()}>{t("Abrir otra bóveda…")}</button>
            <button onClick={newVaultFlow}>{t("Nueva bóveda…")}</button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">{t("Administrador de contraseñas compatible con KeePass (.kdbx)")}</p>
          <div className="row" style={{ justifyContent: "center" }}>
            <button className="primary" onClick={() => openVaultFlow()}>{t("Abrir bóveda…")}</button>
            <button onClick={newVaultFlow}>{t("Nueva bóveda…")}</button>
          </div>
        </>
      )}
      {recent.length > 1 && (
        <div className="recent">
          <div className="side-title">{t("Otras recientes")}</div>
          {recent.slice(1).map((p) => (
            <button key={p} className="recent-item" onClick={() => { setChosen(p); setPw(""); setErr(""); }} title={p}>
              {p.split(/[\\/]/).pop()} <span className="muted">{p}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function UnlockView() {
  const { t } = useTranslation();
  const active = useStore((s) => s.active)!;
  const v = useStore((s) => s.vaults.find((x) => x.id === s.active))!;
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setErr("");
    try {
      await api.unlockVault(active, pw);
      setPw("");
      await refreshVaults();
      await loadTree(active);
      await activate(active);
    } catch (e) {
      setErr(errText(e));
    }
    setBusy(false);
  };
  return (
    <div className="center-card">
      <div className="lock-ico"><Icon name="lock" size={40} /></div>
      <h2 style={{ margin: "6px 0" }}>{v.name}</h2>
      <div className="muted path">{v.path}</div>
      <input type="password" autoFocus placeholder={t("Contraseña maestra")} value={pw} onChange={(e) => setPw(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && submit()} style={{ width: 300, marginTop: 14 }} />
      <div className="row" style={{ justifyContent: "center", marginTop: 10 }}>
        <button className="primary" onClick={submit} disabled={busy}>{busy ? t("Desbloqueando…") : t("Desbloquear")}</button>
        <button onClick={() => closeVaultFlow(active)}>{t("Cerrar bóveda")}</button>
      </div>
      {err && <div className="error" style={{ marginTop: 10 }}>{err}</div>}
    </div>
  );
}

function StatusBar() {
  const { t } = useTranslation();
  const s = useStore();
  const v = s.vaults.find((x) => x.id === s.active);
  const g = s.active ? s.trees[s.active]?.find((x) => x.id === s.groupSel[s.active!]) : undefined;
  return (
    <footer className="statusbar">
      <span>{v ? `${v.name}${v.dirty ? " ●" : ""}` : t("Sin bóveda")}</span>
      {isAllView(s) ? <span>{t("Todos los registros")}</span> : g && !s.search?.query && <span>{t("Grupo: {{name}}", { name: g.name })}</span>}
      {s.search?.query && <span>{t("Búsqueda ({{scope}})", { scope: s.search.scope === "global" ? t("todas las bóvedas") : t("este grupo") })}</span>}
      <span>{t("{{n}} registros", { n: s.entries.length })}{s.sel.length > 1 ? ` · ${t("{{n}} seleccionados", { n: s.sel.length })}` : ""}</span>
      <span className="spacer" />
      <span>{s.settings.lockTimeoutMin >= 60 && s.settings.lockTimeoutMin % 60 === 0 ? t("Bloqueo tras {{n}} h", { n: s.settings.lockTimeoutMin / 60 }) : s.settings.lockTimeoutMin > 0 ? t("Bloqueo tras {{n}} min", { n: s.settings.lockTimeoutMin }) : t("Sin bloqueo por tiempo")}</span>
    </footer>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.msg}</div>)}
    </div>
  );
}

export const _p = patch;
