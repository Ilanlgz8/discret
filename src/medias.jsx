// Photos et messages vocaux : icônes, compression, enregistrement, affichage.
// Tout est chiffré dans le navigateur avant l'envoi (voir crypto.js) ; le serveur ne voit que des octets illisibles.
import { useEffect, useRef, useState } from 'react'
import { dechiffrerOctets } from './crypto.js'
import { lireChiffre, garderChiffre } from './cache.js'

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
export const IconeCrayon = () => (<Svg><path d="M4 20h4L19.2 8.8a2.6 2.6 0 0 0-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></Svg>)
export const IconeMiroir = () => (<Svg><path d="M12 3v18" strokeDasharray="2 2.6" /><path d="M9 7 4 17h5V7Z" /><path d="M15 7l5 10h-5V7Z" /></Svg>)
export const IconeMinuteur = () => (<Svg><circle cx="12" cy="13.5" r="7.5" /><path d="M12 13.5V9.6" /><path d="M9.5 2.8h5" /><path d="M18.6 6.4l1.3-1.3" /></Svg>)
export const IconePlus = () => (<Svg><path d="M12 5v14M5 12h14" /></Svg>)

// ---------- Photo : réduite et recompressée en JPEG avant chiffrement ----------
export async function preparerPhoto(fichier, miroir = false) {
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
    const ctx = canvas.getContext('2d')
    if (miroir) { ctx.translate(w, 0); ctx.scale(-1, 1) } // effet miroir (selfies)
    ctx.drawImage(img, 0, 0, w, h)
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
const cache = new Map() // id -> Promise<{ url, octets }>

export function memoriserLocal(id, blob) {
  cache.set(id, blob.arrayBuffer().then((octets) => ({ url: URL.createObjectURL(blob), octets })))
}

// Visible (ou presque) à l'écran ? Tant que non, rien n'est téléchargé : ça économise la bande passante.
function useVisible() {
  const ref = useRef(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || visible) return
    if (!('IntersectionObserver' in window)) { setVisible(true); return }
    const obs = new IntersectionObserver((entrees) => {
      if (entrees.some((e) => e.isIntersecting)) { setVisible(true); obs.disconnect() }
    }, { rootMargin: '400px 0px' })
    obs.observe(el)
    return () => obs.disconnect()
  }, [visible])
  return [ref, visible]
}

// garder = on peut le conserver (chiffré) sur l'appareil ; faux pour les médias éphémères
function useMedia(id, mime, cle, api, actif = true, salon = null, garder = false) {
  const [media, setMedia] = useState(null)
  const [erreur, setErreur] = useState(false)
  useEffect(() => {
    if (!actif && !cache.has(id)) return
    let vivant = true
    if (!cache.has(id)) {
      cache.set(id, (async () => {
        let chiffre = garder ? await lireChiffre(id) : null
        if (!chiffre) {
          const [statut, recu] = await api('media', { id })
          if (statut !== 200) throw new Error()
          chiffre = recu
          if (garder && salon) garderChiffre(salon, id, recu)
        }
        const octets = await dechiffrerOctets(cle.current, chiffre)
        if (!octets) throw new Error()
        return { url: URL.createObjectURL(new Blob([octets], { type: mime })), octets }
      })())
    }
    cache.get(id).then((m) => vivant && setMedia(m)).catch(() => { cache.delete(id); if (vivant) setErreur(true) })
    return () => { vivant = false }
  }, [id, actif])
  return { url: media?.url, octets: media?.octets, erreur }
}

export function Photo({ m, cle, api, ouvrir, charge, salon }) {
  const [ref, visible] = useVisible()
  const { url, octets, erreur } = useMedia(m.m, 'image/jpeg', cle, api, visible, salon, !m.fin && !m.apresVu)
  if (erreur) return <p className="media-erreur">Photo indisponible</p>
  if (!url) {
    return (
      <div ref={ref} className="photo attente" aria-label="Chargement de la photo">
        <svg viewBox={`0 0 ${m.w || 4} ${m.h || 3}`} aria-hidden="true" />
      </div>
    )
  }
  return (
    <button type="button" className="photo" onClick={() => ouvrir({ url, octets })} aria-label="Agrandir la photo">
      <img src={url} width={m.w} height={m.h} alt="Photo" onLoad={charge} />
    </button>
  )
}

