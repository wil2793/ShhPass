import { useEffect, useRef } from "react";

export interface MenuItem {
  label: string;
  hint?: string;
  onClick?: () => void;
  disabled?: boolean;
  separator?: boolean;
  danger?: boolean;
  /** Punto de color a la izquierda (etiquetas). */
  color?: string;
  /** Marca el elemento actual con una palomita. */
  checked?: boolean;
}

export function ContextMenu({ x, y, items, onClose, autoFocus = true }: {
  x: number; y: number; items: MenuItem[]; onClose: () => void; autoFocus?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest?.(".menubar")) return; // la barra de menú gestiona su propio alternar
      if (!ref.current?.contains(t)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", down, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", onClose);
    if (autoFocus) {
      const btns = ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      const checked = ref.current?.querySelector<HTMLButtonElement>("button[aria-checked=true]");
      (checked ?? btns?.[0])?.focus();
    }
    return () => {
      window.removeEventListener("mousedown", down, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", onClose);
    };
  }, []);

  // Navegación con teclado: flechas, Inicio y Fin; Enter activa el elemento enfocado.
  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation(); // el menú puede estar dentro de la tabla: que ella no reciba estas teclas
    const btns = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
    if (!btns.length) return;
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (e.key === "ArrowDown") next = (i + 1) % btns.length;
    else if (e.key === "ArrowUp") next = (i - 1 + btns.length) % btns.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = btns.length - 1;
    if (next >= 0) {
      e.preventDefault();
      e.stopPropagation();
      btns[next].focus();
    } else if (e.key === "Enter") e.stopPropagation();
  };

  const left = Math.min(x, window.innerWidth - 260);
  const top = Math.min(y, window.innerHeight - items.length * 28 - 16);
  return (
    <div className="ctx" ref={ref} style={{ left, top }} role="menu" onKeyDown={onKeyDown}>
      {items.map((it, i) =>
        it.separator ? (
          <div key={i} className="ctx-sep" />
        ) : (
          <button key={i} role="menuitemradio" aria-checked={it.checked} disabled={it.disabled}
            className={it.danger ? "ctx-item danger-text" : "ctx-item"}
            onClick={() => { onClose(); it.onClick?.(); }}>
            <span className="ctx-label">
              {it.color !== undefined && <span className="dot" style={{ background: it.color || "transparent", border: it.color ? "none" : "1px dashed var(--muted)" }} />}
              {it.label}
            </span>
            {it.checked ? <span>✓</span> : it.hint ? <kbd>{it.hint}</kbd> : null}
          </button>
        ),
      )}
    </div>
  );
}
