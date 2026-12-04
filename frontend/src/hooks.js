import { useCallback, useEffect, useState } from 'react'
import { api, cache } from './api/client'

/**
 * Carga un recurso de la API con estados de carga, error y recarga.
 * Stale-while-revalidate: si ya se cargó antes (en esta sesión), lo muestra al momento y lo refresca por detrás.
 * `loading` solo es true cuando todavía no hay nada que enseñar. `setData` también actualiza la caché
 * (para la UI optimista). Si otra pantalla cambia algo que afecta a este path, se refresca solo.
 */
export function useApi(path) {
  const [entry, setEntry] = useState(() => ({ path, data: path ? cache.get(path) ?? null : null }))
  const [error, setError] = useState('')
  const [fetching, setFetching] = useState(Boolean(path))
  // Al cambiar de path (p. ej. un filtro) se enseña lo guardado para el nuevo, si lo hay
  const current = entry.path === path ? entry : { path, data: path ? cache.get(path) ?? null : null }

  const reload = useCallback(async () => {
    if (!path) return
    setFetching(true)
    try {
      const data = await api(path)
      const before = cache.get(path)
      cache.set(path, data)
      // Si no cambió nada, no se toca el estado: los formularios que se rellenaron con lo guardado no se reinician
      setEntry((prev) => (prev.path === path && before !== undefined && JSON.stringify(before) === JSON.stringify(data)
        && prev.data === before ? prev : { path, data }))
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setFetching(false)
    }
  }, [path])

  useEffect(() => {
    if (!path) return undefined
    reload()
    return cache.subscribe(path, reload)
  }, [path, reload])

  const setData = useCallback((value) => {
    setEntry((prev) => {
      const base = prev.path === path ? prev.data : cache.get(path) ?? null
      const data = typeof value === 'function' ? value(base) : value
      if (path && data != null) cache.set(path, data)
      return { path, data }
    })
  }, [path])

  return { data: current.data, setData, error, loading: fetching && current.data == null, reload }
}
