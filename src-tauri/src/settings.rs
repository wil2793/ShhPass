use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::PathBuf;

/// Ajustes persistidos en settings.json. Los campos que el núcleo necesita
/// (bloqueo, portapapeles) están tipados; el resto lo administra la interfaz
/// y se conserva tal cual en `extra`.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Minutos de inactividad antes de bloquear. 0 = nunca.
    pub lock_timeout_min: u32,
    pub lock_on_session_lock: bool,
    pub lock_on_suspend: bool,
    pub lock_on_minimize: bool,
    pub auto_save_on_lock: bool,
    pub clipboard_clear_sec: u32,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            lock_timeout_min: 5,
            lock_on_session_lock: true,
            lock_on_suspend: true,
            lock_on_minimize: false,
            auto_save_on_lock: true,
            clipboard_clear_sec: 12,
            extra: Map::new(),
        }
    }
}

pub fn load(path: &PathBuf) -> Settings {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn store(path: &PathBuf, s: &Settings) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}
