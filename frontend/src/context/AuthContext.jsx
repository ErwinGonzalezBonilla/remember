import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api, setUnauthorizedHandler, tokenStore } from '../api/client'
import { setDateFormat } from '../dates'
import { forgetDevice, syncPush } from '../push'

/** ¿El token es de antes de las sesiones (sin "sid")? Se cambia por uno con sesión sin volver a entrar. */
function legacyToken(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload.sid === undefined
  } catch { return false }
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

  // Si este móvil ya tenía permiso para avisos, lo enlaza con la cuenta que ha entrado
  useEffect(() => { if (user) syncPush() }, [user?.id])

  useEffect(() => {
    setUnauthorizedHandler(logout)
    const token = tokenStore.get()
    if (!token) return
    const upgrade = legacyToken(token)
      ? api('/api/auth/session', { method: 'POST', invalidate: false }).then((r) => tokenStore.set(r.access_token)).catch(() => {})
      : Promise.resolve()
    upgrade
      .then(() => api('/api/me'))
      .then(setUser)
      .catch(logout)
      .finally(() => setLoading(false))
  }, [logout, setUser])

  const startSession = useCallback(({ access_token, user }) => {
    tokenStore.set(access_token)
    setUser(user)
  }, [setUser])

  /** Login y restablecer contraseña: con la verificación en dos pasos devuelven { two_factor_required, challenge }. */
  const enter = useCallback((res) => {
    if (res.two_factor_required) {
      tokenStore.clear(); setUser(null)       // aún no hay sesión (p. ej. tras restablecer la contraseña)
      return { challenge: res.challenge }
    }
    startSession(res)
    return null
  }, [startSession, setUser])

  const value = useMemo(() => ({
    user, loading, setUser, logout,
    login: async (email, password) =>
      enter(await api('/api/auth/login', { method: 'POST', body: { email, password } })),
    loginTwoFactor: async (challenge, code) =>
      startSession(await api('/api/auth/login/2fa', { method: 'POST', body: { challenge, code } })),
    /** Tras cambiar la contraseña con un token antiguo, el servidor da uno nuevo para este dispositivo. */
    replaceToken: (token) => { if (token) tokenStore.set(token) },
    // "Configura tu cuenta" (registro): la cuenta nace con onboarding_done = false y la app sigue en /bienvenida
    register: async (data) => startSession(await api('/api/auth/register', { method: 'POST', body: data })),
    finishOnboarding: async () => setUser(await api('/api/me/onboarding', { method: 'POST' })),
    // La guía del cofre, vista o saltada: ya no vuelve a salir sola
    finishTour: async () => setUser(await api('/api/me/tour/done', { method: 'POST', invalidate: false })),
    resetPassword: async (token, password) =>
      enter(await api('/api/auth/reset-password', { method: 'POST', body: { token, password } })),
  }), [user, loading, logout, startSession, enter, setUser])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
