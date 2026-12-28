//! Prueba de conexión: intenta iniciar sesión en una base de datos con el usuario y la
//! contraseña de un registro. Solo abre la sesión y la cierra: no ejecuta consultas.
//! La contraseña nunca sale de este módulo (ni en mensajes de error ni en registros).

use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

/// Campos internos del registro (compatibles con KeePass: son campos personalizados).
pub const F_TIPO: &str = "ShhPass.Tipo";
pub const F_MOTOR: &str = "ShhPass.Motor";
pub const F_TLS: &str = "ShhPass.TLS";
pub const F_TRUST: &str = "ShhPass.ConfiarCert";

pub fn is_internal(name: &str) -> bool {
    name.starts_with("ShhPass.")
}

pub const ENGINES: [&str; 7] = ["mssql", "mysql", "mariadb", "postgres", "mongodb", "documentdb", "hana"];

const TIMEOUT_SECS: u64 = 12;

/// Tipo de conexión del registro. `kind` = "general" (por defecto, sin prueba) o "database".
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct ConnCfg {
    pub kind: String,
    pub engine: String,
    pub tls: bool,
    pub trust_cert: bool,
}

impl ConnCfg {
    pub fn is_database(&self) -> bool {
        self.kind == "database"
    }
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ConnParams {
    pub engine: String,
    pub server: String,
    pub user: String,
    pub password: String,
    #[serde(default)]
    pub tls: bool,
    #[serde(default)]
    pub trust_cert: bool,
}

// Sin derive(Debug): evita que la contraseña aparezca por accidente en un log.
impl std::fmt::Debug for ConnParams {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "ConnParams {{ engine: {}, server: {}, user: {}, password: *** }}", self.engine, self.server, self.user)
    }
}

#[derive(Serialize, Clone, Debug)]
pub struct ConnResult {
    pub ok: bool,
    /// ok | config | dns | refused | timeout | tls | auth | expired | policy | other |
    /// changed_unverified | not_updated | not_saved
    pub code: String,
    pub ms: u64,
    /// Mensaje completo en español (respaldo). La interfaz arma el texto en el idioma activo
    /// a partir de `code`, `engine`, `note` y `detail`.
    pub message: String,
    pub engine: String,
    /// Mensaje del servidor o del sistema, sin contraseñas (normalmente en inglés).
    pub detail: String,
    /// Nota del éxito: tls | plain | mssql_nodb | pg_nodb (vacío si no hay)
    pub note: String,
}

impl ConnResult {
    fn new(ok: bool, code: &str, ms: u64, message: String) -> Self {
        ConnResult { ok, code: code.to_string(), ms, message, engine: String::new(), detail: String::new(), note: String::new() }
    }
}

fn note_es(note: &str) -> &'static str {
    match note {
        "tls" => "conexión cifrada (TLS)",
        "plain" => "sin cifrado TLS: el servidor no lo ofrece",
        "mssql_nodb" => "autenticado (la base de datos predeterminada del usuario no está disponible)",
        "pg_nodb" => "autenticado (no existe la base «postgres»)",
        _ => "",
    }
}

pub fn engine_label(e: &str) -> &'static str {
    match e {
        "mssql" => "SQL Server",
        "mysql" => "MySQL",
        "mariadb" => "MariaDB",
        "postgres" => "PostgreSQL",
        "mongodb" => "MongoDB",
        "documentdb" => "Amazon DocumentDB",
        "hana" => "SAP HANA",
        _ => "base de datos",
    }
}

fn default_port(e: &str) -> u16 {
    match e {
        "mssql" => 1433,
        "mysql" | "mariadb" => 3306,
        "postgres" => 5432,
        "mongodb" | "documentdb" => 27017,
        "hana" => 30015,
        _ => 0,
    }
}

// ───────────── Servidor ─────────────

#[derive(Debug, PartialEq, Clone)]
pub struct Target {
    pub host: String,
    pub port: Option<u16>,
    /// Instancia con nombre de SQL Server (host\INSTANCIA)
    pub instance: Option<String>,
}

