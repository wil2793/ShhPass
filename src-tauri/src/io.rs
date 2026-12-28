use crate::vault::{self, child_group, COLUMNS_KEY};
use keepass::db::{fields, CustomDataItem, GroupId, GroupRef, Times, Value as KpValue};
use keepass::Database;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

const BASE_HEADERS: [&str; 6] = ["Group", "Title", "Username", "Password", "URL", "Notes"];

fn slash_path(db: &Database, gid: GroupId) -> String {
    vault::group_path(db, gid).replace(" / ", "/")
}

/// Exporta todos los registros (sin la papelera) a CSV. Contiene contraseñas en texto plano.
pub fn export_csv(db: &Database, path: &Path) -> Result<usize, String> {
    let mut custom: BTreeSet<String> = BTreeSet::new();
    let entries: Vec<_> = db
        .iter_all_entries()
        .filter(|e| !vault::in_recycle(db, e.parent().id()))
        .collect();
    for e in &entries {
        for k in e.fields.keys() {
            if !fields::KNOWN_FIELDS.contains(&k.as_str()) && !crate::conn_test::is_internal(k) {
                custom.insert(k.clone());
            }
        }
    }
    let mut w = csv::Writer::from_path(path).map_err(|e| e.to_string())?;
    let mut header: Vec<String> = BASE_HEADERS.iter().map(|s| s.to_string()).collect();
    header.extend(custom.iter().cloned());
    w.write_record(&header).map_err(|e| e.to_string())?;
    for e in &entries {
        let mut row = vec![
            slash_path(db, e.parent().id()),
            e.get(fields::TITLE).unwrap_or("").to_string(),
            e.get(fields::USERNAME).unwrap_or("").to_string(),
            e.get(fields::PASSWORD).unwrap_or("").to_string(),
            e.get(fields::URL).unwrap_or("").to_string(),
            e.get(fields::NOTES).unwrap_or("").to_string(),
        ];
        for c in &custom {
            row.push(e.get(c).unwrap_or("").to_string());
        }
        w.write_record(&row).map_err(|e| e.to_string())?;
    }
    w.flush().map_err(|e| e.to_string())?;
    Ok(entries.len())
}

fn header_kind(h: &str) -> Option<&'static str> {
    match h.trim().trim_start_matches('\u{feff}').to_lowercase().as_str() {
        "group" | "grouping" | "folder" | "grupo" | "carpeta" => Some("group"),
        "title" | "account" | "name" | "titulo" | "título" | "cuenta" => Some("title"),
        "username" | "user name" | "login name" | "login" | "user" | "usuario" => Some("user"),
        "password" | "contraseña" | "pass" => Some("pass"),
        "url" | "web site" | "website" | "sitio web" => Some("url"),
        "notes" | "comments" | "note" | "notas" | "comentarios" => Some("notes"),
        _ => None,
    }
}

/// Importa un CSV (formato de KeePass o similar). Los grupos se crean bajo `target`.
/// Las columnas desconocidas se guardan como campos personalizados.
pub fn import_csv(db: &mut Database, path: &Path, target: GroupId) -> Result<usize, String> {
    let mut rdr = csv::ReaderBuilder::new()
        .flexible(true)
        .from_path(path)
        .map_err(|e| format!("No se pudo leer el CSV: {e}"))?;
    let headers: Vec<String> = rdr
        .headers()
        .map_err(|e| e.to_string())?
        .iter()
        .map(|s| s.trim_start_matches('\u{feff}').to_string())
        .collect();
    let kinds: Vec<Option<&'static str>> = headers.iter().map(|h| header_kind(h)).collect();
    if !kinds.iter().any(|k| *k == Some("title") || *k == Some("pass")) {
        return Err("El CSV no tiene columnas reconocibles (Title/Account, Password...)".into());
    }
    let mut count = 0;
    for rec in rdr.records() {
        let rec = rec.map_err(|e| e.to_string())?;
        let mut gpath = String::new();
        let mut title = String::new();
        let mut user = String::new();
        let mut pass = String::new();
        let mut url = String::new();
        let mut notes = String::new();
        let mut extra: Vec<(String, String)> = vec![];
        for (i, v) in rec.iter().enumerate() {
            match kinds.get(i).copied().flatten() {
                Some("group") => gpath = v.to_string(),
                Some("title") => title = v.to_string(),
                Some("user") => user = v.to_string(),
                Some("pass") => pass = v.to_string(),
                Some("url") => url = v.to_string(),
                Some("notes") => notes = v.to_string(),
                _ => {
                    if let (Some(h), false) = (headers.get(i), v.is_empty()) {
                        if !h.trim().is_empty() {
                            extra.push((h.clone(), v.to_string()));
                        }
                    }
                }
            }
        }
        let mut gid = target;
        for part in gpath.split('/').map(str::trim).filter(|p| !p.is_empty()) {
            gid = child_group(db, gid, part)?;
        }
        let mut g = db.group_mut(gid).ok_or("Grupo no encontrado")?;
        let mut e = g.add_entry();
        e.set_unprotected(fields::TITLE, title);
        e.set_unprotected(fields::USERNAME, user);
        e.set_protected(fields::PASSWORD, pass);
        e.set_unprotected(fields::URL, url);
        e.set_unprotected(fields::NOTES, notes);
        for (k, v) in extra {
            e.set_unprotected(k, v);
        }
        e.times.creation = Some(Times::now());
        e.times.last_modification = Some(Times::now());
        count += 1;
    }
    Ok(count)
}

struct SrcEntry {
    fields: Vec<(String, String, bool)>,
    tags: Vec<String>,
    expires: Option<bool>,
    expiry: chrono::NaiveDateTime,
}

