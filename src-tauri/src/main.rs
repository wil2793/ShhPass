#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod conn_test;
mod generator;
mod io;
mod settings;
mod vault;

use generator::GenOpts;
use keepass::Database;
use settings::Settings;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;
use vault::*;

pub struct AppState {
    vaults: Mutex<Vec<Vault>>,
    settings: Mutex<Settings>,
    settings_path: PathBuf,
    last_activity: Mutex<Instant>,
    /// Serializa los guardados a disco (se guarda fuera del bloqueo principal de bóvedas).
    save_lock: Mutex<()>,
}

type R<T> = Result<T, String>;

fn with_vault<T>(state: &AppState, id: &str, f: impl FnOnce(&mut Vault) -> R<T>) -> R<T> {
    let mut vs = state.vaults.lock().map_err(|_| "Estado interno bloqueado")?;
    let v = vs.iter_mut().find(|v| v.id == id).ok_or("Bóveda no encontrada")?;
    f(v)
}

fn infos(state: &AppState) -> Vec<VaultInfo> {
    state.vaults.lock().map(|vs| vs.iter().map(|v| v.info()).collect()).unwrap_or_default()
}

fn canon(p: &str) -> PathBuf {
    std::fs::canonicalize(p).unwrap_or_else(|_| PathBuf::from(p))
}

fn file_stem(p: &str) -> String {
    PathBuf::from(p).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "Bóveda".into())
}

// ───────────── Ajustes ─────────────

#[tauri::command]
async fn get_settings(state: State<'_, AppState>) -> R<Settings> {
    Ok(state.settings.lock().map_err(|_| "Estado interno bloqueado")?.clone())
}

#[tauri::command]
async fn set_settings(state: State<'_, AppState>, settings: Settings) -> R<()> {
    settings::store(&state.settings_path, &settings)?;
    *state.settings.lock().map_err(|_| "Estado interno bloqueado")? = settings;
    Ok(())
}

#[tauri::command]
async fn touch(state: State<'_, AppState>) -> R<()> {
    *state.last_activity.lock().map_err(|_| "Estado interno bloqueado")? = Instant::now();
    Ok(())
}

#[tauri::command]
fn launch_args() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|a| a.to_lowercase().ends_with(".kdbx"))
        .collect()
}

// ───────────── Bóvedas ─────────────

#[tauri::command]
async fn list_vaults(state: State<'_, AppState>) -> R<Vec<VaultInfo>> {
    Ok(infos(&state))
}

#[tauri::command]
async fn open_vault(state: State<'_, AppState>, path: String, password: String, keyfile: Option<String>) -> R<VaultInfo> {
    let target = canon(&path);
    let existing = {
        let vs = state.vaults.lock().map_err(|_| "Estado interno bloqueado")?;
        vs.iter().find(|v| canon(&v.path.to_string_lossy()) == target).map(|v| v.id.clone())
    };
    if let Some(id) = existing {
        return with_vault(&state, &id, |v| {
            if v.db.is_none() {
                v.unlock(&password)?;
            } else if !v.verify(&password) {
                return Err("CLAVE_INCORRECTA".into());
            }
            Ok(v.info())
        });
    }
    let kf = keyfile.filter(|k| !k.is_empty()).map(PathBuf::from);
    let db = open_db(&PathBuf::from(&path), &password, &kf)?;
    let name = db.meta.database_name.clone().filter(|n| !n.is_empty()).unwrap_or_else(|| file_stem(&path));
    let v = Vault {
        id: uuid::Uuid::new_v4().to_string(),
        name,
        path: PathBuf::from(&path),
        keyfile: kf,
        db: Some(db),
        password: Some(zeroize::Zeroizing::new(password)),
        dirty: false,
        rev: 0,
    };
    let info = v.info();
    state.vaults.lock().map_err(|_| "Estado interno bloqueado")?.push(v);
    Ok(info)
}

