import { open, save } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { EntryDto, EntryInput, GenOpts, GroupDto, Settings, VaultInfo, api, connMessage, errText } from "./api";
import { setLang, systemLang, t } from "./i18n";
import { applyTheme } from "./themes";
import { WIDE_MIN, ekey, openModal, patch, sortEntries, st, toast } from "./store";

// ───────────── Arranque ─────────────

export async function initApp() {
  const s = await api.getSettings();
  setLang(s.lang || systemLang());
  patch({ settings: s, ready: true });
  applyTheme(s.theme, s.mode, s.overrides, s.fontSize, s.rowHeight);
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    const c = st().settings;
    applyTheme(c.theme, c.mode, c.overrides, c.fontSize, c.rowHeight);
  });

  await listen("vaults-changed", async () => {
    await refreshVaults();
    if (st().vaults.some((v) => v.locked)) patch({ genHistory: [] });
  });
  await listen<string[]>("lock-failed", (e) => toast(t("No se pudo bloquear: {{list}}", { list: e.payload.map(lockFailText).join("; ") }), "error"));

  // Bloqueo al minimizar
  const win = getCurrentWindow();
  await win.onResized(async () => {
    if (st().settings.lockOnMinimize && (await win.isMinimized())) await api.lockAll(false);
  });

  // Actividad del usuario para el temporizador de inactividad
  let last = 0;
  const bump = () => {
    const n = Date.now();
    if (n - last > 1000) {
      last = n;
      api.touch().catch(() => {});
    }
  };
  ["mousemove", "mousedown", "keydown", "wheel"].forEach((ev) => window.addEventListener(ev, bump, true));

  window.addEventListener("resize", () => {
    const wide = window.innerWidth >= WIDE_MIN;
    if (wide !== st().wide) patch({ wide });
  });

  await refreshVaults();
  for (const p of await api.launchArgs()) await unlockFlow(p);
}

/** «Bóveda: motivo» de un bloqueo fallido, con el motivo en el idioma activo. */
function lockFailText(s: string): string {
  const i = s.indexOf(": ");
  return i > 0 ? `${s.slice(0, i)}: ${errText(s.slice(i + 2))}` : errText(s);
}

export async function applySettings(p: Partial<Settings>) {
  const s = { ...st().settings, ...p };
  if (p.lang !== undefined) setLang(s.lang || systemLang());
  patch({ settings: s });
  applyTheme(s.theme, s.mode, s.overrides, s.fontSize, s.rowHeight);
  try {
    await api.setSettings(s);
  } catch (e) {
    toast(errText(e), "error");
  }
}

// ───────────── Bóvedas ─────────────

export async function refreshVaults() {
  const vaults = await api.listVaults();
  const s = st();
  let active = s.active && vaults.some((v) => v.id === s.active) ? s.active : vaults[0]?.id ?? null;
  const trees = { ...s.trees };
  for (const v of vaults) if (v.locked) delete trees[v.id];
  for (const id of Object.keys(trees)) if (!vaults.some((v) => v.id === id)) delete trees[id];
  const lockedIds = new Set(vaults.filter((v) => v.locked).map((v) => v.id));
  const icons = { ...s.icons };
  const tags = { ...s.tags };
  for (const id of Object.keys(icons)) if (lockedIds.has(id) || !vaults.some((v) => v.id === id)) delete icons[id];
  for (const id of Object.keys(tags)) if (lockedIds.has(id) || !vaults.some((v) => v.id === id)) delete tags[id];
  patch({
    vaults,
    active,
    trees,
    icons,
    tags,
    reveal: lockedIds.size ? null : s.reveal,
    connTests: lockedIds.size ? {} : s.connTests,
    search: active && lockedIds.has(active) ? null : s.search,
    entries: s.entries.filter((e) => !lockedIds.has(e.vault)),
    sel: s.sel.filter((k) => !lockedIds.has(k.split("|")[0])),
  });
  const av = vaults.find((v) => v.id === active);
  if (av && !av.locked && !st().trees[av.id]) {
    await loadTree(av.id);
    await reloadEntries();
  }
}

