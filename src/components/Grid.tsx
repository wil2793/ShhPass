import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  connMissing, copyField, currentEntries, deleteSelected, duplicateSelected, editColumns, editEntry, hideReveal, newEntry, openEntryUrl, openNotes,
  quickRegenerate, revealPassword, setCell, setEntriesConn, setEntriesTag, setSort, testConnection, toggleRow,
} from "../actions";
import { ConnResult, ENGINES, EntryDto, GenOpts, api, connMessage, engineLabel } from "../api";
import { effectiveColumns, effectiveGroupIcon, ekey, entryTag, isAllView, patch, st, toast, useStore } from "../store";
import { ContextMenu, MenuItem } from "./ContextMenu";
import { DRAG_ENTRIES } from "./Sidebar";
import { Check, Icon } from "./ui";

type Special = "actions" | "icon";
interface Col { key: string; label: string; width: number; editable: boolean; field?: string; prot?: boolean; special?: Special }

const BASE_LEFT: Col[] = [
  { key: "title", label: /* i18n */ "Título", width: 220, editable: true, field: "Title" },
  { key: "tag", label: /* i18n */ "Etiqueta", width: 110, editable: false },
];
const BASE_RIGHT: Col[] = [
  { key: "user", label: /* i18n */ "Usuario", width: 150, editable: true, field: "UserName" },
  { key: "pass", label: /* i18n */ "Contraseña", width: 200, editable: true, field: "Password", prot: true },
  { key: "url", label: /* i18n */ "URL", width: 190, editable: true, field: "URL" },
  { key: "conn", label: /* i18n */ "Tipo de conexión", width: 170, editable: false },
  { key: "trust", label: /* i18n */ "Confiar cert.", width: 96, editable: false },
  { key: "notes", label: /* i18n */ "Notas", width: 200, editable: true, field: "Notes" },
];
const GUTTER = 74;
const HEAD_H = 28;
const DETAIL_H = 210;

function readableText(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#111111" : "#ffffff";
}

function cellText(e: EntryDto, c: Col): string {
  switch (c.key) {
    case "title": return e.title;
    case "user": return e.username;
    case "pass": return e.hasPassword ? "••••••••••" : "";
    case "url": return e.url;
    case "notes": return e.notes.replace(/\s*\n\s*/g, " ");
    case "group": return e.groupPath;
    case "mod": return e.modified ? e.modified.replace("T", " ").slice(0, 16) : "";
    default: {
      const f = e.fields[c.key.slice(2)];
      if (!f) return "";
      return f.p ? "••••••••" : f.v;
    }
  }
}

