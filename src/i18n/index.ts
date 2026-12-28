import i18n from "i18next";
import { initReactI18next } from "react-i18next";

/**
 * Idiomas de ShhPass.
 *
 * Las claves son el propio texto en español (claves en lenguaje natural): el código queda
 * legible y el español no necesita archivo propio. Las traducciones al inglés viven en
 * `./en/*.json`, un archivo por área de la app. `npm run i18n:check` verifica que cada texto
 * usado con `t("…")` tenga su traducción.
 *
 * Interpolación: `t("{{n}} registros exportados", { n })`. No usar `count` como variable
 * (i18next la reserva para plurales).
 */

export type Lang = "es" | "en";
export const LANGS: { id: Lang; label: string }[] = [
  { id: "es", label: "Español" },
  { id: "en", label: "English" },
];

const modules = import.meta.glob("./en/*.json", { eager: true, import: "default" }) as Record<string, Record<string, string>>;
const en: Record<string, string> = Object.assign({}, ...Object.values(modules));
// El español es la identidad de las claves; tenerlo explícito garantiza la interpolación.
const es: Record<string, string> = Object.fromEntries(Object.keys(en).map((k) => [k, k]));

i18n.use(initReactI18next).init({
  resources: { es: { translation: es }, en: { translation: en } },
  lng: "es",
  fallbackLng: false,
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
  returnNull: false,
});

/** Traducción fuera de componentes (acciones, avisos). Dentro de componentes usar `useTranslation()`. */
export const t = (key: string, opts?: Record<string, unknown>): string =>
  (opts ? i18n.t(key, opts as Record<string, string>) : i18n.t(key)) as string;

/** ¿Existe traducción exacta para este texto? (para mensajes que llegan del núcleo) */
export const hasKey = (key: string): boolean => key in en;

export function systemLang(): Lang {
  return (navigator.language || "").toLowerCase().startsWith("es") ? "es" : "en";
}

export function setLang(lang: Lang) {
  if (i18n.language !== lang) void i18n.changeLanguage(lang);
  document.documentElement.lang = lang;
}

export const currentLang = (): Lang => (i18n.language === "en" ? "en" : "es");

export default i18n;