/// Extrae host, puerto e instancia del campo URL: acepta `host`, `host:puerto`, `host,puerto`,
/// `host\INSTANCIA`, `[ipv6]:puerto` y URLs con esquema (`postgres://host:5432/db`).
/// Descarta credenciales embebidas en la URL.
pub fn parse_server(raw: &str) -> Result<Target, String> {
    let mut s = raw.trim();
    if let Some(i) = s.find("://") {
        s = &s[i + 3..];
    }
    let end = s.find(['/', '?', '#']).unwrap_or(s.len());
    s = &s[..end];
    if let Some(i) = s.rfind('@') {
        s = &s[i + 1..];
    }
    if s.is_empty() {
        return Err("Falta el servidor en el campo URL".into());
    }
    let (hostport, instance) = match s.split_once('\\') {
        Some((h, i)) if !i.trim().is_empty() => (h, Some(i.trim().to_string())),
        _ => (s, None),
    };
    let (host, port_s): (String, Option<&str>) = if let Some(rest) = hostport.strip_prefix('[') {
        let (h, after) = rest.split_once(']').ok_or("Dirección IPv6 no válida")?;
        (h.to_string(), after.strip_prefix(':'))
    } else if let Some((h, p)) = hostport.split_once(',') {
        (h.to_string(), Some(p))
    } else if hostport.matches(':').count() == 1 {
        let (h, p) = hostport.split_once(':').unwrap();
        (h.to_string(), Some(p))
    } else {
        (hostport.to_string(), None)
    };
    let host = host.trim().to_string();
    if host.is_empty() || !host.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ':')) {
        return Err("El nombre del servidor no es válido".into());
    }
    let port = match port_s.map(str::trim).filter(|p| !p.is_empty()) {
        Some(p) => Some(p.parse::<u16>().ok().filter(|n| *n > 0).ok_or("El puerto no es válido")?),
        None => None,
    };
    Ok(Target { host, port, instance })
}

// ───────────── Errores ─────────────

#[derive(Debug)]
struct Fail {
    code: &'static str,
    msg: String,
}

fn fail(code: &'static str, msg: impl ToString) -> Fail {
    Fail { code, msg: msg.to_string() }
}

pub fn classify(msg: &str) -> &'static str {
    let m = msg.to_lowercase();
    let any = |ws: &[&str]| ws.iter().any(|w| m.contains(w));
    if any(&["os error 11001", "no such host", "failed to lookup", "name or service not known", "nodename nor servname", "could not be resolved", "no es conocido", "host is known", "getaddrinfo", "dns"]) {
        "dns"
    } else if any(&["os error 10061", "actively refused", "connection refused", "denegó expresamente", "rechazó"]) {
        "refused"
    } else if any(&["os error 10060", "timed out", "timeout", "time out"]) {
        "timeout"
    } else if any(&["certificate", "certificado", "tls", "ssl", "handshake", "schannel"]) {
        "tls"
    } else if any(&["login failed", "authentication failed", "authenticationfailed", "access denied", "password authentication", "authentication", "not authorized", "invalid username", "invalid user"]) {
        "auth"
    } else {
        "other"
    }
}

fn from_msg(e: impl ToString) -> Fail {
    let m = e.to_string();
    Fail { code: classify(&m), msg: m }
}

fn scrub(msg: &str, password: &str) -> String {
    let mut out = msg.to_string();
    if password.len() >= 3 {
        out = out.replace(password, "***");
    }
    // El driver de MongoDB anexa estructuras internas («, labels: {...}, source: ...»): no aportan al usuario
    if let Some(i) = out.find(", labels:") {
        out.truncate(i);
    }
    let out = out.trim_start_matches("Kind: ").to_string();
    let one_line: String = out.split_whitespace().collect::<Vec<_>>().join(" ");
    if one_line.chars().count() > 220 {
        format!("{}…", one_line.chars().take(220).collect::<String>())
    } else {
        one_line
    }
}

fn human(code: &str) -> &'static str {
    match code {
        "dns" => "No se pudo resolver el nombre del servidor (DNS).",
        "refused" => "El servidor rechazó la conexión (puerto cerrado o servicio apagado).",
        "timeout" => "Se agotó el tiempo de espera: el servidor no respondió.",
        "tls" => "Falló la conexión segura (TLS o certificado). Si el servidor usa un certificado propio, activa «Confiar en el certificado».",
        "auth" => "El servidor rechazó el usuario o la contraseña.",
        "config" => "Datos de conexión incompletos.",
        "expired" => "La contraseña venció o el servidor exige cambiarla.",
        "policy" => "SQL Server rechazó la contraseña nueva por su política de contraseñas.",
        _ => "No se pudo completar la conexión.",
    }
}