struct SrcGroup {
    name: String,
    notes: Option<String>,
    columns: Option<CustomDataItem>,
    entries: Vec<SrcEntry>,
    kids: Vec<SrcGroup>,
}

fn collect(db: &Database, g: GroupRef<'_>, skip: Option<GroupId>) -> SrcGroup {
    let entries = g
        .entry_ids()
        .filter_map(|id| db.entry(id))
        .map(|e| SrcEntry {
            fields: e.fields.iter().map(|(k, v)| (k.clone(), v.get().clone(), v.is_protected())).collect(),
            tags: e.tags.clone(),
            expires: e.times.expires,
            expiry: e.times.expiry,
        })
        .collect();
    let ids: Vec<GroupId> = g.group_ids().filter(|id| Some(*id) != skip).collect();
    SrcGroup {
        name: g.name.clone(),
        notes: g.notes.clone(),
        columns: g.custom_data.get(COLUMNS_KEY).cloned(),
        entries,
        kids: ids.into_iter().filter_map(|id| db.group(id)).map(|c| collect(db, c, skip)).collect(),
    }
}

fn write_group(db: &mut Database, parent: GroupId, src: SrcGroup, name_override: Option<&str>) -> Result<usize, String> {
    let name = name_override.unwrap_or(&src.name).to_string();
    let gid = vault::parse_gid(&vault::add_group(db, parent, &name)?)?;
    {
        let mut g = db.group_mut(gid).ok_or("Grupo no encontrado")?;
        g.notes = src.notes;
        if let Some(c) = src.columns {
            g.custom_data.insert(COLUMNS_KEY.to_string(), c);
        }
    }
    let mut n = 0;
    for se in src.entries {
        let mut g = db.group_mut(gid).ok_or("Grupo no encontrado")?;
        let mut e = g.add_entry();
        for (k, v, p) in se.fields {
            e.set(k, if p { KpValue::protected(v) } else { KpValue::unprotected(v) });
        }
        e.tags = se.tags;
        e.times.expires = se.expires;
        e.times.expiry = se.expiry;
        e.times.creation = Some(Times::now());
        e.times.last_modification = Some(Times::now());
        n += 1;
    }
    for k in src.kids {
        n += write_group(db, gid, k, None)?;
    }
    Ok(n)
}

/// Copia el contenido de otra bóveda .kdbx dentro de un grupo nuevo bajo `target`.
pub fn import_kdbx(
    db: &mut Database,
    path: &Path,
    pw: &str,
    keyfile: &Option<PathBuf>,
    target: GroupId,
    prefix: &str,
) -> Result<usize, String> {
    let src = vault::open_db(path, pw, keyfile)?;
    let skip = src.meta.recyclebin_uuid.map(GroupId::from_uuid);
    let tree = collect(&src, src.root(), skip);
    let name = format!(
        "{prefix} - {}",
        path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "bóveda".into())
    );
    write_group(db, target, tree, Some(&name))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::*;

    #[test]
    fn csv_ida_y_vuelta() {
        let mut db = Database::new();
        let root = db.root().id();
        let g = parse_gid(&add_group(&mut db, root, "Banca").unwrap()).unwrap();
        let sub = parse_gid(&add_group(&mut db, g, "Personal").unwrap()).unwrap();
        save_entry(
            &mut db,
            &EntryInput {
                id: None,
                group: sub.uuid().to_string(),
                title: "Cuenta, \"principal\"".into(),
                username: "u".into(),
                password: "p;w".into(),
                url: "".into(),
                notes: "linea1\nlinea2".into(),
                tags: vec![],
                fields: vec![FieldInput { name: "PIN".into(), value: "1234".into(), protected: false }],
                expires: None, icon: None, conn: Default::default(),
            },
        )
        .unwrap();
        let dir = std::env::temp_dir().join(format!("shhpass-io-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("x.csv");
        assert_eq!(export_csv(&db, &p).unwrap(), 1);

        let mut db2 = Database::new();
        let r2 = db2.root().id();
        assert_eq!(import_csv(&mut db2, &p, r2).unwrap(), 1);
        let hit = search(&db2, "v", "principal", None);
        assert_eq!(hit.len(), 1);
        assert_eq!(hit[0].group_path, "Banca / Personal");
        assert_eq!(hit[0].fields["PIN"].v, "1234");
        let s = secrets(&db2, parse_eid(&hit[0].id).unwrap()).unwrap();
        assert_eq!(s.password, "p;w");
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn importar_kdbx_en_grupo() {
        let mut src = Database::new();
        let r = src.root().id();
        let g = parse_gid(&add_group(&mut src, r, "Redes").unwrap()).unwrap();
        save_entry(
            &mut src,
            &EntryInput {
                id: None, group: g.uuid().to_string(), title: "Wifi".into(), username: "".into(),
                password: "abc".into(), url: "".into(), notes: "".into(), tags: vec![], fields: vec![], expires: None, icon: None, conn: Default::default(),
            },
        )
        .unwrap();
        let dir = std::env::temp_dir().join(format!("shhpass-io2-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("otra.kdbx");
        write_db(&mut src, &p, "pw", &None).unwrap();
        let mut dst = Database::new();
        let dr = dst.root().id();
        assert_eq!(import_kdbx(&mut dst, &p, "pw", &None, dr, "Importado").unwrap(), 1);
        let hit = search(&dst, "v", "wifi", None);
        assert_eq!(hit[0].group_path, "Importado - otra / Redes");
        std::fs::remove_dir_all(dir).ok();
    }
}
