import { useState } from "react";
import { useTranslation } from "react-i18next";
import { EntryDto, connMessage } from "../api";
import { changeDbPassword, openGenerator } from "../actions";
import { toast } from "../store";
import { Dialog, Field, Icon } from "./ui";

/**
 * Renovar una contraseña vencida de SQL Server (errores 18487/18488).
 * El servidor recibe la contraseña nueva en el mismo inicio de sesión; si la acepta,
 * ShhPass la guarda en el registro (la anterior queda en el historial).
 */
export function DbPasswordModal({ p, close }: { p: { entry: EntryDto; reason: string }; close: (v?: unknown) => void }) {
  const { t } = useTranslation();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [warn, setWarn] = useState("");
  const [busy, setBusy] = useState(false);
  const mismatch = pw2 !== "" && pw !== pw2;

  const submit = async () => {
    if (busy) return;
    if (!pw) return setErr(t("Escribe la contraseña nueva."));
    if (pw !== pw2) return setErr(t("La confirmación no coincide."));
    setBusy(true);
    setErr("");
    const r = await changeDbPassword(p.entry, pw);
    setBusy(false);
    if (!r.ok) return setErr(connMessage(r, "change"));
    if (r.code === "ok") {
      toast(t("{{msg}} Se guardó en el registro.", { msg: connMessage(r, "change") }), "ok");
      return close(true);
    }
    // El servidor ya cambió, pero algo posterior falló: se muestra sin cerrar
    setWarn(connMessage(r, "change"));
  };

  const generate = async () => {
    const v = await openGenerator(true);
    if (v) {
      setPw(v);
      setPw2(v);
      setShow(true);
    }
  };

  return (
    <Dialog title={t("Contraseña vencida en SQL Server")} onClose={() => close(false)} width={500} onSave={submit}
      footer={<>
        <button onClick={() => close(false)} disabled={busy}>{warn ? t("Cerrar") : t("Ahora no")}</button>
        {!warn && <button className="primary" onClick={submit} disabled={busy || !pw || mismatch}>{busy ? t("Cambiando…") : t("Cambiar contraseña")}</button>}
      </>}>
      <p style={{ marginTop: 0 }}>
        <strong>{p.entry.title || t("Registro")}</strong> · {p.entry.username} @ {p.entry.url}
      </p>
      <p className="muted" style={{ marginTop: 0 }}>{p.reason}</p>
      <p className="muted">
        {t("SQL Server permite renovarla aquí mismo: la contraseña nueva se envía al iniciar sesión y, si la acepta, se guarda en este registro. La anterior queda en el historial.")}
      </p>
      {!warn && (
        <>
          <Field label={t("Contraseña nueva")}>
            <div className="row">
              <input type={show ? "text" : "password"} className="mono" value={pw} autoFocus
                onChange={(e) => { setPw(e.target.value); setErr(""); }} />
              <button className="icon-btn" title={show ? t("Ocultar") : t("Mostrar")} onClick={() => setShow(!show)}><Icon name="eye" /></button>
              <button className="icon-btn" title={t("Generar contraseña")} onClick={generate}><Icon name="dice" /></button>
            </div>
          </Field>
          <Field label={t("Confirmar contraseña nueva")}>
            <input type={show ? "text" : "password"} className="mono" value={pw2}
              onChange={(e) => { setPw2(e.target.value); setErr(""); }}
              onKeyDown={(e) => e.key === "Enter" && submit()} />
          </Field>
          {mismatch && <div className="error">{t("La confirmación no coincide.")}</div>}
        </>
      )}
      {err && <div className="error">{err}</div>}
      {warn && <div className="error">{warn}</div>}
    </Dialog>
  );
}
