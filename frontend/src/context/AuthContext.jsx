import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, setUnauthorizedHandler, tokenStore } from '../api/client'
import { setDateFormat } from '../dates'
import { language, t } from '../i18n/index.js'
import { changeLanguage, preloadTexts } from '../i18n/load'
import { forgetDevice, syncPush } from '../push'

/** ¿El token es de antes de las sesiones (sin "sid")? Se cambia por uno con sesión sin volver a entrar. */
function legacyToken(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload.sid === undefined
  } catch { return false }
}

const patchLanguage = (code) => api('/api/me/preferences', { method: 'PATCH', body: { language: code }, invalidate: false })

/** El idioma de la cuenta manda sobre el del móvil. Si la cuenta aún no tiene, se queda con el de este móvil. */
async function adoptLanguage(user) {
  if (user.language) await changeLanguage(user.language).catch(() => { /* sin conexión: sigue en el de ahora */ })
  else patchLanguage(language()).catch(() => { /* se vuelve a intentar al abrir la app */ })
}

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUserState] = useState(null)
  const [loading, setLoading] = useState(Boolean(tokenStore.get()))
  // El formato de fecha se aplica antes de pintar nada con el usuario nuevo
  const setUser = useCallback((u) => {
    setUserState((prev) => {
      const next = typeof u === 'function' ? u(prev) : u
      setDateFormat(next?.date_format)
      return next
    })
  }, [])

  const logout = useCallback(() => {
    forgetDevice()            // lee el token antes de borrarlo
    tokenStore.clear()
    setUser(null)
  }, [setUser])

  const signedIn = Boolean(user)

  // Si este móvil ya tenía permiso para avisos, lo enlaza con la cuenta que ha entrado
  useEffect(() => { if (user) syncPush() }, [user?.id])
  useEffect(() => { if (user) preloadTexts() }, [user?.id])

  useEffect(() => {
    setUnauthorizedHandler(logout)
    const token = tokenStore.get()
    if (!token) return
    const upgrade = legacyToken(token)
      ? api('/api/auth/session', { method: 'POST', invalidate: false }).then((r) => tokenStore.set(r.access_token)).catch(() => {})
      : Promise.resolve()
    upgrade
      .then(() => api('/api/me'))
      .then(async (u) => { await adoptLanguage(u); setUser(u) })
      .catch(logout)
      .finally(() => setLoading(false))
  }, [logout, setUser])

  const startSession = useCallback(async ({ access_token, user }) => {
    tokenStore.set(access_token)
    await adoptLanguage(user)
    setUser(user)
  }, [setUser])

  /** Login y restablecer contraseña: con la verificación en dos pasos devuelven { two_factor_required, challenge }. */
  const enter = useCallback(async (res) => {
    if (res.two_factor_required) {
      tokenStore.clear(); setUser(null)       // aún no hay sesión (p. ej. tras restablecer la contraseña)
      return { challenge: res.challenge }
    }
    await startSession(res)
    return null
  }, [startSession, setUser])

  const lastSave = useRef(Promise.resolve())
  /** Al momento en la app y guardado en el móvil; con sesión, también en la cuenta (si no se puede, se deshace). */
  const chooseLanguage = useCallback(async (code) => {
    const before = language()
    await changeLanguage(code)
    if (!signedIn) return
    // De uno en uno: si se cambia dos veces seguidas, en la cuenta queda el último
    const saving = lastSave.current.then(() => patchLanguage(code))
    lastSave.current = saving.catch(() => { /* lo cuenta quien lo pidió */ })
    try {
      const saved = await saving
      setUser((u) => (u ? { ...u, language: saved.language } : u))
    } catch (e) {
      if (language() === code) await changeLanguage(before)
      throw e.status ? e : new Error(t('errores:no-hay-conexion-con-el-servidor'))   // ya en el idioma de antes
    }
  }, [signedIn, setUser])

  const value = useMemo(() => ({
    user, loading, setUser, logout, chooseLanguage,
    login: async (email, password) =>
      enter(await api('/api/auth/login', { method: 'POST', body: { email, password } })),
    loginTwoFactor: async (challenge, code) =>
      startSession(await api('/api/auth/login/2fa', { method: 'POST', body: { challenge, code } })),
    /** Tras cambiar la contraseña con un token antiguo, el servidor da uno nuevo para este dispositivo. */
    replaceToken: (token) => { if (token) tokenStore.set(token) },
    // "Configura tu cuenta" (registro): la cuenta nace con onboarding_done = false y la app sigue en /bienvenida
    register: async (data) => startSession(await api('/api/auth/register', { method: 'POST', body: { ...data, language: language() } })),
    finishOnboarding: async () => setUser(await api('/api/me/onboarding', { method: 'POST' })),
    // La guía del cofre, vista o saltada: ya no vuelve a salir sola
    finishTour: async () => setUser(await api('/api/me/tour/done', { method: 'POST', invalidate: false })),
    resetPassword: async (token, password) =>
      enter(await api('/api/auth/reset-password', { method: 'POST', body: { token, password } })),
  }), [user, loading, logout, chooseLanguage, startSession, enter, setUser])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