// ───────────── Prueba ─────────────

pub async fn run_test(p: ConnParams) -> ConnResult {
    let t0 = Instant::now();
    let engine = p.engine.clone();
    let done = |ok: bool, code: &str, message: String| {
        let mut r = ConnResult::new(ok, code, t0.elapsed().as_millis() as u64, message);
        r.engine = engine.clone();
        r
    };

    if !ENGINES.contains(&p.engine.as_str()) {
        return done(false, "config", "Elige el motor de base de datos.".into());
    }
    if p.user.is_empty() || p.password.is_empty() {
        return done(false, "config", "Faltan el usuario o la contraseña.".into());
    }
    let target = match parse_server(&p.server) {
        Ok(t) => t,
        Err(e) => return done(false, "config", e),
    };
    let label = engine_label(&p.engine);
    let res = tokio::time::timeout(Duration::from_secs(TIMEOUT_SECS), dispatch(&p, &target)).await;
    match res {
        Ok(Ok(note)) => {
            let ms = t0.elapsed().as_millis();
            let es = note_es(&note);
            let extra = if es.is_empty() { String::new() } else { format!(" · {es}") };
            let mut r = done(true, "ok", format!("Credenciales correctas en {label} ({ms} ms){extra}"));
            r.note = note;
            r
        }
        Ok(Err(f)) => {
            let detail = scrub(&f.msg, &p.password);
            let msg = if detail.is_empty() { human(f.code).to_string() } else { format!("{} Detalle: {}", human(f.code), detail) };
            let mut r = done(false, f.code, msg);
            r.detail = detail;
            r
        }
        Err(_) => done(false, "timeout", format!("{} (límite de {} s)", human("timeout"), TIMEOUT_SECS)),
    }
}

/// Cambia en SQL Server la contraseña vencida del login (un solo intento) y confirma
/// entrando de nuevo con la contraseña nueva. No toca la bóveda: eso lo decide quien llama.
pub async fn change_mssql_password(p: ConnParams, new_password: &str) -> ConnResult {
    let t0 = Instant::now();
    let done = |ok: bool, code: &str, message: String, detail: String| {
        let mut r = ConnResult::new(ok, code, t0.elapsed().as_millis() as u64, message);
        r.engine = "mssql".into();
        r.detail = detail;
        r
    };
    if p.engine != "mssql" {
        return done(false, "config", "El cambio de contraseña en el inicio de sesión solo aplica a SQL Server.".into(), String::new());
    }
    if new_password.is_empty() || new_password.chars().count() > 128 {
        return done(false, "config", "La contraseña nueva debe tener entre 1 y 128 caracteres.".into(), String::new());
    }
    if new_password == p.password {
        return done(false, "config", "La contraseña nueva debe ser distinta de la actual.".into(), String::new());
    }
    let target = match parse_server(&p.server) {
        Ok(t) => t,
        Err(e) => return done(false, "config", e, String::new()),
    };
    // Detalle del servidor sin ninguna de las dos contraseñas, y mensaje completo en español
    let scrubbed = |f: &Fail| scrub(&scrub(&f.msg, &p.password), new_password);
    let full = |f: &Fail, d: &str| if d.is_empty() { human(f.code).to_string() } else { format!("{} Detalle: {}", human(f.code), d) };
    let change = tokio::time::timeout(Duration::from_secs(TIMEOUT_SECS), mssql_login(&p, &target, Some(new_password))).await;
    match change {
        Err(_) => return done(false, "timeout", format!("{} (límite de {} s)", human("timeout"), TIMEOUT_SECS), String::new()),
        Ok(Err(f)) => {
            let d = scrubbed(&f);
            return done(false, f.code, full(&f, &d), d);
        }
        Ok(Ok(_)) => {}
    }
    // Confirmación: la contraseña nueva ya debe permitir entrar
    let mut check = p.clone();
    check.password = new_password.to_string();
    let verify = tokio::time::timeout(Duration::from_secs(TIMEOUT_SECS), mssql_login(&check, &target, None)).await;
    match verify {
        Ok(Ok(_)) => done(true, "ok", format!("Contraseña cambiada en SQL Server y verificada ({} ms).", t0.elapsed().as_millis()), String::new()),
        // El servidor aceptó el cambio; si la verificación falla, se informa sin ocultarlo
        Ok(Err(f)) => {
            let d = scrubbed(&f);
            done(true, "changed_unverified", format!("SQL Server aceptó la contraseña nueva, pero no se pudo verificar: {}", full(&f, &d)), d)
        }
        Err(_) => done(true, "changed_unverified", "SQL Server aceptó la contraseña nueva, pero la verificación no respondió a tiempo.".into(), String::new()),
    }
}

