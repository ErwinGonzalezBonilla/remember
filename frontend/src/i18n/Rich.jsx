import { Trans } from 'react-i18next'
import { i18n } from './index.js'

/**
 * Un texto con negritas, enlaces… dentro. En el JSON: "Hola, <0>{{name}}</0>"; aquí, `c` da el elemento de cada número.
 * Trans escapa los valores antes de buscar las etiquetas: un nombre con "<" se ve tal cual y no puede meter ninguna.
 */
export default function Rich({ k, v, c = [] }) {
  return <Trans i18n={i18n} t={i18n.t} i18nKey={k} values={v} count={v?.count} components={c} />
}
