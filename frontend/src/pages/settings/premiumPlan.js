// Rehomi Premium: precios y beneficios de la maqueta. SOLO se enseñan: no hay compra (irá con las tiendas, en otra fase).
import { t } from '../../i18n/index.js'

// Se usan en Ajustes → Rehomi Premium y en el registro.
export const PURCHASES_ENABLED = false

/** Provisionales: el manual los deja pendientes de aprobar. */
export const PLANS = [
  { id: 'month', sentence: 'premium:al-mes', get price() { return t('premium:precio-mes') }, get per() { return t('premium:mes') } },
  { id: 'year', sentence: 'premium:al-ano', get price() { return t('premium:precio-ano') }, get per() { return t('premium:ano') },
    get badge() { return t('premium:ahorra-30') } },     // 49,99 frente a 12 × 5,99 = 71,88
]

export const benefits = () => [
  ['users', t('premium:varias-conexiones-independientes')], ['database', t('premium:mayor-almacenamiento')], ['video', t('premium:videos-mas-largos')],
  ['mic', t('premium:notas-de-voz')], ['hourglass', t('premium:capsulas-de-tiempo-avanzadas')], ['mail', t('premium:cartas-y-mensajes-programados')],
  ['album', t('premium:recopilaciones-automaticas')], ['clock', t('premium:recuerdos-de-anos-anteriores')], ['book', t('premium:diario-de-historias-y-ensenanzas')],
  ['sliders', t('premium:organizacion-avanzada')], ['calendar', t('premium:calendario-ampliado')], ['grid', t('premium:widgets')],
  ['download', t('premium:herramientas-de-exportacion-y-archivo')],
]