async fn dispatch(p: &ConnParams, t: &Target) -> Result<String, Fail> {
    match p.engine.as_str() {
        "mssql" => mssql(p, t).await,
        "mysql" | "mariadb" => mysql(p, t).await,
        "postgres" => postgres(p, t).await,
        "mongodb" => mongo(p, t, false).await,
        "documentdb" => mongo(p, t, true).await,
        "hana" => hana(p, t).await,
        _ => Err(fail("other", "Motor no soportado")),
    }
}

// ───────────── SQL Server ─────────────

async fn mssql(p: &ConnParams, t: &Target) -> Result<String, Fail> {
    mssql_login(p, t, None).await
}

/// Errores de SQL Server que indican que la contraseña venció o debe cambiarse.
const MSSQL_EXPIRED: [u32; 2] = [18487, 18488];
/// Errores de política al cambiarla (muy corta, larga, poco compleja, historial, filtro).
const MSSQL_POLICY: [u32; 6] = [18463, 18464, 18465, 18466, 18467, 18468];

/// Inicio de sesión en SQL Server. Con `new_password`, pide al servidor cambiar la contraseña
/// en el mismo inicio de sesión (necesario cuando venció: no se puede entrar a ejecutar ALTER LOGIN).
async fn mssql_login(p: &ConnParams, t: &Target, new_password: Option<&str>) -> Result<String, Fail> {
    use tiberius::{AuthMethod, Client, Config, SqlBrowser};
    use tokio::net::TcpStream;
    use tokio_util::compat::TokioAsyncWriteCompatExt;

    let build = |host: &str, port: Option<u16>, instance: Option<&str>| {
        let mut c = Config::new();
        c.host(host);
        match (port, instance) {
            (Some(pt), _) => c.port(pt),
            (None, None) => c.port(default_port("mssql")),
            _ => {}
        }
        if let Some(i) = instance {
            c.instance_name(i);
        }
        c.authentication(AuthMethod::sql_server(&p.user, &p.password));
        c.application_name("ShhPass");
        if p.trust_cert {
            c.trust_cert();
        }
        if let Some(np) = new_password {
            c.change_password(np);
        }
        c
    };

    let mut cfg = build(&t.host, t.port, t.instance.as_deref());
    for _ in 0..2 {
        let tcp = if t.instance.is_some() {
            TcpStream::connect_named(&cfg).await.map_err(from_msg)?
        } else {
            TcpStream::connect(cfg.get_addr()).await.map_err(from_msg)?
        };
        let _ = tcp.set_nodelay(true);
        match Client::connect(cfg, tcp.compat_write()).await {
            Ok(client) => {
                let _ = client.close().await;
                return Ok(String::new());
            }
            // Azure y algunos clústeres redirigen a otro servidor: se reintenta una vez
            Err(tiberius::error::Error::Routing { host, port }) => {
                cfg = build(&host, Some(port), None);
            }
            Err(tiberius::error::Error::Server(te)) => {
                return match te.code() {
                    c if MSSQL_EXPIRED.contains(&c) => Err(fail("expired", te.message())),
                    c if MSSQL_POLICY.contains(&c) => Err(fail("policy", te.message())),
                    18456 => Err(fail("auth", te.message())),
                    // 4060: el login fue válido, pero la base de datos predeterminada no está disponible
                    4060 => Ok("mssql_nodb".into()),
                    _ => Err(from_msg(te.message())),
                };
            }
            Err(e) => return Err(from_msg(e)),
        }
    }
    Err(fail("other", "El servidor siguió redirigiendo la conexión"))
}

// ───────────── PostgreSQL ─────────────

