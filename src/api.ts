import { invoke } from "@tauri-apps/api/core";
import { hasKey, t } from "./i18n";

export interface ColumnDef { name: string; protected: boolean }
export interface GroupDto {
  id: string; parent: string | null; name: string; notes: string;
  columns: ColumnDef[]; isRecycle: boolean; isRoot: boolean; icon: string | null;
  /** Registros directamente en la carpeta (sin subcarpetas). */
  entryCount: number;
}
export interface FieldVal { v: string; p: boolean }
export interface EntryDto {
  id: string; vault: string; group: string; groupPath: string;
  title: string; username: string; url: string; notes: string; tags: string[];
  hasPassword: boolean; fields: Record<string, FieldVal>;
  created: string | null; modified: string | null; expires: string | null; expired: boolean; icon: string | null; conn: ConnCfg;
}
export type ConnKind = "general" | "database";
export interface ConnCfg { kind: ConnKind; engine: string; tls: boolean; trustCert: boolean }
export const defaultConn: ConnCfg = { kind: "general", engine: "", tls: false, trustCert: false };
export interface ConnPatch { kind?: ConnKind; engine?: string; trustCert?: boolean }
export interface ConnResult {
  ok: boolean; code: string; ms: number;
  /** Mensaje en español armado por el núcleo (respaldo); usar `connMessage()` para mostrarlo. */
  message: string;
  engine?: string; detail?: string; note?: string;
}
export const ENGINES: { id: string; label: string; port: number; hint: string }[] = [
  { id: "mssql", label: "SQL Server", port: 1433, hint: /* i18n */ "servidor, servidor,1433 o servidor\\INSTANCIA" },
  { id: "mysql", label: "MySQL", port: 3306, hint: /* i18n */ "host o host:3306" },
  { id: "mariadb", label: "MariaDB", port: 3306, hint: /* i18n */ "host o host:3306" },
  { id: "postgres", label: "PostgreSQL", port: 5432, hint: /* i18n */ "host o host:5432" },
  { id: "mongodb", label: "MongoDB", port: 27017, hint: /* i18n */ "host o host:27017" },
  { id: "documentdb", label: "Amazon DocumentDB", port: 27017, hint: "cluster.xxxx.docdb.amazonaws.com:27017" },
  { id: "hana", label: "SAP HANA", port: 30015, hint: /* i18n */ "host:30015 (3<nn>15 según la instancia)" },
];
export const engineLabel = (id: string) => ENGINES.find((e) => e.id === id)?.label ?? t("Base de datos");
/** Formato del servidor que espera cada motor, en el idioma activo. */
export const engineHint = (id: string) => {
  const h = ENGINES.find((e) => e.id === id)?.hint ?? "";
  return hasKey(h) ? t(h) : h;
};
export interface VaultInfo {
  id: string; name: string; path: string; locked: boolean; dirty: boolean; hasKeyfile: boolean;
}
export interface SecretField { name: string; value: string; protected: boolean }
export interface EntrySecrets { password: string; fields: SecretField[] }
export interface FieldInput { name: string; value: string; protected: boolean }
export interface EntryInput {
  id: string | null; group: string; title: string; username: string; password: string;
  url: string; notes: string; tags: string[]; fields: FieldInput[]; expires: string | null; icon: string | null; conn: ConnCfg;
}
export interface IconDto { id: string; data: string }
export interface TagDef { name: string; color: string }
export interface GenOpts { length: number; upper: boolean; lower: boolean; digits: boolean; symbols: boolean }

export interface Settings {
  // Núcleo (Rust)
  lockTimeoutMin: number;
  lockOnSessionLock: boolean;
  lockOnSuspend: boolean;
  lockOnMinimize: boolean;
  autoSaveOnLock: boolean;
  clipboardClearSec: number;
  // Interfaz
  theme: string;
  mode: "light" | "dark" | "system";
  overrides: Record<string, Record<string, string>>;
  fontSize: number;
  rowHeight: number;
  autoSave: boolean;
  /** Doble clic en una celda copia su valor en lugar de editarlo. */
  dblClickCopy: boolean;
  confirmDelete: boolean;
  requireMasterForExport: boolean;
  showRecursive: boolean;
  genLength: number;
  genUpper: boolean;
  genLower: boolean;
  genDigits: boolean;
  genSymbols: boolean;
  historyLimit: number;
  recent: string[];
  /** Ruta de bóveda -> archivo llave usado la última vez (solo la ruta, nunca su contenido). */
  keyfiles: Record<string, string>;
  /** Idioma de la interfaz: "es", "en" o "" (el del sistema). */
  lang: "" | "es" | "en";
  /** Dónde se ven las carpetas: barra lateral izquierda o pestañas arriba. */
  viewMode: "sidebar" | "tabs";
  /** Con la barra lateral: contraída a una franja angosta. */
  sidebarCollapsed: boolean;
}

