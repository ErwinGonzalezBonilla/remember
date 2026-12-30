// Rehomi Premium: precios y beneficios de la maqueta. SOLO se enseñan: no hay compra (irá con las tiendas, en otra fase).
// Se usan en Ajustes → Rehomi Premium y en el registro.
export const PURCHASES_ENABLED = false

/** Provisionales: el manual los deja pendientes de aprobar. */
export const PLANS = [
  { id: 'month', price: '5,99 $', per: 'mes' },
  { id: 'year', price: '49,99 $', per: 'año', badge: 'Ahorra 30 %' },     // 49,99 frente a 12 × 5,99 = 71,88
]

export const BENEFITS = [
  ['users', 'Varias conexiones independientes'], ['database', 'Mayor almacenamiento'], ['video', 'Videos más largos'],
  ['mic', 'Notas de voz'], ['hourglass', 'Cápsulas de tiempo avanzadas'], ['mail', 'Cartas y mensajes programados'],
  ['album', 'Recopilaciones automáticas'], ['clock', 'Recuerdos de años anteriores'], ['book', 'Diario de historias y enseñanzas'],
  ['sliders', 'Organización avanzada'], ['calendar', 'Calendario ampliado'], ['grid', 'Widgets'],
  ['download', 'Herramientas de exportación y archivo avanzadas'],
]
