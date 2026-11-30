// Chiffrement de bout en bout avec l'API Web Crypto du navigateur.
// Clé AES-GCM 256 bits tirée au hasard, transmise UNIQUEMENT dans le #fragment du lien.
// Le #fragment n'est jamais envoyé au serveur par le navigateur.

// Conversion par morceaux : une photo fait des centaines de Ko, trop pour String.fromCharCode(...tout)
const b64url = (bytes) => {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const deB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0))

const aleatoire = (n) => crypto.getRandomValues(new Uint8Array(n))

// Nouveau salon : identifiant (16 octets) + clé (32 octets)
export function nouveauSalon() {
  return { salon: b64url(aleatoire(16)), cle: b64url(aleatoire(32)) }
}

// Lit "#s=...&k=...[&a=...]" dans l'adresse (ou dans un lien collé). a = lien perso (identifiant d'appareil)
export function lireFragment(texte) {
  const p = new URLSearchParams(String(texte || '').replace(/^[^#]*#/, ''))
  const salon = p.get('s'), cle = p.get('k'), appareil = p.get('a')
  if (!salon || !cle || !/^[A-Za-z0-9_-]{22}$/.test(salon) || !/^[A-Za-z0-9_-]{43}$/.test(cle)) return null
  return { salon, cle, ...(appareil && /^[A-Za-z0-9_-]{22}$/.test(appareil) && { appareil }) }
}

export const fragment = ({ salon, cle }) => `#s=${salon}&k=${cle}`
export const fragmentPerso = ({ salon, cle }) => `#s=${salon}&k=${cle}&a=${identifiantClient()}`

// L'app installée (écran d'accueil) reprend l'identité de l'appareil qui a ouvert le lien perso :
// elle n'est donc pas comptée comme un 3e appareil.
export function adopterIdentifiant(id) {
  try { localStorage.setItem('discret-appareil', id) } catch { /* stockage bloqué */ }
}

export function importerCle(cle) {
  return crypto.subtle.importKey('raw', deB64url(cle), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

// Chiffre un objet (texte + pseudo + heure). Un IV aléatoire neuf à chaque message.
export async function chiffrer(cleCrypto, objet) {
  const iv = aleatoire(12)
  const donnees = new TextEncoder().encode(JSON.stringify(objet))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cleCrypto, donnees))
  return { iv: b64url(iv), ct: b64url(ct) }
}

// Déchiffre ; renvoie null si le message a été modifié ou ne vient pas du salon
export async function dechiffrer(cleCrypto, { iv, ct }) {
  try {
    const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64url(iv) }, cleCrypto, deB64url(ct))
    return JSON.parse(new TextDecoder().decode(clair))
  } catch {
    return null
  }
}

// Photos et vocaux : chiffre / déchiffre des octets bruts (même clé, IV neuf à chaque fois)
export async function chiffrerOctets(cleCrypto, octets) {
  const iv = aleatoire(12)
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cleCrypto, octets))
  return { iv: b64url(iv), ct: b64url(ct) }
}

export async function dechiffrerOctets(cleCrypto, { iv, ct }) {
  try {
    return await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64url(iv) }, cleCrypto, deB64url(ct))
  } catch {
    return null
  }
}

// Identifiant secret de cet appareil (gardé dans le navigateur).
// Le serveur n'accepte que les 2 premiers appareils qui ouvrent un salon.
export function identifiantClient() {
  try {
    let id = localStorage.getItem('discret-appareil')
    if (!id || !/^[A-Za-z0-9_-]{22}$/.test(id)) {
      id = b64url(aleatoire(16))
      localStorage.setItem('discret-appareil', id)
    }
    return id
  } catch {
    return b64url(aleatoire(16)) // stockage bloqué : identifiant pour cette visite seulement
  }
}