export async function activate(id: string) {
  patch({ active: id, search: null, sel: [], cursorR: 0, cursorC: 0 });
  const v = st().vaults.find((x) => x.id === id);
  if (v && !v.locked) {
    if (!st().trees[id]) await loadTree(id);
    await reloadEntries();
  } else patch({ entries: [] });
}

export async function loadTree(id: string) {
  try {
    const tree = await api.getTree(id);
    const s = st();
    const root = tree.find((g) => g.isRoot)!;
    let cur = s.groupSel[id];
    if (!cur || !tree.some((g) => g.id === cur)) cur = root.id;
    // «Todos los registros» es la vista por defecto la primera vez que se carga la bóveda
    const allView = s.allView[id] === undefined ? { ...s.allView, [id]: true } : s.allView;
    if (allView[id]) cur = root.id;
    patch({
      trees: { ...s.trees, [id]: tree },
      groupSel: { ...s.groupSel, [id]: cur },
      expanded: { ...s.expanded, [root.id]: s.expanded[root.id] ?? true },
      allView,
    });
    await loadMeta(id);
  } catch (e) {
    toast(errText(e), "error");
  }
}

export async function reloadEntries() {
  const s = st();
  const id = s.active;
  if (!id) return patch({ entries: [] });
  const v = s.vaults.find((x) => x.id === id);
  if (!v || v.locked) return patch({ entries: [] });
  try {
    let list: EntryDto[];
    if (s.search && s.search.query.trim()) {
      list = await api.search(
        s.search.scope === "global" ? null : id,
        s.search.query,
        s.search.scope === "group" ? s.groupSel[id] : null,
      );
    } else if (s.allView[id]) {
      // Todos los registros: la raíz con todos sus subgrupos (el núcleo excluye la papelera)
      const root = s.trees[id]?.find((g) => g.isRoot)?.id ?? s.groupSel[id];
      list = root ? await api.listEntries(id, root, true) : [];
    } else {
      const g = s.groupSel[id];
      list = g ? await api.listEntries(id, g, s.settings.showRecursive) : [];
    }
    list = sortEntries(list, st().sort);
    const keys = new Set(list.map(ekey));
    const cur = st();
    patch({
      entries: list,
      sel: cur.sel.filter((k) => keys.has(k)),
      cursorR: Math.min(cur.cursorR, Math.max(0, list.length - 1)),
    });
  } catch (e) {
    toast(errText(e), "error");
    await refreshVaults();
  }
}

export async function selectGroup(gid: string) {
  const s = st();
  if (!s.active) return;
  patch({
    groupSel: { ...s.groupSel, [s.active]: gid },
    allView: { ...s.allView, [s.active]: false },
    search: null, sel: [], cursorR: 0, anchor: 0,
  });
  await reloadEntries();
}

/** Vista «Todos los registros» de la bóveda activa. */
export async function selectAll() {
  const s = st();
  if (!s.active) return;
  const root = s.trees[s.active]?.find((g) => g.isRoot)?.id;
  if (!root) return;
  patch({
    groupSel: { ...s.groupSel, [s.active]: root },
    allView: { ...s.allView, [s.active]: true },
    search: null, sel: [], cursorR: 0, anchor: 0,
  });
  await reloadEntries();
}

export function setSort(key: string) {
  const cur = st().sort;
  const sort = cur && cur.key === key ? (cur.dir === 1 ? { key, dir: -1 as const } : null) : { key, dir: 1 as const };
  patch({ sort, entries: sortEntries(st().entries, sort) });
}

/** Ejecuta una mutación, guarda si corresponde y refresca la vista. */
const saving = new Map<string, { running: boolean; pending: boolean }>();

