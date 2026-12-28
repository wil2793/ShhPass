import { useState } from "react";
import { useTranslation } from "react-i18next";
import { activate, closeVaultFlow, lockVault, newVaultFlow, openVaultFlow } from "../actions";
import { useStore } from "../store";
import { ContextMenu, MenuItem } from "./ContextMenu";
import { Icon } from "./ui";

/**
 * Selector compacto de bóvedas para la barra superior. Se muestra cuando la lista de bóvedas de la
 * barra lateral no está a la vista (modo pestañas, panel contraído o bóveda activa bloqueada).
 */
export function VaultSwitcher() {
  const { t } = useTranslation();
  const vaults = useStore((s) => s.vaults);
  const active = useStore((s) => s.active);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const cur = vaults.find((v) => v.id === active);
  if (!cur) return null;

  const items: MenuItem[] = [
    ...vaults.map((v): MenuItem => ({
      label: v.name,
      checked: v.id === active,
      hint: v.locked ? t("Bloqueada") : v.dirty ? "●" : undefined,
      onClick: () => activate(v.id),
    })),
    { separator: true, label: "" },
    { label: t("Abrir bóveda…"), hint: "Ctrl+O", onClick: () => openVaultFlow() },
    { label: t("Nueva bóveda…"), hint: "Ctrl+Shift+N", onClick: newVaultFlow },
    { separator: true, label: "" },
    { label: t("Bloquear bóveda"), hint: "Ctrl+L", onClick: () => lockVault(cur.id), disabled: cur.locked },
    { label: t("Cerrar bóveda"), hint: "Ctrl+W", onClick: () => closeVaultFlow(cur.id) },
  ];

  return (
    <>
      <button
        className={`vault-switch ${pos ? "open" : ""}`}
        title={cur.path}
        aria-haspopup="menu"
        aria-expanded={!!pos}
        onClick={(e) => {
          if (pos) return setPos(null);
          const r = e.currentTarget.getBoundingClientRect();
          setPos({ x: r.left, y: r.bottom + 2 });
        }}
      >
        <Icon name={cur.locked ? "lock" : "unlock"} size={14} />
        <span className="vs-name">{cur.name}</span>
        {cur.dirty && <span className="dirty">●</span>}
        <Icon name="chevD" size={12} />
      </button>
      {pos && <ContextMenu x={pos.x} y={pos.y} items={items} onClose={() => setPos(null)} />}
    </>
  );
}
