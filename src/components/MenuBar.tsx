import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  applySettings, changeMasterFlow, closeVaultFlow, copyField, currentEntries, deleteGroup, deleteSelected, duplicateSelected,
  editColumns, editEntry, exportCsvFlow, exportKdbxFlow, importCsvFlow, importKdbxFlow, lockAllNow, lockVault, newEntry,
  newGroup, newVaultFlow, openEntryUrl, openGenerator, openVaultFlow, reloadEntries, renameGroup, saveActive, setGroupIconFlow,
} from "../actions";
import { openModal, st, useStore } from "../store";
import { themes } from "../themes";
import { ContextMenu, MenuItem } from "./ContextMenu";

export function MenuBar() {
  const { t } = useTranslation();
  const [open, setOpen] = useState<{ name: string; x: number; y: number } | null>(null);
  const settings = useStore((s) => s.settings);
  const active = useStore((s) => s.active);
  const vaults = useStore((s) => s.vaults);
  const v = vaults.find((x) => x.id === active);
  const usable = !!v && !v.locked;
  const first = () => currentEntries()[0];

  // Las claves del objeto son los nombres de los menús; se traducen al mostrarlos con t(name):
  // /* i18n */ "Archivo", /* i18n */ "Registro", /* i18n */ "Grupo", /* i18n */ "Ver", /* i18n */ "Herramientas"
  const menus: Record<string, MenuItem[]> = {
    Archivo: [
      { label: t("Abrir bóveda…"), hint: "Ctrl+O", onClick: () => openVaultFlow() },
      { label: t("Nueva bóveda…"), hint: "Ctrl+Shift+N", onClick: newVaultFlow },
      ...settings.recent.slice(0, 5).map((p): MenuItem => ({ label: t("Reciente: {{name}}", { name: p.split(/[\\/]/).pop() }), onClick: () => openVaultFlow(p) })),
      { separator: true, label: "" },
      { label: t("Guardar"), hint: "Ctrl+S", onClick: saveActive, disabled: !usable },
      { label: t("Bloquear bóveda"), hint: "Ctrl+L", onClick: () => active && lockVault(active), disabled: !usable },
      { label: t("Bloquear todas"), hint: "Ctrl+Shift+L", onClick: lockAllNow },
      { label: t("Cerrar bóveda"), hint: "Ctrl+W", onClick: () => active && closeVaultFlow(active), disabled: !v },
      { separator: true, label: "" },
      { label: t("Importar CSV…"), onClick: importCsvFlow, disabled: !usable },
      { label: t("Importar otra bóveda .kdbx…"), onClick: importKdbxFlow, disabled: !usable },
      { label: t("Exportar a CSV…"), onClick: exportCsvFlow, disabled: !usable },
      { label: t("Exportar copia .kdbx…"), onClick: exportKdbxFlow, disabled: !usable },
      { separator: true, label: "" },
      { label: t("Cambiar contraseña maestra…"), onClick: changeMasterFlow, disabled: !usable },
    ],
    Registro: [
      { label: t("Nuevo registro…"), hint: "Ctrl+N", onClick: newEntry, disabled: !usable },
      { label: t("Editar registro…"), hint: "Enter", onClick: () => editEntry(), disabled: !usable },
      { label: t("Duplicar"), hint: "Ctrl+K", onClick: duplicateSelected, disabled: !usable },
      { label: t("Eliminar"), hint: t("Supr"), onClick: deleteSelected, disabled: !usable, danger: true },
      { separator: true, label: "" },
      { label: t("Copiar usuario"), hint: "Ctrl+B", onClick: () => copyField(first(), "UserName", t("Usuario")), disabled: !usable },
      { label: t("Copiar contraseña"), hint: "Ctrl+C", onClick: () => copyField(first(), "Password", t("Contraseña")), disabled: !usable },
      { label: t("Copiar URL"), hint: "Ctrl+Alt+U", onClick: () => copyField(first(), "URL", "URL"), disabled: !usable },
      { label: t("Abrir URL"), hint: "Ctrl+U", onClick: () => openEntryUrl(first()), disabled: !usable },
    ],
    Grupo: [
      { label: t("Nuevo subgrupo…"), hint: "Ins", onClick: () => newGroup(), disabled: !usable },
      { label: t("Renombrar…"), hint: "F2", onClick: () => renameGroup(), disabled: !usable },
      { label: t("Columnas del grupo…"), onClick: editColumns, disabled: !usable },
      { label: t("Ícono del grupo…"), onClick: () => setGroupIconFlow(), disabled: !usable },
      { separator: true, label: "" },
      { label: t("Eliminar grupo"), hint: t("Supr"), onClick: () => deleteGroup(), disabled: !usable, danger: true },
    ],
    Ver: [
      { label: (settings.showRecursive ? "✓ " : "") + t("Mostrar registros de subgrupos"), onClick: async () => { await applySettings({ showRecursive: !settings.showRecursive }); await reloadEntries(); } },
      { label: t("Actualizar"), hint: "F5", onClick: reloadEntries },
      { separator: true, label: "" },
      { label: (settings.viewMode === "sidebar" ? "✓ " : "\u2003") + t("Carpetas en panel lateral"), onClick: () => applySettings({ viewMode: "sidebar" }) },
      { label: (settings.viewMode === "tabs" ? "✓ " : "\u2003") + t("Carpetas en pestañas"), onClick: () => applySettings({ viewMode: "tabs" }) },
      {
        label: settings.sidebarCollapsed ? t("Expandir la barra lateral") : t("Contraer la barra lateral"),
        hint: "F9",
        onClick: () => applySettings({ sidebarCollapsed: !settings.sidebarCollapsed }),
        disabled: !usable || settings.viewMode !== "sidebar",
      },
      { separator: true, label: "" },
      ...themes.map((th): MenuItem => ({ label: (settings.theme === th.id ? "✓ " : "\u2003") + t("Tema {{name}}", { name: th.name }), onClick: () => applySettings({ theme: th.id }) })),
      { separator: true, label: "" },
      { label: (settings.mode === "dark" ? "✓ " : "\u2003") + t("Modo oscuro"), onClick: () => applySettings({ mode: "dark" }) },
      { label: (settings.mode === "light" ? "✓ " : "\u2003") + t("Modo claro"), onClick: () => applySettings({ mode: "light" }) },
      { label: (settings.mode === "system" ? "✓ " : "\u2003") + t("Según el sistema"), onClick: () => applySettings({ mode: "system" }) },
    ],
    Herramientas: [
      { label: t("Generador de contraseñas…"), hint: "Ctrl+G", onClick: () => openGenerator(false) },
      { label: t("Configuración…"), hint: "Ctrl+,", onClick: () => openModal("settings") },
    ],
  };

  const show = (name: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setOpen({ name, x: r.left, y: r.bottom });
  };

  return (
    <nav className="menubar" role="menubar">
      {Object.keys(menus).map((name) => (
        <button key={name} role="menuitem" className={open?.name === name ? "mb active" : "mb"}
          onClick={(e) => (open?.name === name ? setOpen(null) : show(name, e.currentTarget))}
          onMouseEnter={(e) => open && show(name, e.currentTarget)}>
          {t(name)}
        </button>
      ))}
      {open && <ContextMenu x={open.x} y={open.y} items={menus[open.name]} onClose={() => setOpen(null)} />}
    </nav>
  );
}

export const _unused = st;
