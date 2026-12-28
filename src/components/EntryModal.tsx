import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ConnCfg, ENGINES, EntryDto, EntryInput, FieldInput, api, connMessage, defaultConn, engineHint, errText } from "../api";
import { effectiveColumns, effectiveGroupIcon, entryTag, openModal, st, useStore } from "../store";
import { connMissing, copyField, openGenerator, refreshVaults, saveEntryInput, saveTags, testConnection } from "../actions";
import { Check, Dialog, Field, Icon } from "./ui";

interface P { vault: string; group: string; entry: EntryDto | null }

export function EntryModal({ p, close }: { p: P; close: (v?: unknown) => void }) {
  const { t } = useTranslation();
  const tree = st().trees[p.vault] ?? [];
  const e = p.entry;
  const [loading, setLoading] = useState(!!e);
  const [title, setTitle] = useState(e?.title ?? "");
  const [username, setUsername] = useState(e?.username ?? "");
  const [password, setPassword] = useState("");
  const [origPw, setOrigPw] = useState("");
  const [show, setShow] = useState(false);
  const [url, setUrl] = useState(e?.url ?? "");
  const [notes, setNotes] = useState(e?.notes ?? "");
  const catalog = useStore((s) => s.tags[p.vault]) ?? [];
  const icons = useStore((s) => s.icons[p.vault]) ?? {};
  const own = e ? entryTag(e, catalog)?.name ?? "" : "";
  const [tag, setTag] = useState(own);
  const [others, setOthers] = useState((e?.tags ?? []).filter((t) => t.toLowerCase() !== own.toLowerCase()).join(", "));
  const [newTag, setNewTag] = useState<{ name: string; color: string } | null>(null);
  const [icon, setIcon] = useState<string | null>(e ? e.icon : effectiveGroupIcon(tree, p.group));
  const [iconTouched, setIconTouched] = useState(false);
  const [conn, setConn] = useState<ConnCfg>(e?.conn ?? defaultConn);
  const connTest = useStore((s) => (e ? s.connTests[`${e.vault}|${e.id}`] : undefined));
  const engine = ENGINES.find((x) => x.id === conn.engine);
  const isDb = conn.kind === "database";
  // La prueba usa los datos guardados: si hay cambios en el servidor, usuario, contraseña o tipo, pide guardar antes.
  const unsaved = !!e && (url !== e.url || username !== e.username || JSON.stringify(conn) !== JSON.stringify(e.conn) || (!loading && password !== origPw));
  const [group, setGroup] = useState(p.group);
  const [expires, setExpires] = useState(!!e?.expires);
  const [expDate, setExpDate] = useState(e?.expires?.slice(0, 10) ?? "");
  const [fields, setFields] = useState<FieldInput[]>([]);
  const [err, setErr] = useState("");

  useEffect(() => {
    const cols = effectiveColumns(tree, p.group);
    const base: FieldInput[] = cols.map((c) => ({ name: c.name, value: "", protected: c.protected }));
    if (!e) return setFields(base);
    api.secrets(p.vault, e.id)
      .then((s) => {
        setPassword(s.password);
        setOrigPw(s.password);
        const merged = [...base];
        for (const f of s.fields) {
          const i = merged.findIndex((m) => m.name === f.name);
          if (i >= 0) merged[i] = { name: f.name, value: f.value, protected: f.protected || merged[i].protected };
          else merged.push({ name: f.name, value: f.value, protected: f.protected });
        }
        setFields(merged);
        setLoading(false);
      })
      .catch((x) => { setErr(errText(x)); setLoading(false); });
  }, []);

  const flat = useMemo(() => {
    const out: { id: string; label: string }[] = [];
    const walk = (parent: string | null, depth: number) => {
      for (const g of tree.filter((x) => x.parent === parent)) {
        out.push({ id: g.id, label: `${"\u00a0\u00a0".repeat(depth)}${g.name}` });
        walk(g.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [tree]);

  const save = async (alsoVault: boolean) => {
    if (loading) return;
    const input: EntryInput = {
      id: e?.id ?? null,
      group,
      title,
      username,
      password,
      url,
      notes,
      tags: [tag, ...others.split(",").map((t) => t.trim())].filter((t, i, a) => t && a.findIndex((z) => z.toLowerCase() === t.toLowerCase()) === i),
      fields: fields.filter((f) => f.name.trim() && f.value !== ""),
      expires: expires && expDate ? `${expDate}T00:00:00` : null,
      icon,
      conn: isDb ? conn : defaultConn,
    };
    const id = await saveEntryInput(p.vault, input);
    if (!id) return;
    if (alsoVault && !st().settings.autoSave) {
      try { await api.saveVault(p.vault); await refreshVaults(); } catch (x) { return setErr(errText(x)); }
    }
    close(id);
  };

  const gen = async () => {
    const v = await openGenerator(true);
    if (v) { setPassword(v); setShow(true); }
  };

  return (
    <Dialog title={e ? t("Editar registro") : t("Nuevo registro")} onClose={() => close(undefined)} width={640} onSave={() => save(true)}
      footer={<>
        <span className="muted" style={{ marginRight: "auto" }}>{t("Ctrl+S guarda · Esc cancela")}</span>
        <button onClick={() => close(undefined)}>{t("Cancelar")}</button>
        <button className="primary" onClick={() => save(false)} disabled={loading}>{t("Aceptar")}</button>
      </>}>
      <div className="grid2">
        <Field label={t("Título")}><input value={title} onChange={(x) => setTitle(x.target.value)} /></Field>
        <Field label={t("Grupo")}>
          <select value={group} onChange={(x) => {
            setGroup(x.target.value);
            if (!e && !iconTouched) setIcon(effectiveGroupIcon(tree, x.target.value));
          }}>
            {flat.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </Field>
        <Field label={t("Usuario")}>
          <div className="row">
            <input value={username} onChange={(x) => setUsername(x.target.value)} />
            {e && <button className="icon-btn" title={t("Copiar usuario")} onClick={() => copyField(e, "UserName", t("Usuario"))}><Icon name="copy" /></button>}
          </div>
        </Field>
        <Field label={t("Contraseña")}>
          <div className="row">
            <input type={show ? "text" : "password"} className="mono" value={password} onChange={(x) => setPassword(x.target.value)} disabled={loading} />
            <button className="icon-btn" title={show ? t("Ocultar") : t("Mostrar")} onClick={() => setShow(!show)}><Icon name="eye" /></button>
            <button className="icon-btn" title={t("Generar contraseña")} onClick={gen}><Icon name="dice" /></button>
            {e && <button className="icon-btn" title={t("Copiar contraseña")} onClick={() => copyField(e, "Password", t("Contraseña"))}><Icon name="copy" /></button>}
          </div>
        </Field>
      </div>
      {newTag && (
        <div className="row" style={{ marginBottom: 10 }}>
          <input placeholder={t("Nombre de la etiqueta (ej. staging)")} value={newTag.name} onChange={(x) => setNewTag({ ...newTag, name: x.target.value })} />
          <input type="color" value={newTag.color} onChange={(x) => setNewTag({ ...newTag, color: x.target.value })} />
          <button disabled={!newTag.name.trim()} onClick={async () => {
            const name = newTag.name.trim();
            if (!catalog.some((c) => c.name.toLowerCase() === name.toLowerCase())) await saveTags(p.vault, [...catalog, { name, color: newTag.color }]);
            setTag(catalog.find((c) => c.name.toLowerCase() === name.toLowerCase())?.name ?? name);
            setNewTag(null);
          }}>{t("Agregar")}</button>
        </div>
      )}
      <div className="grid2">
        <Field label={t("Ícono")}>
          <div className="row">
            <span className="icon-prev">{icon && icons[icon] ? <img src={icons[icon]} alt="" /> : <Icon name="image" size={22} />}</span>
            <button onClick={async () => {
              const r = await openModal<{ icon: string | null }>("iconpicker", { vault: p.vault, current: icon, title: t("Ícono del registro") });
              if (r) { setIcon(r.icon); setIconTouched(true); }
            }}>{t("Cambiar…")}</button>
            {icon && <button onClick={() => { setIcon(null); setIconTouched(true); }}>{t("Quitar")}</button>}
          </div>
        </Field>
        <Field label={t("Otras etiquetas (separadas por coma)")}><input value={others} onChange={(x) => setOthers(x.target.value)} /></Field>
      </div>
      <div className="conn-box">
        <div className="grid2">
          <Field label={t("Tipo de conexión")}>
            <select value={conn.kind} onChange={(x) => setConn({ ...conn, kind: x.target.value as ConnCfg["kind"] })}>
              <option value="general">{t("General")}</option>
              <option value="database">{t("Base de datos")}</option>
            </select>
          </Field>
          {isDb && (
            <Field label={t("Motor")}>
              <select value={conn.engine} onChange={(x) => setConn({ ...conn, engine: x.target.value })}>
                <option value="">{t("Elige el motor…")}</option>
                {ENGINES.map((en) => <option key={en.id} value={en.id}>{en.label}</option>)}
              </select>
            </Field>
          )}
        </div>
        {isDb && (
          <>
            <div className="row" style={{ flexWrap: "wrap", gap: 16 }}>
              {(conn.engine === "mongodb" || conn.engine === "hana") && (
                <Check checked={conn.tls} onChange={(v) => setConn({ ...conn, tls: v })}>{t("Usar TLS")}</Check>
              )}
              <Check checked={conn.trustCert} onChange={(v) => setConn({ ...conn, trustCert: v })}>{t("Confiar en el certificado del servidor")}</Check>
            </div>
            <div className="muted" style={{ fontSize: "0.88em" }}>
              {conn.engine === "mssql" && t("SQL Server siempre negocia cifrado. ")}
              {(conn.engine === "mysql" || conn.engine === "mariadb" || conn.engine === "postgres") && t("Se intenta TLS y, si el servidor no lo ofrece, conexión simple. ")}
              {conn.engine === "documentdb" && t("DocumentDB exige TLS. ")}
              {t("Activa «Confiar en el certificado» solo para servidores internos con certificado propio.")}
            </div>
          </>
        )}
      </div>
      <Field label={isDb ? t("Servidor (URL)") : "URL"} hint={isDb && engine ? t("Formato: {{hint}}. Puerto por defecto: {{port}}.", { hint: engineHint(engine.id), port: engine.port }) : undefined}>
        <input value={url} onChange={(x) => setUrl(x.target.value)} placeholder={isDb ? (engine ? engineHint(engine.id) : t("host:puerto")) : "https://"} />
      </Field>
      {isDb && e && (
        <div className="row conn-test-row">
          <button onClick={async () => {
              // Si se renovó una contraseña vencida, el formulario debe tomar la nueva (si no, «Aceptar» la sobrescribiría)
              if (await testConnection(e)) {
                const s = await api.secrets(p.vault, e.id);
                setPassword(s.password);
                setOrigPw(s.password);
              }
            }} disabled={unsaved || connTest?.running || connMissing({ ...e, conn }).length > 0}
            title={unsaved ? t("Guarda los cambios para probar con los datos nuevos") : t("Un intento de inicio de sesión")}>
            <Icon name="plug" size={15} /> {connTest?.running ? t("Probando…") : t("Probar conexión")}
          </button>
          {unsaved && <span className="muted">{t("Guarda los cambios para probar con los datos nuevos.")}</span>}
          {!unsaved && connTest?.result && <span className={connTest.result.ok ? "ok-text" : "danger-text"}>{connMessage(connTest.result)}</span>}
        </div>
      )}
      <Field label={t("Notas")}><textarea rows={4} value={notes} onChange={(x) => setNotes(x.target.value)} /></Field>
      <div className="grid2">
        <Field label={t("Etiqueta (con color)")}>
          <div className="row">
            {tag && catalog.find((c) => c.name === tag) && <span className="dot" style={{ background: catalog.find((c) => c.name === tag)!.color }} />}
            <select value={newTag ? "__new" : tag} onChange={(x) => {
              if (x.target.value === "__new") setNewTag({ name: "", color: "#6e7bf2" });
              else { setNewTag(null); setTag(x.target.value); }
            }}>
              <option value="">{t("Sin etiqueta")}</option>
              {catalog.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
              {tag && !catalog.some((c) => c.name === tag) && <option value={tag}>{tag}</option>}
              <option value="__new">{t("+ Nueva etiqueta…")}</option>
            </select>
          </div>
        </Field>
        <Field label={t("Expira")}>
          <div className="row">
            <Check checked={expires} onChange={setExpires}>{t("Sí")}</Check>
            <input type="date" value={expDate} disabled={!expires} onChange={(x) => setExpDate(x.target.value)} />
          </div>
        </Field>
      </div>

      <div className="field-label" style={{ marginTop: 8 }}>{t("Campos personalizados")}</div>
      <div className="col-list">
        {fields.map((f, i) => (
          <div className="row" key={i}>
            <input style={{ maxWidth: 170 }} placeholder={t("Nombre")} value={f.name}
              onChange={(x) => setFields(fields.map((y, j) => (j === i ? { ...y, name: x.target.value } : y)))} />
            <input type={f.protected ? "password" : "text"} placeholder={t("Valor")} value={f.value}
              onChange={(x) => setFields(fields.map((y, j) => (j === i ? { ...y, value: x.target.value } : y)))} />
            <Check checked={f.protected} onChange={(v) => setFields(fields.map((y, j) => (j === i ? { ...y, protected: v } : y)))}>{t("Protegido")}</Check>
            <button className="icon-btn" onClick={() => setFields(fields.filter((_, j) => j !== i))} title={t("Quitar campo")}><Icon name="trash" /></button>
          </div>
        ))}
      </div>
      <button style={{ marginTop: 6 }} onClick={() => setFields([...fields, { name: "", value: "", protected: false }])}>
        <Icon name="plus" /> {t("Agregar campo")}
      </button>
      {err && <div className="error">{err}</div>}
    </Dialog>
  );
}