/** Guarda en segundo plano: la interfaz no espera al cifrado. Varios cambios seguidos se agrupan. */
export function scheduleSave(vault: string) {
  const s = saving.get(vault) ?? { running: false, pending: false };
  saving.set(vault, s);
  if (s.running) {
    s.pending = true;
    return;
  }
  s.running = true;
  (async () => {
    try {
      do {
        s.pending = false;
        await api.saveVault(vault);
      } while (s.pending);
    } catch (e) {
      if (String(e) !== "Bóveda no encontrada") toast(t("No se pudo guardar: {{error}}", { error: errText(e) }), "error");
    } finally {
      s.running = false;
      await refreshVaults();
    }
  })();
}

export async function mutate<T>(vault: string, fn: () => Promise<T>, opts: { tree?: boolean } = {}): Promise<T | undefined> {
  try {
    const r = await fn();
    await refreshVaults();
    if (opts.tree) await loadTree(vault);
    await reloadEntries();
    if (st().settings.autoSave) scheduleSave(vault); // el indicador ● queda hasta que termine
    return r;
  } catch (e) {
    toast(errText(e), "error");
    await refreshVaults();
    await reloadEntries();
    return undefined;
  }
}

function addRecent(path: string, keyfile?: string) {
  const s = st().settings;
  const r = [path, ...s.recent.filter((p) => p !== path)].slice(0, 8);
  const keyfiles = { ...s.keyfiles };
  if (keyfile) keyfiles[path] = keyfile;
  else delete keyfiles[path];
  applySettings({ recent: r, keyfiles });
}

/** Abre la bóveda más reciente desde la pantalla de inicio. Devuelve un mensaje de error o null. */
export async function openRecent(path: string, password: string, keyfile: string): Promise<string | null> {
  try {
    const info = await api.openVault(path, password, keyfile || null);
    addRecent(path, keyfile);
    await refreshVaults();
    await activate(info.id);
    return null;
  } catch (e) {
    return errText(e);
  }
}

export async function unlockFlow(path: string) {
  let usedKeyfile = "";
  const info = await openModal<VaultInfo>("open", {
    title: t("Abrir bóveda"),
    path,
    keyfile: st().settings.keyfiles[path] ?? "",
    submit: async (v: { password: string; keyfile: string }) => {
      try {
        usedKeyfile = v.keyfile;
        return { ok: await api.openVault(path, v.password, v.keyfile || null) };
      } catch (e) {
        return { error: errText(e) };
      }
    },
  });
  if (info) {
    addRecent(path, usedKeyfile);
    await refreshVaults();
    await activate(info.id);
  }
}

export async function openVaultFlow(path?: string) {
  const p =
    path ??
    (await open({ multiple: false, filters: [{ name: t("Bóveda KeePass"), extensions: ["kdbx"] }, { name: t("Todos los archivos"), extensions: ["*"] }] }));
  if (typeof p === "string") await unlockFlow(p);
}

export async function newVaultFlow() {
  const path = await save({ title: t("Crear bóveda"), defaultPath: t("MisContraseñas.kdbx"), filters: [{ name: t("Bóveda KeePass"), extensions: ["kdbx"] }] });
  if (!path) return;
  const info = await openModal<VaultInfo>("newvault", {
    path,
    submit: async (v: { name: string; password: string; keyfile: string }) => {
      try {
        return { ok: await api.createVault(path, v.password, v.name, v.keyfile || null) };
      } catch (e) {
        return { error: errText(e) };
      }
    },
  });
  if (info) {
    addRecent(path);
    await refreshVaults();
    await activate(info.id);
  }
}

export async function saveActive() {
  const id = st().active;
  if (!id) return;
  try {
    await api.saveVault(id);
    await refreshVaults();
    toast(t("Bóveda guardada"), "ok");
  } catch (e) {
    toast(errText(e), "error");
  }
}

