// Mismas reglas que el backend (app/security.py)
export const PASSWORD_RULES = [
  { test: (p) => p.length >= 8, label: 'Mínimo 8 caracteres' },
  { test: (p) => /\p{L}/u.test(p), label: '1 letra' },
  { test: (p) => /\d/.test(p), label: '1 número' },
]

export const passwordOk = (p) => PASSWORD_RULES.every((r) => r.test(p))
