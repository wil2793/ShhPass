import { useState } from "react";
import { useTranslation } from "react-i18next";
import { applySettings, changeMasterFlow, openGenerator, reloadEntries, saveTags } from "../actions";
import { TagDef } from "../api";
import { st, useStore } from "../store";
import { Palette, colorLabels, paletteFor, resolveMode, themes } from "../themes";
import { LANGS } from "../i18n";
import { Check, Dialog, Field, Icon } from "./ui";

export const shortcutList: [string, string][] = [
  [/* i18n */ "Ctrl+N (o Ctrl+I)", /* i18n */ "Nuevo registro"],
  ["Ctrl+S", /* i18n */ "Guardar (en el editor guarda el registro y la bóveda)"],
  ["Ctrl+F", /* i18n */ "Buscar dentro del grupo/subgrupo actual"],
  ["Ctrl+Shift+F", /* i18n */ "Buscar en todas las bóvedas abiertas"],
  ["Enter", /* i18n */ "Editar el registro seleccionado"],
  ["F2", /* i18n */ "Editar la celda actual"],
  [/* i18n */ "Supr", /* i18n */ "Eliminar registros seleccionados (a la papelera)"],
  ["Ctrl+B", /* i18n */ "Copiar usuario"],
  ["Ctrl+C", /* i18n */ "Copiar contraseña"],
  ["Ctrl+U", /* i18n */ "Abrir URL"],
  ["Ctrl+Alt+U", /* i18n */ "Copiar URL"],
  ["Ctrl+K", /* i18n */ "Duplicar registro"],
  ["Ctrl+T", /* i18n */ "Probar conexión (registros de tipo Base de datos)"],
  ["Ctrl+A", /* i18n */ "Seleccionar todos los registros"],
  ["Ctrl+O", /* i18n */ "Abrir bóveda"],
  ["Ctrl+Shift+N", /* i18n */ "Nueva bóveda"],
  ["Ctrl+W", /* i18n */ "Cerrar bóveda"],
  ["Ctrl+L", /* i18n */ "Bloquear bóveda"],
  ["Ctrl+Shift+L", /* i18n */ "Bloquear todas las bóvedas"],
  ["Ctrl+G", /* i18n */ "Generador de contraseñas"],
  ["Ctrl+,", /* i18n */ "Configuración"],
  ["F5", /* i18n */ "Actualizar lista"],
  ["F6 / Tab", /* i18n */ "Cambiar entre carpetas y registros (F6)"],
  ["F9", /* i18n */ "Contraer o expandir la barra lateral"],
  [/* i18n */ "Flechas ← →, ↓ ↑ (en las pestañas)", /* i18n */ "Pestaña anterior o siguiente; ↓ entra a la primera subcarpeta y ↑ sube un nivel"],
  [/* i18n */ "Flechas, Inicio, Fin, Re Pág, Av Pág", /* i18n */ "Moverse por las celdas"],
  [/* i18n */ "Mayús+Flechas / Ctrl+clic", /* i18n */ "Seleccionar varios registros"],
  [/* i18n */ "Letras", /* i18n */ "Saltar al registro por título"],
  ["Esc", /* i18n */ "Cerrar búsqueda o diálogo"],
];

type Tab = "general" | "seguridad" | "apariencia" | "etiquetas" | "generador" | "atajos";
const tabs: [Tab, string][] = [
  ["general", /* i18n */ "General"], ["seguridad", /* i18n */ "Seguridad"], ["apariencia", /* i18n */ "Apariencia"], ["etiquetas", /* i18n */ "Etiquetas"], ["generador", /* i18n */ "Valores del generador"], ["atajos", /* i18n */ "Atajos"],
];

