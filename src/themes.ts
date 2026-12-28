export type Palette = {
  bg: string; panel: string; panel2: string; hover: string; border: string;
  fg: string; muted: string; accent: string; accentFg: string;
  danger: string; ok: string; warn: string; sel: string;
};

/** Nombres de cada color (claves de traducción: mostrarlos con t(colorLabels[k])). */
export const colorLabels: Record<keyof Palette, string> = {
  bg: /* i18n */ "Fondo", panel: /* i18n */ "Panel", panel2: /* i18n */ "Encabezados", hover: /* i18n */ "Resaltado", border: /* i18n */ "Bordes",
  fg: /* i18n */ "Texto", muted: /* i18n */ "Texto atenuado", accent: /* i18n */ "Acento", accentFg: /* i18n */ "Texto sobre acento",
  danger: /* i18n */ "Peligro", ok: /* i18n */ "Correcto", warn: /* i18n */ "Aviso", sel: /* i18n */ "Selección",
};

export interface Theme { id: string; name: string; light: Palette; dark: Palette; group?: "app" }

export const themes: Theme[] = [
  // Tema propio, con los colores del ícono: turquesa #2DD4BF / #0D9488, azul marino #0F172A y verdes menta.
  // Es el primero de la lista: también es el que se usa si un tema guardado ya no existe.
  {
    id: "shhpass", name: "ShhPass",
    dark: { bg: "#0f172a", panel: "#0b1222", panel2: "#16213a", hover: "#1d2b47", border: "#25344f", fg: "#e2f3f1", muted: "#94a9bc", accent: "#2dd4bf", accentFg: "#0f172a", danger: "#f87171", ok: "#4ade80", warn: "#fbbf24", sel: "#123c47" },
    light: { bg: "#ffffff", panel: "#f0fbf9", panel2: "#dff5f0", hover: "#cdeee7", border: "#bfe4dc", fg: "#0f172a", muted: "#4a6070", accent: "#0d9488", accentFg: "#ffffff", danger: "#dc2626", ok: "#15803d", warn: "#a16207", sel: "#ccfbf1" },
  },
  {
    id: "dracula", name: "Dracula / Alucard",
    dark: { bg: "#282a36", panel: "#21222c", panel2: "#343746", hover: "#3b3e50", border: "#44475a", fg: "#f8f8f2", muted: "#a4adcf", accent: "#bd93f9", accentFg: "#282a36", danger: "#ff5555", ok: "#50fa7b", warn: "#f1fa8c", sel: "#44475a" },
    light: { bg: "#fffbeb", panel: "#f1ebd3", panel2: "#e7e0c6", hover: "#ddd6bc", border: "#cfcfde", fg: "#1f1f1f", muted: "#6c664b", accent: "#644ac9", accentFg: "#ffffff", danger: "#cb3a2a", ok: "#14710a", warn: "#846e15", sel: "#d9d3f3" },
  },
  {
    id: "nord", name: "Nord",
    dark: { bg: "#2e3440", panel: "#272c36", panel2: "#3b4252", hover: "#434c5e", border: "#4c566a", fg: "#eceff4", muted: "#9aa5b8", accent: "#88c0d0", accentFg: "#2e3440", danger: "#bf616a", ok: "#a3be8c", warn: "#ebcb8b", sel: "#434c5e" },
    light: { bg: "#eceff4", panel: "#e5e9f0", panel2: "#d8dee9", hover: "#cfd6e3", border: "#c2cad8", fg: "#2e3440", muted: "#5b667a", accent: "#5e81ac", accentFg: "#ffffff", danger: "#bf616a", ok: "#4f7a37", warn: "#8f6a10", sel: "#cddcec" },
  },
  {
    id: "solarized", name: "Solarized",
    dark: { bg: "#002b36", panel: "#00222b", panel2: "#073642", hover: "#0c4452", border: "#1b4c58", fg: "#93a1a1", muted: "#738a8f", accent: "#268bd2", accentFg: "#fdf6e3", danger: "#dc322f", ok: "#859900", warn: "#b58900", sel: "#083a46" },
    light: { bg: "#fdf6e3", panel: "#f4efdc", panel2: "#e6dfc8", hover: "#ddd6c0", border: "#d3cbb0", fg: "#586e75", muted: "#657b83", accent: "#268bd2", accentFg: "#ffffff", danger: "#dc322f", ok: "#677500", warn: "#946c00", sel: "#e4eef1" },
  },
  {
    id: "catppuccin", name: "Catppuccin (Mocha / Latte)",
    dark: { bg: "#1e1e2e", panel: "#181825", panel2: "#313244", hover: "#3b3d52", border: "#45475a", fg: "#cdd6f4", muted: "#a6adc8", accent: "#cba6f7", accentFg: "#1e1e2e", danger: "#f38ba8", ok: "#a6e3a1", warn: "#f9e2af", sel: "#45475a" },
    light: { bg: "#eff1f5", panel: "#e6e9ef", panel2: "#ccd0da", hover: "#bcc0cc", border: "#acb0be", fg: "#4c4f69", muted: "#6c6f85", accent: "#8839ef", accentFg: "#ffffff", danger: "#d20f39", ok: "#3a9127", warn: "#a76100", sel: "#ddd0f5" },
  },
  // ── Inspirados en programas conocidos (paletas no oficiales) ──
  {
    id: "kiro", group: "app", name: "Kiro",
    dark: { bg: "#0f0e17", panel: "#0a0911", panel2: "#1b1828", hover: "#25203a", border: "#2e2943", fg: "#ece9f7", muted: "#9a93b8", accent: "#9b6bff", accentFg: "#ffffff", danger: "#ff6b81", ok: "#4ade80", warn: "#fbbf24", sel: "#2d2450" },
    light: { bg: "#fbfaff", panel: "#f3f0fc", panel2: "#e9e4fa", hover: "#ddd5f7", border: "#d6cdf2", fg: "#1c1830", muted: "#625a80", accent: "#7c3aed", accentFg: "#ffffff", danger: "#d92d4a", ok: "#15803d", warn: "#a16207", sel: "#e2d8fd" },
  },
  {
    id: "github", group: "app", name: "GitHub",
    dark: { bg: "#0d1117", panel: "#010409", panel2: "#161b22", hover: "#1f2630", border: "#30363d", fg: "#e6edf3", muted: "#8d96a0", accent: "#2f81f7", accentFg: "#ffffff", danger: "#f85149", ok: "#3fb950", warn: "#d29922", sel: "#1c2d45" },
    light: { bg: "#ffffff", panel: "#f6f8fa", panel2: "#eaeef2", hover: "#e2e7ec", border: "#d0d7de", fg: "#1f2328", muted: "#656d76", accent: "#0969da", accentFg: "#ffffff", danger: "#cf222e", ok: "#1a7f37", warn: "#9a6700", sel: "#ddf4ff" },
  },
  {
    id: "nodejs", group: "app", name: "Node.js",
    dark: { bg: "#151a14", panel: "#0f130e", panel2: "#1f271d", hover: "#283325", border: "#33402f", fg: "#e8f0e5", muted: "#99a894", accent: "#6cc24a", accentFg: "#0f130e", danger: "#f87171", ok: "#86efac", warn: "#facc15", sel: "#2a3d24" },
    light: { bg: "#ffffff", panel: "#f4f8f2", panel2: "#e7efe3", hover: "#dbe7d5", border: "#cfdcc8", fg: "#1c2419", muted: "#5b6b55", accent: "#3c873a", accentFg: "#ffffff", danger: "#c0392b", ok: "#2f7d2d", warn: "#9a6a00", sel: "#dcefd6" },
  },
  {
    id: "docker", group: "app", name: "Docker",
    dark: { bg: "#0b1726", panel: "#07111d", panel2: "#132338", hover: "#1a2f4a", border: "#22395a", fg: "#e7eef7", muted: "#93a6bf", accent: "#2496ed", accentFg: "#ffffff", danger: "#f0616d", ok: "#4cc38a", warn: "#f5b941", sel: "#173a63" },
    light: { bg: "#ffffff", panel: "#f2f6fb", panel2: "#e3ecf7", hover: "#d6e3f3", border: "#c7d7ec", fg: "#0b1b2e", muted: "#53657d", accent: "#1d63ed", accentFg: "#ffffff", danger: "#c8323e", ok: "#16794c", warn: "#a06400", sel: "#d9e7fd" },
  },
  {
    id: "postman", group: "app", name: "Postman",
    dark: { bg: "#1c1c1c", panel: "#141414", panel2: "#262626", hover: "#303030", border: "#383838", fg: "#f0f0f0", muted: "#a6a6a6", accent: "#ff6c37", accentFg: "#1a1a1a", danger: "#ff5b5b", ok: "#3fc46e", warn: "#ffb400", sel: "#3d2a22" },
    light: { bg: "#ffffff", panel: "#f9f9f9", panel2: "#f0f0f0", hover: "#e8e8e8", border: "#e0e0e0", fg: "#212121", muted: "#6b6b6b", accent: "#e8541f", accentFg: "#ffffff", danger: "#d22d2d", ok: "#0f8a3c", warn: "#a86800", sel: "#ffe6db" },
  },
  {
    id: "figma", group: "app", name: "Figma",
    dark: { bg: "#2c2c2c", panel: "#1e1e1e", panel2: "#383838", hover: "#444444", border: "#444444", fg: "#f5f5f5", muted: "#b3b3b3", accent: "#0c8ce9", accentFg: "#ffffff", danger: "#f24822", ok: "#14ae5c", warn: "#ffcd29", sel: "#1f3c59" },
    light: { bg: "#ffffff", panel: "#f5f5f5", panel2: "#ececec", hover: "#e5e5e5", border: "#e6e6e6", fg: "#1e1e1e", muted: "#6e6e6e", accent: "#0c8ce9", accentFg: "#ffffff", danger: "#dc3412", ok: "#0e8a48", warn: "#a86b00", sel: "#e5f4ff" },
  },
  {
    id: "gruvbox", name: "Gruvbox",
    dark: { bg: "#282828", panel: "#1d2021", panel2: "#3c3836", hover: "#504945", border: "#504945", fg: "#ebdbb2", muted: "#a89984", accent: "#fabd2f", accentFg: "#282828", danger: "#fb4934", ok: "#b8bb26", warn: "#fe8019", sel: "#504945" },
    light: { bg: "#fbf1c7", panel: "#f2e5bc", panel2: "#ebdbb2", hover: "#d5c4a1", border: "#bdae93", fg: "#3c3836", muted: "#665c54", accent: "#b57614", accentFg: "#fbf1c7", danger: "#9d0006", ok: "#79740e", warn: "#af3a03", sel: "#e6d7a3" },
  },
];

export function resolveMode(mode: "light" | "dark" | "system"): "light" | "dark" {
  if (mode !== "system") return mode;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function paletteFor(themeId: string, mode: "light" | "dark", overrides: Record<string, Record<string, string>>): Palette {
  const t = themes.find((x) => x.id === themeId) ?? themes[0];
  const base = t[mode];
  return { ...base, ...(overrides[`${t.id}:${mode}`] ?? {}) } as Palette;
}

export function applyTheme(themeId: string, mode: "light" | "dark" | "system", overrides: Record<string, Record<string, string>>, fontSize: number, rowHeight: number) {
  const m = resolveMode(mode);
  const p = paletteFor(themeId, m, overrides);
  const root = document.documentElement;
  (Object.keys(p) as (keyof Palette)[]).forEach((k) => root.style.setProperty(`--${k}`, p[k]));
  root.style.setProperty("--font-size", `${fontSize}px`);
  root.style.setProperty("--row-h", `${rowHeight}px`);
  root.dataset.mode = m;
  root.style.colorScheme = m;
}