export const defaultSettings: Settings = {
  lockTimeoutMin: 5,
  lockOnSessionLock: true,
  lockOnSuspend: true,
  lockOnMinimize: false,
  autoSaveOnLock: true,
  clipboardClearSec: 12,
  theme: "shhpass",
  mode: "dark",
  overrides: {},
  fontSize: 13,
  rowHeight: 26,
  autoSave: true,
  dblClickCopy: false,
  confirmDelete: true,
  requireMasterForExport: true,
  showRecursive: false,
  genLength: 20,
  genUpper: true,
  genLower: true,
  genDigits: true,
  genSymbols: true,
  historyLimit: 10,
  recent: [],
  keyfiles: {},
  lang: "",
  viewMode: "sidebar",
  sidebarCollapsed: false,
};

export const api = {
  getSettings: async (): Promise<Settings> => ({ ...defaultSettings, ...(await invoke<Partial<Settings>>("get_settings")) }),
  setSettings: (settings: Settings) => invoke<void>("set_settings", { settings }),
  touch: () => invoke<void>("touch"),
  launchArgs: () => invoke<string[]>("launch_args"),

  listVaults: () => invoke<VaultInfo[]>("list_vaults"),
  openVault: (path: string, password: string, keyfile?: string | null) =>
    invoke<VaultInfo>("open_vault", { path, password, keyfile: keyfile ?? null }),
  createVault: (path: string, password: string, name: string, keyfile?: string | null) =>
    invoke<VaultInfo>("create_vault", { path, password, name, keyfile: keyfile ?? null }),
  closeVault: (id: string, force: boolean) => invoke<void>("close_vault", { id, force }),
  lockVault: (id: string, force: boolean) => invoke<VaultInfo>("lock_vault", { id, force }),
  lockAll: (force: boolean) => invoke<string[]>("lock_all", { force }),
  unlockVault: (id: string, password: string) => invoke<VaultInfo>("unlock_vault", { id, password }),
  verifyMaster: (id: string, password: string) => invoke<boolean>("verify_master", { id, password }),
  changeMaster: (id: string, old: string, nw: string, keyfile?: string | null) =>
    invoke<void>("change_master", { id, old, new: nw, keyfile: keyfile ?? null }),
  saveVault: (id: string) => invoke<VaultInfo>("save_vault", { id }),
  exportKdbx: (id: string, path: string, master: string, newPassword?: string | null) =>
    invoke<void>("export_kdbx", { id, path, master, newPassword: newPassword ?? null }),
  exportCsv: (id: string, path: string, master: string) => invoke<number>("export_csv", { id, path, master }),
  importCsv: (id: string, path: string, group: string) => invoke<number>("import_csv", { id, path, group }),
  importKdbx: (id: string, path: string, password: string, keyfile: string | null, group: string) =>
    invoke<number>("import_kdbx", { id, path, password, keyfile, group, prefix: t("Importado") }),

  getTree: (id: string) => invoke<GroupDto[]>("get_tree", { id }),
  addGroup: (id: string, parent: string, name: string) => invoke<string>("add_group_cmd", { id, parent, name }),
  renameGroup: (id: string, group: string, name: string) => invoke<void>("rename_group_cmd", { id, group, name }),
  deleteGroup: (id: string, group: string, permanent: boolean) => invoke<void>("delete_group_cmd", { id, group, permanent }),
  moveGroup: (id: string, group: string, to: string) => invoke<void>("move_group_cmd", { id, group, to }),
  setColumns: (id: string, group: string, columns: ColumnDef[]) => invoke<void>("set_group_columns", { id, group, columns }),
  listIcons: (id: string) => invoke<IconDto[]>("list_icons_cmd", { id }),
  addIcon: (id: string, data: string) => invoke<string>("add_icon_cmd", { id, data }),
  setGroupIcon: (id: string, group: string, icon: string | null) => invoke<number>("set_group_icon_cmd", { id, group, icon }),
  getTags: (id: string) => invoke<TagDef[]>("get_tags_cmd", { id }),
  setTags: (id: string, tags: TagDef[]) => invoke<void>("set_tags_cmd", { id, tags }),
  setEntriesTag: (id: string, entries: string[], tag: string | null) => invoke<number>("set_entries_tag_cmd", { id, entries, tag }),
  setEntriesConn: (id: string, entries: string[], patch: ConnPatch) => invoke<number>("set_entries_conn_cmd", { id, entries, patch }),
  changeDbPassword: (id: string, entry: string, newPassword: string) =>
    invoke<ConnResult>("change_db_password", { id, entry, newPassword }),
  testConnection: (id: string, entry: string) => invoke<ConnResult>("test_connection", { id, entry }),

  listEntries: (id: string, group: string, recursive: boolean) =>
    invoke<EntryDto[]>("list_entries_cmd", { id, group, recursive }),
  search: (id: string | null, query: string, group: string | null) =>
    invoke<EntryDto[]>("search_entries", { id, query, group }),
  secrets: (id: string, entry: string) => invoke<EntrySecrets>("get_secrets", { id, entry }),
  saveEntry: (id: string, input: EntryInput) => invoke<string>("save_entry_cmd", { id, input }),
  setField: (id: string, entry: string, name: string, value: string, prot: boolean) =>
    invoke<void>("set_field_cmd", { id, entry, name, value, protected: prot }),
  deleteEntries: (id: string, entries: string[], permanent: boolean) =>
    invoke<number>("delete_entries_cmd", { id, entries, permanent }),
  moveEntries: (id: string, entries: string[], to: string) => invoke<void>("move_entries_cmd", { id, entries, to }),
  duplicateEntries: (id: string, entries: string[]) =>
    invoke<string[]>("duplicate_entries_cmd", { id, entries, suffix: ` - ${t("Copia")}` }),
  copyField: (id: string, entry: string, field: string) => invoke<number>("copy_field", { id, entry, field }),
  copyText: (text: string) => invoke<number>("copy_text", { text }),
  openUrl: (id: string, entry: string) => invoke<void>("open_entry_url", { id, entry }),
  generate: (opts: GenOpts, count: number) => invoke<string[]>("generate_passwords", { opts, count }),
};

