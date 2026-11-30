// Logique de l'API, commune à Vercel (api/salon.js) et au serveur Node (server/index.js, Render).
import { stockage, DUREE_JOURS } from './stockage.js'

const ID = /^[A-Za-z0-9_-]{22}$/
const B64 = /^[A-Za-z0-9_-]+$/
const MAX_CT = 16_000          // ~2000 caractères chiffrés, largement suffisant
const EN_LIGNE_MS = 10_000     // "en ligne" = a demandé les messages il y a moins de 10 s

export const idValide = (x) => typeof x === 'string' && ID.test(x)

// Vérifie qu'un appareil fait partie d'un salon (utilisé aussi par le WebSocket)
export async function estMembre(salon, client) {
  if (!idValide(salon) || !idValide(client)) return false
  const place = await (await stockage()).acceder(salon, client)
  return !place.absent && !place.plein
}

export async function traiter(corps) {
  const { action, salon, client } = corps || {}
  if (!idValide(salon) || !idValide(client)) return [400, { erreur: 'requete' }]
  const s = await stockage()

  // Seule l'action "entrer" crée la conversation ; ensuite, une conversation absente = supprimée.
  // Seuls les 2 premiers appareils qui ouvrent le lien sont acceptés.
  const place = action === 'entrer' ? await s.entrer(salon, client) : await s.acceder(salon, client)
  if (place.absent) return [410, { erreur: 'efface' }]
  if (place.plein) return [403, { erreur: 'plein' }]
  const { index, vu } = place

  if (action === 'entrer') return [200, { ok: true, duree: DUREE_JOURS }]

  if (action === 'lire') {
    const depuis = Number(corps.depuis) || 0
    const autre = Object.entries(vu).some(([qui, quand]) => qui !== client && Date.now() - quand < EN_LIGNE_MS)
    const messages = (await s.lire(salon, depuis)).map(({ de, iv, ct, d }) => ({ moi: de === index, iv, ct, d }))
    return [200, { messages, autre, duree: DUREE_JOURS }]
  }

  if (action === 'envoyer') {
    const { iv, ct } = corps
    if (typeof iv !== 'string' || typeof ct !== 'string' || iv.length > 32 || ct.length > MAX_CT || !B64.test(iv) || !B64.test(ct)) {
      return [400, { erreur: 'message' }]
    }
    const d = Date.now()
    await s.ajouter(salon, { de: index, iv, ct, d })
    return [200, { d }]
  }

  if (action === 'effacer') {
    await s.effacer(salon)
    return [200, { ok: true }]
  }

  return [400, { erreur: 'action' }]
}

// Diagnostic : GET /api/sante dit si la base répond, sans jamais afficher la chaîne de connexion
export async function sante() {
  const mode = process.env.MONGODB_URI ? 'mongodb' : 'memoire'
  try {
    await (await stockage()).ping()
    return [200, { ok: true, stockage: mode }]
  } catch (e) {
    const detail = String(e?.message || e).replace(/mongodb(\+srv)?:\/\/\S+/gi, '[connexion masquée]').slice(0, 200)
    console.error('[discret] base injoignable :', detail)
    return [500, { ok: false, stockage: mode, erreur: e?.name || 'Erreur', detail }]
  }
}