#[tauri::command]
async fn create_vault(state: State<'_, AppState>, path: String, password: String, name: String, keyfile: Option<String>) -> R<VaultInfo> {
    if std::path::Path::new(&path).exists() {
        return Err("Ya existe un archivo en esa ruta".into());
    }
    let kf = keyfile.filter(|k| !k.is_empty()).map(PathBuf::from);
    let name = if name.trim().is_empty() { file_stem(&path) } else { name.trim().to_string() };
    let mut db = Database::new();
    db.meta.database_name = Some(name.clone());
    db.root_mut().name = name.clone();
    write_db(&mut db, &PathBuf::from(&path), &password, &kf)?;
    let v = Vault {
        id: uuid::Uuid::new_v4().to_string(),
        name,
        path: PathBuf::from(&path),
        keyfile: kf,
        db: Some(db),
        password: Some(zeroize::Zeroizing::new(password)),
        dirty: false,
        rev: 0,
    };
    let info = v.info();
    state.vaults.lock().map_err(|_| "Estado interno bloqueado")?.push(v);
    Ok(info)
}

#[tauri::command]
async fn close_vault(state: State<'_, AppState>, id: String, force: bool) -> R<()> {
    let mut vs = state.vaults.lock().map_err(|_| "Estado interno bloqueado")?;
    let idx = vs.iter().position(|v| v.id == id).ok_or("Bóveda no encontrada")?;
    if vs[idx].dirty && !force {
        return Err("CAMBIOS_SIN_GUARDAR".into());
    }
    vs.remove(idx);
    Ok(())
}

fn lock_all_inner(app: &AppHandle, force: bool) -> Vec<String> {
    let state = app.state::<AppState>();
    let autosave = state.settings.lock().map(|s| s.auto_save_on_lock).unwrap_or(true);
    let mut failed = vec![];
    if let Ok(mut vs) = state.vaults.lock() {
        for v in vs.iter_mut() {
            if let Err(e) = v.lock(autosave, force) {
                failed.push(format!("{}: {}", v.name, e));
            }
        }
    }
    let _ = app.emit("vaults-changed", ());
    if !failed.is_empty() {
        let _ = app.emit("lock-failed", failed.clone());
    }
    failed
}

#[tauri::command]
async fn lock_vault(app: AppHandle, state: State<'_, AppState>, id: String, force: bool) -> R<VaultInfo> {
    let autosave = state.settings.lock().map(|s| s.auto_save_on_lock).unwrap_or(true);
    let info = with_vault(&state, &id, |v| {
        v.lock(autosave, force)?;
        Ok(v.info())
    })?;
    let _ = app.emit("vaults-changed", ());
    Ok(info)
}

#[tauri::command]
async fn lock_all(app: AppHandle, force: bool) -> R<Vec<String>> {
    Ok(lock_all_inner(&app, force))
}

#[tauri::command]
async fn unlock_vault(state: State<'_, AppState>, id: String, password: String) -> R<VaultInfo> {
    with_vault(&state, &id, |v| {
        v.unlock(&password)?;
        Ok(v.info())
    })
}

#[tauri::command]
async fn verify_master(state: State<'_, AppState>, id: String, password: String) -> R<bool> {
    with_vault(&state, &id, |v| Ok(v.verify(&password)))
}

#[tauri::command]
async fn change_master(state: State<'_, AppState>, id: String, old: String, new: String, keyfile: Option<String>) -> R<()> {
    if new.is_empty() {
        return Err("La nueva contraseña no puede estar vacía".into());
    }
    with_vault(&state, &id, |v| {
        if !v.verify(&old) {
            return Err("CLAVE_INCORRECTA".into());
        }
        let prev_pw = v.password.clone();
        let prev_kf = v.keyfile.clone();
        v.password = Some(zeroize::Zeroizing::new(new));
        if let Some(k) = keyfile {
            v.keyfile = if k.is_empty() { None } else { Some(PathBuf::from(k)) };
        }
        v.db_mut()?.meta.master_key_changed = Some(keepass::db::Times::now());
        if let Err(e) = v.save() {
            v.password = prev_pw;
            v.keyfile = prev_kf;
            return Err(e);
        }
        Ok(())
    })
}

