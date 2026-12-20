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

/** Cofre abierto del que salen corazones (bienvenida del registro). Sin personas: solo el cofre y una ramita. */
export function Chest({ className = '' }) {
  return (
    <svg className={`illus ${className}`} viewBox="0 0 200 150" fill="none" aria-hidden="true">
      <ellipse cx="100" cy="138" rx="70" ry="7" fill="var(--illus-shadow)" />
      {/* ramitas */}
      <path d="M38 134c2-22 8-38 20-52" stroke="var(--illus-leaf)" strokeWidth="2" strokeLinecap="round" />
      <path d="M50 96c-12-1-19-9-20-19 10 0 18 7 20 19Z" fill="var(--illus-leaf-fill)" stroke="var(--illus-leaf)" strokeWidth="1.6" />
      <path d="M56 84c-1-11 5-19 14-22 1 10-5 18-14 22Z" fill="var(--illus-leaf-fill)" stroke="var(--illus-leaf)" strokeWidth="1.6" />
      <path d="M164 134c-1-14-5-24-12-32" stroke="var(--illus-leaf)" strokeWidth="2" strokeLinecap="round" />
      <path d="M157 112c9-2 14-9 14-17-8 1-13 7-14 17Z" fill="var(--illus-leaf-fill)" stroke="var(--illus-leaf)" strokeWidth="1.6" />
      {/* tapa abierta */}
      <path d="M62 70 70 42h60l8 28" fill="var(--illus-paper)" stroke="var(--illus-line)" strokeWidth="2" strokeLinejoin="round" />
      <path d="M76 52h48" stroke="var(--illus-rule)" strokeWidth="1.4" strokeLinecap="round" />
      {/* cuerpo */}
      <rect x="58" y="70" width="84" height="62" rx="8" fill="var(--illus-paper)" stroke="var(--illus-line)" strokeWidth="2" />
      <path d="M58 88h84" stroke="var(--illus-line)" strokeWidth="2" />
      <rect x="92" y="82" width="16" height="16" rx="4" fill="var(--coral)" />
      <path d="M100 87v6" stroke="var(--illus-paper)" strokeWidth="2" strokeLinecap="round" />
      {/* corazones que salen */}
      <path d="M100 62c-9-6-11-12-7-15 3-2 5 0 7 2 2-2 4-4 7-2 4 3 2 9-7 15Z" fill="var(--coral)" />
      <path d="M78 34c-6-4-7-8-5-10 2-1.4 3.5 0 5 1.4 1.5-1.4 3-2.8 5-1.4 2 2 1 6-5 10Z" stroke="var(--coral)" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M124 24c-5-3.5-6-7-4-8.5 1.6-1.2 3 0 4 1.2 1-1.2 2.4-2.4 4-1.2 2 1.5 1 5-4 8.5Z" stroke="var(--coral)" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M100 30v-8M88 16l3 5M112 16l-3 5" stroke="var(--coral)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

