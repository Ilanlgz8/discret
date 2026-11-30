// Photos et messages vocaux : icônes, compression, enregistrement, affichage.
// Tout est chiffré dans le navigateur avant l'envoi (voir crypto.js) ; le serveur ne voit que des octets illisibles.
import { useEffect, useRef, useState } from 'react'
import { dechiffrerOctets } from './crypto.js'

export const VOCAL_MAX_S = 120
const PHOTO_MAX_PX = 1600
const MEDIA_MAX_OCTETS = 1_050_000 // le serveur accepte ~1,1 Mo une fois chiffré

// ---------- Icônes (traits fins, style iPhone) ----------
const Svg = ({ children, plein }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill={plein ? 'currentColor' : 'none'}
    stroke={plein ? 'none' : 'currentColor'} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
)

export const IconeAppareil = () => (
  <Svg>
    <path d="M3 8.6A2.6 2.6 0 0 1 5.6 6h1.9l1.5-2.2h6l1.5 2.2h1.9A2.6 2.6 0 0 1 21 8.6v8.8a2.6 2.6 0 0 1-2.6 2.6H5.6A2.6 2.6 0 0 1 3 17.4z" />
    <circle cx="12" cy="12.9" r="3.7" />
  </Svg>
)

export const IconeMicro = () => (
  <Svg>
    <rect x="9" y="2.8" width="6" height="11.4" rx="3" />
    <path d="M5.6 10.8a6.4 6.4 0 0 0 12.8 0" />
    <path d="M12 17.2v3.6" />
    <path d="M8.8 20.8h6.4" />
  </Svg>
)

export const IconeEnvoyer = () => (
  <Svg plein>
    <path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm4.03 9.28a.9.9 0 0 1-1.27-.01L12.9 9.86V16.3a.9.9 0 1 1-1.8 0V9.86l-1.86 1.91a.9.9 0 0 1-1.29-1.26l3.4-3.48a.9.9 0 0 1 1.29 0l3.4 3.48a.9.9 0 0 1-.01 1.27Z" />
  </Svg>
)

export const IconeCorbeille = () => (
  <Svg>
    <path d="M4.5 6.5h15" />
    <path d="M9.5 6.5V4.8c0-.6.5-1.1 1.1-1.1h2.8c.6 0 1.1.5 1.1 1.1v1.7" />
    <path d="M6.5 6.5l.9 12.2c.1 1 .9 1.8 1.9 1.8h5.4c1 0 1.8-.8 1.9-1.8l.9-12.2" />
  </Svg>
)

export const IconeRetour = () => (<Svg><path d="M15 4.5 7.5 12l7.5 7.5" /></Svg>)
export const IconeLien = () => (
  <Svg>
    <path d="M10 14a4.2 4.2 0 0 0 6 0l3-3a4.2 4.2 0 0 0-6-6l-1 1" />
    <path d="M14 10a4.2 4.2 0 0 0-6 0l-3 3a4.2 4.2 0 0 0 6 6l1-1" />
  </Svg>
)
export const IconePalette = () => (
  <Svg>
    <path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.9 1.8-1.8 0-1.3-1-1.6-1-2.7 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3Z" />
    <circle cx="7.6" cy="11" r="1.1" /><circle cx="10.4" cy="7.4" r="1.1" /><circle cx="14.8" cy="7.6" r="1.1" />
  </Svg>
)
export const IconeRepondre = () => (<Svg><path d="M9.5 6 4 11.5 9.5 17" /><path d="M4.5 11.5H14a6 6 0 0 1 6 6v1" /></Svg>)
export const IconeCopier = () => (<Svg><rect x="8.5" y="8.5" width="11" height="11" rx="2.4" /><path d="M15.5 8.5V6.9a2.4 2.4 0 0 0-2.4-2.4H6.9a2.4 2.4 0 0 0-2.4 2.4v6.2a2.4 2.4 0 0 0 2.4 2.4h1.6" /></Svg>)
export const IconeFermer = () => (<Svg><path d="M6 6l12 12M18 6 6 18" /></Svg>)
export const IconePlus = () => (<Svg><path d="M12 5v14M5 12h14" /></Svg>)

// ---------- Photo : réduite et recompressée en JPEG avant chiffrement ----------
export async function preparerPhoto(fichier) {
  const url = URL.createObjectURL(fichier)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const r = Math.min(1, PHOTO_MAX_PX / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.round(img.naturalWidth * r)
    const h = Math.round(img.naturalHeight * r)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d').drawImage(img, 0, 0, w, h)
    for (const qualite of [0.82, 0.68, 0.5]) {
      const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', qualite))
      if (blob && blob.size <= MEDIA_MAX_OCTETS) return { blob, w, h }
    }
    throw new Error('photo trop lourde')
  } finally {
    URL.revokeObjectURL(url)
  }
}