/// Guarda en disco sin bloquear al resto de la aplicación: cifra y verifica una copia de la
/// base de datos fuera del bloqueo principal, así editar y listar sigue siendo inmediato.
#[tauri::command]
async fn save_vault(state: State<'_, AppState>, id: String) -> R<VaultInfo> {
    let _guard = state.save_lock.lock().map_err(|_| "Estado interno bloqueado")?;
    let (mut db, pw, kf, path, rev) = with_vault(&state, &id, |v| {
        let db = v.db.as_ref().ok_or("BOVEDA_BLOQUEADA")?.clone();
        Ok((db, v.password.as_ref().map(|p| p.to_string()).unwrap_or_default(), v.keyfile.clone(), v.path.clone(), v.rev))
    })?;
    write_db(&mut db, &path, &pw, &kf)?;
    with_vault(&state, &id, |v| {
        if let Some(d) = v.db.as_mut() {
            d.config.version = db.config.version.clone();
            if v.rev == rev {
                v.dirty = false; // sin cambios nuevos mientras se guardaba
            }
        }
        Ok(v.info())
    })
}

/// Guarda una copia de la bóveda en otra ruta, sin cambiar la bóveda abierta.
/// `new_password` None = misma clave. Requiere la contraseña actual.
#[tauri::command]
async fn export_kdbx(state: State<'_, AppState>, id: String, path: String, master: String, new_password: Option<String>) -> R<()> {
    with_vault(&state, &id, |v| {
        if !v.verify(&master) {
            return Err("CLAVE_INCORRECTA".into());
        }
        let pw = new_password.filter(|p| !p.is_empty()).unwrap_or(master);
        let kf = v.keyfile.clone();
        let db = v.db.as_mut().ok_or("BOVEDA_BLOQUEADA")?;
        write_db(db, &PathBuf::from(&path), &pw, &kf)
    })
}

#[tauri::command]
async fn export_csv(state: State<'_, AppState>, id: String, path: String, master: String) -> R<usize> {
    with_vault(&state, &id, |v| {
        if !v.verify(&master) {
            return Err("CLAVE_INCORRECTA".into());
        }
        io::export_csv(v.db()?, &PathBuf::from(&path))
    })
}

#[tauri::command]
async fn import_csv(state: State<'_, AppState>, id: String, path: String, group: String) -> R<usize> {
    with_vault(&state, &id, |v| {
        let g = parse_gid(&group)?;
        io::import_csv(v.db_mut()?, &PathBuf::from(&path), g)
    })
}

#[tauri::command]
async fn import_kdbx(state: State<'_, AppState>, id: String, path: String, password: String, keyfile: Option<String>, group: String, prefix: Option<String>) -> R<usize> {
    let kf = keyfile.filter(|k| !k.is_empty()).map(PathBuf::from);
    let prefix = prefix.unwrap_or_else(|| "Importado".into());
    with_vault(&state, &id, |v| {
        let g = parse_gid(&group)?;
        io::import_kdbx(v.db_mut()?, &PathBuf::from(&path), &password, &kf, g, &prefix)
    })
}

// ───────────── Grupos ─────────────

#[tauri::command]
async fn get_tree(state: State<'_, AppState>, id: String) -> R<Vec<GroupDto>> {
    with_vault(&state, &id, |v| Ok(tree(v.db()?)))
}

#[tauri::command]
async fn add_group_cmd(state: State<'_, AppState>, id: String, parent: String, name: String) -> R<String> {
    with_vault(&state, &id, |v| add_group(v.db_mut()?, parse_gid(&parent)?, &name))
}

#[tauri::command]
async fn rename_group_cmd(state: State<'_, AppState>, id: String, group: String, name: String) -> R<()> {
    with_vault(&state, &id, |v| rename_group(v.db_mut()?, parse_gid(&group)?, &name))
}

#[tauri::command]
async fn delete_group_cmd(state: State<'_, AppState>, id: String, group: String, permanent: bool) -> R<()> {
    with_vault(&state, &id, |v| delete_group(v.db_mut()?, parse_gid(&group)?, permanent))
}

#[tauri::command]
async fn move_group_cmd(state: State<'_, AppState>, id: String, group: String, to: String) -> R<()> {
    with_vault(&state, &id, |v| move_group(v.db_mut()?, parse_gid(&group)?, parse_gid(&to)?))
}

#[tauri::command]
async fn set_group_columns(state: State<'_, AppState>, id: String, group: String, columns: Vec<ColumnDef>) -> R<()> {
    with_vault(&state, &id, |v| set_columns(v.db_mut()?, parse_gid(&group)?, &columns))
}