function TagsEditor() {
  const { t } = useTranslation();
  const active = useStore((x) => x.active);
  const vault = useStore((x) => x.vaults.find((v) => v.id === x.active));
  const catalog = useStore((x) => (x.active ? x.tags[x.active] : undefined));
  const [list, setList] = useState<TagDef[]>(catalog ?? []);
  const [name, setName] = useState("");
  const [color, setColor] = useState("#6e7bf2");
  const [err, setErr] = useState("");
  if (!active || !vault || vault.locked) return <p className="muted">{t("Abre y desbloquea una bóveda para administrar sus etiquetas.")}</p>;
  const add = () => {
    const n = name.trim();
    if (!n) return;
    if (/[,;]/.test(n)) return setErr(t("No uses comas ni punto y coma en el nombre."));
    if (list.some((x) => x.name.toLowerCase() === n.toLowerCase())) return setErr(t("Ya existe una etiqueta con ese nombre."));
    setList([...list, { name: n, color }]);
    setName("");
    setErr("");
  };
  const dirty = JSON.stringify(list) !== JSON.stringify(catalog ?? []);
  return (
    <>
      <p className="muted" style={{ marginTop: 0 }}>
        {t("Etiquetas de la bóveda «{{name}}». Cada registro puede tener una etiqueta con color, que tiñe su fila. Quedan guardadas dentro de la bóveda.", { name: vault.name })}
      </p>
      <div className="col-list">
        {list.map((tag, i) => (
          <div className="row" key={tag.name}>
            <input type="color" value={tag.color} onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))} />
            <span className="pill" style={{ background: tag.color, color: "#fff" }}>{tag.name}</span>
            <span style={{ flex: 1 }} />
            <button className="icon-btn" title={t("Quitar etiqueta del catálogo")} onClick={() => setList(list.filter((_, j) => j !== i))}><Icon name="trash" /></button>
          </div>
        ))}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        <input placeholder={t("Nueva etiqueta (ej. staging)")} value={name} onChange={(e) => { setName(e.target.value); setErr(""); }} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button onClick={add}><Icon name="plus" /> {t("Agregar")}</button>
      </div>
      {err && <div className="error">{err}</div>}
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" disabled={!dirty} onClick={async () => { await saveTags(active, list); }}>{t("Guardar etiquetas")}</button>
        <button disabled={!dirty} onClick={() => setList(catalog ?? [])}>{t("Descartar")}</button>
      </div>
      <p className="muted">{t("Quitar una etiqueta del catálogo no borra el texto de los registros: solo deja de mostrarse con color.")}</p>
    </>
  );
}

