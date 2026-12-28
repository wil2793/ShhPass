import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { deleteGroup, newGroup, renameGroup, selectAll, selectGroup } from "../actions";
import { GroupDto } from "../api";
import { patch, st, useStore } from "../store";
import { ContextMenu, MenuItem } from "./ContextMenu";
import { DRAG_GROUP, dropOnGroup, openGroupMenu } from "./groupMenu";
import { Icon } from "./ui";

/** Colores de los grupos (como los de Edge). Se eligen por el id de la carpeta: siempre el mismo. */
const GROUP_COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316"];
function groupColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return GROUP_COLORS[h % GROUP_COLORS.length];
}

/**
 * Carpetas como pestañas (alternativa a la barra lateral).
 *  - Fila 1: «Todos los registros», la raíz (solo si tiene registros propios) y las carpetas principales.
 *    Una carpeta principal con subcarpetas es un GRUPO: su pestaña lleva el color del grupo y, al estar
 *    desplegado, las subcarpetas aparecen como pestañas dentro del mismo grupo. Sin subcarpetas es una
 *    pestaña normal.
 *  - Fila 2: solo si hace falta, con la ruta desde la subcarpeta y los hijos de la carpeta actual, para
 *    poder llegar a carpetas más profundas.
 */
export function TabBar() {
  const { t } = useTranslation();
  const active = useStore((s) => s.active);
  const tree = useStore((s) => (s.active ? s.trees[s.active] : undefined));
  const groupSel = useStore((s) => s.groupSel);
  const allView = useStore((s) => s.allView);
  const icons = useStore((s) => s.icons);
  const tabsOpen = useStore((s) => s.tabsOpen);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);

  const all = !!active && !!allView[active];
  const sel = active && !all ? groupSel[active] : undefined;

  const { byId, kids, root, depth } = useMemo(() => {
    const byId = new Map<string, GroupDto>();
    const kids = new Map<string, GroupDto[]>();
    let root: GroupDto | undefined;
    for (const g of tree ?? []) {
      byId.set(g.id, g);
      if (g.isRoot) root = g;
      else if (g.parent) kids.set(g.parent, [...(kids.get(g.parent) ?? []), g]);
    }
    // La papelera siempre al final
    for (const [k, v] of kids) kids.set(k, [...v.filter((g) => !g.isRecycle), ...v.filter((g) => g.isRecycle)]);
    const depth = new Map<string, number>();
    const walk = (g: GroupDto, d: number) => {
      depth.set(g.id, d);
      for (const c of kids.get(g.id) ?? []) walk(c, d + 1);
    };
    if (root) walk(root, 0);
    return { byId, kids, root, depth };
  }, [tree]);

  // Cadena de la carpeta seleccionada, de la raíz hacia abajo
  const path = useMemo(() => {
    const out: GroupDto[] = [];
    let cur = sel ? byId.get(sel) : undefined;
    while (cur) {
      out.unshift(cur);
      cur = cur.parent ? byId.get(cur.parent) : undefined;
    }
    return out;
  }, [sel, byId]);

  const isOpen = (g: GroupDto) => tabsOpen[g.id] ?? path.some((p) => p.id === g.id);
  const setOpen = (g: GroupDto, v: boolean) => patch({ tabsOpen: { ...st().tabsOpen, [g.id]: v } });

  // La pestaña seleccionada siempre queda a la vista aunque haya muchas
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [sel, all, tabsOpen]);

  if (!tree || !root) return null;

  const top = kids.get(root.id) ?? [];
  const showRoot = root.entryCount > 0 || sel === root.id;
  const selDepth = sel ? depth.get(sel) ?? 0 : 0;
  const selKids = sel ? kids.get(sel) ?? [] : [];

  /** Orden visual de la fila 1, para moverse con las flechas. */
  const flat: (GroupDto | "all")[] = ["all"];
  if (showRoot) flat.push(root);
  for (const g of top) {
    flat.push(g);
    if (isOpen(g)) for (const c of kids.get(g.id) ?? []) flat.push(c);
  }

  const go = (x: GroupDto | "all") => (x === "all" ? selectAll() : selectGroup(x.id));

  const onKey = (e: React.KeyboardEvent) => {
    const cur: GroupDto | "all" | undefined = all ? "all" : sel ? byId.get(sel) : undefined;
    const i = cur ? flat.indexOf(cur) : -1;
    switch (e.key) {
      case "ArrowRight": e.preventDefault(); if (i >= 0 && i < flat.length - 1) go(flat[i + 1]); else if (i < 0) go(flat[0]); break;
      case "ArrowLeft": e.preventDefault(); if (i > 0) go(flat[i - 1]); break;
      case "Home": e.preventDefault(); go(flat[0]); break;
      case "End": e.preventDefault(); go(flat[flat.length - 1]); break;
      case "ArrowDown": {
        // Bajar un nivel: la primera subcarpeta
        e.preventDefault();
        const g = cur && cur !== "all" ? cur : undefined;
        const first = g ? (kids.get(g.id) ?? [])[0] : undefined;
        if (g && first) { setOpen(g, true); go(first); }
        break;
      }
      case "ArrowUp": {
        // Subir un nivel: la carpeta contenedora (o «Todos» desde una carpeta principal)
        e.preventDefault();
        const g = cur && cur !== "all" ? cur : undefined;
        if (g?.parent && g.parent !== root.id) go(byId.get(g.parent)!);
        else if (g) selectAll();
        break;
      }
      case "F2": if (!all) { e.preventDefault(); renameGroup(); } break;
      case "Delete": if (!all) { e.preventDefault(); deleteGroup(); } break;
      case "Insert": e.preventDefault(); newGroup(); break;
      case "Enter": e.preventDefault(); patch({ focus: "grid" }); document.getElementById("grid")?.focus(); break;
    }
  };

  const onContext = (e: React.MouseEvent, g: GroupDto) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, items: openGroupMenu(g) });
  };

  /** Una pestaña de carpeta. `chip` = pestaña de un grupo (con color y flecha). */
  const renderTab = (g: GroupDto, chip = false) => {
    const selected = sel === g.id;
    // La carpeta elegida está dentro de esta (más profunda que lo visible en la fila 1)
    const inTrail = !selected && path.some((p) => p.id === g.id);
    const children = kids.get(g.id) ?? [];
    const color = groupColor(chip ? g.id : g.parent ?? g.id);
    const open = isOpen(g);
    return (
      <div
        key={g.id}
        role="tab"
        aria-selected={selected}
        aria-expanded={chip ? open : undefined}
        tabIndex={-1}
        title={g.name}
        className={`tab-item ${selected ? "selected" : ""} ${inTrail ? "trail" : ""} ${chip ? "chip" : ""} ${over === g.id ? "drop" : ""}`}
        style={{ ["--gc" as string]: color }}
        draggable={!g.isRoot && !g.isRecycle}
        onDragStart={(e) => { e.dataTransfer.setData(DRAG_GROUP, g.id); e.dataTransfer.effectAllowed = "move"; }}
        onDragOver={(e) => { e.preventDefault(); setOver(g.id); }}
        onDragLeave={() => setOver(null)}
        onDrop={(e) => { e.preventDefault(); setOver(null); dropOnGroup(e, g); }}
        onClick={() => { if (chip && !open) setOpen(g, true); selectGroup(g.id); patch({ focus: "tree" }); }}
        onContextMenu={(e) => onContext(e, g)}
        onAuxClick={(e) => { if (e.button === 1) e.preventDefault(); }}
      >
        {g.icon && active && icons[active]?.[g.icon] ? (
          <img className="node-icon" src={icons[active][g.icon]} alt="" />
        ) : (
          <Icon name={g.isRecycle ? "trash" : "folder"} size={14} />
        )}
        <span className="tab-name">{g.name}</span>
        {chip && children.length > 0 && (
          <button
            className="tab-twist"
            aria-label={open ? t("Contraer el grupo") : t("Desplegar el grupo")}
            title={open ? t("Contraer el grupo") : t("Desplegar el grupo")}
            onClick={(e) => { e.stopPropagation(); setOpen(g, !open); }}
          >
            <Icon name={open ? "chevD" : "chevR"} size={12} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="tabbar">
      <div className="tabrow" role="tablist" id="tree" tabIndex={0} ref={strip} onKeyDown={onKey} onFocus={() => patch({ focus: "tree" })}>
        <div
          role="tab"
          aria-selected={all}
          tabIndex={-1}
          title={t("Todos los registros de la bóveda, sin la papelera")}
          className={`tab-item all ${all ? "selected" : ""}`}
          onClick={() => { selectAll(); patch({ focus: "tree" }); }}
        >
          <Icon name="list" size={14} />
          <span className="tab-name">{t("Todos los registros")}</span>
        </div>

        {showRoot && renderTab(root)}

        {top.map((g) => {
          const children = kids.get(g.id) ?? [];
          if (!children.length) return renderTab(g);
          // Carpeta principal con subcarpetas: grupo con color
          const open = isOpen(g);
          return (
            <div key={g.id} role="group" aria-label={g.name} className={`tab-group ${open ? "open" : ""}`} style={{ ["--gc" as string]: groupColor(g.id) }}>
              {renderTab(g, true)}
              {open && children.map((c) => renderTab(c))}
            </div>
          );
        })}

        <button className="tab-add" title={t("Nueva carpeta principal…")} aria-label={t("Nueva carpeta principal…")} onClick={() => newGroup(root.id)}>
          <Icon name="plusSmall" size={15} />
        </button>
      </div>

      {(selDepth >= 3 || (selDepth === 2 && selKids.length > 0)) && (
        <div className="tabrow sub" role="navigation" aria-label={t("Ruta de la carpeta")}>
          {path.slice(2).map((g, i, arr) => (
            <span key={g.id} className="crumb-wrap">
              {i > 0 && <Icon name="chevR" size={11} />}
              <button className={`crumb ${i === arr.length - 1 ? "current" : ""}`} onClick={() => selectGroup(g.id)}>{g.name}</button>
            </span>
          ))}
          {selKids.length > 0 && (
            <>
              <span className="crumb-sep" />
              {selKids.map((c) => (
                <div
                  key={c.id}
                  role="tab"
                  aria-selected={false}
                  className={`tab-item small ${over === c.id ? "drop" : ""}`}
                  onClick={() => selectGroup(c.id)}
                  onContextMenu={(e) => onContext(e, c)}
                  onDragOver={(e) => { e.preventDefault(); setOver(c.id); }}
                  onDragLeave={() => setOver(null)}
                  onDrop={(e) => { e.preventDefault(); setOver(null); dropOnGroup(e, c); }}
                  title={c.name}
                >
                  <Icon name={c.isRecycle ? "trash" : "folder"} size={13} />
                  <span className="tab-name">{c.name}</span>
                </div>
              ))}
            </>
          )}
        </div>
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}