async fn postgres(p: &ConnParams, t: &Target) -> Result<String, Fail> {
    let tls = native_tls::TlsConnector::builder()
        .danger_accept_invalid_certs(p.trust_cert)
        .danger_accept_invalid_hostnames(p.trust_cert)
        .build()
        .map_err(from_msg)?;
    let connector = postgres_native_tls::MakeTlsConnector::new(tls);
    let mut cfg = tokio_postgres::Config::new();
    cfg.host(&t.host)
        .port(t.port.unwrap_or(default_port("postgres")))
        .user(&p.user)
        .password(&p.password)
        .dbname("postgres")
        .application_name("ShhPass")
        .ssl_mode(tokio_postgres::config::SslMode::Prefer)
        .connect_timeout(Duration::from_secs(8));
    match cfg.connect(connector).await {
        Ok((client, conn)) => {
            tokio::spawn(async move {
                let _ = conn.await;
            });
            drop(client);
            Ok(String::new())
        }
        Err(e) => {
            if let Some(db) = e.as_db_error() {
                return match db.code().code() {
                    "28P01" | "28000" => Err(fail("auth", db.message())),
                    // 3D000: ya autenticó, pero la base «postgres» no existe
                    "3D000" => Ok("pg_nodb".into()),
                    _ => Err(from_msg(db.message())),
                };
            }
            let mut m = e.to_string();
            let mut src = std::error::Error::source(&e);
            while let Some(s) = src {
                m.push_str(": ");
                m.push_str(&s.to_string());
                src = s.source();
            }
            Err(from_msg(m))
        }
    }
}

// ───────────── MySQL / MariaDB ─────────────

async fn mysql(p: &ConnParams, t: &Target) -> Result<String, Fail> {
    use mysql_async::{Conn, Error, OptsBuilder, SslOpts};

    let opts = |tls: bool| {
        let mut b = OptsBuilder::default()
            .ip_or_hostname(t.host.clone())
            .tcp_port(t.port.unwrap_or(default_port("mysql")))
            .user(Some(p.user.clone()))
            .pass(Some(p.password.clone()))
            .prefer_socket(false);
        if tls {
            b = b.ssl_opts(Some(
                SslOpts::default()
                    .with_danger_accept_invalid_certs(p.trust_cert)
                    .with_danger_skip_domain_validation(p.trust_cert),
            ));
        }
        b
    };
    let to_fail = |e: Error| match &e {
        Error::Server(se) if matches!(se.code, 1045 | 1130 | 1698 | 1044) => fail("auth", se.message.clone()),
        Error::Server(se) => from_msg(&se.message),
        other => from_msg(other),
    };

    // Como "ssl-mode=PREFERRED": intenta cifrar y, si el servidor no ofrece TLS, usa conexión simple.
    match Conn::new(opts(true)).await {
        Ok(c) => {
            let _ = c.disconnect().await;
            Ok("tls".into())
        }
        Err(e1) => {
            let f1 = to_fail(e1);
            if f1.code == "auth" || f1.code == "dns" || f1.code == "refused" || f1.code == "timeout" {
                return Err(f1);
            }
            match Conn::new(opts(false)).await {
                Ok(c) => {
                    let _ = c.disconnect().await;
                    Ok("plain".into())
                }
                Err(e2) => {
                    let f2 = to_fail(e2);
                    Err(if f1.code == "tls" && f2.code != "auth" { f1 } else { f2 })
                }
            }
        }
    }
}

// ───────────── MongoDB / DocumentDB ─────────────

async fn mongo(p: &ConnParams, t: &Target, docdb: bool) -> Result<String, Fail> {
    use mongodb::bson::doc;
    use mongodb::options::{ClientOptions, Credential, ServerAddress, Tls, TlsOptions};
    use mongodb::Client;

    let mut o = ClientOptions::default();
    o.hosts = vec![ServerAddress::Tcp { host: t.host.clone(), port: Some(t.port.unwrap_or(default_port("mongodb"))) }];
    o.credential = Some(
        Credential::builder()
            .username(p.user.clone())
            .password(p.password.clone())
            .source("admin".to_string())
            .build(),
    );
    o.direct_connection = Some(true);
    o.server_selection_timeout = Some(Duration::from_secs(8));
    o.connect_timeout = Some(Duration::from_secs(8));
    o.app_name = Some("ShhPass".to_string());
    if docdb {
        o.retry_writes = Some(false);
    }
    // DocumentDB exige TLS; en MongoDB es opcional
    if p.tls || docdb {
        let mut to = TlsOptions::default();
        if p.trust_cert {
            to.allow_invalid_certificates = Some(true);
        }
        o.tls = Some(Tls::Enabled(to));
    }
    let client = Client::with_options(o).map_err(from_msg)?;
    // El inicio de sesión ocurre al abrir la conexión; ping no requiere permisos especiales.
    client
        .database("admin")
        .run_command(doc! { "ping": 1 })
        .await
        .map_err(from_msg)?;
    Ok(String::new())
}

