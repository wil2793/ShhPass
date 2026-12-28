import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  activate, applySettings, closeVaultFlow, deleteGroup, lockVault, newGroup,
  newVaultFlow, openVaultFlow, renameGroup, selectAll, selectGroup,
} from "../actions";
import { GroupDto } from "../api";
import { patch, st, useStore } from "../store";
import { ContextMenu, MenuItem } from "./ContextMenu";
import { DRAG_GROUP, dropOnGroup, openGroupMenu } from "./groupMenu";
import { Icon } from "./ui";

// Se mantienen aquí para quien ya los importaba desde este archivo
export { DRAG_ENTRIES, DRAG_GROUP } from "./groupMenu";

export function Sidebar() {
  const { t } = useTranslation();
  const vaults = useStore((s) => s.vaults);
  const active = useStore((s) => s.active);
  const trees = useStore((s) => s.trees);
  const groupSel = useStore((s) => s.groupSel);
  const allView = useStore((s) => s.allView);
  const icons = useStore((s) => s.icons);
  const expanded = useStore((s) => s.expanded);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const tree = active ? trees[active] : undefined;
  const all = !!active && !!allView[active];
  // En la vista «Todos los registros» ninguna carpeta aparece seleccionada
  const sel = active && !all ? groupSel[active] : undefined;

  const children = useMemo(() => {
    const m = new Map<string | null, GroupDto[]>();
    for (const g of tree ?? []) m.set(g.parent, [...(m.get(g.parent) ?? []), g]);
    return m;
  }, [tree]);

  const visible = useMemo(() => {
    const out: { g: GroupDto; depth: number }[] = [];
    const walk = (parent: string | null, depth: number) => {
      for (const g of children.get(parent) ?? []) {
        out.push({ g, depth });
        if (expanded[g.id] && (children.get(g.id)?.length ?? 0) > 0) walk(g.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [children, expanded]);

  const toggle = (id: string, v?: boolean) => patch({ expanded: { ...st().expanded, [id]: v ?? !st().expanded[id] } });

  // Navegación con teclado: la posición 0 es «Todos los registros» y después vienen las carpetas
  const onKey = (e: React.KeyboardEvent) => {
    if (!tree) return;
    const i = all ? 0 : visible.findIndex((v) => v.g.id === sel) + 1;
    const cur = all ? undefined : visible[i - 1];
    const go = (j: number) => {
      if (j <= 0) selectAll();
      else if (visible[j - 1]) selectGroup(visible[j - 1].g.id);
    };
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); go(Math.min(visible.length, i + 1)); break;
      case "ArrowUp": e.preventDefault(); go(Math.max(0, i - 1)); break;
      case "Home": e.preventDefault(); go(0); break;
      case "End": e.preventDefault(); go(visible.length); break;
      case "ArrowRight":
        e.preventDefault();
        if (all) go(1);
        else if (cur && (children.get(cur.g.id)?.length ?? 0) > 0) {
          if (!expanded[cur.g.id]) toggle(cur.g.id, true);
          else go(i + 1);
        }
        break;
      case "ArrowLeft":
        e.preventDefault();
        if (cur && expanded[cur.g.id] && (children.get(cur.g.id)?.length ?? 0) > 0) toggle(cur.g.id, false);
        else if (cur?.g.parent) selectGroup(cur.g.parent);
        else if (cur) selectAll();
        break;
      case "F2": if (!all) { e.preventDefault(); renameGroup(); } break;
      case "Delete": if (!all) { e.preventDefault(); deleteGroup(); } break;
      case "Insert": e.preventDefault(); newGroup(); break;
      case "Enter": e.preventDefault(); patch({ focus: "grid" }); document.getElementById("grid")?.focus(); break;
    }
  };

  const nodeMenu = (e: React.MouseEvent, g: GroupDto) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, items: openGroupMenu(g) });
  };

  const drop = (e: React.DragEvent, g: GroupDto) => {
    e.preventDefault();
    setOver(null);
    dropOnGroup(e, g);
  };

  const renderNode = (g: GroupDto, depth: number) => {
    const kids = children.get(g.id) ?? [];
    const open = !!expanded[g.id];
    return (
      <div
        key={g.id}
        role="treeitem"
        aria-selected={sel === g.id}
        aria-expanded={kids.length ? open : undefined}
        className={`node ${sel === g.id ? "selected" : ""} ${over === g.id ? "drop" : ""}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        draggable={!g.isRoot && !g.isRecycle}
        onDragStart={(e) => { e.dataTransfer.setData(DRAG_GROUP, g.id); e.dataTransfer.effectAllowed = "move"; }}
        onDragOver={(e) => { e.preventDefault(); setOver(g.id); }}
        onDragLeave={() => setOver(null)}
        onDrop={(e) => drop(e, g)}
        onClick={() => { selectGroup(g.id); patch({ focus: "tree" }); }}
        onDoubleClick={() => kids.length && toggle(g.id)}
        onContextMenu={(e) => nodeMenu(e, g)}
      >
        <span className="twist" onClick={(e) => { e.stopPropagation(); kids.length && toggle(g.id); }}>
          {kids.length ? <Icon name={open ? "chevD" : "chevR"} size={14} /> : null}
        </span>
        {g.icon && active && icons[active]?.[g.icon] ? (
          <img className="node-icon" src={icons[active][g.icon]} alt="" />
        ) : (
          <Icon name={g.isRecycle ? "trash" : "folder"} size={15} />
        )}
        <span className="node-name">{g.name}</span>
      </div>
    );
  };

  const collapsed = useStore((s) => s.settings.sidebarCollapsed);
  const toggleCollapsed = () => applySettings({ sidebarCollapsed: !collapsed });

  // Contraída: una franja angosta con el botón para volver a abrirla
  if (collapsed) {
    return (
      <aside className="sidebar rail" aria-label={t("Panel lateral contraído")}>
        <button className="icon-btn" title={t("Mostrar el panel lateral (F9)")} aria-label={t("Mostrar el panel lateral (F9)")} onClick={toggleCollapsed}>
          <Icon name="panelOpen" size={18} />
        </button>
        <button className="icon-btn" title={t("Todos los registros")} onClick={() => { selectAll(); }}>
          <Icon name="list" size={18} />
        </button>
      </aside>
    );
  }

  return (
    <aside className="sidebar">
      <div className="vaults">
        <div className="side-title side-title-row">
          <span>{t("Bóvedas")}</span>
          <button className="icon-btn tiny" title={t("Contraer el panel lateral (F9)")} aria-label={t("Contraer el panel lateral (F9)")} onClick={toggleCollapsed}>
            <Icon name="panelClose" size={15} />
          </button>
        </div>
        {vaults.map((v) => (
          <div key={v.id} className={`vault-item ${v.id === active ? "active" : ""}`} onClick={() => activate(v.id)} title={v.path}>
            <Icon name={v.locked ? "lock" : "unlock"} size={15} />
            <span className="vault-name">{v.name}</span>
            {v.dirty && <span className="dirty" title={t("Cambios sin guardar")}>●</span>}
            {!v.locked && (
              <button className="icon-btn tiny" title={t("Bloquear")} onClick={(e) => { e.stopPropagation(); lockVault(v.id); }}><Icon name="lock" size={13} /></button>
            )}
            <button className="icon-btn tiny" title={t("Cerrar bóveda")} onClick={(e) => { e.stopPropagation(); closeVaultFlow(v.id); }}><Icon name="close" size={13} /></button>
          </div>
        ))}
        <div className="row side-actions">
          <button className="small" onClick={() => openVaultFlow()}>{t("Abrir…")}</button>
          <button className="small" onClick={() => newVaultFlow()}>{t("Nueva…")}</button>
        </div>
      </div>

      <div className="side-title">{t("Carpetas")}</div>
      <div className="tree" role="tree" tabIndex={0} id="tree" onKeyDown={onKey} onFocus={() => patch({ focus: "tree" })}>
        {tree ? (
          <>
            <div
              role="treeitem"
              aria-selected={all}
              className={`node all-node ${all ? "selected" : ""}`}
              style={{ paddingLeft: 8 }}
              onClick={() => { selectAll(); patch({ focus: "tree" }); }}
              title={t("Todos los registros de la bóveda, sin la papelera")}
            >
              <span className="twist" />
              <Icon name="list" size={15} />
              <span className="node-name">{t("Todos los registros")}</span>
            </div>
            {visible.map(({ g, depth }) => renderNode(g, depth))}
          </>
        ) : (
          <div className="muted pad">{t("Abre o desbloquea una bóveda.")}</div>
        )}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </aside>
  );
}