// ───────────── Prueba de conexión ─────────────

/// Intenta iniciar sesión en la base de datos del registro con su usuario y contraseña.
/// La contraseña se lee aquí, dentro de Rust: nunca viaja a la interfaz.
#[tauri::command]
async fn test_connection(state: State<'_, AppState>, id: String, entry: String) -> R<conn_test::ConnResult> {
    let params = with_vault(&state, &id, |v| conn_params_for(v.db()?, parse_eid(&entry)?))?;
    Ok(conn_test::run_test(params).await)
}

/// Renueva en SQL Server una contraseña vencida (errores 18487/18488) y, si el servidor la
/// acepta, la guarda en el registro (la anterior queda en el historial) y escribe la bóveda a
/// disco de inmediato: el servidor ya cambió, así que no se puede perder la contraseña nueva.
#[tauri::command]
async fn change_db_password(state: State<'_, AppState>, id: String, entry: String, new_password: String) -> R<conn_test::ConnResult> {
    let new_password = zeroize::Zeroizing::new(new_password);
    let eid = parse_eid(&entry)?;
    let params = with_vault(&state, &id, |v| conn_params_for(v.db()?, eid))?;
    let mut result = conn_test::change_mssql_password(params, &new_password).await;
    if !result.ok {
        return Ok(result);
    }
    let _guard = state.save_lock.lock().map_err(|_| "Estado interno bloqueado")?;
    let updated = with_vault(&state, &id, |v| set_field(v.db_mut()?, eid, "Password", &new_password, true));
    if let Err(e) = updated {
        result.code = "not_updated".into();
        result.detail = e.clone();
        result.message = format!(
            "SQL Server ya tiene la contraseña nueva, pero no se pudo actualizar el registro ({e}). \
             Anota la contraseña que escribiste antes de cerrar este diálogo."
        );
        return Ok(result);
    }
    if let Err(e) = with_vault(&state, &id, |v| v.save()) {
        result.code = "not_saved".into();
        result.detail = e.clone();
        result.message = format!(
            "SQL Server y el registro ya tienen la contraseña nueva, pero no se pudo escribir la bóveda a disco ({e}). \
             Guarda la bóveda (Ctrl+S) antes de cerrar ShhPass."
        );
    }
    Ok(result)
}

// ───────────── Íconos y etiquetas ─────────────

#[tauri::command]
async fn list_icons_cmd(state: State<'_, AppState>, id: String) -> R<Vec<IconDto>> {
    with_vault(&state, &id, |v| Ok(list_icons(v.db()?)))
}

#[tauri::command]
async fn add_icon_cmd(state: State<'_, AppState>, id: String, data: String) -> R<String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    with_vault(&state, &id, |v| add_icon(v.db_mut()?, bytes))
}

#[tauri::command]
async fn set_group_icon_cmd(state: State<'_, AppState>, id: String, group: String, icon: Option<String>) -> R<usize> {
    with_vault(&state, &id, |v| set_group_icon(v.db_mut()?, parse_gid(&group)?, icon.as_deref()))
}

#[tauri::command]
async fn get_tags_cmd(state: State<'_, AppState>, id: String) -> R<Vec<TagDef>> {
    with_vault(&state, &id, |v| Ok(get_tags(v.db()?)))
}

#[tauri::command]
async fn set_entries_tag_cmd(state: State<'_, AppState>, id: String, entries: Vec<String>, tag: Option<String>) -> R<usize> {
    with_vault(&state, &id, |v| set_entries_tag(v.db_mut()?, &eids(&entries)?, tag.as_deref()))
}

#[tauri::command]
async fn set_entries_conn_cmd(state: State<'_, AppState>, id: String, entries: Vec<String>, patch: ConnPatch) -> R<usize> {
    with_vault(&state, &id, |v| set_entries_conn(v.db_mut()?, &eids(&entries)?, &patch))
}

#[tauri::command]
async fn set_tags_cmd(state: State<'_, AppState>, id: String, tags: Vec<TagDef>) -> R<()> {
    with_vault(&state, &id, |v| set_tags(v.db_mut()?, &tags))
}

