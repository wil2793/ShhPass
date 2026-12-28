import { create } from "zustand";
import { ColumnDef, EntryDto, GroupDto, Settings, TagDef, VaultInfo, defaultSettings } from "./api";

export interface Modal { id: number; kind: string; props: any; resolve: (v: any) => void }
export interface Toast { id: number; msg: string; kind: "info" | "ok" | "error" }
export type Sort = { key: string; dir: 1 | -1 } | null;
export interface SearchState { query: string; scope: "group" | "global" }
export interface HistItem { value: string; at: number }

/** Ancho mínimo de ventana para mostrar las notas como panel lateral; por debajo se abre un modal. */
export const WIDE_MIN = 1180;

export const ekey = (e: { vault: string; id: string }) => `${e.vault}|${e.id}`;

interface State {
  settings: Settings;
  ready: boolean;
  vaults: VaultInfo[];
  active: string | null;
  trees: Record<string, GroupDto[]>;
  groupSel: Record<string, string>;
  expanded: Record<string, boolean>;
  entries: EntryDto[];
  search: SearchState | null;
  sel: string[];
  cursorR: number;
  cursorC: number;
  anchor: number;
  sort: Sort;
  colWidths: Record<string, number>;
  modals: Modal[];
  toasts: Toast[];
  genHistory: HistItem[];
  focus: "grid" | "tree";
  /** vault -> id de ícono -> data URL */
  icons: Record<string, Record<string, string>>;
  tags: Record<string, TagDef[]>;
  /** Contraseña mostrada temporalmente en la celda (nunca se guarda en el store de forma persistente). */
  reveal: { key: string; value: string } | null;
  expandedRows: string[];
  /** Resultado de la última prueba de conexión por registro (no se guarda en disco). */
  connTests: Record<string, { running: boolean; result?: import("./api").ConnResult; at?: number }>;
  notesOpen: boolean;
  wide: boolean;
  /**
   * vault -> true si está activa la vista «Todos los registros» (toda la bóveda, sin la papelera).
   * En esa vista `groupSel` apunta a la raíz, así crear registros o columnas actúa sobre la raíz.
   */
  allView: Record<string, boolean>;
  /** Pestañas: grupo (carpeta principal) -> desplegado o contraído. Sin valor, se despliega si contiene la selección. */
  tabsOpen: Record<string, boolean>;
  set: (p: Partial<State>) => void;
}

export const useStore = create<State>((set) => ({
  settings: defaultSettings,
  ready: false,
  vaults: [],
  active: null,
  trees: {},
  groupSel: {},
  expanded: {},
  entries: [],
  search: null,
  sel: [],
  cursorR: 0,
  cursorC: 0,
  anchor: 0,
  sort: null,
  colWidths: {},
  modals: [],
  toasts: [],
  genHistory: [],
  focus: "grid",
  icons: {},
  tags: {},
  reveal: null,
  expandedRows: [],
  connTests: {},
  notesOpen: false,
  wide: typeof window !== "undefined" ? window.innerWidth >= WIDE_MIN : true,
  allView: {},
  tabsOpen: {},
  set: (p) => set(p),
}));

export const st = () => useStore.getState();
export const patch = (p: Partial<State>) => useStore.setState(p);

// ───── Modales con promesa ─────
let modalSeq = 1;
export function openModal<T = unknown>(kind: string, props: any = {}): Promise<T | undefined> {
  return new Promise((resolve) => {
    const id = modalSeq++;
    const m: Modal = { id, kind, props, resolve: (v) => { closeModal(id); resolve(v); } };
    patch({ modals: [...st().modals, m] });
  });
}
export function closeModal(id: number) {
  patch({ modals: st().modals.filter((m) => m.id !== id) });
}

// ───── Avisos ─────
let toastSeq = 1;
export function toast(msg: string, kind: Toast["kind"] = "info") {
  const id = toastSeq++;
  patch({ toasts: [...st().toasts, { id, msg, kind }] });
  setTimeout(() => patch({ toasts: st().toasts.filter((t) => t.id !== id) }), kind === "error" ? 6000 : 3000);
}

// ───── Utilidades de árbol ─────
/** ¿La bóveda activa está en la vista «Todos los registros» (y sin búsqueda)? */
export function isAllView(s: { active: string | null; allView: Record<string, boolean>; search: SearchState | null }): boolean {
  return !!s.active && !!s.allView[s.active] && !(s.search && s.search.query.trim());
}

export function effectiveColumns(tree: GroupDto[], gid: string): ColumnDef[] {
  const byId = new Map(tree.map((g) => [g.id, g]));
  const chain: GroupDto[] = [];
  let cur = byId.get(gid);
  while (cur) {
    chain.unshift(cur);
    cur = cur.parent ? byId.get(cur.parent) : undefined;
  }
  const out: ColumnDef[] = [];
  for (const g of chain) for (const c of g.columns) if (!out.some((o) => o.name === c.name)) out.push(c);
  return out;
}

export function sortEntries(list: EntryDto[], sort: Sort): EntryDto[] {
  if (!sort) return list;
  const val = (e: EntryDto): string => {
    switch (sort.key) {
      case "title": return e.title;
      case "user": return e.username;
      case "pass": return e.hasPassword ? "1" : "0";
      case "url": return e.url;
      case "notes": return e.notes;
      case "group": return e.groupPath;
      case "tag": return e.tags[0] ?? "";
      case "conn": return e.conn.kind === "database" ? `1 ${e.conn.engine}` : "0";
      case "trust": return e.conn.kind !== "database" ? "" : e.conn.trustCert ? "2" : "1";
      case "mod": return e.modified ?? "";
      default: return e.fields[sort.key.replace(/^c:/, "")]?.v ?? "";
    }
  };
  return [...list].sort((a, b) => val(a).localeCompare(val(b), undefined, { numeric: true, sensitivity: "base" }) * sort.dir);
}

/** Ícono efectivo de un grupo: el propio o el del ancestro más cercano. */
export function effectiveGroupIcon(tree: GroupDto[] | undefined, gid: string | undefined): string | null {
  if (!tree || !gid) return null;
  const byId = new Map(tree.map((g) => [g.id, g]));
  let cur = byId.get(gid);
  while (cur) {
    if (cur.icon) return cur.icon;
    cur = cur.parent ? byId.get(cur.parent) : undefined;
  }
  return null;
}

/** Etiqueta con color de un registro: la primera de sus etiquetas que exista en el catálogo. */
export function entryTag(e: { tags: string[] }, catalog: TagDef[] | undefined): TagDef | undefined {
  if (!catalog) return undefined;
  for (const t of e.tags) {
    const f = catalog.find((c) => c.name.toLowerCase() === t.toLowerCase());
    if (f) return f;
  }
  return undefined;
}