export async function closeVaultFlow(id: string) {
  try {
    await api.closeVault(id, false);
  } catch (e) {
    if (String(e) !== "CAMBIOS_SIN_GUARDAR") return toast(errText(e), "error");
    const r = await openModal<number>("confirm", {
      title: t("Cambios sin guardar"),
      message: t("La bóveda tiene cambios sin guardar."),
      buttons: [t("Guardar y cerrar"), t("Descartar"), t("Cancelar")],
    });
    if (r === 0) {
      try {
        await api.saveVault(id);
        await api.closeVault(id, true);
      } catch (e2) {
        return toast(errText(e2), "error");
      }
    } else if (r === 1) await api.closeVault(id, true);
    else return;
  }
  await refreshVaults();
  const a = st().active;
  if (a) await activate(a);
  else patch({ entries: [] });
}

export async function lockVault(id: string) {
  try {
    await api.lockVault(id, false);
  } catch (e) {
    return toast(errText(e), "error");
  }
  patch({ genHistory: [] });
  await refreshVaults();
}

export async function lockAllNow() {
  const failed = await api.lockAll(false);
  if (failed.length) toast(t("No se pudo bloquear: {{list}}", { list: failed.map(lockFailText).join("; ") }), "error");
  patch({ genHistory: [] });
  await refreshVaults();
}

/** Pide la contraseña maestra para operaciones sensibles. */
export async function askMaster(vault: string, reason: string): Promise<string | undefined> {
  return openModal<string>("prompt", {
    title: t("Contraseña maestra requerida"),
    label: reason,
    password: true,
    validate: async (pw: string) => ((await api.verifyMaster(vault, pw)) ? null : t("Contraseña maestra incorrecta")),
  });
}

export async function changeMasterFlow() {
  const id = st().active;
  if (!id) return;
  const ok = await openModal<boolean>("changemaster", { vault: id });
  if (ok) {
    await refreshVaults();
    toast(t("Contraseña maestra actualizada"), "ok");
  }
}

// ───────────── Registros ─────────────

export function currentEntries(): EntryDto[] {
  const s = st();
  const set = new Set(s.sel);
  const picked = s.entries.filter((e) => set.has(ekey(e)));
  if (picked.length) return picked;
  const c = s.entries[s.cursorR];
  return c ? [c] : [];
}

export async function newEntry() {
  const s = st();
  if (!s.active || s.vaults.find((v) => v.id === s.active)?.locked) return;
  const group = s.groupSel[s.active];
  const recycle = s.trees[s.active]?.find((g) => g.id === group)?.isRecycle;
  if (recycle) return toast(t("No se pueden crear registros en la papelera"), "error");
  await openModal("entry", { vault: s.active, group, entry: null });
}

export async function editEntry(e?: EntryDto) {
  const t = e ?? currentEntries()[0];
  if (t) await openModal("entry", { vault: t.vault, group: t.group, entry: t });
}

export async function saveEntryInput(vault: string, input: EntryInput): Promise<string | undefined> {
  return mutate(vault, () => api.saveEntry(vault, input), { tree: false });
}

function inRecycle(tree: GroupDto[] | undefined, gid: string): boolean {
  if (!tree) return false;
  const byId = new Map(tree.map((g) => [g.id, g]));
  let cur = byId.get(gid);
  while (cur) {
    if (cur.isRecycle) return true;
    cur = cur.parent ? byId.get(cur.parent) : undefined;
  }
  return false;
}

export async function deleteSelected() {
  const list = currentEntries();
  if (!list.length) return;
  const perm = list.some((e) => inRecycle(st().trees[e.vault], e.group));
  if (st().settings.confirmDelete || perm) {
    const r = await openModal<number>("confirm", {
      title: perm ? t("Eliminar definitivamente") : t("Eliminar registros"),
      message: perm
        ? t("¿Eliminar {{n}} registro(s) de forma permanente? No se puede deshacer.", { n: list.length })
        : t("¿Mover {{n}} registro(s) a la papelera?", { n: list.length }),
      buttons: [t("Eliminar"), t("Cancelar")],
      danger: true,
    });
    if (r !== 0) return;
  }
  const byVault = new Map<string, string[]>();
  for (const e of list) byVault.set(e.vault, [...(byVault.get(e.vault) ?? []), e.id]);
  for (const [v, ids] of byVault) {
    await mutate(v, () => api.deleteEntries(v, ids, false), { tree: true });
  }
  patch({ sel: [] });
}