export function SettingsModal({ close }: { close: (v?: unknown) => void }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("seguridad");
  const s = useStore((x) => x.settings);
  const active = useStore((x) => x.active);
  const [lockUnit, setLockUnit] = useState<"m" | "h">(s.lockTimeoutMin >= 60 && s.lockTimeoutMin % 60 === 0 ? "h" : "m");
  const num = (v: string, min: number, max: number, d: number) => Math.min(max, Math.max(min, Number.isFinite(+v) && v !== "" ? +v : d));
  const mode = resolveMode(s.mode);
  const palette = paletteFor(s.theme, mode, s.overrides);
  const okey = `${s.theme}:${mode}`;
  const setColor = (k: keyof Palette, v: string) =>
    applySettings({ overrides: { ...s.overrides, [okey]: { ...(s.overrides[okey] ?? {}), [k]: v } } });

  return (
    <Dialog title={t("Configuración")} onClose={() => close(undefined)} width={720}
      footer={<button className="primary" onClick={() => close(undefined)}>{t("Cerrar")}</button>}>
      <div className="tabs" role="tablist">
        {tabs.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "tab active" : "tab"} onClick={() => setTab(k)}>{t(l)}</button>
        ))}
      </div>
      <div className="settings-pane">
        {tab === "general" && (
          <>
            <Field label={t("Idioma")}>
              <select value={s.lang} onChange={(e) => applySettings({ lang: e.target.value as "" | "es" | "en" })}>
                <option value="">{t("Según el sistema")}</option>
                {LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
              </select>
            </Field>
            <Field label={t("Dónde ver las carpetas")} hint={s.viewMode === "tabs"
              ? t("Las carpetas principales son pestañas arriba. Si tienen subcarpetas forman un grupo con color que se despliega al elegirlo.")
              : t("Las carpetas están en un panel a la izquierda, que puedes contraer con F9.")}>
              <select value={s.viewMode} onChange={(e) => applySettings({ viewMode: e.target.value as "sidebar" | "tabs" })}>
                <option value="sidebar">{t("Panel lateral (a la izquierda)")}</option>
                <option value="tabs">{t("Pestañas (arriba)")}</option>
              </select>
            </Field>
            <Check checked={s.autoSave} onChange={(v) => applySettings({ autoSave: v })}>{t("Guardar automáticamente después de cada cambio")}</Check>
            <Check checked={s.confirmDelete} onChange={(v) => applySettings({ confirmDelete: v })}>{t("Confirmar antes de mover registros a la papelera")}</Check>
            <Check checked={s.dblClickCopy} onChange={(v) => applySettings({ dblClickCopy: v })}>{t("Doble clic copia la propiedad")}</Check>
            <div className="field-hint" style={{ margin: "-4px 0 6px 24px" }}>
              {t("Al hacer doble clic en una celda de la tabla se copia su valor. Para editar una celda usa F2.")}
            </div>
            <Check checked={s.showRecursive} onChange={async (v) => { await applySettings({ showRecursive: v }); await reloadEntries(); }}>
              {t("Mostrar también los registros de los subgrupos")}
            </Check>
            <div style={{ marginTop: 12 }}>
              <button disabled={!active} onClick={changeMasterFlow}>{t("Cambiar contraseña maestra de la bóveda activa…")}</button>
            </div>
          </>
        )}

        {tab === "seguridad" && (
          <>
            <Field label={t("Pedir la contraseña maestra de nuevo después de")} hint={t("Inactividad sin usar el teclado ni el mouse. 0 = no bloquear por tiempo (máximo 24 horas).")}>
              <div className="row">
                <input type="text" inputMode="numeric" style={{ width: 90, flex: "none" }}
                  value={lockUnit === "h" ? String(Math.round((s.lockTimeoutMin / 60) * 10) / 10) : String(s.lockTimeoutMin)}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
                    const n = digits === "" ? 0 : Number(digits);
                    applySettings({ lockTimeoutMin: lockUnit === "h" ? Math.min(24, n) * 60 : Math.min(1440, n) });
                  }} />
                <select value={lockUnit} style={{ width: 120, flex: "none" }} onChange={(e) => setLockUnit(e.target.value as "m" | "h")} aria-label={t("Unidad de tiempo")}>
                  <option value="m">{t("minutos")}</option>
                  <option value="h">{t("horas")}</option>
                </select>
              </div>
              <div className="row" style={{ marginTop: 8, flexWrap: "wrap" }}>
                {[1, 5, 15, 30].map((m) => <button key={m} className="small" style={{ whiteSpace: "nowrap" }} onClick={() => { setLockUnit("m"); applySettings({ lockTimeoutMin: m }); }}>{t("{{n}} min", { n: m })}</button>)}
                {[1, 2, 4, 8].map((h) => <button key={`h${h}`} className="small" style={{ whiteSpace: "nowrap" }} onClick={() => { setLockUnit("h"); applySettings({ lockTimeoutMin: h * 60 }); }}>{t("{{n}} h", { n: h })}</button>)}
              </div>
              {s.lockTimeoutMin === 0 && (
                <div className="warn-text">{t("No es recomendable dejarlo en 0: ShhPass no se bloqueará solo por inactividad y tus contraseñas quedan al alcance de quien use el equipo. Activa al menos el bloqueo al bloquear Windows.")}</div>
              )}
            </Field>
            <Check checked={s.lockOnSessionLock} onChange={(v) => applySettings({ lockOnSessionLock: v })}>{t("Bloquear las bóvedas cuando se bloquea Windows (Win+L)")}</Check>
            <Check checked={s.lockOnSuspend} onChange={(v) => applySettings({ lockOnSuspend: v })}>{t("Bloquear al suspender o hibernar el equipo")}</Check>
            <Check checked={s.lockOnMinimize} onChange={(v) => applySettings({ lockOnMinimize: v })}>{t("Bloquear al minimizar la ventana")}</Check>
            <Check checked={s.autoSaveOnLock} onChange={(v) => applySettings({ autoSaveOnLock: v })}>{t("Guardar los cambios pendientes antes de bloquear")}</Check>
            <Field label={t("Borrar el portapapeles después de")} hint={t("0 = no borrar. KeePass usa 12 segundos.")}>
              <div className="row">
                <input type="number" min={0} max={600} style={{ width: 90 }} value={s.clipboardClearSec}
                  onChange={(e) => applySettings({ clipboardClearSec: num(e.target.value, 0, 600, 12) })} />
                <span>{t("segundos")}</span>
              </div>
            </Field>
          </>
        )}

        {tab === "apariencia" && (
          <>
            <div className="grid2">
              <Field label={t("Tema")}>
                <select value={s.theme} onChange={(e) => applySettings({ theme: e.target.value })}>
                  <optgroup label={t("Clásicos")}>
                    {themes.filter((t) => !t.group).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </optgroup>
                  <optgroup label={t("Inspirados en programas")}>
                    {themes.filter((t) => t.group === "app").map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </optgroup>
                </select>
              </Field>
              <Field label={t("Modo")}>
                <select value={s.mode} onChange={(e) => applySettings({ mode: e.target.value as any })}>
                  <option value="dark">{t("Oscuro")}</option>
                  <option value="light">{t("Claro")}</option>
                  <option value="system">{t("Seguir el sistema")}</option>
                </select>
              </Field>
              <Field label={t("Tamaño de letra ({{n}}px)", { n: s.fontSize })}>
                <input type="range" min={11} max={18} value={s.fontSize} onChange={(e) => applySettings({ fontSize: +e.target.value })} />
              </Field>
              <Field label={t("Alto de fila ({{n}}px)", { n: s.rowHeight })}>
                <input type="range" min={22} max={56} value={s.rowHeight} onChange={(e) => applySettings({ rowHeight: +e.target.value })} />
              </Field>
            </div>
            <div className="field-label" style={{ marginTop: 10 }}>
              {t("Colores del tema ({{mode}})", { mode: mode === "dark" ? t("oscuro") : t("claro") })}
            </div>
            <div className="palette">
              {(Object.keys(colorLabels) as (keyof Palette)[]).map((k) => (
                <label key={k} className="swatch">
                  <input type="color" value={palette[k]} onChange={(e) => setColor(k, e.target.value)} />
                  <span>{t(colorLabels[k])}</span>
                </label>
              ))}
            </div>
            <button style={{ marginTop: 10 }} onClick={() => {
              const o = { ...st().settings.overrides };
              delete o[okey];
              applySettings({ overrides: o });
            }}>{t("Restablecer colores de este tema")}</button>
          </>
        )}

        {tab === "etiquetas" && <TagsEditor />}

        {tab === "generador" && (
          <>
            <div className="notice">
              {t("El generador de contraseñas tiene su propio botón en la barra superior (Ctrl+G).")}
              <button style={{ marginLeft: 10 }} onClick={() => { close(undefined); openGenerator(false); }}><Icon name="dice" size={15} /> {t("Abrir generador")}</button>
            </div>
            <Field label={t("Longitud predeterminada")}>
              <input type="number" min={4} max={128} style={{ width: 90 }} value={s.genLength}
                onChange={(e) => applySettings({ genLength: num(e.target.value, 4, 128, 20) })} />
            </Field>
            <div className="row" style={{ flexWrap: "wrap" }}>
              <Check checked={s.genUpper} onChange={(v) => applySettings({ genUpper: v })}>A-Z</Check>
              <Check checked={s.genLower} onChange={(v) => applySettings({ genLower: v })}>a-z</Check>
              <Check checked={s.genDigits} onChange={(v) => applySettings({ genDigits: v })}>0-9</Check>
              <Check checked={s.genSymbols} onChange={(v) => applySettings({ genSymbols: v })}>!@#$</Check>
            </div>
            <Field label={t("Máximo de contraseñas en el historial")}>
              <input type="number" min={1} max={100} style={{ width: 90 }} value={s.historyLimit}
                onChange={(e) => applySettings({ historyLimit: num(e.target.value, 1, 100, 10) })} />
            </Field>
            <p className="muted">{t("El historial vive solo en memoria y se borra al bloquear la bóveda o cerrar la aplicación.")}</p>
          </>
        )}

        {tab === "atajos" && (
          <table className="shortcuts">
            <tbody>
              {shortcutList.map(([k, d]) => (
                <tr key={k}><td><kbd>{t(k)}</kbd></td><td>{t(d)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Dialog>
  );
}
