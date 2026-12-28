/**
 * Logo largo de ShhPass. Es SVG en línea (no <img>) para que sus colores sigan al modo
 * claro u oscuro mediante variables CSS (ver .logo-chip en styles.css).
 */
export function Logo({ height = 26 }: { height?: number }) {
  return (
    <svg className="logo-svg" viewBox="0 0 420 130" height={height} width={(height * 420) / 130} role="img" aria-label="ShhPass">
      <g transform="translate(10 10) scale(0.3125) translate(-96 -92)">
        <g className="logo-bubble">
          <rect x="96" y="92" width="320" height="256" rx="84" />
          <path d="M138 322 L108 426 L228 340 Z" />
        </g>
        <ellipse cx="206" cy="176" rx="25" ry="29" fill="#CCFBF1" />
        <ellipse cx="306" cy="176" rx="25" ry="29" fill="#CCFBF1" />
        <circle cx="215" cy="164" r="13" fill="#0F172A" />
        <circle cx="315" cy="164" r="13" fill="#0F172A" />
        <rect x="172" y="240" width="168" height="58" rx="29" fill="#99F6E4" />
        <circle cx="256" cy="261" r="14" fill="#0F172A" />
        <path d="M249 268 H263 L268 286 Q268.5 290 264.5 290 H247.5 Q243.5 290 244 286 Z" fill="#0F172A" />
      </g>
      <text x="128" y="74" fontFamily="Segoe UI, Helvetica, Arial, sans-serif" fontSize="52">
        <tspan className="logo-shh" fontWeight="800">Shh</tspan>
        <tspan className="logo-pass" fontWeight="400">Pass</tspan>
      </text>
    </svg>
  );
}
