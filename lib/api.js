// Logique de l'API, commune à Vercel (api/salon.js) et au serveur Node (server/index.js, Render).
import { randomUUID } from 'node:crypto'
import { stockage, DUREE_JOURS } from './stockage.js'

const ID = /^[A-Za-z0-9_-]{22}$/
const B64 = /^[A-Za-z0-9_-]+$/
const MAX_CT = 16_000          // ~2000 caractères chiffrés, largement suffisant
const MAX_MEDIA = 1_500_000    // photo compressée ou vocal de 2 min, chiffré (≈ 1,1 Mo)
const ID_MEDIA = /^[0-9a-f-]{36}$/
const EN_LIGNE_MS = 10_000     // "en ligne" = a demandé les messages il y a moins de 10 s

export const idValide = (x) => typeof x === 'string' && ID.test(x)

// Messages éphémères : "vu" = effacé après lecture par l'autre ; sinon durée fixe en secondes
const DUREES_EPHEMERES = [86_400, 172_800, 604_800]
// finAbs : date de fin précise, pour qu'une réaction ou une modification disparaisse EN MÊME TEMPS que son message
function ephemere(eph, finAbs) {
  const maintenant = Date.now()
  const f = Number(finAbs)
  if (f > maintenant && f <= maintenant + 604_800_000 + 60_000) return { fin: f }
  if (eph === 'vu') return { apresVu: true }
  if (DUREES_EPHEMERES.includes(Number(eph))) return { fin: maintenant + Number(eph) * 1000 }
  return {}
}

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
    const messages = (await s.lire(salon, depuis)).map(({ de, iv, ct, d, fin, apresVu }) => ({
      moi: de === index, iv, ct, d, ...(fin && { fin }), ...(apresVu && { apresVu: true }),
    }))
    return [200, { messages, autre, duree: DUREE_JOURS }]
  }

  if (action === 'envoyer') {
    const { iv, ct } = corps
    if (typeof iv !== 'string' || typeof ct !== 'string' || iv.length > 32 || ct.length > MAX_CT || !B64.test(iv) || !B64.test(ct)) {
      return [400, { erreur: 'message' }]
    }
    const d = Date.now()
    const eph = ephemere(corps.eph, corps.fin)
    await s.ajouter(salon, { de: index, iv, ct, d, ...eph })
    return [200, { d, ...eph }]
  }

  // Photo ou vocal : déposé chiffré, renvoie un identifiant que le message (chiffré lui aussi) référence
  if (action === 'deposer') {
    const { iv, ct } = corps
    if (typeof iv !== 'string' || typeof ct !== 'string' || iv.length > 32 || ct.length > MAX_MEDIA || !B64.test(iv) || !B64.test(ct)) {
      return [400, { erreur: 'media' }]
    }
    const id = randomUUID()
    await s.ajouterMedia(salon, id, { iv, ct, ...ephemere(corps.eph) })
    return [200, { id }]
  }

  if (action === 'media') {
    if (typeof corps.id !== 'string' || !ID_MEDIA.test(corps.id)) return [400, { erreur: 'media' }]
    const media = await s.lireMedia(salon, corps.id)
    return media ? [200, media] : [404, { erreur: 'introuvable' }]
  }

  // Photo ou vocal supprimé par son auteur : on efface aussi le fichier chiffré
  if (action === 'retirer') {
    if (typeof corps.id !== 'string' || !ID_MEDIA.test(corps.id)) return [400, { erreur: 'media' }]
    await s.retirerMedia(salon, corps.id)
    return [200, { ok: true }]
  }

  // L'autre a vu des messages éphémères « après lecture » : ils seront effacés dans 1 min
  if (action === 'vu') {
    const ivs = (Array.isArray(corps.ids) ? corps.ids : []).filter((x) => typeof x === 'string' && /^[A-Za-z0-9_-]{16}$/.test(x)).slice(0, 100)
    const mediaIds = (Array.isArray(corps.medias) ? corps.medias : []).filter((x) => typeof x === 'string' && ID_MEDIA.test(x)).slice(0, 100)
    await s.marquerVus(salon, index, ivs, mediaIds)
    return [200, { ok: true }]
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
