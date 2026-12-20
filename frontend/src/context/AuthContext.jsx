import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api, setUnauthorizedHandler, tokenStore } from '../api/client'
import { forgetDevice, syncPush } from '../push'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(Boolean(tokenStore.get()))

  const logout = useCallback(() => {
    forgetDevice()            // lee el token antes de borrarlo
    tokenStore.clear()
    setUser(null)
  }, [])

  // Si este móvil ya tenía permiso para avisos, lo enlaza con la cuenta que ha entrado
  useEffect(() => { if (user) syncPush() }, [user?.id])

  useEffect(() => {
    setUnauthorizedHandler(logout)
    if (!tokenStore.get()) return
    api('/api/me')
      .then(setUser)
      .catch(logout)
      .finally(() => setLoading(false))
  }, [logout])

  const startSession = useCallback(({ access_token, user }) => {
    tokenStore.set(access_token)
    setUser(user)
  }, [])

  const value = useMemo(() => ({
    user, loading, setUser, logout,
    login: async (email, password) =>
      startSession(await api('/api/auth/login', { method: 'POST', body: { email, password } })),
    // Paso 3 del registro: la cuenta nace con onboarding_done = false y la app sigue en /bienvenida
    register: async (data) => startSession(await api('/api/auth/register', { method: 'POST', body: data })),
    finishOnboarding: async () => setUser(await api('/api/me/onboarding', { method: 'POST' })),
    resetPassword: async (token, password) =>
      startSession(await api('/api/auth/reset-password', { method: 'POST', body: { token, password } })),
  }), [user, loading, logout, startSession])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
