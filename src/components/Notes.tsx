import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { setCell } from "../actions";
import { EntryDto } from "../api";
import { ekey, patch, useStore } from "../store";
import { Dialog, Icon } from "./ui";

function NotesEditor({ entry, rows }: { entry: EntryDto; rows?: number }) {
  const { t } = useTranslation();
  const [text, setText] = useState(entry.notes);
  const key = ekey(entry);
  useEffect(() => setText(entry.notes), [key, entry.notes]);
  const dirty = text !== entry.notes;
  const save = async () => {
    if (dirty) await setCell(entry, "Notes", text, false);
  };
  return (
    <>
      <textarea
        className="notes-text"
        rows={rows}
        value={text}
        placeholder={t("Sin notas. Escribe aquí para agregarlas.")}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "s" && e.ctrlKey) { e.preventDefault(); save(); }
        }}
      />
      <div className="row" style={{ marginTop: 8 }}>
        <span className="muted" style={{ marginRight: "auto" }}>{dirty ? t("Cambios sin guardar") : t("Guardado")}</span>
        <button onClick={() => setText(entry.notes)} disabled={!dirty}>{t("Descartar")}</button>
        <button className="primary" onClick={save} disabled={!dirty}>{t("Guardar notas")}</button>
      </div>
    </>
  );
}

/** Panel lateral derecho: sigue al registro seleccionado mientras esté abierto. */
export function NotesPanel() {
  const { t } = useTranslation();
  const entries = useStore((s) => s.entries);
  const cursorR = useStore((s) => s.cursorR);
  const open = useStore((s) => s.notesOpen);
  const wide = useStore((s) => s.wide);
  const e = entries[cursorR];
  if (!open || !wide) return null;
  return (
    <aside className="notes-panel" aria-label={t("Notas del registro")}>
      <div className="notes-head">
        <Icon name="note" size={16} />
        <span className="notes-title">{e ? e.title || t("(sin título)") : t("Notas")}</span>
        <button className="icon-btn" title={t("Cerrar notas")} onClick={() => patch({ notesOpen: false })}><Icon name="close" /></button>
      </div>
      {e ? <NotesEditor entry={e} /> : <div className="muted">{t("Selecciona un registro.")}</div>}
    </aside>
  );
}

/** Versión en modal para ventanas angostas. */
export function NotesModal({ p, close }: { p: { entry: EntryDto }; close: (v?: unknown) => void }) {
  const { t } = useTranslation();
  const live = useStore((s) => s.entries.find((x) => ekey(x) === ekey(p.entry))) ?? p.entry;
  return (
    <Dialog title={t("Notas: {{title}}", { title: live.title || t("(sin título)") })} onClose={() => close(undefined)} width={520}
      footer={<button onClick={() => close(undefined)}>{t("Cerrar")}</button>}>
      <NotesEditor entry={live} rows={12} />
    </Dialog>
  );
}