// ───────────── SAP HANA ─────────────

async fn hana(p: &ConnParams, t: &Target) -> Result<String, Fail> {
    use hdbconnect_async::{ConnectParams, Connection, ServerCerts};

    let mut b = ConnectParams::builder();
    b.hostname(&t.host)
        .port(t.port.unwrap_or(default_port("hana")))
        .dbuser(&p.user)
        .password(&p.password);
    if p.tls {
        if p.trust_cert {
            b.tls_without_server_verification();
        } else {
            b.tls_with(ServerCerts::RootCertificates);
        }
    }
    let params = b.build().map_err(from_msg)?;
    match Connection::new(params).await {
        Ok(_conn) => Ok(String::new()),
        Err(e) => {
            let m = e.to_string();
            // SAP HANA: error 10 = "authentication failed"
            if m.contains("authentication failed") || m.contains("invalid user") || m.contains("password") {
                Err(fail("auth", m))
            } else {
                Err(from_msg(m))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn servidor_formatos() {
        let t = |s: &str| parse_server(s).unwrap();
        assert_eq!(t("db.interno"), Target { host: "db.interno".into(), port: None, instance: None });
        assert_eq!(t("db.interno:5432").port, Some(5432));
        assert_eq!(t("srv,1433").port, Some(1433));
        assert_eq!(t("SRV01\\SQLEXPRESS"), Target { host: "SRV01".into(), port: None, instance: Some("SQLEXPRESS".into()) });
        assert_eq!(t("postgres://usr:secreto@10.0.0.5:5433/mibase?sslmode=require"), Target { host: "10.0.0.5".into(), port: Some(5433), instance: None });
        assert_eq!(t("[::1]:27017"), Target { host: "::1".into(), port: Some(27017), instance: None });
        assert_eq!(t("https://mongo.ejemplo.com").host, "mongo.ejemplo.com");
        assert!(parse_server("").is_err());
        assert!(parse_server("host:99999").is_err());
        assert!(parse_server("host:abc").is_err());
        assert!(parse_server("ho st").is_err());
        assert!(parse_server("a;b").is_err());
    }

    #[test]
    fn clasificacion_de_errores() {
        assert_eq!(classify("failed to lookup address information: No such host is known. (os error 11001)"), "dns");
        assert_eq!(classify("No connection could be made because the target machine actively refused it. (os error 10061)"), "refused");
        assert_eq!(classify("connection timed out (os error 10060)"), "timeout");
        assert_eq!(classify("certificate verify failed"), "tls");
        assert_eq!(classify("Login failed for user 'sa'"), "auth");
        assert_eq!(classify("algo raro"), "other");
    }

    #[test]
    fn la_contrasena_nunca_aparece_en_mensajes() {
        let m = scrub("fallo con clave SuperSecreta123 en el servidor", "SuperSecreta123");
        assert!(!m.contains("SuperSecreta123"));
        assert!(m.contains("***"));
        let d = format!("{:?}", ConnParams { engine: "mssql".into(), server: "h".into(), user: "u".into(), password: "SuperSecreta123".into(), tls: false, trust_cert: false });
        assert!(!d.contains("SuperSecreta123"));
    }

    /// Requiere los contenedores de scripts/dbtest-up.ps1. Ejecutar con:
    /// cargo test servidores_reales -- --ignored --nocapture
    #[tokio::test]
    #[ignore]
    async fn servidores_reales() {
        let pw = "Prueba#2026x";
        let cases = [
            ("postgres", "localhost:55432", "tester"),
            ("mysql", "127.0.0.1:53306", "tester"),
            ("mariadb", "127.0.0.1,53307", "tester"),
            ("mongodb", "mongodb://localhost:57017", "tester"),
            ("mssql", "localhost,51433", "sa"),
        ];
        for (engine, server, user) in cases {
            let mk = |password: &str| ConnParams {
                engine: engine.into(), server: server.into(), user: user.into(), password: password.into(), tls: false, trust_cert: true,
            };
            let good = run_test(mk(pw)).await;
            println!("{engine:9} correcta  -> ok={} code={} {}", good.ok, good.code, good.message);
            assert!(good.ok, "{engine}: {}", good.message);
            let bad = run_test(mk("ContraseñaMala1")).await;
            println!("{engine:9} incorrecta-> ok={} code={} {}", bad.ok, bad.code, bad.message);
            assert!(!bad.ok);
            assert_eq!(bad.code, "auth", "{engine}: {}", bad.message);
            assert!(!bad.message.contains("ContraseñaMala1") && !good.message.contains(pw));
        }
        // Certificado autofirmado sin «Confiar en el certificado»: debe explicarse como problema de TLS
        let strict = run_test(ConnParams {
            engine: "mssql".into(), server: "localhost,51433".into(), user: "sa".into(), password: pw.into(), tls: false, trust_cert: false,
        })
        .await;
        println!("mssql     sin confiar-> ok={} code={} {}", strict.ok, strict.code, strict.message);
        assert!(!strict.ok);
        assert_eq!(strict.code, "tls");
    }

    /// Requiere el contenedor de SQL Server y scripts/dbtest-mssql-expirada.ps1. Ejecutar con:
    /// cargo test mssql_contrasena_vencida -- --ignored --nocapture
    #[tokio::test]
    #[ignore]
    async fn mssql_contrasena_vencida() {
        let vieja = "Vieja#Clave2026";
        let nueva = "Nueva#Clave2026x";
        let mk = |password: &str| ConnParams {
            engine: "mssql".into(), server: "localhost,51433".into(), user: "vencido".into(), password: password.into(), tls: false, trust_cert: true,
        };
        // 1. La prueba normal detecta que debe cambiarse
        let r = run_test(mk(vieja)).await;
        println!("prueba con vieja   -> ok={} code={} {}", r.ok, r.code, r.message);
        assert_eq!(r.code, "expired");
        // 2. Una contraseña que no cumple la política se rechaza y la vieja sigue vigente
        let weak = change_mssql_password(mk(vieja), "abc").await;
        println!("cambio a débil     -> ok={} code={} {}", weak.ok, weak.code, weak.message);
        assert!(!weak.ok);
        assert_eq!(weak.code, "policy");
        assert!(!weak.message.contains(vieja) && !weak.message.contains("abc\""));
        // 3. Cambio válido: SQL Server la acepta y la verificación entra con la nueva
        let ch = change_mssql_password(mk(vieja), nueva).await;
        println!("cambio válido      -> ok={} code={} {}", ch.ok, ch.code, ch.message);
        assert!(ch.ok);
        assert_eq!(ch.code, "ok");
        assert!(!ch.message.contains(nueva) && !ch.message.contains(vieja));
        // 4. Después: la nueva entra y la vieja ya no
        let ok = run_test(mk(nueva)).await;
        println!("prueba con nueva   -> ok={} code={} {}", ok.ok, ok.code, ok.message);
        assert!(ok.ok);
        let old = run_test(mk(vieja)).await;
        println!("prueba con vieja   -> ok={} code={} {}", old.ok, old.code, old.message);
        assert_eq!(old.code, "auth");
    }

    #[tokio::test]
    async fn host_inexistente_y_puerto_cerrado() {
        let mk = |engine: &str, server: &str| ConnParams {
            engine: engine.into(), server: server.into(), user: "u".into(), password: "claveprueba".into(), tls: false, trust_cert: false,
        };
        // Puerto cerrado en localhost (puerto alto improbable)
        for e in ENGINES {
            let r = run_test(mk(e, "127.0.0.1:1")).await;
            assert!(!r.ok, "{e}: no debe conectar");
            assert!(matches!(r.code.as_str(), "refused" | "timeout" | "other"), "{e}: código {} / {}", r.code, r.message);
            assert!(!r.message.contains("claveprueba"));
        }
        // Dominio que no existe (.invalid está reservado y nunca resuelve)
        for e in ENGINES {
            let r = run_test(mk(e, "no-existe.invalid")).await;
            assert!(!r.ok, "{e}");
            assert!(matches!(r.code.as_str(), "dns" | "timeout" | "other"), "{e}: código {} / {}", r.code, r.message);
        }
        // Faltan datos
        let mut p = mk("postgres", "x");
        p.password.clear();
        assert_eq!(run_test(p).await.code, "config");
    }
}
