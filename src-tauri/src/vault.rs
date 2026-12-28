use base64::{engine::general_purpose::STANDARD as B64, Engine};
use keepass::db::{
    fields, CustomDataItem, CustomDataValue, CustomIconId, Entry, EntryId, EntryRef, GroupId, GroupRef, Icon, Times,
    Value as KpValue,
};
use keepass::{Database, DatabaseKey, CURRENT_TARGET_DATABASE_VERSION};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::File;
use std::path::{Path, PathBuf};
use crate::conn_test::{is_internal, ConnCfg, ConnParams, ENGINES, F_MOTOR, F_TIPO, F_TLS, F_TRUST};
use uuid::Uuid;
use zeroize::Zeroizing;

pub const COLUMNS_KEY: &str = "ShhPass.Columns";
const TS: &str = "%Y-%m-%dT%H:%M:%S";

// ───────────────────────────── DTOs ─────────────────────────────

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ColumnDef {
    pub name: String,
    #[serde(default)]
    pub protected: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct GroupDto {
    pub id: String,
    pub parent: Option<String>,
    pub name: String,
    pub notes: String,
    pub columns: Vec<ColumnDef>,
    pub is_recycle: bool,
    pub is_root: bool,
    pub icon: Option<String>,
    /// Registros que están directamente en este grupo (sin contar subgrupos)
    pub entry_count: usize,
}

#[derive(Serialize, Clone, Debug)]
pub struct FieldVal {
    pub v: String,
    pub p: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EntryDto {
    pub id: String,
    pub vault: String,
    pub group: String,
    pub group_path: String,
    pub title: String,
    pub username: String,
    pub url: String,
    pub notes: String,
    pub tags: Vec<String>,
    pub has_password: bool,
    pub fields: HashMap<String, FieldVal>,
    pub created: Option<String>,
    pub modified: Option<String>,
    pub expires: Option<String>,
    pub expired: bool,
    pub icon: Option<String>,
    pub conn: ConnCfg,
}

#[derive(Serialize, Clone, Debug)]
pub struct SecretField {
    pub name: String,
    pub value: String,
    pub protected: bool,
}

#[derive(Serialize, Clone, Debug)]
pub struct EntrySecrets {
    pub password: String,
    pub fields: Vec<SecretField>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct FieldInput {
    pub name: String,
    pub value: String,
    #[serde(default)]
    pub protected: bool,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EntryInput {
    pub id: Option<String>,
    pub group: String,
    pub title: String,
    pub username: String,
    pub password: String,
    pub url: String,
    pub notes: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub fields: Vec<FieldInput>,
    pub expires: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub conn: ConnCfg,
}

// ───────────────────────────── Helpers ─────────────────────────────

pub fn parse_gid(s: &str) -> Result<GroupId, String> {
    Uuid::parse_str(s).map(GroupId::from_uuid).map_err(|_| "Identificador de grupo inválido".to_string())
}

pub fn parse_eid(s: &str) -> Result<EntryId, String> {
    Uuid::parse_str(s).map(EntryId::from_uuid).map_err(|_| "Identificador de registro inválido".to_string())
}

pub fn make_key(pw: &str, keyfile: &Option<PathBuf>) -> Result<DatabaseKey, String> {
    let mut k = DatabaseKey::new();
    if !pw.is_empty() {
        k = k.with_password(pw);
    }
    if let Some(p) = keyfile {
        let mut f = File::open(p).map_err(|e| format!("No se pudo leer el archivo llave: {e}"))?;
        k = k.with_keyfile(&mut f).map_err(|e| e.to_string())?;
    }
    if k.is_empty() {
        return Err("Se requiere una contraseña maestra o un archivo llave".into());
    }
    Ok(k)
}

pub fn open_db(path: &Path, pw: &str, keyfile: &Option<PathBuf>) -> Result<Database, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("No se pudo leer el archivo: {e}"))?;
    let key = make_key(pw, keyfile)?;
    Database::parse(&bytes, key).map_err(|e| {
        use keepass::db::DatabaseOpenError as E;
        match e {
            E::Key(_) | E::Cryptography(_) => "CLAVE_INCORRECTA".to_string(),
            other => format!("No se pudo abrir la bóveda: {other}"),
        }
    })
}

pub fn fmt_ts(t: Option<chrono::NaiveDateTime>) -> Option<String> {
    t.map(|d| d.format(TS).to_string())
}

fn parse_ts(s: &str) -> Option<chrono::NaiveDateTime> {
    chrono::NaiveDateTime::parse_from_str(s, TS)
        .ok()
        .or_else(|| {
            chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d")
                .ok()
                .and_then(|d| d.and_hms_opt(0, 0, 0))
        })
}

fn is_known(name: &str) -> bool {
    fields::KNOWN_FIELDS.contains(&name)
}

pub fn group_columns(g: &GroupRef<'_>) -> Vec<ColumnDef> {
    g.custom_data
        .get(COLUMNS_KEY)
        .and_then(|i| match &i.value {
            Some(CustomDataValue::String(s)) => serde_json::from_str(s).ok(),
            _ => None,
        })
        .unwrap_or_default()
}

pub fn group_path(db: &Database, gid: GroupId) -> String {
    let mut parts = Vec::new();
    let mut cur = Some(gid);
    while let Some(id) = cur {
        let Some(g) = db.group(id) else { break };
        let parent = g.parent().map(|p| p.id());
        if parent.is_some() {
            parts.push(g.name.clone());
        }
        cur = parent;
    }
    parts.reverse();
    parts.join(" / ")
}

/// ¿`gid` es `ancestor` o está dentro de él?
pub fn is_within(db: &Database, gid: GroupId, ancestor: GroupId) -> bool {
    let mut cur = Some(gid);
    while let Some(id) = cur {
        if id == ancestor {
            return true;
        }
        cur = db.group(id).and_then(|g| g.parent().map(|p| p.id()));
    }
    false
}

fn recycle_gid(db: &Database) -> Option<GroupId> {
    db.meta
        .recyclebin_uuid
        .map(GroupId::from_uuid)
        .filter(|id| db.group(*id).is_some())
}

pub fn in_recycle(db: &Database, gid: GroupId) -> bool {
    recycle_gid(db).map(|r| is_within(db, gid, r)).unwrap_or(false)
}

fn ensure_recycle(db: &mut Database) -> GroupId {
    if let Some(id) = recycle_gid(db) {
        return id;
    }
    let id = db
        .root_mut()
        .add_group()
        .edit(|g| g.name = "Recycle Bin".into())
        .id();
    db.meta.recyclebin_uuid = Some(id.uuid());
    db.meta.recyclebin_enabled = Some(true);
    db.meta.recyclebin_changed = Some(Times::now());
    id
}

// ───────────────────────────── Lectura ─────────────────────────────

pub fn tree(db: &Database) -> Vec<GroupDto> {
    let recycle = recycle_gid(db);
    let mut out = Vec::new();
    fn walk(db: &Database, g: GroupRef<'_>, out: &mut Vec<GroupDto>, recycle: Option<GroupId>) {
        let parent = g.parent().map(|p| p.id().uuid().to_string());
        out.push(GroupDto {
            id: g.id().uuid().to_string(),
            is_root: parent.is_none(),
            parent,
            name: g.name.clone(),
            notes: g.notes.clone().unwrap_or_default(),
            columns: group_columns(&g),
            is_recycle: recycle == Some(g.id()),
            icon: icon_str(g.icon()),
            entry_count: g.entry_ids().count(),
        });
        let kids: Vec<GroupId> = g.group_ids().collect();
        for k in kids {
            if let Some(c) = db.group(k) {
                walk(db, c, out, recycle);
            }
        }
    }
    walk(db, db.root(), &mut out, recycle);
    out
}

pub fn entry_dto(db: &Database, vault: &str, e: &EntryRef<'_>) -> EntryDto {
    let gid = e.parent().id();
    let mut fields_map = HashMap::new();
    for (k, v) in e.fields.iter() {
        if is_known(k) || is_internal(k) {
            continue;
        }
        let p = v.is_protected();
        fields_map.insert(
            k.clone(),
            FieldVal { v: if p { String::new() } else { v.get().clone() }, p },
        );
    }
    let now = Times::now();
    let expires_on = e.times.expires == Some(true);
    EntryDto {
        id: e.id().uuid().to_string(),
        vault: vault.to_string(),
        group: gid.uuid().to_string(),
        group_path: group_path(db, gid),
        title: e.get(fields::TITLE).unwrap_or("").to_string(),
        username: e.get(fields::USERNAME).unwrap_or("").to_string(),
        url: e.get(fields::URL).unwrap_or("").to_string(),
        notes: e.get(fields::NOTES).unwrap_or("").to_string(),
        tags: e.tags.clone(),
        has_password: e.get(fields::PASSWORD).map(|p| !p.is_empty()).unwrap_or(false),
        fields: fields_map,
        created: fmt_ts(e.times.creation),
        modified: fmt_ts(e.times.last_modification),
        expires: if expires_on { fmt_ts(Some(e.times.expiry)) } else { None },
        expired: expires_on && e.times.expiry < now,
        icon: icon_str(e.icon()),
        conn: conn_cfg(e),
    }
}

fn flag(e: &Entry, name: &str) -> bool {
    e.get(name) == Some("1")
}

/// Escribe el tipo de conexión en los campos internos del registro (General = sin campos).
fn write_conn(e: &mut Entry, c: &ConnCfg) {
    for k in [F_TIPO, F_MOTOR, F_TLS, F_TRUST] {
        e.fields.remove(k);
    }
    if c.is_database() {
        e.set_unprotected(F_TIPO, "database");
        if ENGINES.contains(&c.engine.as_str()) {
            e.set_unprotected(F_MOTOR, c.engine.clone());
        }
        if c.tls {
            e.set_unprotected(F_TLS, "1");
        }
        if c.trust_cert {
            e.set_unprotected(F_TRUST, "1");
        }
    }
}

/// Cambio rápido desde la tabla: solo los campos indicados.
#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ConnPatch {
    /// "general" o "database"
    pub kind: Option<String>,
    pub engine: Option<String>,
    pub trust_cert: Option<bool>,
}

/// Aplica un cambio de tipo de conexión a varios registros. «Confiar en el certificado» solo
/// se aplica a registros de tipo Base de datos. Devuelve cuántos registros cambiaron.
pub fn set_entries_conn(db: &mut Database, ids: &[EntryId], p: &ConnPatch) -> Result<usize, String> {
    if let Some(k) = &p.kind {
        if k != "general" && k != "database" {
            return Err("Tipo de conexión no válido".into());
        }
    }
    if let Some(en) = &p.engine {
        if !en.is_empty() && !ENGINES.contains(&en.as_str()) {
            return Err("Motor de base de datos no válido".into());
        }
    }
    let mut n = 0;
    for id in ids {
        let entry = db.entry(*id).ok_or("Registro no encontrado")?;
        let cur = conn_cfg(&entry);
        drop(entry);
        let mut next = cur.clone();
        if let Some(k) = &p.kind {
            next.kind = k.clone();
        }
        if !next.is_database() {
            next = ConnCfg { kind: "general".into(), ..Default::default() };
        } else {
            if let Some(en) = &p.engine {
                next.engine = en.clone();
            }
            if let Some(t) = p.trust_cert {
                next.trust_cert = t;
            }
        }
        if next != cur {
            let mut e = db.entry_mut(*id).ok_or("Registro no encontrado")?;
            write_conn(&mut e, &next);
            e.times.last_modification = Some(Times::now());
            n += 1;
        }
    }
    Ok(n)
}

fn conn_cfg(e: &Entry) -> ConnCfg {
    if e.get(F_TIPO) != Some("database") {
        return ConnCfg { kind: "general".into(), ..Default::default() };
    }
    let engine = e.get(F_MOTOR).unwrap_or("").to_string();
    ConnCfg {
        kind: "database".into(),
        engine: if ENGINES.contains(&engine.as_str()) { engine } else { String::new() },
        tls: flag(e, F_TLS),
        trust_cert: flag(e, F_TRUST),
    }
}

/// Datos para probar la conexión de un registro de tipo Base de datos (usuario y URL del registro).
pub fn conn_params_for(db: &Database, id: EntryId) -> Result<ConnParams, String> {
    let e = db.entry(id).ok_or("Registro no encontrado")?;
    let cfg = conn_cfg(&e);
    if !cfg.is_database() {
        return Err("El registro no es de tipo Base de datos".into());
    }
    if cfg.engine.is_empty() {
        return Err("Elige el motor de base de datos del registro".into());
    }
    let server = e.get(fields::URL).unwrap_or("").trim().to_string();
    let user = e.get(fields::USERNAME).unwrap_or("").to_string();
    let password = e.get(fields::PASSWORD).unwrap_or("").to_string();
    if server.is_empty() || user.is_empty() || password.is_empty() {
        return Err("Faltan la URL, el usuario o la contraseña del registro".into());
    }
    Ok(ConnParams { engine: cfg.engine, server, user, password, tls: cfg.tls, trust_cert: cfg.trust_cert })
}

pub fn list_entries(db: &Database, vault: &str, gid: GroupId, recursive: bool) -> Result<Vec<EntryDto>, String> {
    let root = db.group(gid).ok_or("Grupo no encontrado")?;
    let mut ids: Vec<EntryId> = Vec::new();
    if recursive {
        let recycle = recycle_gid(db);
        let mut stack = vec![gid];
        while let Some(g) = stack.pop() {
            if Some(g) != recycle || Some(gid) == recycle {
                if let Some(gr) = db.group(g) {
                    ids.extend(gr.entry_ids());
                    stack.extend(gr.group_ids());
                }
            }
        }
    } else {
        ids.extend(root.entry_ids());
    }
    Ok(ids
        .into_iter()
        .filter_map(|id| db.entry(id).map(|e| entry_dto(db, vault, &e)))
        .collect())
}

pub fn search(db: &Database, vault: &str, query: &str, scope: Option<GroupId>) -> Vec<EntryDto> {
    let tokens: Vec<String> = query.split_whitespace().map(|t| t.to_lowercase()).collect();
    if tokens.is_empty() {
        return vec![];
    }
    let recycle = recycle_gid(db);
    db.iter_all_entries()
        .filter(|e| {
            let gid = e.parent().id();
            if let Some(s) = scope {
                if !is_within(db, gid, s) {
                    return false;
                }
            }
            if let Some(r) = recycle {
                if is_within(db, gid, r) && scope != Some(r) {
                    return false;
                }
            }
            let mut hay = String::new();
            for (k, v) in e.fields.iter() {
                if k == fields::PASSWORD || v.is_protected() {
                    continue;
                }
                hay.push_str(&v.get().to_lowercase());
                hay.push('\n');
            }
            hay.push_str(&e.tags.join(" ").to_lowercase());
            tokens.iter().all(|t| hay.contains(t.as_str()))
        })
        .map(|e| entry_dto(db, vault, &e))
        .collect()
}

pub fn secrets(db: &Database, id: EntryId) -> Result<EntrySecrets, String> {
    let e = db.entry(id).ok_or("Registro no encontrado")?;
    let mut fields_v: Vec<SecretField> = e
        .fields
        .iter()
        .filter(|(k, _)| !is_known(k) && !is_internal(k))
        .map(|(k, v)| SecretField { name: k.clone(), value: v.get().clone(), protected: v.is_protected() })
        .collect();
    fields_v.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(EntrySecrets { password: e.get(fields::PASSWORD).unwrap_or("").to_string(), fields: fields_v })
}

pub fn field_value(db: &Database, id: EntryId, name: &str) -> Result<String, String> {
    let e = db.entry(id).ok_or("Registro no encontrado")?;
    Ok(e.get(name).unwrap_or("").to_string())
}

// ───────────────────────────── Escritura ─────────────────────────────

macro_rules! fill_entry {
    ($e:expr, $input:expr) => {{
        let e = $e;
        e.set_unprotected(fields::TITLE, $input.title.clone());
        e.set_unprotected(fields::USERNAME, $input.username.clone());
        e.set_protected(fields::PASSWORD, $input.password.clone());
        e.set_unprotected(fields::URL, $input.url.clone());
        e.set_unprotected(fields::NOTES, $input.notes.clone());
        let keep: Vec<&str> = $input.fields.iter().map(|f| f.name.as_str()).collect();
        e.fields.retain(|k, _| is_known(k) || is_internal(k) || keep.contains(&k.as_str()));
        for f in $input.fields.iter().filter(|f| !f.name.trim().is_empty() && !is_known(&f.name) && !is_internal(&f.name)) {
            if f.protected {
                e.set_protected(f.name.clone(), f.value.clone());
            } else {
                e.set_unprotected(f.name.clone(), f.value.clone());
            }
        }
        e.tags = $input.tags.clone();
        write_conn(e, &$input.conn);
        match $input.expires.as_deref().and_then(parse_ts) {
            Some(d) => {
                e.times.expires = Some(true);
                e.times.expiry = d;
            }
            None => e.times.expires = Some(false),
        }
        e.times.last_modification = Some(Times::now());
    }};
}

pub fn save_entry(db: &mut Database, input: &EntryInput) -> Result<String, String> {
    let gid = parse_gid(&input.group)?;
    db.group(gid).ok_or("Grupo no encontrado")?;
    let eid = match &input.id {
        Some(s) => {
            let eid = parse_eid(s)?;
            let current = db.entry(eid).ok_or("Registro no encontrado")?.parent().id();
            let mut em = db.entry_mut(eid).ok_or("Registro no encontrado")?;
            if current != gid {
                em.move_to(gid).map_err(|e| e.to_string())?;
            }
            let mut tr = em.track_changes();
            fill_entry!(&mut *tr, input);
            eid
        }
        None => {
            let mut g = db.group_mut(gid).ok_or("Grupo no encontrado")?;
            let mut em = g.add_entry();
            fill_entry!(&mut *em, input);
            em.times.creation = Some(Times::now());
            em.id()
        }
    };
    set_entry_icon(db, eid, input.icon.as_deref())?;
    Ok(eid.uuid().to_string())
}

// ───────────────────────────── Íconos ─────────────────────────────

#[derive(Serialize, Clone, Debug)]
pub struct IconDto {
    pub id: String,
    /// PNG/imagen en base64
    pub data: String,
}

fn icon_str(i: Option<&Icon>) -> Option<String> {
    match i {
        Some(Icon::Custom(id)) => Some(id.uuid().to_string()),
        _ => None,
    }
}

fn icon_id(db: &Database, s: &str) -> Option<CustomIconId> {
    db.iter_all_custom_icons().map(|i| i.id()).find(|id| id.uuid().to_string() == s)
}

pub fn list_icons(db: &Database) -> Vec<IconDto> {
    db.iter_all_custom_icons()
        .map(|i| IconDto { id: i.id().uuid().to_string(), data: B64.encode(&i.data) })
        .collect()
}

/// Agrega una imagen a la biblioteca de íconos de la bóveda (KeePass "custom icons").
/// Si ya existe una idéntica, reutiliza la existente.
pub fn add_icon(db: &mut Database, data: Vec<u8>) -> Result<String, String> {
    if data.is_empty() || data.len() > 512 * 1024 {
        return Err("La imagen está vacía o es demasiado grande".into());
    }
    if let Some(id) = db.iter_all_custom_icons().find(|i| i.data == data).map(|i| i.id()) {
        return Ok(id.uuid().to_string());
    }
    // La crate solo crea íconos al asignarlos: se asigna a la raíz y se restaura su ícono anterior.
    let mut root = db.root_mut();
    let prev = root.icon().cloned();
    let id = root.set_icon_custom_new(data).id();
    match prev {
        Some(Icon::Custom(p)) => {
            let _ = root.set_icon_custom(p);
        }
        Some(Icon::BuiltIn(n)) => root.set_icon_builtin(n),
        None => root.set_icon_none(),
    }
    Ok(id.uuid().to_string())
}

pub fn set_entry_icon(db: &mut Database, id: EntryId, icon: Option<&str>) -> Result<(), String> {
    let cid = match icon.filter(|s| !s.is_empty()) {
        Some(s) => Some(icon_id(db, s).ok_or("Ícono no encontrado")?),
        None => None,
    };
    let mut e = db.entry_mut(id).ok_or("Registro no encontrado")?;
    match cid {
        Some(c) => e.set_icon_custom(c).map_err(|e| e.to_string()),
        None => {
            e.set_icon_none();
            Ok(())
        }
    }
}

/// Asigna (o quita) el ícono de un grupo y lo aplica a los registros del grupo y de sus subgrupos
/// (salvo subgrupos que tengan un ícono propio distinto).
pub fn set_group_icon(db: &mut Database, gid: GroupId, icon: Option<&str>) -> Result<usize, String> {
    let cid = match icon.filter(|s| !s.is_empty()) {
        Some(s) => Some(icon_id(db, s).ok_or("Ícono no encontrado")?),
        None => None,
    };
    let old = db.group(gid).ok_or("Grupo no encontrado")?.icon().cloned();

    // Registros afectados
    let mut targets: Vec<EntryId> = vec![];
    let mut stack = vec![gid];
    while let Some(g) = stack.pop() {
        let gr = db.group(g).ok_or("Grupo no encontrado")?;
        if g != gid {
            if let Some(Icon::Custom(_)) = gr.icon() {
                continue; // subgrupo con ícono propio
            }
        }
        targets.extend(gr.entry_ids());
        stack.extend(gr.group_ids());
    }

    {
        let mut g = db.group_mut(gid).ok_or("Grupo no encontrado")?;
        match cid {
            Some(c) => g.set_icon_custom(c).map_err(|e| e.to_string())?,
            None => g.set_icon_none(),
        }
    }
    let mut n = 0;
    for eid in targets {
        let cur = db.entry(eid).and_then(|e| e.icon().cloned());
        let apply = match cid {
            Some(_) => true,
            None => cur.is_some() && cur == old, // al quitar, solo limpia lo que venía del grupo
        };
        if apply {
            set_entry_icon(db, eid, icon)?;
            n += 1;
        }
    }
    Ok(n)
}

// ───────────────────────────── Etiquetas (con color) ─────────────────────────────

pub const TAGS_KEY: &str = "ShhPass.Tags";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct TagDef {
    pub name: String,
    pub color: String,
}

fn default_tags() -> Vec<TagDef> {
    [("dev", "#3fb950"), ("qa", "#d29922"), ("prod", "#f85149")]
        .iter()
        .map(|(n, c)| TagDef { name: n.to_string(), color: c.to_string() })
        .collect()
}

pub fn get_tags(db: &Database) -> Vec<TagDef> {
    db.meta
        .custom_data
        .get(TAGS_KEY)
        .and_then(|i| match &i.value {
            Some(CustomDataValue::String(s)) => serde_json::from_str(s).ok(),
            _ => None,
        })
        .unwrap_or_else(default_tags)
}

/// Asigna (o quita) la etiqueta con color de varios registros. Conserva las demás etiquetas
/// libres del registro y reemplaza solo las que pertenecen al catálogo.
pub fn set_entries_tag(db: &mut Database, ids: &[EntryId], tag: Option<&str>) -> Result<usize, String> {
    let catalog = get_tags(db);
    let tag = match tag.map(str::trim).filter(|t| !t.is_empty()) {
        Some(t) => Some(catalog.iter().find(|c| c.name.eq_ignore_ascii_case(t)).map(|c| c.name.clone()).ok_or("La etiqueta no existe en el catálogo")?),
        None => None,
    };
    let mut n = 0;
    for id in ids {
        let mut e = db.entry_mut(*id).ok_or("Registro no encontrado")?;
        let mut tags: Vec<String> = e
            .tags
            .iter()
            .filter(|t| !catalog.iter().any(|c| c.name.eq_ignore_ascii_case(t)))
            .cloned()
            .collect();
        if let Some(t) = &tag {
            tags.insert(0, t.clone());
        }
        if e.tags != tags {
            e.tags = tags;
            e.times.last_modification = Some(Times::now());
            n += 1;
        }
    }
    Ok(n)
}

pub fn set_tags(db: &mut Database, tags: &[TagDef]) -> Result<(), String> {
    for t in tags {
        if t.name.trim().is_empty() || t.name.contains(',') || t.name.contains(';') {
            return Err("Nombre de etiqueta no válido (no uses comas ni punto y coma)".into());
        }
        if !(t.color.len() == 7 && t.color.starts_with('#') && t.color[1..].chars().all(|c| c.is_ascii_hexdigit())) {
            return Err("Color de etiqueta no válido".into());
        }
    }
    let json = serde_json::to_string(tags).map_err(|e| e.to_string())?;
    db.meta.custom_data.insert(
        TAGS_KEY.to_string(),
        CustomDataItem { value: Some(CustomDataValue::String(json)), last_modification_time: Some(Times::now()) },
    );
    db.meta.settings_changed = Some(Times::now());
    Ok(())
}

pub fn set_field(db: &mut Database, id: EntryId, name: &str, value: &str, protected: bool) -> Result<(), String> {
    let mut em = db.entry_mut(id).ok_or("Registro no encontrado")?;
    let mut tr = em.track_changes();
    if name == fields::PASSWORD || protected {
        tr.set_protected(name.to_string(), value.to_string());
    } else {
        tr.set_unprotected(name.to_string(), value.to_string());
    }
    Ok(())
}

pub fn delete_entries(db: &mut Database, ids: &[EntryId], permanent: bool) -> Result<usize, String> {
    let mut n = 0;
    for id in ids {
        let gid = match db.entry(*id) {
            Some(e) => e.parent().id(),
            None => continue,
        };
        if permanent || in_recycle(db, gid) {
            db.entry_mut(*id).ok_or("Registro no encontrado")?.remove();
        } else {
            let bin = ensure_recycle(db);
            db.entry_mut(*id).ok_or("Registro no encontrado")?.move_to(bin).map_err(|e| e.to_string())?;
        }
        n += 1;
    }
    Ok(n)
}

pub fn move_entries(db: &mut Database, ids: &[EntryId], to: GroupId) -> Result<(), String> {
    for id in ids {
        db.entry_mut(*id).ok_or("Registro no encontrado")?.move_to(to).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// `suffix` se agrega al título de la copia (p. ej. " - Copia"; lo manda la interfaz según el idioma).
pub fn duplicate_entries(db: &mut Database, ids: &[EntryId], suffix: &str) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    for id in ids {
        let (gid, flds, tags, times, icon) = {
            let e = db.entry(*id).ok_or("Registro no encontrado")?;
            let flds: Vec<(String, String, bool)> = e
                .fields
                .iter()
                .map(|(k, v)| (k.clone(), v.get().clone(), v.is_protected()))
                .collect();
            (e.parent().id(), flds, e.tags.clone(), (e.times.expires, e.times.expiry), icon_str(e.icon()))
        };
        let mut g = db.group_mut(gid).ok_or("Grupo no encontrado")?;
        let mut em = g.add_entry();
        for (k, v, p) in flds {
            let v = if k == fields::TITLE { format!("{v}{suffix}") } else { v };
            em.set(k, if p { KpValue::protected(v) } else { KpValue::unprotected(v) });
        }
        em.tags = tags;
        em.times.expires = times.0;
        em.times.expiry = times.1;
        em.times.creation = Some(Times::now());
        em.times.last_modification = Some(Times::now());
        let new_id = em.id();
        drop(em);
        drop(g);
        set_entry_icon(db, new_id, icon.as_deref())?;
        out.push(new_id.uuid().to_string());
    }
    Ok(out)
}

pub fn add_group(db: &mut Database, parent: GroupId, name: &str) -> Result<String, String> {
    let mut p = db.group_mut(parent).ok_or("Grupo no encontrado")?;
    let id = p.add_group().edit(|g| g.name = name.to_string()).id();
    Ok(id.uuid().to_string())
}

pub fn rename_group(db: &mut Database, id: GroupId, name: &str) -> Result<(), String> {
    let mut g = db.group_mut(id).ok_or("Grupo no encontrado")?;
    g.name = name.to_string();
    g.times.last_modification = Some(Times::now());
    Ok(())
}

pub fn delete_group(db: &mut Database, id: GroupId, permanent: bool) -> Result<(), String> {
    if db.group(id).ok_or("Grupo no encontrado")?.parent().is_none() {
        return Err("No se puede eliminar el grupo raíz".into());
    }
    let bin = recycle_gid(db);
    if bin == Some(id) {
        return Err("No se puede eliminar la papelera".into());
    }
    if permanent || in_recycle(db, id) {
        db.group_mut(id).ok_or("Grupo no encontrado")?.remove();
        return Ok(());
    }
    let bin = ensure_recycle(db);
    if is_within(db, bin, id) {
        return Err("No se puede eliminar un grupo que contiene la papelera".into());
    }
    db.group_mut(id).ok_or("Grupo no encontrado")?.move_to(bin).map_err(|e| e.to_string())
}

pub fn move_group(db: &mut Database, id: GroupId, to: GroupId) -> Result<(), String> {
    db.group_mut(id).ok_or("Grupo no encontrado")?.move_to(to).map_err(|e| e.to_string())
}

pub fn set_columns(db: &mut Database, id: GroupId, cols: &[ColumnDef]) -> Result<(), String> {
    let json = serde_json::to_string(cols).map_err(|e| e.to_string())?;
    let mut g = db.group_mut(id).ok_or("Grupo no encontrado")?;
    g.custom_data.insert(
        COLUMNS_KEY.to_string(),
        CustomDataItem { value: Some(CustomDataValue::String(json)), last_modification_time: Some(Times::now()) },
    );
    Ok(())
}

/// Busca o crea un subgrupo directo por nombre.
pub fn child_group(db: &mut Database, parent: GroupId, name: &str) -> Result<GroupId, String> {
    let existing = {
        let p = db.group(parent).ok_or("Grupo no encontrado")?;
        let ids: Vec<GroupId> = p.group_ids().collect();
        ids.into_iter().find(|c| db.group(*c).map(|g| g.name == name).unwrap_or(false))
    };
    match existing {
        Some(id) => Ok(id),
        None => {
            let s = add_group(db, parent, name)?;
            parse_gid(&s)
        }
    }
}

// ───────────────────────────── Bóveda ─────────────────────────────

pub struct Vault {
    pub id: String,
    pub name: String,
    pub path: PathBuf,
    pub keyfile: Option<PathBuf>,
    pub db: Option<Database>,
    pub password: Option<Zeroizing<String>>,
    pub dirty: bool,
    /// Contador de modificaciones: permite guardar en segundo plano sin perder cambios nuevos.
    pub rev: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct VaultInfo {
    pub id: String,
    pub name: String,
    pub path: String,
    pub locked: bool,
    pub dirty: bool,
    pub has_keyfile: bool,
}

impl Vault {
    pub fn info(&self) -> VaultInfo {
        VaultInfo {
            id: self.id.clone(),
            name: self.name.clone(),
            path: self.path.to_string_lossy().to_string(),
            locked: self.db.is_none(),
            dirty: self.dirty,
            has_keyfile: self.keyfile.is_some(),
        }
    }

    pub fn db(&self) -> Result<&Database, String> {
        self.db.as_ref().ok_or_else(|| "BOVEDA_BLOQUEADA".to_string())
    }

    /// Acceso de escritura: marca la bóveda como modificada.
    pub fn db_mut(&mut self) -> Result<&mut Database, String> {
        self.dirty = true;
        self.rev += 1;
        self.db.as_mut().ok_or_else(|| "BOVEDA_BLOQUEADA".to_string())
    }

    pub fn save(&mut self) -> Result<(), String> {
        let pw = self.password.as_ref().map(|p| p.to_string()).unwrap_or_default();
        let keyfile = self.keyfile.clone();
        let path = self.path.clone();
        let db = self.db.as_mut().ok_or("BOVEDA_BLOQUEADA")?;
        write_db(db, &path, &pw, &keyfile)?;
        self.dirty = false;
        Ok(())
    }

    pub fn lock(&mut self, autosave: bool, force: bool) -> Result<(), String> {
        if self.db.is_none() {
            return Ok(());
        }
        if self.dirty && !force {
            if autosave {
                self.save()?;
            } else {
                return Err("CAMBIOS_SIN_GUARDAR".into());
            }
        }
        self.db = None;
        self.password = None;
        self.dirty = false;
        Ok(())
    }

    pub fn unlock(&mut self, pw: &str) -> Result<(), String> {
        let db = open_db(&self.path, pw, &self.keyfile)?;
        self.db = Some(db);
        self.password = Some(Zeroizing::new(pw.to_string()));
        self.dirty = false;
        Ok(())
    }

    pub fn verify(&self, pw: &str) -> bool {
        self.password.as_ref().map(|p| p.as_str() == pw).unwrap_or(false)
    }
}

/// Serializa, verifica que se pueda releer y reemplaza el archivo de forma atómica.
pub fn write_db(db: &mut Database, path: &Path, pw: &str, keyfile: &Option<PathBuf>) -> Result<(), String> {
    let old_version = db.config.version.clone();
    let upgraded = old_version != CURRENT_TARGET_DATABASE_VERSION;
    if upgraded {
        db.config.version = CURRENT_TARGET_DATABASE_VERSION;
    }
    let result = (|| -> Result<Vec<u8>, String> {
        let mut buf = Vec::new();
        db.save(&mut buf, make_key(pw, keyfile)?).map_err(|e| format!("No se pudo cifrar la bóveda: {e}"))?;
        Database::parse(&buf, make_key(pw, keyfile)?)
            .map_err(|e| format!("La verificación del archivo guardado falló: {e}"))?;
        Ok(buf)
    })();
    let buf = match result {
        Ok(b) => b,
        Err(e) => {
            db.config.version = old_version;
            return Err(e);
        }
    };
    if upgraded && path.exists() {
        let mut bak = path.as_os_str().to_owned();
        bak.push(".bak");
        let _ = std::fs::copy(path, PathBuf::from(bak));
    }
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    std::fs::write(&tmp, &buf).map_err(|e| format!("No se pudo escribir el archivo: {e}"))?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("No se pudo reemplazar el archivo: {e}")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> (Database, GroupId) {
        let mut db = Database::new();
        let root = db.root().id();
        let g = parse_gid(&add_group(&mut db, root, "Trabajo").unwrap()).unwrap();
        (db, g)
    }

    fn input(group: GroupId, title: &str) -> EntryInput {
        EntryInput {
            id: None,
            group: group.uuid().to_string(),
            title: title.into(),
            username: "ana".into(),
            password: "s3cr3t".into(),
            url: "https://x.test".into(),
            notes: "n".into(),
            tags: vec!["t1".into()],
            fields: vec![FieldInput { name: "Cuenta".into(), value: "42".into(), protected: false }],
            expires: None, icon: None, conn: Default::default(),
        }
    }

    #[test]
    fn guardar_y_releer_kdbx() {
        let (mut db, g) = sample();
        save_entry(&mut db, &input(g, "Correo")).unwrap();
        set_columns(&mut db, g, &[ColumnDef { name: "Cuenta".into(), protected: false }]).unwrap();
        let dir = std::env::temp_dir().join(format!("shhpass-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("t.kdbx");
        write_db(&mut db, &path, "maestra", &None).unwrap();
        assert_eq!(open_db(&path, "mala", &None).unwrap_err(), "CLAVE_INCORRECTA");
        let db2 = open_db(&path, "maestra", &None).unwrap();
        let t = tree(&db2);
        let node = t.iter().find(|n| n.name == "Trabajo").unwrap();
        assert_eq!(node.columns, vec![ColumnDef { name: "Cuenta".into(), protected: false }]);
        let list = list_entries(&db2, "v", parse_gid(&node.id).unwrap(), false).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].title, "Correo");
        assert_eq!(list[0].fields["Cuenta"].v, "42");
        let s = secrets(&db2, parse_eid(&list[0].id).unwrap()).unwrap();
        assert_eq!(s.password, "s3cr3t");
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn papelera_y_busqueda() {
        let (mut db, g) = sample();
        let id = parse_eid(&save_entry(&mut db, &input(g, "Banco")).unwrap()).unwrap();
        assert_eq!(search(&db, "v", "banco ana", None).len(), 1);
        assert_eq!(search(&db, "v", "s3cr3t", None).len(), 0, "no busca en contraseñas");
        delete_entries(&mut db, &[id], false).unwrap();
        assert_eq!(search(&db, "v", "banco", None).len(), 0, "la papelera se excluye");
        let bin = tree(&db).into_iter().find(|n| n.is_recycle).unwrap();
        assert_eq!(list_entries(&db, "v", parse_gid(&bin.id).unwrap(), false).unwrap().len(), 1);
        // El conteo por carpeta es directo: la papelera tiene 1 y «Trabajo» ya quedó vacía
        let t = tree(&db);
        assert_eq!(t.iter().find(|n| n.is_recycle).unwrap().entry_count, 1);
        assert_eq!(t.iter().find(|n| n.name == "Trabajo").unwrap().entry_count, 0);
        assert_eq!(t.iter().find(|n| n.is_root).unwrap().entry_count, 0);
    }

    #[test]
    fn editar_conserva_historial_y_duplicar() {
        let (mut db, g) = sample();
        let sid = save_entry(&mut db, &input(g, "A")).unwrap();
        let mut inp = input(g, "A2");
        inp.id = Some(sid.clone());
        save_entry(&mut db, &inp).unwrap();
        let eid = parse_eid(&sid).unwrap();
        assert_eq!(db.entry(eid).unwrap().history.as_ref().unwrap().get_entries().len(), 1);
        let d = duplicate_entries(&mut db, &[eid], " - Copia").unwrap();
        assert_eq!(d.len(), 1);
        assert_eq!(list_entries(&db, "v", g, false).unwrap().len(), 2);
    }

    #[test]
    fn iconos_de_grupo_biblioteca_y_persistencia() {
        let (mut db, g) = sample();
        let id1 = parse_eid(&save_entry(&mut db, &input(g, "Uno")).unwrap()).unwrap();
        let png = vec![137u8, 80, 78, 71, 1, 2, 3, 4];
        let icon = add_icon(&mut db, png.clone()).unwrap();
        assert_eq!(add_icon(&mut db, png.clone()).unwrap(), icon, "no duplica la misma imagen");
        assert!(db.root().icon().is_none(), "la raiz conserva su estado");

        // Aplica a existentes y nuevos
        assert_eq!(set_group_icon(&mut db, g, Some(&icon)).unwrap(), 1);
        assert_eq!(list_entries(&db, "v", g, false).unwrap()[0].icon.as_deref(), Some(icon.as_str()));
        let mut inp = input(g, "Dos");
        inp.icon = Some(icon.clone());
        save_entry(&mut db, &inp).unwrap();
        assert!(list_entries(&db, "v", g, false).unwrap().iter().all(|e| e.icon.as_deref() == Some(icon.as_str())));

        // Persiste al guardar y releer (KDBX), incluido el catalogo de etiquetas
        set_tags(&mut db, &[TagDef { name: "staging".into(), color: "#112233".into() }]).unwrap();
        let dir = std::env::temp_dir().join(format!("shhpass-ic-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("i.kdbx");
        write_db(&mut db, &p, "pw", &None).unwrap();
        let db2 = open_db(&p, "pw", &None).unwrap();
        let gt = tree(&db2).into_iter().find(|n| n.name == "Trabajo").unwrap();
        assert_eq!(gt.icon.as_deref(), Some(icon.as_str()));
        assert_eq!(list_icons(&db2).len(), 1);
        assert_eq!(get_tags(&db2), vec![TagDef { name: "staging".into(), color: "#112233".into() }]);
        let es = list_entries(&db2, "v", parse_gid(&gt.id).unwrap(), false).unwrap();
        assert!(es.iter().all(|e| e.icon.as_deref() == Some(icon.as_str())));

        // Quitar el icono del grupo limpia los registros que lo heredaron
        let mut db3 = db2;
        let gid = parse_gid(&gt.id).unwrap();
        assert_eq!(set_group_icon(&mut db3, gid, None).unwrap(), 2);
        assert!(list_entries(&db3, "v", gid, false).unwrap().iter().all(|e| e.icon.is_none()));
        assert_eq!(list_icons(&db3).len(), 1, "la biblioteca conserva el icono sin uso");
        let _ = id1;
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn biblioteca_sobrevive_sin_referencias() {
        let (mut db, _g) = sample();
        let icon = add_icon(&mut db, vec![1, 2, 3, 4, 5]).unwrap();
        let dir = std::env::temp_dir().join(format!("shhpass-ic2-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("i.kdbx");
        write_db(&mut db, &p, "pw", &None).unwrap();
        let db2 = open_db(&p, "pw", &None).unwrap();
        let l = list_icons(&db2);
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].id, icon);
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn asignar_etiqueta_rapida() {
        let (mut db, g) = sample();
        let mut inp = input(g, "Srv");
        inp.tags = vec!["dev".into(), "libre".into()];
        let id = parse_eid(&save_entry(&mut db, &inp).unwrap()).unwrap();
        // Cambia dev -> prod conservando la etiqueta libre
        assert_eq!(set_entries_tag(&mut db, &[id], Some("PROD")).unwrap(), 1);
        assert_eq!(db.entry(id).unwrap().tags, vec!["prod".to_string(), "libre".to_string()]);
        // Sin cambios no cuenta
        assert_eq!(set_entries_tag(&mut db, &[id], Some("prod")).unwrap(), 0);
        // Quitar
        set_entries_tag(&mut db, &[id], None).unwrap();
        assert_eq!(db.entry(id).unwrap().tags, vec!["libre".to_string()]);
        assert!(set_entries_tag(&mut db, &[id], Some("inexistente")).is_err());
    }

    #[test]
    fn tipo_conexion_persiste_y_queda_oculto() {
        let (mut db, g) = sample();
        let mut inp = input(g, "BD Ventas");
        inp.url = "sql01\\VENTAS".into();
        inp.conn = ConnCfg { kind: "database".into(), engine: "mssql".into(), tls: true, trust_cert: true };
        let id = save_entry(&mut db, &inp).unwrap();
        let dir = std::env::temp_dir().join(format!("shhpass-cn-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("c.kdbx");
        write_db(&mut db, &p, "pw", &None).unwrap();
        let db2 = open_db(&p, "pw", &None).unwrap();
        let e = list_entries(&db2, "v", g, false).unwrap().into_iter().find(|e| e.id == id).unwrap();
        assert_eq!(e.conn, inp.conn);
        assert!(e.fields.keys().all(|k| !k.starts_with("ShhPass.")), "no se muestran como columnas");
        let s = secrets(&db2, parse_eid(&id).unwrap()).unwrap();
        assert!(s.fields.iter().all(|f| !f.name.starts_with("ShhPass.")), "no aparecen en el editor");
        let cp = conn_params_for(&db2, parse_eid(&id).unwrap()).unwrap();
        assert_eq!((cp.engine.as_str(), cp.server.as_str(), cp.user.as_str(), cp.password.as_str()), ("mssql", "sql01\\VENTAS", "ana", "s3cr3t"));

        // Volver a General borra los campos internos
        let mut db3 = db2;
        let mut back = inp.clone();
        back.id = Some(id.clone());
        back.conn = ConnCfg::default();
        save_entry(&mut db3, &back).unwrap();
        let eid = parse_eid(&id).unwrap();
        assert!(db3.entry(eid).unwrap().fields.keys().all(|k| !k.starts_with("ShhPass.")));
        assert!(conn_params_for(&db3, eid).is_err());
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn cambio_rapido_de_conexion() {
        let (mut db, g) = sample();
        let a = parse_eid(&save_entry(&mut db, &input(g, "A")).unwrap()).unwrap();
        let b = parse_eid(&save_entry(&mut db, &input(g, "B")).unwrap()).unwrap();
        let cfg = |db: &Database, id| conn_cfg(&db.entry(id).unwrap());

        // Confiar en un registro General no hace nada
        assert_eq!(set_entries_conn(&mut db, &[a], &ConnPatch { trust_cert: Some(true), ..Default::default() }).unwrap(), 0);
        // Pasar ambos a Base de datos · PostgreSQL
        let to_pg = ConnPatch { kind: Some("database".into()), engine: Some("postgres".into()), ..Default::default() };
        assert_eq!(set_entries_conn(&mut db, &[a, b], &to_pg).unwrap(), 2);
        assert_eq!(cfg(&db, a).engine, "postgres");
        // Confiar solo en A, conserva el motor
        set_entries_conn(&mut db, &[a], &ConnPatch { trust_cert: Some(true), ..Default::default() }).unwrap();
        assert!(cfg(&db, a).trust_cert && !cfg(&db, b).trust_cert);
        assert_eq!(cfg(&db, a).engine, "postgres");
        // Volver a General limpia todo
        set_entries_conn(&mut db, &[a], &ConnPatch { kind: Some("general".into()), ..Default::default() }).unwrap();
        assert_eq!(cfg(&db, a), ConnCfg { kind: "general".into(), ..Default::default() });
        assert!(db.entry(a).unwrap().fields.keys().all(|k| !k.starts_with("ShhPass.")));
        assert!(set_entries_conn(&mut db, &[b], &ConnPatch { engine: Some("oracle".into()), ..Default::default() }).is_err());
    }

    #[test]
    fn etiquetas_por_defecto() {
        let db = Database::new();
        let t = get_tags(&db);
        assert_eq!(t.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(), vec!["dev", "qa", "prod"]);
        let mut db = db;
        assert!(set_tags(&mut db, &[TagDef { name: "a,b".into(), color: "#000000".into() }]).is_err());
        assert!(set_tags(&mut db, &[TagDef { name: "x".into(), color: "rojo".into() }]).is_err());
    }
}