/**
 * Texto de un error del núcleo en el idioma activo. Los mensajes del núcleo están en español:
 * se traducen por coincidencia exacta o, si traen un detalle («No se pudo leer el archivo: …»),
 * por la parte anterior a los dos puntos.
 */
export const errText = (e: unknown): string => {
  const s = typeof e === "string" ? e : (e as Error)?.message ?? String(e);
  if (s === "CLAVE_INCORRECTA") return t("Contraseña maestra incorrecta (o archivo llave distinto).");
  if (s === "BOVEDA_BLOQUEADA") return t("La bóveda está bloqueada.");
  if (s === "CAMBIOS_SIN_GUARDAR") return t("Hay cambios sin guardar.");
  if (hasKey(s)) return t(s);
  const i = s.indexOf(": ");
  if (i > 0 && hasKey(s.slice(0, i))) return `${t(s.slice(0, i))}: ${s.slice(i + 2)}`;
  return s;
};

/** Explicación de cada código de falla de la prueba de conexión. */
function connReason(code: string): string {
  switch (code) {
    case "dns": return t("No se pudo resolver el nombre del servidor (DNS).");
    case "refused": return t("El servidor rechazó la conexión (puerto cerrado o servicio apagado).");
    case "timeout": return t("Se agotó el tiempo de espera: el servidor no respondió.");
    case "tls": return t("Falló la conexión segura (TLS o certificado). Si el servidor usa un certificado propio, activa «Confiar en el certificado».");
    case "auth": return t("El servidor rechazó el usuario o la contraseña.");
    case "expired": return t("La contraseña venció o el servidor exige cambiarla.");
    case "policy": return t("SQL Server rechazó la contraseña nueva por su política de contraseñas.");
    case "config": return t("Datos de conexión incompletos.");
    default: return t("No se pudo completar la conexión.");
  }
}

function connNote(note?: string): string {
  switch (note) {
    case "tls": return t("conexión cifrada (TLS)");
    case "plain": return t("sin cifrado TLS: el servidor no lo ofrece");
    case "mssql_nodb": return t("autenticado (la base de datos predeterminada del usuario no está disponible)");
    case "pg_nodb": return t("autenticado (no existe la base «postgres»)");
    default: return "";
  }
}

/**
 * Mensaje de una prueba de conexión (o de un cambio de contraseña) en el idioma activo,
 * armado a partir del código. El detalle del servidor se muestra tal cual.
 */
export function connMessage(r: ConnResult, kind: "test" | "change" = "test"): string {
  const withDetail = (base: string) => (r.detail ? `${base} ${t("Detalle: {{detail}}", { detail: r.detail })}` : base);
  if (r.code === "config") return errText(r.message);
  if (r.code === "not_updated") return t("SQL Server ya tiene la contraseña nueva, pero no se pudo actualizar el registro ({{detail}}). Anota la contraseña que escribiste antes de cerrar este diálogo.", { detail: errText(r.detail ?? "") });
  if (r.code === "not_saved") return t("SQL Server y el registro ya tienen la contraseña nueva, pero no se pudo escribir la bóveda a disco ({{detail}}). Guarda la bóveda (Ctrl+S) antes de cerrar ShhPass.", { detail: errText(r.detail ?? "") });
  if (kind === "change") {
    if (r.code === "ok") return t("Contraseña cambiada en SQL Server y verificada ({{ms}} ms).", { ms: r.ms });
    if (r.code === "changed_unverified")
      return r.detail
        ? t("SQL Server aceptó la contraseña nueva, pero no se pudo verificar: {{detail}}", { detail: r.detail })
        : t("SQL Server aceptó la contraseña nueva, pero la verificación no respondió a tiempo.");
  }
  if (r.ok) {
    const base = t("Credenciales correctas en {{engine}} ({{ms}} ms)", { engine: engineLabel(r.engine ?? ""), ms: r.ms });
    const note = connNote(r.note);
    return note ? `${base} · ${note}` : base;
  }
  if (r.code === "timeout" && !r.detail) return `${connReason("timeout")} ${t("(límite de {{s}} s)", { s: 12 })}`;
  return withDetail(connReason(r.code));
}