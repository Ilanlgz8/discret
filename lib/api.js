// Logique de l'API, commune à Vercel (api/salon.js) et au serveur local (server/dev.js).
import { stockage, DUREE_JOURS } from './stockage.js'

const ID = /^[A-Za-z0-9_-]{22}$/
const B64 = /^[A-Za-z0-9_-]+$/
const MAX_CT = 16_000          // ~2000 caractères chiffrés, largement suffisant
const EN_LIGNE_MS = 12_000     // "en ligne" = a demandé les messages il y a moins de 12 s

export async function traiter(corps) {
  const { action, salon, client } = corps || {}
  if (typeof salon !== 'string' || !ID.test(salon) || typeof client !== 'string' || !ID.test(client)) {
    return [400, { erreur: 'requete' }]
  }
  const s = await stockage()

  // Seuls les 2 premiers appareils qui ouvrent le lien sont acceptés
  // Seule l'action "entrer" crée la conversation ; ensuite, une conversation absente = supprimée
  const place = await s.entrer(salon, client, action === 'entrer')
  if (place.absent) return [410, { erreur: 'efface' }]
  if (place.plein) return [403, { erreur: 'plein' }]
  const { index, vu } = place

  if (action === 'entrer') return [200, { ok: true, duree: DUREE_JOURS }]

  if (action === 'lire') {
    const depuis = Number(corps.depuis) || 0
    await s.marquerVu(salon, index)
    const autre = Date.now() - (vu[1 - index] || 0) < EN_LIGNE_MS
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