export async function duplicateSelected() {
  const list = currentEntries();
  const byVault = new Map<string, string[]>();
  for (const e of list) byVault.set(e.vault, [...(byVault.get(e.vault) ?? []), e.id]);
  for (const [v, ids] of byVault) await mutate(v, () => api.duplicateEntries(v, ids));
}

export async function moveEntriesTo(vault: string, ids: string[], gid: string) {
  await mutate(vault, () => api.moveEntries(vault, ids, gid), { tree: true });
}

export async function copyField(e: EntryDto | undefined, field: string, label: string) {
  if (!e) return;
  try {
    const secs = await api.copyField(e.vault, e.id, field);
    toast(secs ? t("{{label}} copiado (se borra en {{s}} s)", { label, s: secs }) : t("{{label}} copiado", { label }), "ok");
  } catch (err) {
    toast(errText(err), "error");
  }
}

export async function openEntryUrl(e?: EntryDto) {
  if (!e) return;
  try {
    await api.openUrl(e.vault, e.id);
  } catch (err) {
    toast(errText(err), "error");
  }
}

export async function setCell(e: EntryDto, field: string, value: string, prot: boolean) {
  await mutate(e.vault, () => api.setField(e.vault, e.id, field, value, prot));
}

// ───────────── Grupos ─────────────

export async function newGroup(parent?: string) {
  const s = st();
  const vault = s.active;
  if (!vault) return;
  const p = parent ?? s.groupSel[vault];
  const name = await openModal<string>("prompt", { title: t("Nuevo grupo"), label: t("Nombre del grupo"), value: "" });
  if (!name?.trim()) return;
  const id = await mutate(vault, () => api.addGroup(vault, p, name.trim()), { tree: true });
  if (id) {
    patch({ expanded: { ...st().expanded, [p]: true } });
    await selectGroup(id);
  }
}

export async function renameGroup(gid?: string) {
  const s = st();
  const vault = s.active;
  if (!vault) return;
  const id = gid ?? s.groupSel[vault];
  const g = s.trees[vault]?.find((x) => x.id === id);
  if (!g || g.isRecycle) return;
  const name = await openModal<string>("prompt", { title: t("Renombrar grupo"), label: t("Nombre"), value: g.name });
  if (!name?.trim() || name === g.name) return;
  await mutate(vault, () => api.renameGroup(vault, id, name.trim()), { tree: true });
}

export async function deleteGroup(gid?: string) {
  const s = st();
  const vault = s.active;
  if (!vault) return;
  const id = gid ?? s.groupSel[vault];
  const tree = s.trees[vault];
  const g = tree?.find((x) => x.id === id);
  if (!g || g.isRoot || g.isRecycle) return;
  const perm = inRecycle(tree, id);
  const r = await openModal<number>("confirm", {
    title: t("Eliminar grupo"),
    message: perm
      ? t("¿Eliminar definitivamente «{{name}}» con todo su contenido?", { name: g.name })
      : t("¿Mover «{{name}}» y todo su contenido a la papelera?", { name: g.name }),
    buttons: [t("Eliminar"), t("Cancelar")],
    danger: true,
  });
  if (r !== 0) return;
  const parent = g.parent!;
  patch({ groupSel: { ...s.groupSel, [vault]: parent } });
  await mutate(vault, () => api.deleteGroup(vault, id, false), { tree: true });
}

export async function moveGroupTo(gid: string, to: string) {
  const vault = st().active;
  if (!vault || gid === to) return;
  await mutate(vault, () => api.moveGroup(vault, gid, to), { tree: true });
}

