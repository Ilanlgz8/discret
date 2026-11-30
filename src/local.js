// Conversations mémorisées SUR CET APPAREIL (pour les retrouver depuis l'app installée).
// La clé est gardée localement : quelqu'un qui a ton téléphone déverrouillé peut donc les ouvrir.
const CLE = 'discret-conversations'

export function lireConversations() {
  try {
    const l = JSON.parse(localStorage.getItem(CLE) || '[]')
    return Array.isArray(l) ? l.filter((c) => c && typeof c.salon === 'string' && typeof c.cle === 'string') : []
  } catch { return [] }
}

function ecrire(liste) {
  try { localStorage.setItem(CLE, JSON.stringify(liste)) } catch { /* stockage bloqué */ }
}

export function memoriser({ salon, cle }, maj = {}) {
  const liste = lireConversations()
  const i = liste.findIndex((c) => c.salon === salon)
  const base = i >= 0 ? liste[i] : { salon, cle, nom: '', cree: Date.now() }
  const c = { ...base, ...maj, salon, cle, vu: Date.now() }
  if (i >= 0) liste.splice(i, 1)
  ecrire([c, ...liste].slice(0, 30))
  return c
}

export function oublier(salon) {
  ecrire(lireConversations().filter((c) => c.salon !== salon))
}
