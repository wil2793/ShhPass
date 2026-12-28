import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { addIconFromFile } from "../actions";
import { useStore } from "../store";
import { Dialog, Icon } from "./ui";

interface P { vault: string; current: string | null; title: string; note?: string }

/** Biblioteca de íconos de la bóveda: elegir uno existente o subir una imagen nueva. */
export function IconPickerModal({ p, close }: { p: P; close: (v?: unknown) => void }) {
  const { t } = useTranslation();
  const icons = useStore((s) => s.icons[p.vault]) ?? {};
  const [selected, setSelected] = useState<string | null>(p.current);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const ids = Object.keys(icons);

  const upload = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    const id = await addIconFromFile(p.vault, f);
    setBusy(false);
    if (id) setSelected(id);
  };

  return (
    <Dialog title={p.title} onClose={() => close(undefined)} width={560}
      footer={<>
        <button onClick={() => close({ icon: null })} disabled={!p.current && !selected} style={{ marginRight: "auto" }}>{t("Quitar ícono")}</button>
        <button onClick={() => close(undefined)}>{t("Cancelar")}</button>
        <button className="primary" disabled={!selected} onClick={() => close({ icon: selected })}>{t("Usar este ícono")}</button>
      </>}>
      {p.note && <p className="muted" style={{ marginTop: 0 }}>{p.note}</p>}
      <div className="icon-grid" role="listbox" aria-label={t("Biblioteca de íconos")}>
        {ids.map((id) => (
          <button key={id} role="option" aria-selected={selected === id} className={`icon-cell ${selected === id ? "selected" : ""}`}
            onClick={() => setSelected(id)} onDoubleClick={() => close({ icon: id })}>
            <img src={icons[id]} alt="" />
          </button>
        ))}
        <button className="icon-cell add" onClick={() => file.current?.click()} disabled={busy} title={t("Subir imagen (PNG, JPG, SVG…)")}>
          <Icon name="upload" size={22} />
          <span>{busy ? "…" : t("Subir")}</span>
        </button>
      </div>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
      {!ids.length && <p className="muted">{t("La biblioteca está vacía. Sube una imagen: queda guardada en la bóveda para reutilizarla.")}</p>}
    </Dialog>
  );
}