function lowerBound(tops: number[], y: number, n: number): number {
  let lo = 0, hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tops[mid + 1] <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function Grid() {
  const { t } = useTranslation();
  const entries = useStore((s) => s.entries);
  const sel = useStore((s) => s.sel);
  const cursorR = useStore((s) => s.cursorR);
  const cursorC = useStore((s) => s.cursorC);
  const active = useStore((s) => s.active);
  const trees = useStore((s) => s.trees);
  const groupSel = useStore((s) => s.groupSel);
  const search = useStore((s) => s.search);
  const sort = useStore((s) => s.sort);
  const widths = useStore((s) => s.colWidths);
  const rowH = useStore((s) => s.settings.rowHeight);
  const dblClickCopy = useStore((s) => s.settings.dblClickCopy);
  const icons = useStore((s) => s.icons);
  const tags = useStore((s) => s.tags);
  const reveal = useStore((s) => s.reveal);
  const expandedRows = useStore((s) => s.expandedRows);
  const showRecursive = useStore((s) => s.settings.showRecursive);
  const connTests = useStore((s) => s.connTests);

  const wrap = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [view, setView] = useState({ w: 900, h: 600 });
  const [editing, setEditing] = useState<{ r: number; c: number; value: string } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [quick, setQuick] = useState<string | null>(null);
  const typed = useRef({ buf: "", t: 0 });

  const searching = !!search && !!search.query.trim();
  // «Todos los registros»: como en una búsqueda, se muestra la carpeta y las columnas de todos
  const allMode = useStore((s) => isAllView(s));
  const wide = searching || allMode;

  const cols: Col[] = useMemo(() => {
    const w = (c: Col) => ({ ...c, label: t(c.label), width: widths[c.key] ?? c.width });
    const out: Col[] = [...BASE_LEFT.map(w), ...BASE_RIGHT.map(w)];
    if (wide) out.push({ key: "group", label: t("Carpeta"), width: widths.group ?? 200, editable: false });
    const custom: { name: string; prot: boolean }[] = [];
    const add = (name: string, prot: boolean) => { if (!custom.some((x) => x.name === name)) custom.push({ name, prot }); };
    if (!wide && active && groupSel[active]) {
      for (const c of effectiveColumns(trees[active] ?? [], groupSel[active])) add(c.name, c.protected);
    }
    if (wide || showRecursive) for (const e of entries) for (const [n, f] of Object.entries(e.fields)) add(n, f.p);
    for (const c of custom) {
      const key = `c:${c.name}`;
      out.push({ key, label: c.name, width: widths[key] ?? 160, editable: true, field: c.name, prot: c.prot });
    }
    out.push({ key: "mod", label: t("Modificado"), width: widths.mod ?? 150, editable: false });
    out.push({ key: "actions", label: t("Acciones"), width: 226, editable: false, special: "actions" });
    out.push({ key: "icon", label: "", width: Math.max(44, rowH + 14), editable: false, special: "icon" });
    return out;
  }, [widths, wide, active, trees, groupSel, entries, showRecursive, rowH, t]);

  const passCol = cols.findIndex((c) => c.key === "pass");
  const total = GUTTER + cols.reduce((a, c) => a + c.width, 0);
  const iconW = cols.find((c) => c.special === "icon")?.width ?? 0;
  const stickStyle = (c: Col): React.CSSProperties | undefined =>
    c.special === "actions" ? { position: "sticky", right: iconW } : c.special === "icon" ? { position: "sticky", right: 0 } : undefined;

  const expSet = useMemo(() => new Set(expandedRows), [expandedRows]);
  const tops = useMemo(() => {
    const t = new Array<number>(entries.length + 1);
    let y = 0;
    for (let i = 0; i < entries.length; i++) {
      t[i] = y;
      y += rowH + (expSet.has(ekey(entries[i])) ? DETAIL_H : 0);
    }
    t[entries.length] = y;
    return t;
  }, [entries, expSet, rowH]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setView({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Si la contraseña se oculta (tiempo, bloqueo, Esc), el menú rápido se cierra con ella.
  useEffect(() => {
    if (!reveal) setQuick(null);
  }, [reveal]);

  // La contraseña mostrada se oculta en cuanto el cursor sale de su celda.
  useEffect(() => {
    if (!reveal) return;
    const e = entries[cursorR];
    if (!e || ekey(e) !== reveal.key || cursorC !== passCol) {
      hideReveal();
      setQuick(null);
    }
  }, [cursorR, cursorC, reveal, entries, passCol]);

  /** Desplaza la tabla para que la celda (r, c) quede visible, en vertical y en horizontal. */
  const ensureVisible = (r: number, c?: number) => {
    const el = wrap.current;
    if (!el) return;
    const top = tops[r] ?? 0;
    const area = el.clientHeight - HEAD_H;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + rowH > el.scrollTop + area) el.scrollTop = top + rowH - area;
    const col = c !== undefined ? cols[c] : undefined;
    if (!col || col.special) return; // acciones e ícono están fijas a la derecha
    // Las columnas fijas de la derecha tapan parte del área: se descuentan del ancho visible
    const stickyW = cols.filter((x) => x.special).reduce((a, x) => a + x.width, 0);
    const left = GUTTER + cols.slice(0, c).reduce((a, x) => a + x.width, 0);
    const right = left + col.width;
    const visW = el.clientWidth - stickyW;
    if (left - GUTTER < el.scrollLeft) el.scrollLeft = Math.max(0, left - GUTTER);
    else if (right > el.scrollLeft + visW) el.scrollLeft = right - visW;
  };

  const setCursor = (r: number, c: number, mode: "single" | "extend" | "keep" = "single") => {
    const s = st();
    const n = s.entries.length;
    if (!n) return;
    r = Math.max(0, Math.min(n - 1, r));
    c = Math.max(0, Math.min(cols.length - 1, c));
    if (mode === "extend") {
      const [a, b] = [Math.min(s.anchor, r), Math.max(s.anchor, r)];
      patch({ cursorR: r, cursorC: c, sel: s.entries.slice(a, b + 1).map(ekey) });
    } else if (mode === "single") {
      patch({ cursorR: r, cursorC: c, anchor: r, sel: [ekey(s.entries[r])] });
    } else patch({ cursorR: r, cursorC: c });
    ensureVisible(r, c);
  };

  // Mostrar la contraseña no abre el generador: ese menú se abre con su botón (o con un segundo Enter).
  const revealAt = async (e: EntryDto) => {
    await revealPassword(e);
  };

  const tagCol = cols.findIndex((c) => c.key === "tag");

  /** Lista desplegable para cambiar la etiqueta del registro (o de todos los seleccionados). */
  const openTagMenu = (r: number, at?: { x: number; y: number }) => {
    const e = entries[r];
    if (!e) return;
    let pos = at;
    if (!pos) {
      ensureVisible(r, tagCol);
      const rect = wrap.current?.querySelector<HTMLElement>(`[data-cell="${r}:${tagCol}"]`)?.getBoundingClientRect();
      pos = rect ? { x: rect.left, y: rect.bottom } : { x: 300, y: 160 };
    }
    const targets = st().sel.includes(ekey(e)) ? currentEntries() : [e];
    const catalog = st().tags[e.vault] ?? [];
    const current = entryTag(e, catalog)?.name;
    const many = targets.length > 1;
    setMenu({
      x: pos.x, y: pos.y,
      items: [
        ...catalog.map((t): MenuItem => ({ label: t.name, color: t.color, checked: !many && current === t.name, onClick: () => setEntriesTag(targets, t.name) })),
        ...(catalog.length ? [{ separator: true, label: "" } as MenuItem] : []),
        { label: many ? t("Quitar etiqueta ({{n}} registros)", { n: targets.length }) : t("Sin etiqueta"), color: "", checked: !many && !current, onClick: () => setEntriesTag(targets, null) },
      ],
    });
  };

  const connCol = cols.findIndex((c) => c.key === "conn");
  const trustCol = cols.findIndex((c) => c.key === "trust");

  /** Registros afectados por un cambio rápido: los seleccionados si la fila es parte de la selección. */
  const targetsFor = (e: EntryDto) => (st().sel.includes(ekey(e)) ? currentEntries() : [e]);

  /** Lista desplegable para cambiar el tipo de conexión y el motor desde la tabla. */
  const openConnMenu = (r: number, at?: { x: number; y: number }) => {
    const e = entries[r];
    if (!e) return;
    let pos = at;
    if (!pos) {
      ensureVisible(r, connCol);
      const rect = wrap.current?.querySelector<HTMLElement>(`[data-cell="${r}:${connCol}"]`)?.getBoundingClientRect();
      pos = rect ? { x: rect.left, y: rect.bottom } : { x: 300, y: 160 };
    }
    const targets = targetsFor(e);
    const many = targets.length > 1;
    const isDb = e.conn.kind === "database";
    setMenu({
      x: pos.x, y: pos.y,
      items: [
        { label: many ? t("General ({{n}} registros)", { n: targets.length }) : t("General"), checked: !many && !isDb, onClick: () => setEntriesConn(targets, { kind: "general" }) },
        { separator: true, label: "" },
        ...ENGINES.map((en): MenuItem => ({
          label: t("Base de datos · {{engine}}", { engine: en.label }),
          checked: !many && isDb && e.conn.engine === en.id,
          onClick: () => setEntriesConn(targets, { kind: "database", engine: en.id }),
        })),
      ],
    });
  };

  /** Alterna «Confiar en el certificado» (solo registros de tipo Base de datos). */
  const toggleTrust = (e: EntryDto) => {
    if (e.conn.kind !== "database") return;
    const targets = targetsFor(e).filter((x) => x.conn.kind === "database");
    setEntriesConn(targets, { trustCert: !e.conn.trustCert });
  };

  /**
   * Copia el valor de la celda (opción «Doble clic copia la propiedad»). Los campos del registro
   * se copian desde el núcleo, así las contraseñas no pasan por la interfaz y el portapapeles se
   * limpia solo. Devuelve false si la celda no tiene un valor que copiar.
   */
  const copyCell = (e: EntryDto, c: Col): boolean => {
    if (c.special || c.key === "conn" || c.key === "trust") return false;
    if (c.field) {
      const empty =
        (c.key === "pass" && !e.hasPassword) ||
        (c.key === "c:" + c.field && (!e.fields[c.field] || (!e.fields[c.field].p && !e.fields[c.field].v))) ||
        (!c.key.startsWith("c:") && c.key !== "pass" && !cellText(e, c));
      if (empty) { toast(t("«{{label}}» está vacío", { label: c.label }), "info"); return true; }
      void copyField(e, c.field, c.label);
      return true;
    }
    const text = c.key === "tag" ? entryTag(e, st().tags[e.vault])?.name ?? "" : c.key === "mod" ? e.modified?.replace("T", " ") ?? "" : cellText(e, c);
    if (!text) return false;
    api.copyText(text).then(() => toast(t("{{label}} copiado", { label: c.label }), "ok")).catch((err) => toast(String(err), "error"));
    return true;
  };

  const startEdit = (r: number, c: number) => {
    const e = entries[r];
    const col = cols[c];
    if (!e || !col?.editable) return;
    let value = "";
    if (col.key === "title") value = e.title;
    else if (col.key === "user") value = e.username;
    else if (col.key === "url") value = e.url;
    else if (col.key === "notes") value = e.notes;
    else if (col.key.startsWith("c:") && !col.prot) value = e.fields[col.field!]?.v ?? "";
    hideReveal();
    setQuick(null);
    setEditing({ r, c, value });
  };

  const commit = async () => {
    if (!editing) return;
    const { r, c, value } = editing;
    setEditing(null);
    wrap.current?.focus();
    const e = entries[r];
    const col = cols[c];
    if (!e || !col?.field) return;
    if ((col.key === "pass" || (col.prot && col.key.startsWith("c:"))) && value === "") return; // no borra secretos por accidente
    await setCell(e, col.field, value, !!col.prot);
  };

  const onKeyDown = (ev: React.KeyboardEvent) => {
    if (editing) return;
    const s = st();
    const n = s.entries.length;
    const r = s.cursorR, c = s.cursorC;
    const shift = ev.shiftKey;
    const mode = shift ? "extend" : "single";
    const nav = (nr: number, nc: number) => { ev.preventDefault(); setCursor(nr, nc, mode); };
    const cur = s.entries[r];
    if (ev.altKey && (ev.key === "ArrowDown" || ev.key === "ArrowUp") && cur) {
      ev.preventDefault();
      return toggleRow(cur, ev.key === "ArrowDown");
    }
    switch (ev.key) {
      case "ArrowDown": return nav(r + 1, c);
      case "ArrowUp": return nav(r - 1, c);
      case "ArrowRight": return nav(r, c + 1);
      case "ArrowLeft": return nav(r, c - 1);
      case "PageDown": return nav(r + Math.max(1, Math.floor((view.h - HEAD_H) / rowH) - 1), c);
      case "PageUp": return nav(r - Math.max(1, Math.floor((view.h - HEAD_H) / rowH) - 1), c);
      case "Home": return ev.ctrlKey ? nav(0, 0) : nav(r, 0);
      case "End": return ev.ctrlKey ? nav(n - 1, cols.length - 1) : nav(r, cols.length - 1);
      case "Tab":
        ev.preventDefault();
        if (shift) return c > 0 ? setCursor(r, c - 1, "keep") : setCursor(r - 1, cols.length - 1);
        return c < cols.length - 1 ? setCursor(r, c + 1, "keep") : setCursor(r + 1, 0);
      case "Enter":
        ev.preventDefault();
        if (!cur) return;
        if (c === passCol) {
          // Enter sobre la contraseña la muestra; un segundo Enter abre el generador rápido
          if (s.reveal?.key === ekey(cur)) return setQuick(ekey(cur));
          return void revealAt(cur);
        }
        if (c === tagCol) return openTagMenu(r);
        if (c === connCol) return openConnMenu(r);
        if (c === trustCol) return toggleTrust(cur);
        return void editEntry(cur);
      case " ":
        if (cur && c === trustCol) { ev.preventDefault(); return toggleTrust(cur); }
        if (cur && c === connCol) { ev.preventDefault(); return openConnMenu(r); }
        break;
      case "F2": ev.preventDefault(); return startEdit(r, c);
      case "Delete": ev.preventDefault(); return void deleteSelected();
      case "Escape": if (st().reveal) { ev.preventDefault(); hideReveal(); setQuick(null); } return;
      case "ContextMenu": ev.preventDefault(); return;
    }
    if (ev.ctrlKey && !ev.altKey && ev.key.toLowerCase() === "a") {
      ev.preventDefault();
      patch({ sel: s.entries.map(ekey) });
      return;
    }
    // Búsqueda incremental por título
    if (ev.key.length === 1 && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      ev.preventDefault();
      const now = Date.now();
      const t = typed.current;
      t.buf = now - t.t > 900 ? ev.key.toLowerCase() : t.buf + ev.key.toLowerCase();
      t.t = now;
      const start = t.buf.length === 1 ? r + 1 : r;
      for (let i = 0; i < n; i++) {
        const idx = (start + i) % n;
        if (s.entries[idx].title.toLowerCase().startsWith(t.buf)) return setCursor(idx, c);
      }
    }
  };

  const onCellDown = (ev: React.MouseEvent, r: number, c: number) => {
    if (ev.button === 2) {
      if (!st().sel.includes(ekey(entries[r]))) setCursor(r, c);
      else patch({ cursorR: r, cursorC: c });
      return;
    }
    const s = st();
    if (ev.shiftKey) setCursor(r, c, "extend");
    else if (ev.ctrlKey) {
      const k = ekey(entries[r]);
      patch({ cursorR: r, cursorC: c, anchor: r, sel: s.sel.includes(k) ? s.sel.filter((x) => x !== k) : [...s.sel, k] });
    } else if (s.sel.length > 1 && s.sel.includes(ekey(entries[r]))) patch({ cursorR: r, cursorC: c });
    else setCursor(r, c);
    patch({ focus: "grid" });
    // Clic sobre la contraseña: la muestra
    if (c === passCol && !ev.shiftKey && !ev.ctrlKey) revealAt(entries[r]);
    // Clic sobre la etiqueta: lista desplegable
    if (c === tagCol && !ev.shiftKey && !ev.ctrlKey) {
      const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
      openTagMenu(r, { x: rect.left, y: rect.bottom });
    }
    // Clic sobre el tipo de conexión: lista desplegable
    if (c === connCol && !ev.shiftKey && !ev.ctrlKey) {
      const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
      openConnMenu(r, { x: rect.left, y: rect.bottom });
    }
  };

  const rowMenu = (ev: React.MouseEvent, r: number) => {
    ev.preventDefault();
    const e = entries[r];
    if (!e) return;
    const open = expSet.has(ekey(e));
    setMenu({
      x: ev.clientX, y: ev.clientY,
      items: [
        { label: t("Editar registro…"), hint: "Enter", onClick: () => editEntry(e) },
        { label: open ? t("Contraer detalle") : t("Ver detalle completo"), hint: open ? "Alt+↑" : "Alt+↓", onClick: () => toggleRow(e) },
        { label: t("Ver notas"), onClick: () => openNotes(e) },
        { separator: true, label: "" },
        { label: t("Copiar usuario"), hint: "Ctrl+B", onClick: () => copyField(e, "UserName", t("Usuario")) },
        { label: t("Copiar contraseña"), hint: "Ctrl+C", onClick: () => copyField(e, "Password", t("Contraseña")) },
        { label: t("Copiar URL"), hint: "Ctrl+Alt+U", onClick: () => copyField(e, "URL", t("URL")), disabled: !e.url },
        { label: t("Abrir URL"), hint: "Ctrl+U", onClick: () => openEntryUrl(e), disabled: !e.url },
        ...(e.conn.kind === "database"
          ? [{ label: t("Probar conexión"), hint: "Ctrl+T", onClick: () => testConnection(e), disabled: connMissing(e).length > 0 } as MenuItem]
          : []),
        { separator: true, label: "" },
        { label: t("Duplicar"), hint: "Ctrl+K", onClick: duplicateSelected },
        { label: t("Nuevo registro"), hint: "Ctrl+N", onClick: newEntry },
        { label: t("Columnas del grupo…"), onClick: editColumns },
        { separator: true, label: "" },
        { label: t("Eliminar"), hint: t("Supr"), onClick: deleteSelected, danger: true },
      ],
    });
  };

  const startResize = (ev: React.MouseEvent, col: Col) => {
    ev.stopPropagation();
    ev.preventDefault();
    const x0 = ev.clientX, w0 = col.width;
    const move = (m: MouseEvent) => patch({ colWidths: { ...st().colWidths, [col.key]: Math.max(60, w0 + m.clientX - x0) } });
    const up = () => { window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const selSet = useMemo(() => new Set(sel), [sel]);
  const n = entries.length;
  const first = Math.max(0, lowerBound(tops, scrollTop, n) - 4);
  const last = Math.min(n, lowerBound(tops, scrollTop + view.h, n) + 5);

  const watermark = !wide && active ? icons[active]?.[effectiveGroupIcon(trees[active], groupSel[active]) ?? ""] : undefined;
  const stop = (e: React.MouseEvent) => e.stopPropagation();

  const renderCell = (e: EntryDto, c: Col, r: number, ci: number) => {
    const isCur = r === cursorR && ci === cursorC;
    if (editing && editing.r === r && editing.c === ci) {
      return (
        <input
          className="cell-input" autoFocus type={c.prot ? "password" : "text"} placeholder={c.prot ? t("Nuevo valor…") : ""}
          value={editing.value}
          onChange={(ev) => setEditing({ ...editing, value: ev.target.value })}
          onBlur={commit}
          onKeyDown={(ev) => {
            ev.stopPropagation();
            if (ev.key === "Enter") commit();
            else if (ev.key === "Escape") { setEditing(null); wrap.current?.focus(); }
          }}
        />
      );
    }
    if (c.special === "actions") {
      return (
        <div className="actions">
          <button className="act" title={t("Copiar usuario (Ctrl+B)")} disabled={!e.username} onMouseDown={stop} onClick={() => copyField(e, "UserName", t("Usuario"))}><Icon name="user" size={15} /></button>
          <button className="act" title={t("Copiar contraseña (Ctrl+C)")} disabled={!e.hasPassword} onMouseDown={stop} onClick={() => copyField(e, "Password", t("Contraseña"))}><Icon name="key" size={15} /></button>
          <button className="act" title={t("Copiar URL (Ctrl+Alt+U)")} disabled={!e.url} onMouseDown={stop} onClick={() => copyField(e, "URL", t("URL"))}><Icon name="link" size={15} /></button>
          <button className={`act ${e.notes ? "has" : ""}`} title={t("Ver notas")} onMouseDown={stop} onClick={() => openNotes(e)}><Icon name="note" size={15} /></button>
          <ConnButton e={e} state={connTests[ekey(e)]} />
          <button className="act" title={t("Editar (Enter)")} onMouseDown={stop} onClick={() => editEntry(e)}><Icon name="edit" size={15} /></button>
        </div>
      );
    }
    if (c.special === "icon") {
      const src = e.icon ? icons[e.vault]?.[e.icon] : undefined;
      return src ? <img className="row-icon" src={src} alt="" style={{ height: rowH - 6 }} /> : null;
    }
    if (c.key === "conn") {
      const db = e.conn.kind === "database";
      return (
        <>
          <span className={`conn-cell ${db ? "db" : "general"}`}>
            {db && <Icon name="db" size={14} />}
            {db ? (e.conn.engine ? engineLabel(e.conn.engine) : t("Base de datos · elige motor")) : t("General")}
          </span>
          {isCur && <span className="cell-caret" aria-hidden>▾</span>}
        </>
      );
    }
    if (c.key === "trust") {
      if (e.conn.kind !== "database") return <span className="muted tag-empty" style={{ margin: "0 auto" }}>—</span>;
      return (
        <span className="trust-cell">
          <input type="checkbox" checked={e.conn.trustCert} aria-label={t("Confiar en el certificado del servidor")}
            title={t("Confiar en el certificado del servidor (Enter o Espacio)")} tabIndex={-1}
            onMouseDown={(ev) => ev.stopPropagation()}
            onChange={() => toggleTrust(e)} />
        </span>
      );
    }
    if (c.key === "tag") {
      const t = entryTag(e, tags[e.vault]);
      return (
        <>
          {t ? <span className="pill" style={{ background: t.color, color: readableText(t.color) }}>{t.name}</span> : <span className="muted tag-empty">—</span>}
          {isCur && <span className="tag-caret" aria-hidden>▾</span>}
        </>
      );
    }
    if (c.key === "pass" && reveal && reveal.key === ekey(e) && isCur) {
      return (
        <>
          <span className="mono revealed" data-passcell={ekey(e)}>{reveal.value || t("(vacía)")}</span>
          <button className="act gen-btn" title={t("Generar una contraseña nueva")} onMouseDown={stop} onClick={() => setQuick(ekey(e))}><Icon name="dice" size={15} /></button>
        </>
      );
    }
    return <span className="ctext">{cellText(e, c)}</span>;
  };

  const quickEntry = quick ? entries.find((x) => ekey(x) === quick) : undefined;

  return (
    <div className="grid-outer">
      {watermark && <img className="watermark" src={watermark} alt="" />}
      <div
        className="grid-wrap"
        id="grid"
        ref={wrap}
        tabIndex={0}
        role="grid"
        aria-rowcount={n}
        aria-colcount={cols.length}
        onKeyDown={onKeyDown}
        onFocus={() => patch({ focus: "grid" })}
        onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
      >
        <div style={{ width: total }}>
          <div className="grid-head" style={{ height: HEAD_H }} role="row">
            <div className="hcell gutter" style={{ width: GUTTER }}>#</div>
            {cols.map((c) => (
              <div key={c.key} className={`hcell ${c.special ? "stick" : ""}`} style={{ width: c.width, ...stickStyle(c) }} role="columnheader"
                onClick={() => !c.special && setSort(c.key)} title={c.special ? undefined : t("Clic para ordenar")}>
                {c.special === "icon" && <button className="act" onClick={editColumns} title={t("Agregar o quitar columnas del grupo")}><Icon name="plus" size={15} /></button>}
                <span className="hlabel">{c.label}</span>
                {sort?.key === c.key && <span className="sortmark">{sort.dir === 1 ? "▲" : "▼"}</span>}
                <span className="resizer" onMouseDown={(e) => startResize(e, c)} onClick={(e) => e.stopPropagation()} />
              </div>
            ))}
          </div>

          <div style={{ position: "relative", height: tops[n] ?? 0 }}>
            {entries.slice(first, last).map((e, i) => {
              const r = first + i;
              const selected = selSet.has(ekey(e));
              const open = expSet.has(ekey(e));
              const tag = entryTag(e, tags[e.vault]);
              const iconSrc = e.icon ? icons[e.vault]?.[e.icon] : undefined;
              return (
                <div key={ekey(e)} className="rowblock" style={{ top: tops[r], height: rowH + (open ? DETAIL_H : 0), width: total }}>
                  <div
                    role="row"
                    aria-selected={selected}
                    aria-expanded={open}
                    className={`grow ${selected ? "sel" : ""} ${r % 2 ? "alt" : ""} ${e.expired ? "expired" : ""} ${tag ? "tagged" : ""}`}
                    style={{ height: rowH, ["--tag" as string]: tag?.color }}
                    draggable
                    onDragStart={(ev) => {
                      const keys = selSet.has(ekey(e)) ? currentEntries() : [e];
                      ev.dataTransfer.setData(DRAG_ENTRIES, JSON.stringify({ vault: e.vault, ids: keys.map((k) => k.id) }));
                      ev.dataTransfer.effectAllowed = "move";
                    }}
                    onContextMenu={(ev) => rowMenu(ev, r)}
                  >
                    <div className="gcell gutter" style={{ width: GUTTER }}
                      onMouseDown={(ev) => { if (ev.button === 0) { ev.shiftKey ? setCursor(r, cursorC, "extend") : setCursor(r, cursorC); } }}>
                      <button className="exp" aria-label={open ? t("Contraer detalle") : t("Ver detalle completo")} title={open ? t("Contraer (Alt+↑)") : t("Ver detalle completo (Alt+↓)")}
                        onMouseDown={stop} onClick={() => toggleRow(e)}>{open ? "−" : "+"}</button>
                      <span>{r + 1}</span>
                    </div>
                    {cols.map((c, ci) => {
                      const isCur = r === cursorR && ci === cursorC;
                      return (
                        <div key={c.key} role="gridcell" aria-selected={isCur}
                          data-cell={`${r}:${ci}`}
                          className={`gcell ${isCur ? "cur" : ""} ${c.key === "pass" ? "mono" : ""} ${c.special ? "stick" : ""}`} style={{ width: c.width, ...stickStyle(c) }}
                          onMouseDown={(ev) => onCellDown(ev, r, ci)}
                          onDoubleClick={() => {
                            if (dblClickCopy && copyCell(e, c)) return;
                            if (c.editable) startEdit(r, ci);
                            else if (ci !== tagCol && ci !== connCol && ci !== trustCol && !c.special) editEntry(e);
                          }}>
                          {renderCell(e, c, r, ci)}
                        </div>
                      );
                    })}
                  </div>
                  {open && <Detail e={e} width={view.w} iconSrc={iconSrc} tagColor={tag?.color} tagName={tag?.name} />}
                </div>
              );
            })}
          </div>
          {n === 0 && (
            <div className="empty">{searching ? t("Sin resultados.") : t("No hay registros en este grupo. Pulsa Ctrl+N para crear uno.")}</div>
          )}
        </div>
        {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => { setMenu(null); wrap.current?.focus(); }} />}
      </div>
      {quickEntry && (
        <QuickGen entry={quickEntry} onClose={(refocus) => { setQuick(null); if (refocus) wrap.current?.focus(); }} />
      )}
    </div>
  );
}

/** Menú rápido bajo la celda de contraseña: Enter genera una nueva, la guarda y la oculta. */
function QuickGen({ entry, onClose }: { entry: EntryDto; onClose: (refocus: boolean) => void }) {
  const { t } = useTranslation();
  const s = useStore((x) => x.settings);
  const [opts, setOpts] = useState<GenOpts>({ length: s.genLength, upper: s.genUpper, lower: s.genLower, digits: s.genDigits, symbols: s.genSymbols });
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const cell = document.querySelector<HTMLElement>(`[data-passcell="${CSS.escape(ekey(entry))}"]`)?.closest(".gcell");
    const r = cell?.getBoundingClientRect();
    if (r) setPos({ left: Math.min(r.left, window.innerWidth - 320), top: Math.min(r.bottom + 4, window.innerHeight - 260) });
    else setPos({ left: 320, top: 160 });
  }, [entry]);

  useEffect(() => {
    btn.current?.focus();
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose(false);
    };
    window.addEventListener("mousedown", down, true);
    return () => window.removeEventListener("mousedown", down, true);
  }, [pos !== null]);

  const set = (p: Partial<GenOpts>) => {
    const n = { ...opts, ...p };
    if (n.upper || n.lower || n.digits || n.symbols) setOpts(n);
  };
  const go = async () => {
    if (busy) return;
    setBusy(true);
    await quickRegenerate(entry, opts);
    setBusy(false);
    onClose(true);
  };

  if (!pos) return null;
  return createPortal(
    <div
      className="quickgen" ref={ref} style={{ left: pos.left, top: pos.top }} role="dialog" aria-label={t("Generar contraseña nueva")}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") { e.preventDefault(); hideReveal(); onClose(true); }
        else if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "BUTTON") { e.preventDefault(); go(); }
      }}
    >
      <div className="muted" style={{ marginBottom: 6 }}>{t("Generar contraseña nueva para «{{title}}»", { title: entry.title || t("registro") })}</div>
      <label className="gen-len">
        <span>{t("Longitud")}</span>
        <input type="range" min={4} max={128} value={opts.length} onChange={(e) => set({ length: +e.target.value })} />
        <input type="number" min={4} max={128} value={opts.length} onChange={(e) => set({ length: Math.min(128, Math.max(4, +e.target.value || 4)) })} />
      </label>
      <div className="gen-checks" style={{ margin: "6px 0 10px" }}>
        <Check checked={opts.upper} onChange={(v) => set({ upper: v })}>A-Z</Check>
        <Check checked={opts.lower} onChange={(v) => set({ lower: v })}>a-z</Check>
        <Check checked={opts.digits} onChange={(v) => set({ digits: v })}>0-9</Check>
        <Check checked={opts.symbols} onChange={(v) => set({ symbols: v })}>!@#$</Check>
      </div>
      <div className="row">
        <button ref={btn} className="primary" onClick={go} disabled={busy}><Icon name="dice" size={15} /> {t("Generar y reemplazar (Enter)")}</button>
        <button onClick={() => { hideReveal(); onClose(true); }}>{t("Cerrar")}</button>
      </div>
      <div className="muted" style={{ marginTop: 6, fontSize: "0.88em" }}>{t("La nueva contraseña se guarda oculta. Vuelve a hacer clic o Enter en la celda para verla.")}</div>
    </div>,
    document.body,
  );
}

