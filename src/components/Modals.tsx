import { useState } from "react";
import { useTranslation } from "react-i18next";
import { open } from "@tauri-apps/plugin-dialog";
import { ColumnDef, api, errText } from "../api";
import { Modal, st, useStore } from "../store";
import { mutate } from "../actions";
import { Check, Dialog, Field, Icon } from "./ui";
import { EntryModal } from "./EntryModal";
import { GeneratorModal } from "./GeneratorModal";
import { SettingsModal } from "./SettingsModal";
import { IconPickerModal } from "./IconPicker";
import { NotesModal } from "./Notes";
import { DbPasswordModal } from "./DbPasswordModal";

export function ModalHost() {
  const modals = useStore((s) => s.modals);
  return (
    <>
      {modals.map((m) => (
        <ModalSwitch key={m.id} m={m} />
      ))}
    </>
  );
}

function ModalSwitch({ m }: { m: Modal }) {
  const close = (v?: unknown) => m.resolve(v);
  switch (m.kind) {
    case "prompt": return <PromptModal p={m.props} close={close} />;
    case "confirm": return <ConfirmModal p={m.props} close={close} />;
    case "open": return <OpenModal p={m.props} close={close} />;
    case "newvault": return <NewVaultModal p={m.props} close={close} />;
    case "changemaster": return <ChangeMasterModal p={m.props} close={close} />;
    case "columns": return <ColumnsModal p={m.props} close={close} />;
    case "entry": return <EntryModal p={m.props} close={close} />;
    case "generator": return <GeneratorModal p={m.props} close={close} />;
    case "settings": return <SettingsModal close={close} />;
    case "iconpicker": return <IconPickerModal p={m.props} close={close} />;
    case "notes": return <NotesModal p={m.props} close={close} />;
    case "dbpassword": return <DbPasswordModal p={m.props} close={close} />;
    default: return null;
  }
}

type C = (v?: unknown) => void;

function PromptModal({ p, close }: { p: any; close: C }) {
  const { t } = useTranslation();
  const [v, setV] = useState<string>(p.value ?? "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (busy) return;
    if (p.validate) {
      setBusy(true);
      const e = await p.validate(v);
      setBusy(false);
      if (e) return setErr(e);
    }
    close(v);
  };
  return (
    <Dialog title={p.title} onClose={() => close(undefined)} width={420}
      footer={<>
        <button onClick={() => close(undefined)}>{t("Cancelar")}</button>
        <button className="primary" onClick={submit} disabled={busy}>{t("Aceptar")}</button>
      </>}>
      <Field label={p.label}>
        <input type={p.password ? "password" : "text"} value={v} autoFocus
          onChange={(e) => { setV(e.target.value); setErr(""); }}
          onKeyDown={(e) => e.key === "Enter" && submit()} />
      </Field>
      {err && <div className="error">{err}</div>}
    </Dialog>
  );
}

function ConfirmModal({ p, close }: { p: any; close: C }) {
  const { t } = useTranslation();
  const buttons: string[] = p.buttons ?? [t("Aceptar"), t("Cancelar")];
  return (
    <Dialog title={p.title} onClose={() => close(undefined)} width={420}
      footer={buttons.map((b, i) => (
        <button key={i} data-autofocus={i === 0 ? true : undefined}
          className={i === 0 ? (p.danger ? "danger" : "primary") : ""}
          onClick={() => close(i)}>{b}</button>
      ))}>
      <p style={{ margin: 0 }}>{p.message}</p>
    </Dialog>
  );
}

function KeyfilePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  return (
    <Field label={t("Archivo llave (opcional)")}>
      <div className="row">
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={t("Sin archivo llave")} />
        <button type="button" onClick={async () => {
          const f = await open({ multiple: false });
          if (typeof f === "string") onChange(f);
        }}>{t("Examinar…")}</button>
      </div>
    </Field>
  );
}

function OpenModal({ p, close }: { p: any; close: C }) {
  const { t } = useTranslation();
  const [password, setPassword] = useState("");
  const [keyfile, setKeyfile] = useState<string>(p.keyfile ?? "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setErr("");
    const r = await p.submit({ password, keyfile });
    setBusy(false);
    if (r.error) setErr(r.error);
    else close(r.ok);
  };
  return (
    <Dialog title={p.title} onClose={() => close(undefined)}
      footer={<>
        <button onClick={() => close(undefined)}>{t("Cancelar")}</button>
        <button className="primary" onClick={submit} disabled={busy}>{busy ? t("Procesando…") : p.submitLabel ?? t("Abrir")}</button>
      </>}>
      <div className="muted path">{p.path}</div>
      <Field label={t("Contraseña maestra")}>
        <input type="password" value={password} autoFocus onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()} />
      </Field>
      <KeyfilePicker value={keyfile} onChange={setKeyfile} />
      {err && <div className="error">{err}</div>}
    </Dialog>
  );
}