// ---------- Vocal : format lisible sur iPhone ET Android (mp4/AAC en priorité) ----------
const FORMATS_AUDIO = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']

export function useEnregistreur(surFin) {
  const [enCours, setEnCours] = useState(false)
  const [secondes, setSecondes] = useState(0)
  const rec = useRef(null)

  const arreter = (garder) => {
    const r = rec.current
    if (!r) return
    r.garder = garder
    clearInterval(r.minuteur)
    if (r.recorder.state !== 'inactive') r.recorder.stop()
  }

  const demarrer = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('Ce navigateur ne permet pas d’enregistrer un vocal.')
    }
    const flux = await navigator.mediaDevices.getUserMedia({ audio: true })
    const mimeType = FORMATS_AUDIO.find((f) => MediaRecorder.isTypeSupported?.(f)) || ''
    const recorder = new MediaRecorder(flux, { ...(mimeType && { mimeType }), audioBitsPerSecond: 32000 })
    const morceaux = []
    const debut = Date.now()
    const r = { recorder, garder: false, minuteur: null }
    rec.current = r
    recorder.ondataavailable = (e) => { if (e.data.size) morceaux.push(e.data) }
    recorder.onstop = () => {
      flux.getTracks().forEach((t) => t.stop())
      setEnCours(false)
      rec.current = null
      const duree = Math.round((Date.now() - debut) / 1000)
      if (r.garder && morceaux.length && duree >= 1) {
        const type = recorder.mimeType || mimeType || 'audio/mp4'
        surFin({ blob: new Blob(morceaux, { type }), mime: type.split(';')[0], s: Math.min(duree, VOCAL_MAX_S) })
      }
    }
    r.minuteur = setInterval(() => {
      const s = Math.floor((Date.now() - debut) / 1000)
      setSecondes(s)
      if (s >= VOCAL_MAX_S) arreter(true) // arrêt automatique à 2 min
    }, 250)
    setSecondes(0)
    setEnCours(true)
    recorder.start()
  }

  useEffect(() => () => arreter(false), [])
  return { enCours, secondes, demarrer, envoyer: () => arreter(true), annuler: () => arreter(false) }
}

export const minutes = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

// ---------- Affichage : téléchargé et déchiffré seulement quand il apparaît ----------
const cache = new Map() // id -> Promise<url blob:>

export function memoriserLocal(id, blob) {
  cache.set(id, Promise.resolve(URL.createObjectURL(blob)))
}

function useMedia(id, mime, cle, api) {
  const [url, setUrl] = useState(null)
  const [erreur, setErreur] = useState(false)
  useEffect(() => {
    let vivant = true
    if (!cache.has(id)) {
      cache.set(id, (async () => {
        const [statut, chiffre] = await api('media', { id })
        if (statut !== 200) throw new Error()
        const octets = await dechiffrerOctets(cle.current, chiffre)
        if (!octets) throw new Error()
        return URL.createObjectURL(new Blob([octets], { type: mime }))
      })())
    }
    cache.get(id).then((u) => vivant && setUrl(u)).catch(() => { cache.delete(id); if (vivant) setErreur(true) })
    return () => { vivant = false }
  }, [id])
  return { url, erreur }
}

export function Photo({ m, cle, api, ouvrir, charge }) {
  const { url, erreur } = useMedia(m.m, 'image/jpeg', cle, api)
  if (erreur) return <p className="media-erreur">Photo indisponible</p>
  if (!url) return <div className="photo attente" aria-label="Chargement de la photo">Chargement…</div>
  return (
    <button type="button" className="photo" onClick={() => ouvrir(url)} aria-label="Agrandir la photo">
      <img src={url} width={m.w} height={m.h} alt="Photo" onLoad={charge} />
    </button>
  )
}

export function Vocal({ m, cle, api }) {
  const { url, erreur } = useMedia(m.m, m.mime || 'audio/mp4', cle, api)
  if (erreur) return <p className="media-erreur">Vocal indisponible</p>
  return (
    <div className="vocal">
      {url ? <audio controls preload="metadata" src={url} /> : <span className="attente">Chargement… ({minutes(m.s || 0)})</span>}
    </div>
  )
}