export async function editColumns() {
  const s = st();
  const vault = s.active;
  if (!vault) return;
  await openModal("columns", { vault, group: s.groupSel[vault] });
}

// ───────────── Búsqueda ─────────────

export function focusSearch(scope: "group" | "global") {
  const s0 = st();
  if (!s0.vaults.some((v) => v.id === s0.active && !v.locked)) return; // el buscador solo existe dentro de una bóveda abierta
  patch({ search: { query: st().search?.query ?? "", scope } });
  setTimeout(() => {
    const el = document.getElementById("search-box") as HTMLInputElement | null;
    el?.focus();
    el?.select();
  }, 0);
}

export async function runSearch(query: string, scope: "group" | "global") {
  patch({ search: query || st().search ? { query, scope } : null, sel: [], cursorR: 0, anchor: 0 });
  await reloadEntries();
}

export async function clearSearch() {
  patch({ search: null });
  await reloadEntries();
}

// ───────────── Importar / exportar ─────────────

export async function exportKdbxFlow() {
  const vault = st().active;
  if (!vault) return;
  const master = await askMaster(vault, t("Escribe la contraseña maestra para exportar una copia de la bóveda."));
  if (master === undefined) return;
  const path = await save({ title: t("Guardar copia de la bóveda"), defaultPath: t("copia.kdbx"), filters: [{ name: t("Bóveda KeePass"), extensions: ["kdbx"] }] });
  if (!path) return;
  try {
    await api.exportKdbx(vault, path, master, null);
    toast(t("Copia .kdbx guardada"), "ok");
  } catch (e) {
    toast(errText(e), "error");
  }
}

export async function exportCsvFlow() {
  const vault = st().active;
  if (!vault) return;
  const warn = await openModal<number>("confirm", {
    title: t("Exportar a CSV"),
    message: t("El archivo CSV contendrá todas tus contraseñas en texto plano, sin cifrar. Bórralo cuando termines de usarlo."),
    buttons: [t("Continuar"), t("Cancelar")],
    danger: true,
  });
  if (warn !== 0) return;
  const master = await askMaster(vault, t("Escribe la contraseña maestra para exportar a CSV."));
  if (master === undefined) return;
  const path = await save({ title: t("Exportar CSV"), defaultPath: "shhpass.csv", filters: [{ name: "CSV", extensions: ["csv"] }] });
  if (!path) return;
  try {
    const n = await api.exportCsv(vault, path, master);
    toast(t("{{n}} registros exportados", { n }), "ok");
  } catch (e) {
    toast(errText(e), "error");
  }
}

export async function importCsvFlow() {
  const s = st();
  const vault = s.active;
  if (!vault) return;
  const path = await open({ multiple: false, filters: [{ name: "CSV", extensions: ["csv"] }] });
  if (typeof path !== "string") return;
  const n = await mutate(vault, () => api.importCsv(vault, path, s.groupSel[vault]), { tree: true });
  if (n !== undefined) toast(t("{{n}} registros importados", { n }), "ok");
}

export async function importKdbxFlow() {
  const s = st();
  const vault = s.active;
  if (!vault) return;
  const path = await open({ multiple: false, filters: [{ name: t("Bóveda KeePass"), extensions: ["kdbx"] }] });
  if (typeof path !== "string") return;
  const group = s.groupSel[vault];
  const n = await openModal<number>("open", {
    title: t("Importar bóveda: contraseña de la bóveda de origen"),
    path,
    submitLabel: t("Importar"),
    submit: async (v: { password: string; keyfile: string }) => {
      try {
        const n = await api.importKdbx(vault, path, v.password, v.keyfile || null, group);
        if (st().settings.autoSave) await api.saveVault(vault);
        return { ok: n };
      } catch (e) {
        return { error: errText(e) };
      }
    },
  });
  if (n !== undefined) {
    await refreshVaults();
    await loadTree(vault);
    await reloadEntries();
    toast(t("{{n}} registros importados", { n }), "ok");
  }
}

