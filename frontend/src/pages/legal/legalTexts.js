/*
 * Textos legales de Rehomi: Términos de uso, Política de privacidad y Normas de contenido.
 *
 * ⚠️ PROVISIONALES. El texto de cada idioma está en src/locales/<idioma>/legal.json: cuando llegue el revisado, se
 * sustituyen ahí las secciones (cada una con un título y sus párrafos) y aquí se cambian `PENDING` y la fecha.
 * Qué idiomas faltan por revisar: src/locales/PENDIENTE_REVISION_LEGAL.md.
 * No contienen cláusulas legales: solo describen, en llano, cómo funciona la app hoy.
 */
import { tree } from '../../i18n/index.js'

export const LEGAL_UPDATED = '2026-12-30'
const PENDING = { terminos: true, privacidad: true, normas: true }

export const legalDoc = (doc) => ({ ...tree(`legal:${doc}`), pending: PENDING[doc] })
