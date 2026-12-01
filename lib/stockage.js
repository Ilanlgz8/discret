// Stockage des conversations. Le serveur ne garde que des messages CHIFFRÉS : il ne peut pas les lire.
// - Avec MONGODB_URI : MongoDB (obligatoire sur Vercel).
// - Sans : en mémoire (pour tester en local, tout est perdu à l'arrêt).
// Tout est supprimé automatiquement après DUREE_JOURS sans nouveau message.
import { MongoClient } from 'mongodb'

export const DUREE_JOURS = Number(process.env.DUREE_JOURS) || 7
const DUREE_MS = DUREE_JOURS * 24 * 3600 * 1000
export const MAX_HISTORIQUE = 500
const expiration = () => new Date(Date.now() + DUREE_MS)

function memoire() {
  const salons = new Map() // id -> { membres: [], vu: {}, messages: [], expire }
  const trouver = (id) => {
    const s = salons.get(id)
    if (s && s.expire < Date.now()) { salons.delete(id); return null }
    return s
  }
  return {
    async entrer(id, client) {
      let s = trouver(id)
      if (!s) { s = { membres: [], vu: {}, messages: [], medias: new Map(), expire: Date.now() + DUREE_MS }; salons.set(id, s) }
      if (!s.membres.includes(client) && s.membres.length < 2) s.membres.push(client)
      const index = s.membres.indexOf(client)
      if (index === -1) return { plein: true }
      const vu = { ...s.vu }
      s.vu[client] = Date.now()
      return { index, vu }
    },
    // Accès d'un membre à un salon existant (ne crée rien) + note qu'il est passé
    async acceder(id, client) {
      const s = trouver(id)
      if (!s) return { absent: true }
      const index = s.membres.indexOf(client)
      if (index === -1) return { plein: true }
      const vu = { ...s.vu }
      s.vu[client] = Date.now()
      return { index, vu }
    },
    async lire(id, depuis) {
      return (trouver(id)?.messages || []).filter((m) => m.d >= depuis).slice(-MAX_HISTORIQUE)
    },
    async ajouter(id, message) {
      const s = trouver(id)
      if (!s) return
      s.messages.push(message)
      if (s.messages.length > MAX_HISTORIQUE) s.messages.shift()
      s.expire = Date.now() + DUREE_MS
    },
    async effacer(id) { salons.delete(id) },
    async ajouterMedia(id, mediaId, media) {
      const s = trouver(id)
      if (!s) return
      s.medias.set(mediaId, media)
      s.expire = Date.now() + DUREE_MS
    },
    async lireMedia(id, mediaId) { return trouver(id)?.medias.get(mediaId) || null },
    async retirerMedia(id, mediaId) { trouver(id)?.medias.delete(mediaId) },
    async ping() {},
  }
}

async function mongo(uri) {
  const client = new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 10_000 })
  await client.connect()
  const db = client.db(process.env.MONGODB_DB || 'discret')
  const salons = db.collection('salons')
  const messages = db.collection('messages')
  const medias = db.collection('medias')   // photos et vocaux CHIFFRÉS, rangés à part pour garder les messages légers
  // Index TTL : MongoDB supprime lui-même les documents dont la date "expire" est passée
  await salons.createIndex({ expire: 1 }, { expireAfterSeconds: 0 })
  await messages.createIndex({ expire: 1 }, { expireAfterSeconds: 0 })
  await messages.createIndex({ salon: 1, d: 1 })
  await medias.createIndex({ expire: 1 }, { expireAfterSeconds: 0 })
  await medias.createIndex({ salon: 1 })

  return {
    async entrer(id, clientId) {
      await salons.updateOne({ _id: id }, { $setOnInsert: { membres: [], vu: {}, expire: expiration() } }, { upsert: true })
      // Ajoute l'appareil seulement s'il reste une place (opération atomique)
      await salons.updateOne(
        { _id: id, membres: { $ne: clientId }, 'membres.1': { $exists: false } },
        { $push: { membres: clientId } },
      )
      return this.acceder(id, clientId)
    },
    // Accès d'un membre : UNE opération qui vérifie l'appartenance et note le passage
    async acceder(id, clientId) {
      const s = await salons.findOneAndUpdate(
        { _id: id, membres: clientId },
        { $set: { [`vu.${clientId}`]: Date.now() } },
        { returnDocument: 'before', projection: { membres: 1, vu: 1 } },
      )
      if (!s) {
        const existe = await salons.findOne({ _id: id }, { projection: { _id: 1 } })
        return existe ? { plein: true } : { absent: true }
      }
      return { index: s.membres.indexOf(clientId), vu: s.vu || {} }
    },
    async lire(id, depuis) {
      const liste = await messages.find({ salon: id, d: { $gte: depuis } }, { projection: { _id: 0, de: 1, iv: 1, ct: 1, d: 1 } })
        .sort({ d: -1 }).limit(MAX_HISTORIQUE).toArray()
      return liste.reverse()
    },
    async ajouter(id, message) {
      const expire = expiration()
      await messages.insertOne({ salon: id, ...message, expire })
      // Chaque nouveau message repousse l'effacement de toute la conversation
      await salons.updateOne({ _id: id }, { $set: { expire } })
      await messages.updateMany({ salon: id }, { $set: { expire } })
      await medias.updateMany({ salon: id }, { $set: { expire } })
    },
    async ajouterMedia(id, mediaId, { iv, ct }) {
      await medias.insertOne({ _id: mediaId, salon: id, iv, ct, expire: expiration() })
    },
    async lireMedia(id, mediaId) {
      return medias.findOne({ _id: mediaId, salon: id }, { projection: { _id: 0, iv: 1, ct: 1 } })
    },
    async retirerMedia(id, mediaId) {
      await medias.deleteOne({ _id: mediaId, salon: id })
    },
    async effacer(id) {
      await messages.deleteMany({ salon: id })
      await medias.deleteMany({ salon: id })
      await salons.deleteOne({ _id: id })
    },
    async ping() { await db.command({ ping: 1 }) },
  }
}

// Une seule connexion réutilisée entre les appels (important sur Vercel)
let promesse = globalThis.__discretStockage
export function stockage() {
  if (!promesse) {
    promesse = process.env.MONGODB_URI ? mongo(process.env.MONGODB_URI.trim()) : Promise.resolve(memoire())
    promesse.catch(() => { promesse = null; globalThis.__discretStockage = null })
    globalThis.__discretStockage = promesse
  }
  return promesse
}