/** Detalle completo del registro (se despliega bajo la fila con «+»). */
function Detail({ e, width, iconSrc, tagColor, tagName }: { e: EntryDto; width: number; iconSrc?: string; tagColor?: string; tagName?: string }) {
  const { t } = useTranslation();
  const [pw, setPw] = useState<string | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const showPw = async () => {
    if (pw !== null) return setPw(null);
    try {
      const s = await api.secrets(e.vault, e.id);
      setPw(s.password);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setPw(null), 15000);
    } catch { /* se informa en otras vías */ }
  };
  const dt = (v: string | null) => (v ? v.replace("T", " ").slice(0, 16) : "—");
  const custom = Object.entries(e.fields);
  const ct = useStore((s) => s.connTests[ekey(e)]);
  const missing = connMissing(e);
  const Item = ({ k, children }: { k: string; children: React.ReactNode }) => (
    <div className="d-item"><div className="d-key">{k}</div><div className="d-val">{children}</div></div>
  );
  return (
    <div className="detail" style={{ height: DETAIL_H, width: Math.max(320, width) }}>
      <div className="detail-cols">
        <div className="detail-grid">
          <Item k={t("Título")}>{e.title || "—"}</Item>
          <Item k={t("Usuario")}>{e.username || "—"}</Item>
          <Item k={t("Contraseña")}>
            <span className="mono">{pw !== null ? pw || t("(vacía)") : e.hasPassword ? "••••••••••" : "—"}</span>
            {e.hasPassword && <button className="act" title={pw !== null ? t("Ocultar") : t("Mostrar 15 s")} onClick={showPw}><Icon name="eye" size={14} /></button>}
          </Item>
          <Item k={t("URL")}>{e.url ? <a href="#" onClick={(ev) => { ev.preventDefault(); openEntryUrl(e); }}>{e.url}</a> : "—"}</Item>
          <Item k={t("Etiqueta")}>
            {tagName ? <span className="pill" style={{ background: tagColor, color: readableText(tagColor!) }}>{tagName}</span> : "—"}
            {e.tags.filter((t) => t !== tagName).map((t) => <span key={t} className="pill plain">{t}</span>)}
          </Item>
          <Item k={t("Carpeta")}>{e.groupPath || t("(raíz)")}</Item>
          <Item k={t("Tipo de conexión")}>{e.conn.kind === "database" ? t("Base de datos · {{engine}}", { engine: e.conn.engine ? engineLabel(e.conn.engine) : t("sin motor") }) : t("General")}</Item>
          <Item k={t("Creado")}>{dt(e.created)}</Item>
          <Item k={t("Modificado")}>{dt(e.modified)}</Item>
          <Item k={t("Expira")}>{e.expires ? <span className={e.expired ? "danger-text" : ""}>{dt(e.expires)}{e.expired ? ` ${t("(vencido)")}` : ""}</span> : t("No")}</Item>
          {custom.map(([k, f]) => <Item key={k} k={k}>{f.p ? "••••••••" : f.v || "—"}</Item>)}
        </div>
        <div className="detail-notes">
          {e.conn.kind === "database" && (
            <div className="detail-conn">
              <button className="small" onClick={() => testConnection(e)} disabled={ct?.running || missing.length > 0}
                title={missing.length ? t("Falta: {{list}}", { list: missing.join(", ") }) : t("Un intento de inicio de sesión")}>
                <Icon name="plug" size={14} /> {ct?.running ? t("Probando…") : t("Probar conexión")}
              </button>
              <span className={ct?.result ? (ct.result.ok ? "ok-text" : "danger-text") : "muted"}>
                {missing.length ? t("Falta: {{list}}", { list: missing.join(", ") }) : ct?.result ? connMessage(ct.result as ConnResult) : t("Sin probar")}
              </span>
            </div>
          )}
          <div className="d-key">{t("Notas")}</div>
          <pre>{e.notes || "—"}</pre>
        </div>
      </div>
      {iconSrc && <img className="detail-icon" src={iconSrc} alt="" />}
    </div>
  );
}

/** Botón de la columna de acciones: solo se habilita en registros de tipo Base de datos completos. */
function ConnButton({ e, state }: { e: EntryDto; state?: { running: boolean; result?: { ok: boolean; message: string } } }) {
  const { t } = useTranslation();
  const missing = connMissing(e);
  const isDb = e.conn.kind === "database";
  const cls = state?.running ? "running" : state?.result ? (state.result.ok ? "pass" : "fail") : "";
  const title = !isDb
    ? t("Probar conexión: disponible en registros de tipo «Base de datos»")
    : missing.length
      ? t("Probar conexión · Falta: {{list}}", { list: missing.join(", ") })
      : state?.running
        ? t("Probando…")
        : state?.result
          ? t("{{message}} (clic para probar de nuevo)", { message: connMessage(state.result as ConnResult) })
          : t("Probar inicio de sesión en {{engine}} (Ctrl+T)", { engine: engineLabel(e.conn.engine) });
  return (
    <button className={`act conn ${cls}`} title={title} disabled={!isDb || missing.length > 0 || state?.running}
      onMouseDown={(ev) => ev.stopPropagation()} onClick={() => testConnection(e)}>
      <Icon name="plug" size={15} />
    </button>
  );
}