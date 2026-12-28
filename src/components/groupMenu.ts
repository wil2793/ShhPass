import { deleteGroup, editColumns, moveEntriesTo, moveGroupTo, newGroup, renameGroup, selectGroup, setGroupIconFlow } from "../actions";
import { GroupDto } from "../api";
import { t } from "../i18n";
import { st } from "../store";
import { MenuItem } from "./ContextMenu";

/** Tipos de datos que se arrastran: registros (desde la tabla) y grupos (desde el árbol o las pestañas). */
export const DRAG_ENTRIES = "application/x-shhpass-entries";
export const DRAG_GROUP = "application/x-shhpass-group";

/** Menú contextual de una carpeta; lo comparten la barra lateral y las pestañas. */
export function groupMenuItems(g: GroupDto): MenuItem[] {
  return [
    { label: t("Nuevo subgrupo…"), hint: "Ins", onClick: () => newGroup(g.id), disabled: g.isRecycle },
    { label: t("Renombrar…"), hint: "F2", onClick: () => renameGroup(g.id), disabled: g.isRecycle },
    { label: t("Columnas del grupo…"), onClick: editColumns },
    { label: t("Ícono del grupo…"), onClick: () => setGroupIconFlow(g.id), disabled: g.isRecycle },
    { separator: true, label: "" },
    { label: t("Eliminar grupo"), hint: t("Supr"), onClick: () => deleteGroup(g.id), disabled: g.isRoot || g.isRecycle, danger: true },
  ];
}

/** Selecciona la carpeta y devuelve su menú (se usa en el evento onContextMenu). */
export function openGroupMenu(g: GroupDto): MenuItem[] {
  selectGroup(g.id);
  return groupMenuItems(g);
}

/** Suelta registros o un grupo sobre una carpeta: los mueve ahí. */
export function dropOnGroup(e: { dataTransfer: DataTransfer }, g: GroupDto) {
  const ent = e.dataTransfer.getData(DRAG_ENTRIES);
  const grp = e.dataTransfer.getData(DRAG_GROUP);
  if (ent) {
    const { vault, ids } = JSON.parse(ent) as { vault: string; ids: string[] };
    if (vault === st().active) moveEntriesTo(vault, ids, g.id);
  } else if (grp) moveGroupTo(grp, g.id);
}
