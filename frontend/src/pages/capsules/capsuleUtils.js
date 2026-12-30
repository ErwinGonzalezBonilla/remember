import { useEffect, useState } from 'react'
import { formatDate, formatLongDate } from '../../dates'
import { zonedParts } from '../../timezones'
import { t } from '../../i18n/index.js'

/** "3 fotos · 1 audio" */
export function countsText(counts = {}) {
  const text = {
    photo: (count) => t('capsulas:n-fotos', { count }), video: (count) => t('capsulas:n-videos', { count }), audio: (count) => t('capsulas:n-audios', { count }),
  }
  return Object.entries(counts).map(([k, n]) => text[k]?.(n) ?? `${n} ${k}`).join(' · ')
}

/**
 * "Lista para abrir": ya llegó su día y la destinataria aún no la ha visto abierta (seen_by_recipient lo guarda
 * el servidor, así que vale en cualquier móvil). Incluye las que llegan a su hora mientras miras la lista.
 */
export function isReady(c, now = Date.now()) {
  if (c.status === 'draft') return false
  return new Date(c.open_at).getTime() <= now && !c.seen_by_recipient
}

/** "17 de noviembre de 2026" */
export function dayText(iso) {
  return formatLongDate(new Date(iso))
}

export function remaining(iso, now = Date.now()) {
  const ms = Math.max(0, new Date(iso).getTime() - now)
  const s = Math.floor(ms / 1000)
  return { ms, days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60 }
}

/** "en 23 días", "en 5 horas", "en 12 minutos" */
export function remainingText(iso) {
  const r = remaining(iso)
  if (r.days >= 2) return t('capsulas:en-dias', { days: r.days })
  if (r.days === 1) return t('capsulas:manana')
  if (r.hours >= 1) return t('capsulas:en-horas', { count: r.hours })
  if (r.minutes >= 1) return t('capsulas:en-minutos', { count: r.minutes })
  return t('capsulas:en-unos-segundos')
}

/** Cuenta atrás que se actualiza cada segundo; llama a onDone una vez al llegar a cero. */
export function useCountdown(iso, onDone) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!iso) return undefined
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [iso])
  const r = remaining(iso, now)
  useEffect(() => {
    if (iso && r.ms === 0 && onDone) onDone()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iso, r.ms === 0])
  return r
}

export function statusText(c) {
  if (c.status === 'draft') return t('capsulas:borrador-aun-no-esta-sellada-2')
  if (c.status === 'sealed') return t('capsulas:sellada-se-abre', { when: remainingText(c.open_at) })
  return t('capsulas:abierta-el', { date: openDay(c) })
}

/** "10 dic 2027": el día de apertura en la zona horaria con la que se creó. */
export const openDay = (c) => formatDate(zonedParts(c.open_at, c.timezone).date)

/** Para la tarjeta de la lista: { status: "Sellada", date: "Se abre el 10 dic 2027 · en 345 días" }. */
export function cardStatus(c, now = Date.now()) {
  if (c.status === 'draft') return { status: t('capsulas:borrador'), date: t('capsulas:se-abriria-el', { date: openDay(c) }) }
  if (c.status === 'open' || new Date(c.open_at).getTime() <= now) return { status: t('capsulas:abierta'), date: t('capsulas:se-abrio-el', { date: openDay(c) }) }
  return { status: t('capsulas:sellada'), date: t('capsulas:se-abre-el', { date: openDay(c), when: remainingText(c.open_at) }) }
}