function NewVaultModal({ p, close }: { p: any; close: C }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [keyfile, setKeyfile] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!pw && !keyfile) return setErr(t("Escribe una contraseña maestra o elige un archivo llave."));
    if (pw !== pw2) return setErr(t("Las contraseñas no coinciden."));
    setBusy(true);
    const r = await p.submit({ name, password: pw, keyfile });
    setBusy(false);
    if (r.error) setErr(r.error);
    else close(r.ok);
  };
  return (
    <Dialog title={t("Nueva bóveda")} onClose={() => close(undefined)}
      footer={<>
        <button onClick={() => close(undefined)}>{t("Cancelar")}</button>
        <button className="primary" onClick={submit} disabled={busy}>{t("Crear")}</button>
      </>}>
      <div className="muted path">{p.path}</div>
      <Field label={t("Nombre de la bóveda")}><input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
      <Field label={t("Contraseña maestra")}><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      <Field label={t("Repetir contraseña")}><input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} /></Field>
      <KeyfilePicker value={keyfile} onChange={setKeyfile} />
      <p className="muted">{t("No hay forma de recuperar la bóveda si olvidas la contraseña maestra.")}</p>
      {err && <div className="error">{err}</div>}
    </Dialog>
  );
}

function ChangeMasterModal({ p, close }: { p: any; close: C }) {
  const { t } = useTranslation();
  const [old, setOld] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState("");
  const submit = async () => {
    if (!pw) return setErr(t("La nueva contraseña no puede estar vacía."));
    if (pw !== pw2) return setErr(t("Las contraseñas nuevas no coinciden."));
    try {
      await api.changeMaster(p.vault, old, pw);
      close(true);
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Dialog title={t("Cambiar contraseña maestra")} onClose={() => close(false)}
      footer={<>
        <button onClick={() => close(false)}>{t("Cancelar")}</button>
        <button className="primary" onClick={submit}>{t("Cambiar")}</button>
      </>}>
      <Field label={t("Contraseña actual")}><input type="password" value={old} onChange={(e) => setOld(e.target.value)} autoFocus /></Field>
      <Field label={t("Nueva contraseña")}><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      <Field label={t("Repetir nueva contraseña")}><input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} /></Field>
      {err && <div className="error">{err}</div>}
    </Dialog>
  );
}

const RESERVED = ["title", "username", "password", "url", "notes"];

function ColumnsModal({ p, close }: { p: { vault: string; group: string }; close: C }) {
  const { t } = useTranslation();
  const tree = st().trees[p.vault] ?? [];
  const group = tree.find((g) => g.id === p.group);
  const [cols, setCols] = useState<ColumnDef[]>(group?.columns ?? []);
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const inherited: ColumnDef[] = [];
  let cur = group?.parent ? tree.find((g) => g.id === group.parent) : undefined;
  while (cur) {
    inherited.unshift(...cur.columns);
    cur = cur.parent ? tree.find((g) => g.id === cur!.parent) : undefined;
  }
  const add = () => {
    const n = name.trim();
    if (!n) return;
    if (RESERVED.includes(n.toLowerCase())) return setErr(t("Ese nombre ya es una columna estándar."));
    if ([...inherited, ...cols].some((c) => c.name.toLowerCase() === n.toLowerCase())) return setErr(t("Ya existe una columna con ese nombre."));
    setCols([...cols, { name: n, protected: false }]);
    setName("");
    setErr("");
  };
  const save = async () => {
    await mutate(p.vault, () => api.setColumns(p.vault, p.group, cols), { tree: true });
    close(true);
  };
  return (
    <Dialog title={t("Columnas de «{{name}}»", { name: group?.name ?? "" })} onClose={() => close(false)} width={520}
      footer={<>
        <button onClick={() => close(false)}>{t("Cancelar")}</button>
        <button className="primary" onClick={save}>{t("Guardar")}</button>
      </>}>
      <p className="muted" style={{ marginTop: 0 }}>
        {t("Las columnas aplican a todos los registros de este grupo y de sus subgrupos. Cada columna es un campo personalizado del registro, compatible con KeePass.")}
      </p>
      {inherited.length > 0 && (
        <div className="muted" style={{ marginBottom: 8 }}>{t("Heredadas: {{list}}", { list: inherited.map((c) => c.name).join(", ") })}</div>
      )}
      <div className="col-list">
        {cols.map((c, i) => (
          <div className="row" key={i}>
            <input value={c.name} onChange={(e) => setCols(cols.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <Check checked={c.protected} onChange={(v) => setCols(cols.map((x, j) => (j === i ? { ...x, protected: v } : x)))}>{t("Protegida")}</Check>
            <button className="icon-btn" title={t("Quitar columna")} onClick={() => setCols(cols.filter((_, j) => j !== i))}><Icon name="trash" /></button>
          </div>
        ))}
        {!cols.length && <div className="muted">{t("Este grupo no define columnas propias.")}</div>}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <input placeholder={t("Nombre de la nueva columna")} value={name} onChange={(e) => { setName(e.target.value); setErr(""); }}
          onKeyDown={(e) => e.key === "Enter" && add()} />
        <button onClick={add}><Icon name="plus" /> {t("Agregar")}</button>
      </div>
      {err && <div className="error">{err}</div>}
      <p className="muted">{t("Quitar una columna no borra los datos guardados en los registros.")}</p>
    </Dialog>
  );
}
