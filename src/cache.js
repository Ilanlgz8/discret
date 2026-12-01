// Photos et vocaux déjà téléchargés, gardés sur l'appareil TOUJOURS CHIFFRÉS (illisibles sans le lien).
// Évite de les retélécharger à chaque ouverture (économise la bande passante du serveur).
// Les médias éphémères ne sont jamais gardés.
const NOM = 'discret', VERSION = 1, MAGASIN = 'medias'
let base = null

function ouvrir() {
  if (!base) {
    base = new Promise((ok, ko) => {
      if (!('indexedDB' in window)) return ko(new Error('indisponible'))
      const r = indexedDB.open(NOM, VERSION)
      r.onupgradeneeded = () => {
        const m = r.result.createObjectStore(MAGASIN, { keyPath: 'id' })
        m.createIndex('salon', 'salon')
      }
      r.onsuccess = () => ok(r.result)
      r.onerror = () => ko(r.error)
    }).catch((e) => { base = null; throw e })
  }
  return base
}

const operation = async (mode, faire) => {
  const db = await ouvrir()
  return new Promise((ok, ko) => {
    const t = db.transaction(MAGASIN, mode)
    const r = faire(t.objectStore(MAGASIN))
    t.oncomplete = () => ok(r?.result)
    t.onerror = () => ko(t.error)
    t.onabort = () => ko(t.error)
  })
}

export async function lireChiffre(id) {
  try { return (await operation('readonly', (m) => m.get(id))) || null } catch { return null }
}

export async function garderChiffre(salon, id, { iv, ct }) {
  try { await operation('readwrite', (m) => m.put({ id, salon, iv, ct, le: Date.now() })) } catch { /* cache indisponible : pas grave */ }
}

export async function oublierMedia(id) {
  try { await operation('readwrite', (m) => m.delete(id)) } catch { /* rien */ }
}

export async function oublierSalon(salon) {
  try {
    await operation('readwrite', (m) => {
      const r = m.index('salon').openCursor(IDBKeyRange.only(salon))
      r.onsuccess = () => { const c = r.result; if (c) { c.delete(); c.continue() } }
      return r
    })
  } catch { /* rien */ }
}