// ───────────── Registros ─────────────

#[tauri::command]
async fn list_entries_cmd(state: State<'_, AppState>, id: String, group: String, recursive: bool) -> R<Vec<EntryDto>> {
    with_vault(&state, &id, |v| list_entries(v.db()?, &v.id, parse_gid(&group)?, recursive))
}

/// Busca en una bóveda (`id` = Some) o en todas las desbloqueadas (`id` = None).
#[tauri::command]
async fn search_entries(state: State<'_, AppState>, id: Option<String>, query: String, group: Option<String>) -> R<Vec<EntryDto>> {
    let scope = match group {
        Some(g) => Some(parse_gid(&g)?),
        None => None,
    };
    let vs = state.vaults.lock().map_err(|_| "Estado interno bloqueado")?;
    let mut out = vec![];
    for v in vs.iter().filter(|v| id.as_deref().map(|i| i == v.id).unwrap_or(true)) {
        if let Some(db) = v.db.as_ref() {
            out.extend(search(db, &v.id, &query, scope));
        }
    }
    Ok(out)
}

#[tauri::command]
async fn get_secrets(state: State<'_, AppState>, id: String, entry: String) -> R<EntrySecrets> {
    with_vault(&state, &id, |v| secrets(v.db()?, parse_eid(&entry)?))
}

#[tauri::command]
async fn save_entry_cmd(state: State<'_, AppState>, id: String, input: EntryInput) -> R<String> {
    with_vault(&state, &id, |v| save_entry(v.db_mut()?, &input))
}

#[tauri::command]
async fn set_field_cmd(state: State<'_, AppState>, id: String, entry: String, name: String, value: String, protected: bool) -> R<()> {
    with_vault(&state, &id, |v| set_field(v.db_mut()?, parse_eid(&entry)?, &name, &value, protected))
}

fn eids(entries: &[String]) -> R<Vec<keepass::db::EntryId>> {
    entries.iter().map(|e| parse_eid(e)).collect()
}

#[tauri::command]
async fn delete_entries_cmd(state: State<'_, AppState>, id: String, entries: Vec<String>, permanent: bool) -> R<usize> {
    with_vault(&state, &id, |v| delete_entries(v.db_mut()?, &eids(&entries)?, permanent))
}

#[tauri::command]
async fn move_entries_cmd(state: State<'_, AppState>, id: String, entries: Vec<String>, to: String) -> R<()> {
    with_vault(&state, &id, |v| move_entries(v.db_mut()?, &eids(&entries)?, parse_gid(&to)?))
}

#[tauri::command]
async fn duplicate_entries_cmd(state: State<'_, AppState>, id: String, entries: Vec<String>, suffix: Option<String>) -> R<Vec<String>> {
    let suffix = suffix.unwrap_or_else(|| " - Copia".into());
    with_vault(&state, &id, |v| duplicate_entries(v.db_mut()?, &eids(&entries)?, &suffix))
}

/// Copia un campo al portapapeles sin pasar el valor por la interfaz. Se borra tras `clipboardClearSec`.
#[tauri::command]
async fn copy_field(app: AppHandle, state: State<'_, AppState>, id: String, entry: String, field: String) -> R<u32> {
    let value = with_vault(&state, &id, |v| field_value(v.db()?, parse_eid(&entry)?, &field))?;
    copy_text_inner(&app, &state, value)
}

#[tauri::command]
async fn copy_text(app: AppHandle, state: State<'_, AppState>, text: String) -> R<u32> {
    copy_text_inner(&app, &state, text)
}

fn copy_text_inner(app: &AppHandle, state: &AppState, text: String) -> R<u32> {
    let secs = state.settings.lock().map(|s| s.clipboard_clear_sec).unwrap_or(12);
    app.clipboard().write_text(text.clone()).map_err(|e| e.to_string())?;
    if secs > 0 {
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(secs as u64));
            if app.clipboard().read_text().map(|t| t == text).unwrap_or(false) {
                let _ = app.clipboard().clear();
            }
        });
    }
    Ok(secs)
}