export async function openGenerator(pick = false): Promise<string | undefined> {
  return openModal<string>("generator", { pick });
}

// ───────────── Íconos y etiquetas ─────────────

/** Carga la biblioteca de íconos y el catálogo de etiquetas de la bóveda. */
export async function loadMeta(id: string) {
  try {
    const [icons, tags] = await Promise.all([api.listIcons(id), api.getTags(id)]);
    const map: Record<string, string> = {};
    for (const i of icons) map[i.id] = `data:image/png;base64,${i.data}`;
    const s = st();
    patch({ icons: { ...s.icons, [id]: map }, tags: { ...s.tags, [id]: tags } });
  } catch (e) {
    toast(errText(e), "error");
  }
}

/** Reduce una imagen a PNG de hasta 128 px y la agrega a la biblioteca de la bóveda. */
export async function addIconFromFile(vault: string, file: File): Promise<string | undefined> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w0 = img.naturalWidth || 128, h0 = img.naturalHeight || 128;
    const k = Math.min(1, 128 / Math.max(w0, h0));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w0 * k));
    c.height = Math.max(1, Math.round(h0 * k));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const b64 = c.toDataURL("image/png").split(",")[1];
    const id = await mutate(vault, () => api.addIcon(vault, b64));
    await loadMeta(vault);
    return id;
  } catch (e) {
    toast(t("No se pudo usar la imagen: {{error}}", { error: errText(e) }), "error");
    return undefined;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function setGroupIconFlow(gid?: string) {
  const s = st();
  const vault = s.active;
  if (!vault) return;
  const id = gid ?? s.groupSel[vault];
  const g = s.trees[vault]?.find((x) => x.id === id);
  if (!g) return;
  const r = await openModal<{ icon: string | null }>("iconpicker", {
    vault,
    current: g.icon,
    title: t("Ícono del grupo «{{name}}»", { name: g.name }),
    note: t("Se aplicará a todos los registros existentes y nuevos del grupo y de sus subgrupos."),
  });
  if (!r) return;
  const n = await mutate(vault, () => api.setGroupIcon(vault, id, r.icon), { tree: true });
  if (n !== undefined) toast(r.icon ? t("Ícono aplicado a {{n}} registro(s)", { n }) : t("Ícono del grupo quitado"), "ok");
}

export async function saveTags(vault: string, tags: import("./api").TagDef[]) {
  await mutate(vault, () => api.setTags(vault, tags));
  await loadMeta(vault);
}

// ───────────── Contraseña en celda, filas y notas ─────────────

let revealTimer = 0;

export function hideReveal() {
  window.clearTimeout(revealTimer);
  if (st().reveal) patch({ reveal: null });
}

/** Muestra la contraseña actual del registro en su celda durante unos segundos. */
export async function revealPassword(e: EntryDto) {
  try {
    const s = await api.secrets(e.vault, e.id);
    patch({ reveal: { key: ekey(e), value: s.password } });
    window.clearTimeout(revealTimer);
    revealTimer = window.setTimeout(hideReveal, 20000);
  } catch (err) {
    toast(errText(err), "error");
  }
}

/** Genera una contraseña nueva, la guarda en el registro y la mantiene oculta. */
export async function quickRegenerate(e: EntryDto, opts: GenOpts) {
  try {
    const [pw] = await api.generate(opts, 1);
    if (!pw) return toast(t("Elige al menos un tipo de carácter"), "error");
    await setCell(e, "Password", pw, true);
    hideReveal();
    toast(t("Contraseña nueva generada y guardada (oculta)"), "ok");
  } catch (err) {
    toast(errText(err), "error");
  }
}

export function toggleRow(e: EntryDto, force?: boolean) {
  const k = ekey(e);
  const cur = st().expandedRows;
  const open = cur.includes(k);
  const want = force ?? !open;
  if (want === open) return;
  patch({ expandedRows: want ? [...cur, k] : cur.filter((x) => x !== k) });
}

export async function openNotes(e: EntryDto) {
  const s = st();
  if (s.wide) patch({ notesOpen: true, sel: [ekey(e)], cursorR: Math.max(0, s.entries.findIndex((x) => ekey(x) === ekey(e))) });
  else await openModal("notes", { entry: e });
}
/** Asigna o quita la etiqueta de color a los registros indicados (de una o varias bóvedas). */
export async function setEntriesTag(list: EntryDto[], tag: string | null) {
  const byVault = new Map<string, string[]>();
  for (const e of list) byVault.set(e.vault, [...(byVault.get(e.vault) ?? []), e.id]);
  for (const [v, ids] of byVault) await mutate(v, () => api.setEntriesTag(v, ids, tag));
}
// ───────────── Prueba de conexión ─────────────

/** Qué le falta a un registro para poder probar la conexión (vacío = listo). */
export function connMissing(e: EntryDto): string[] {
  const m: string[] = [];
  if (e.conn.kind !== "database") return [t("Tipo de conexión «Base de datos»")];
  if (!e.conn.engine) m.push(t("motor"));
  if (!e.url.trim()) m.push(t("servidor en URL"));
  if (!e.username) m.push(t("usuario"));
  if (!e.hasPassword) m.push(t("contraseña"));
  return m;
}

/**
 * Un solo intento de inicio de sesión por clic: nunca se reintenta solo (evita bloquear la cuenta).
 * Devuelve true si en el proceso se renovó la contraseña del registro (SQL Server vencida).
 */
export async function testConnection(e: EntryDto): Promise<boolean> {
  const k = ekey(e);
  const cur = st().connTests[k];
  if (cur?.running || connMissing(e).length) return false;
  patch({ connTests: { ...st().connTests, [k]: { running: true, result: cur?.result } } });
  let result: import("./api").ConnResult;
  try {
    result = await api.testConnection(e.vault, e.id);
  } catch (err) {
    result = { ok: false, code: "config", ms: 0, message: errText(err) };
  }
  patch({ connTests: { ...st().connTests, [k]: { running: false, result, at: Date.now() } } });
  // SQL Server con contraseña vencida: ofrecer renovarla en ese momento
  if (result.code === "expired" && e.conn.engine === "mssql") {
    return (await openModal<boolean>("dbpassword", { entry: e, reason: connMessage(result) })) === true;
  }
  toast(connMessage(result), result.ok ? "ok" : "error");
  return false;
}

/** Renueva en el servidor la contraseña vencida del registro y la guarda en la bóveda. */
export async function changeDbPassword(e: EntryDto, newPassword: string): Promise<import("./api").ConnResult> {
  let result: import("./api").ConnResult;
  try {
    result = await api.changeDbPassword(e.vault, e.id, newPassword);
  } catch (err) {
    result = { ok: false, code: "config", ms: 0, message: errText(err) };
  }
  if (result.ok) {
    patch({ connTests: { ...st().connTests, [ekey(e)]: { running: false, result, at: Date.now() } } });
    await refreshVaults();
    await reloadEntries();
  }
  return result;
}
/** Cambio rápido del tipo de conexión desde la tabla (aplica a todos los registros indicados). */
export async function setEntriesConn(list: EntryDto[], p: import("./api").ConnPatch) {
  const byVault = new Map<string, string[]>();
  for (const e of list) byVault.set(e.vault, [...(byVault.get(e.vault) ?? []), e.id]);
  // El resultado de una prueba anterior ya no aplica con otra configuración
  const tests = { ...st().connTests };
  for (const e of list) delete tests[ekey(e)];
  patch({ connTests: tests });
  for (const [v, ids] of byVault) await mutate(v, () => api.setEntriesConn(v, ids, p));
}