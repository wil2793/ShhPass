import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { GenOpts, api, errText } from "../api";
import { patch, st, toast, useStore } from "../store";
import { Check, Dialog, Icon } from "./ui";

interface Slot { value: string; locked: boolean }
const COUNT = 10;
const DEFAULTS: GenOpts = { length: 20, upper: true, lower: true, digits: true, symbols: true };

export function GeneratorPanel({ pick, onPick }: { pick?: boolean; onPick?: (v: string) => void }) {
  const { t } = useTranslation();
  const settings = useStore((s) => s.settings);
  const history = useStore((s) => s.genHistory);
  const [opts, setOpts] = useState<GenOpts>({
    length: settings.genLength, upper: settings.genUpper, lower: settings.genLower,
    digits: settings.genDigits, symbols: settings.genSymbols,
  });
  const [slots, setSlots] = useState<Slot[]>(Array.from({ length: COUNT }, () => ({ value: "", locked: false })));
  const [tick, setTick] = useState(0);
  const token = useRef(0);
  const slotsRef = useRef(slots);
  slotsRef.current = slots;

  // Regenera en tiempo real al cambiar la configuración; las contraseñas marcadas no cambian.
  useEffect(() => {
    const my = ++token.current;
    api.generate(opts, COUNT)
      .then((list) => {
        if (my !== token.current) return;
        setSlots(slotsRef.current.map((s, i) => (s.locked ? s : { value: list[i] ?? "", locked: false })));
      })
      .catch((e) => toast(errText(e), "error"));
  }, [opts, tick]);

  const setOpt = (patchOpts: Partial<GenOpts>) => {
    const next = { ...opts, ...patchOpts };
    if (!next.upper && !next.lower && !next.digits && !next.symbols) return; // al menos un grupo
    setOpts(next);
  };

  const remember = (value: string) => {
    const limit = Math.max(1, st().settings.historyLimit);
    const h = st().genHistory.filter((x) => x.value !== value);
    patch({ genHistory: [{ value, at: Date.now() }, ...h].slice(0, limit) });
  };

  const choose = async (i: number) => {
    const s = slots[i];
    if (!s.value) return;
    try {
      await api.copyText(s.value);
    } catch (e) {
      toast(errText(e), "error");
    }
    if (!s.locked) {
      remember(s.value);
      const next = slots.map((x, j) => (j === i ? { ...x, locked: true } : x));
      if (next.every((x) => x.locked)) {
        toast(t("Alcanzaste el límite de 10 opciones: se generó un lote nuevo"), "info");
        setSlots(next.map(() => ({ value: "", locked: false })));
        setTick((t) => t + 1);
      } else setSlots(next);
    }
    toast(t("Contraseña copiada"), "ok");
  };

  const reset = () => {
    setSlots(Array.from({ length: COUNT }, () => ({ value: "", locked: false })));
    setOpts(DEFAULTS);
    setTick((t) => t + 1);
  };

  const copyAgain = async (v: string) => {
    try {
      await api.copyText(v);
      toast(t("Copiada de nuevo"), "ok");
    } catch (e) {
      toast(errText(e), "error");
    }
  };

  return (
    <div className="gen">
      <div className="gen-controls">
        <label className="gen-len">
          <span>{t("Longitud")}</span>
          <input type="range" min={4} max={128} value={opts.length} onChange={(e) => setOpt({ length: +e.target.value })} />
          <input type="number" min={4} max={128} value={opts.length}
            onChange={(e) => setOpt({ length: Math.min(128, Math.max(4, +e.target.value || 4)) })} />
        </label>
        <div className="gen-checks">
          <Check checked={opts.upper} onChange={(v) => setOpt({ upper: v })}>A-Z</Check>
          <Check checked={opts.lower} onChange={(v) => setOpt({ lower: v })}>a-z</Check>
          <Check checked={opts.digits} onChange={(v) => setOpt({ digits: v })}>0-9</Check>
          <Check checked={opts.symbols} onChange={(v) => setOpt({ symbols: v })}>!@#$</Check>
        </div>
        <div className="row">
          <button onClick={() => setTick((t) => t + 1)} title={t("Genera de nuevo las opciones sin marcar")}><Icon name="refresh" /> {t("Regenerar")}</button>
          <button onClick={reset} title={t("Longitud 20, los 4 grupos y todas las opciones desmarcadas")}>{t("Reestablecer")}</button>
        </div>
      </div>

      <div className="gen-list" role="listbox" aria-label={t("Opciones de contraseña")}>
        {slots.map((s, i) => (
          <div key={i} role="option" aria-selected={s.locked} tabIndex={0}
            className={`gen-item ${s.locked ? "locked" : ""}`}
            onClick={() => choose(i)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), choose(i))}>
            <span className="gen-mark">{s.locked ? <Icon name="check" /> : i + 1}</span>
            <span className="mono gen-val">{s.value}</span>
            {pick && s.value && (
              <button className="small" onClick={(e) => { e.stopPropagation(); onPick?.(s.value); }}>{t("Usar")}</button>
            )}
          </div>
        ))}
      </div>
      <div className="muted gen-hint">{t("Haz clic en una opción para marcarla, copiarla y guardarla en el historial. Las marcadas no cambian al ajustar la configuración.")}</div>

      <div className="field-label" style={{ marginTop: 10 }}>{t("Historial (máx. {{n}}, solo en memoria)", { n: settings.historyLimit })}</div>
      <div className="gen-history">
        {history.length === 0 && <div className="muted">{t("Aún no has seleccionado contraseñas.")}</div>}
        {history.map((h) => (
          <div className="gen-item" key={h.value + h.at}>
            <span className="muted time">{new Date(h.at).toLocaleTimeString()}</span>
            <span className="mono gen-val">{h.value}</span>
            <button className="small" onClick={() => copyAgain(h.value)}><Icon name="copy" size={14} /> {t("Copiar")}</button>
            {pick && <button className="small" onClick={() => onPick?.(h.value)}>{t("Usar")}</button>}
          </div>
        ))}
      </div>
    </div>
  );
}

export function GeneratorModal({ p, close }: { p: { pick?: boolean }; close: (v?: unknown) => void }) {
  const { t } = useTranslation();
  return (
    <Dialog title={t("Generador de contraseñas")} onClose={() => close(undefined)} width={660}
      footer={<button onClick={() => close(undefined)}>{t("Cerrar")}</button>}>
      <GeneratorPanel pick={p.pick} onPick={(v) => close(v)} />
    </Dialog>
  );
}