#[tauri::command]
async fn open_entry_url(app: AppHandle, state: State<'_, AppState>, id: String, entry: String) -> R<()> {
    let url = with_vault(&state, &id, |v| field_value(v.db()?, parse_eid(&entry)?, "URL"))?;
    let url = url.trim().to_string();
    let lower = url.to_lowercase();
    let full = if lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("mailto:") || lower.starts_with("ftp://") {
        url
    } else if url.is_empty() || url.contains("://") || lower.starts_with("file:") || lower.starts_with("cmd:") {
        return Err("La URL del registro no es válida o no está permitida".into());
    } else {
        format!("https://{url}")
    };
    app.opener().open_url(full, None::<&str>).map_err(|e| e.to_string())
}

// ───────────── Generador ─────────────

#[tauri::command]
fn generate_passwords(opts: GenOpts, count: usize) -> Vec<String> {
    (0..count.min(50)).map(|_| generator::generate(&opts)).collect()
}

// ───────────── Vigilante de bloqueo ─────────────

#[cfg(windows)]
mod session {
    #[link(name = "user32")]
    extern "system" {
        fn OpenInputDesktop(flags: u32, inherit: i32, access: u32) -> isize;
        fn CloseDesktop(h: isize) -> i32;
    }
    /// En Windows, con la sesión bloqueada no se puede abrir el escritorio de entrada.
    pub fn is_locked() -> bool {
        unsafe {
            let h = OpenInputDesktop(0, 0, 0x0100);
            if h == 0 {
                true
            } else {
                CloseDesktop(h);
                false
            }
        }
    }
}
#[cfg(not(windows))]
mod session {
    pub fn is_locked() -> bool {
        false
    }
}

fn spawn_watcher(app: AppHandle) {
    std::thread::spawn(move || {
        let mut was_locked = false;
        let mut last_tick = Instant::now();
        loop {
            std::thread::sleep(Duration::from_secs(1));
            let state = app.state::<AppState>();
            let s = state.settings.lock().map(|s| s.clone()).unwrap_or_default();
            let gap = last_tick.elapsed();
            last_tick = Instant::now();

            let locked_now = session::is_locked();
            if locked_now && !was_locked && s.lock_on_session_lock {
                lock_all_inner(&app, false);
            }
            was_locked = locked_now;

            if gap > Duration::from_secs(30) && s.lock_on_suspend {
                lock_all_inner(&app, false);
                continue;
            }
            if s.lock_timeout_min > 0 {
                let idle = state.last_activity.lock().map(|t| t.elapsed()).unwrap_or_default();
                if idle >= Duration::from_secs(s.lock_timeout_min as u64 * 60) {
                    let any_open = state.vaults.lock().map(|vs| vs.iter().any(|v| v.db.is_some())).unwrap_or(false);
                    if any_open {
                        lock_all_inner(&app, false);
                    }
                    *state.last_activity.lock().unwrap() = Instant::now();
                }
            }
        }
    });
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            let path = dir.join("settings.json");
            let settings = settings::load(&path);
            app.manage(AppState {
                vaults: Mutex::new(vec![]),
                settings: Mutex::new(settings),
                settings_path: path,
                last_activity: Mutex::new(Instant::now()),
                save_lock: Mutex::new(()),
            });
            spawn_watcher(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            set_settings,
            touch,
            launch_args,
            list_vaults,
            open_vault,
            create_vault,
            close_vault,
            lock_vault,
            lock_all,
            unlock_vault,
            verify_master,
            change_master,
            save_vault,
            export_kdbx,
            export_csv,
            import_csv,
            import_kdbx,
            get_tree,
            add_group_cmd,
            rename_group_cmd,
            delete_group_cmd,
            move_group_cmd,
            set_group_columns,
            list_icons_cmd,
            add_icon_cmd,
            set_group_icon_cmd,
            get_tags_cmd,
            set_tags_cmd,
            set_entries_tag_cmd,
            set_entries_conn_cmd,
            test_connection,
            change_db_password,
            list_entries_cmd,
            search_entries,
            get_secrets,
            save_entry_cmd,
            set_field_cmd,
            delete_entries_cmd,
            move_entries_cmd,
            duplicate_entries_cmd,
            copy_field,
            copy_text,
            open_entry_url,
            generate_passwords,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar ShhPass");
}
