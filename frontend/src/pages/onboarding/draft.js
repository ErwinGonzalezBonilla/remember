/*
 * Borrador del registro, en este dispositivo (IndexedDB): lo elegido antes de crear la cuenta y el archivo del
 * primer recuerdo. NUNCA la contraseña. Si IndexedDB no está disponible (modo privado, sin espacio…), se queda en
 * memoria: el registro funciona igual, pero no se puede retomar si se cierra la app.
 *
 * Dos entradas: "state" (lo elegido, se escribe a menudo) y "file" (el archivo, solo cuando cambia).
 */
const DB = 'rehomi_registro'
const STORE = 'borrador'
const OLD_KEY = 'rehomi_registro'   // borrador del registro anterior (localStorage)
const OPEN_TIMEOUT = 3000           // Safari a veces no responde al abrir: no se bloquea el registro

let memory = null                   // { state, file }: también sirve al pasar de /registro a /bienvenida
let opening = null

function open() {
  opening ||= new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('IndexedDB no responde')), OPEN_TIMEOUT)
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => {
      clearTimeout(timer)
      req.result.onclose = () => { opening = null }
      resolve(req.result)
    }
    req.onerror = () => { clearTimeout(timer); reject(req.error) }
  }).catch((e) => { opening = null; throw e })
  return opening
}

/** Ejecuta `fn(store)` en una transacción y espera a que quede escrita. */
async function run(mode, fn) {
  const db = await open()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = fn(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req?.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } catch (e) {
    if (e?.name === 'InvalidStateError') opening = null   // el sistema cerró la conexión: la próxima vez se abre otra
    throw e
  }
}

function safe(state) {
  const { password, ...rest } = state   // por si acaso: la contraseña nunca se guarda
  return rest
}

/** El registro anterior guardaba en localStorage: se aprovecha lo elegido y se borra. */
function fromOldVersion() {
  try {
    const raw = localStorage.getItem(OLD_KEY)
    if (!raw) return null
    localStorage.removeItem(OLD_KEY)
    const { choice, person, personId, birth, email, next } = JSON.parse(raw) || {}
    return { choice, person, personId, birth, email, next }
  } catch { return null }
}

export async function loadDraft() {
  if (memory) return memory
  let state = null
  let file = null
  try {
    state = await run('readonly', (s) => s.get('state'))
    const f = await run('readonly', (s) => s.get('file'))
    if (f?.blob) file = new File([f.blob], f.name, { type: f.type })
  } catch { /* sin IndexedDB: se empieza de cero */ }
  memory = { state: state || fromOldVersion() || {}, file }
  return memory
}

export async function saveState(state) {
  memory = { file: null, ...memory, state: safe(state) }
  try { await run('readwrite', (s) => s.put(memory.state, 'state')); return true } catch { return false }
}

/** Guarda (o borra, con null) el archivo del primer recuerdo. Devuelve false si solo ha quedado en memoria. */
export async function saveFile(file) {
  memory = { state: {}, ...memory, file }
  try {
    await run('readwrite', (s) => (file ? s.put({ blob: file, name: file.name, type: file.type }, 'file') : s.delete('file')))
    return true
  } catch {
    // Que no quede el archivo anterior con los datos del nuevo
    if (file) await run('readwrite', (s) => s.delete('file')).catch(() => {})
    return false
  }
}

export async function clearDraft() {
  memory = null
  try { localStorage.removeItem(OLD_KEY) } catch { /* nada */ }
  try { await run('readwrite', (s) => s.clear()) } catch { /* nada */ }
}