// ---------- Lecteur vocal : forme d'onde, lecture/pause, vitesse ----------
const BARRES = 36
async function formeOnde(octets) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    const ctx = new Ctx()
    const audio = await ctx.decodeAudioData(octets.slice(0))
    ctx.close?.()
    const donnees = audio.getChannelData(0)
    const pas = Math.floor(donnees.length / BARRES) || 1
    const pics = []
    for (let i = 0; i < BARRES; i++) {
      let max = 0
      for (let j = i * pas; j < (i + 1) * pas && j < donnees.length; j += 16) max = Math.max(max, Math.abs(donnees[j]))
      pics.push(max)
    }
    const plus = Math.max(...pics) || 1
    return pics.map((p) => 0.18 + 0.82 * (p / plus))
  } catch {
    return Array.from({ length: BARRES }, (_, i) => 0.3 + 0.5 * Math.abs(Math.sin(i * 1.7))) // forme neutre si décodage impossible
  }
}

const IconeLecture = () => (<Svg plein><path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6Z" /></Svg>)
const IconePause = () => (<Svg plein><rect x="6.5" y="5" width="4" height="14" rx="1.2" /><rect x="13.5" y="5" width="4" height="14" rx="1.2" /></Svg>)
const VITESSES = [1, 1.5, 2]

export function Vocal({ m, cle, api, salon }) {
  const [ref, visible] = useVisible()
  const { url, octets, erreur } = useMedia(m.m, m.mime || 'audio/mp4', cle, api, visible, salon, !m.fin && !m.apresVu)
  const [pics, setPics] = useState(null)
  const [lecture, setLecture] = useState(false)
  const [position, setPosition] = useState(0)
  const [duree, setDuree] = useState(m.s || 0)
  const [vitesse, setVitesse] = useState(1)
  const audio = useRef(null)

  useEffect(() => { if (octets) formeOnde(octets).then(setPics) }, [octets])
  useEffect(() => {
    if (!url) return
    const a = new Audio(url)
    a.preload = 'metadata'
    audio.current = a
    const maj = () => setPosition(a.currentTime)
    a.addEventListener('timeupdate', maj)
    a.addEventListener('loadedmetadata', () => { if (isFinite(a.duration) && a.duration > 0) setDuree(a.duration) })
    a.addEventListener('ended', () => { setLecture(false); setPosition(0); a.currentTime = 0 })
    a.addEventListener('pause', () => setLecture(false))
    a.addEventListener('play', () => setLecture(true))
    return () => { a.pause(); a.src = '' }
  }, [url])

  if (erreur) return <p className="media-erreur">Vocal indisponible</p>
  const basculer = () => { const a = audio.current; if (!a) return; if (a.paused) { a.playbackRate = vitesse; a.play().catch(() => {}) } else a.pause() }
  const changerVitesse = () => {
    const v = VITESSES[(VITESSES.indexOf(vitesse) + 1) % VITESSES.length]
    setVitesse(v)
    if (audio.current) audio.current.playbackRate = v
  }
  const chercher = (e) => {
    const a = audio.current
    if (!a || !duree) return
    const r = e.currentTarget.getBoundingClientRect()
    a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * duree
    setPosition(a.currentTime)
  }
  const avance = duree ? position / duree : 0
  const barres = pics || Array.from({ length: BARRES }, () => 0.25)

  return (
    <div className="vocal" ref={ref}>
      <button type="button" className="vocal-lire" onClick={basculer} disabled={!url} aria-label={lecture ? 'Pause' : 'Écouter'}>
        {lecture ? <IconePause /> : <IconeLecture />}
      </button>
      <button type="button" className="onde" onClick={chercher} aria-label="Avancer dans le vocal" disabled={!url}>
        {barres.map((h, i) => (
          <i key={i} className={i / BARRES < avance ? 'jouee' : ''} data-h={Math.round(h * 10)} />
        ))}
      </button>
      <span className="vocal-temps">{minutes(Math.round(lecture || position ? position : duree))}</span>
      <button type="button" className="vocal-vitesse" onClick={changerVitesse} aria-label="Vitesse de lecture">{vitesse}×</button>
    </div>
  )
}
