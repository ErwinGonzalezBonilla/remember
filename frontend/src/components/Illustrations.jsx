/**
 * Ilustraciones de línea con los colores del manual (arena, coral y petróleo). Solo decorativas.
 * Se dibujan en SVG para que pesen poco y se adapten al modo oscuro con las variables de app.css.
 */

/** Libreta con espiral, un corazón y una ramita (Idea para hoy, Diario). */
export function Notebook({ className = '' }) {
  return (
    <svg className={`illus ${className}`} viewBox="0 0 140 120" fill="none" aria-hidden="true">
      {/* ramita */}
      <path d="M30 104C34 80 40 62 52 46" stroke="var(--illus-leaf)" strokeWidth="2" strokeLinecap="round" />
      <path d="M44 62c-12-2-18-10-18-20 10 1 17 8 18 20Z" fill="var(--illus-leaf-fill)" stroke="var(--illus-leaf)" strokeWidth="1.6" />
      <path d="M38 80c-12 1-20-5-23-14 10-2 19 3 23 14Z" fill="var(--illus-leaf-fill)" stroke="var(--illus-leaf)" strokeWidth="1.6" />
      <path d="M50 48c-2-11 3-20 12-24 2 10-3 18-12 24Z" fill="var(--illus-leaf-fill)" stroke="var(--illus-leaf)" strokeWidth="1.6" />
      {/* libreta (tapa coral y hojas papel) */}
      <g transform="rotate(-14 92 66)">
        <rect x="58" y="26" width="64" height="80" rx="6" fill="var(--coral)" opacity=".9" />
        <rect x="54" y="22" width="62" height="78" rx="5" fill="var(--illus-paper)" stroke="var(--illus-line)" strokeWidth="1.6" />
        {[36, 48, 60, 72, 84].map((y) => <path key={y} d={`M70 ${y}h36`} stroke="var(--illus-rule)" strokeWidth="1.2" strokeLinecap="round" />)}
        {[30, 42, 54, 66, 78, 90].map((y) => (
          <path key={y} d={`M58 ${y}c-6 0-6 6 0 6`} stroke="var(--illus-line)" strokeWidth="1.6" strokeLinecap="round" />
        ))}
        <path d="M88 64c-8-5-10-11-6-14 3-2 5 0 6 2 1-2 3-4 6-2 4 3 2 9-6 14Z" stroke="var(--coral)" strokeWidth="1.8" strokeLinejoin="round" />
      </g>
      {/* destellos */}
      <path d="M116 14l-4 7M128 22l-7 3M104 8l0 7" stroke="var(--coral)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

/** Tarro de cristal con una etiqueta y un lazo (Cápsulas del tiempo). */
export function Jar({ className = '' }) {
  return (
    <svg className={`illus ${className}`} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <ellipse cx="60" cy="110" rx="40" ry="5" fill="var(--illus-shadow)" />
      <rect x="34" y="16" width="52" height="12" rx="4" fill="var(--sand)" stroke="var(--illus-line)" strokeWidth="1.6" />
      <path d="M38 28h44c8 6 12 14 12 24v42c0 8-6 14-14 14H40c-8 0-14-6-14-14V52c0-10 4-18 12-24Z"
        fill="var(--illus-glass)" stroke="var(--illus-line)" strokeWidth="1.6" />
      <path d="M34 56v30" stroke="#fff" strokeOpacity=".7" strokeWidth="3" strokeLinecap="round" />
      {/* lazo y etiqueta */}
      <path d="M50 30c-6-6-12-2-8 2 3 3 8 0 8-2Zm0 0c6-6 12-2 8 2-3 3-8 0-8-2Z" stroke="var(--coral)" strokeWidth="1.6" />
      <path d="M50 30l18 22" stroke="var(--illus-line)" strokeWidth="1.2" />
      <g transform="rotate(14 74 64)">
        <rect x="62" y="52" width="24" height="30" rx="3" fill="var(--illus-paper)" stroke="var(--illus-line)" strokeWidth="1.4" />
        <path d="M74 72c-6-4-7-8-4-10 2-1 3 0 4 1.5 1-1.5 2-2.5 4-1.5 3 2 2 6-4 10Z" stroke="var(--coral)" strokeWidth="1.6" strokeLinejoin="round" />
      </g>
      <path d="M92 8l-3 6M104 16l-6 3M80 4v6" stroke="var(--coral)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
