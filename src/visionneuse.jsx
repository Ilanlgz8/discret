// Visionneuse plein écran, comme l'app Photos :
// pincer pour zoomer, double-tap pour zoomer à l'endroit touché, glisser pour se déplacer,
// glisser vers le bas pour fermer, bouton pour enregistrer dans la galerie.
import { useEffect, useRef, useState } from 'react'
import { IconeFermer } from './medias.jsx'

const ZOOM_MAX = 5
const ZOOM_DOUBLE_TAP = 2.5
const borner = (v, min, max) => Math.min(max, Math.max(min, v))

const IconeTelecharger = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3.5v11.5" /><path d="m7.5 10.5 4.5 4.5 4.5-4.5" /><path d="M5 19.5h14" />
  </svg>
)

export default function Visionneuse({ photo, onFermer }) {
  const fond = useRef(null)
  const img = useRef(null)
  const vue = useRef({ s: 1, x: 0, y: 0 })     // zoom et déplacement actuels
  const doigts = useRef(new Map())
  const geste = useRef(null)
  const dernierTap = useRef({ t: 0, x: 0, y: 0 })
  const [message, setMessage] = useState('')

  // Applique le zoom/déplacement directement (fluide, sans re-rendu React)
  const appliquer = (anime = false) => {
    const { s, x, y } = vue.current
    if (!img.current) return
    img.current.classList.toggle('anime', anime)
    img.current.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${s})`
    if (fond.current) fond.current.style.backgroundColor = s > 1 ? 'rgba(0,0,0,1)' : `rgba(0,0,0,${borner(1 - Math.abs(y) / 500, 0.25, 1)})`
  }

  // Empêche de sortir l'image de l'écran quand elle est zoomée
  const bornerDeplacement = () => {
    const v = vue.current
    const el = img.current
    if (!el) return
    const maxX = Math.max(0, (el.offsetWidth * v.s - window.innerWidth) / 2)
    const maxY = Math.max(0, (el.offsetHeight * v.s - window.innerHeight) / 2)
    v.x = borner(v.x, -maxX, maxX)
    v.y = borner(v.y, -maxY, maxY)
  }

  const zoomerEn = (s, cx, cy) => {
    const v = vue.current
    const r = s / v.s
    // garde le point (cx, cy) sous le doigt pendant le zoom (coordonnées depuis le centre de l'écran)
    v.x = cx - (cx - v.x) * r
    v.y = cy - (cy - v.y) * r
    v.s = s
    if (v.s <= 1.01) { v.s = 1; v.x = 0; v.y = 0 }
  }

  const depuisCentre = (e) => ({ x: e.clientX - window.innerWidth / 2, y: e.clientY - window.innerHeight / 2 })

  const appui = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    doigts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const v = vue.current
    if (doigts.current.size === 2) {
      const [a, b] = [...doigts.current.values()]
      geste.current = { type: 'pince', d0: Math.hypot(a.x - b.x, a.y - b.y), s0: v.s, x0: v.x, y0: v.y, c: { x: (a.x + b.x) / 2 - window.innerWidth / 2, y: (a.y + b.y) / 2 - window.innerHeight / 2 } }
    } else if (doigts.current.size === 1) {
      geste.current = { type: 'glisse', px: e.clientX, py: e.clientY, x0: v.x, y0: v.y, bouge: false }
    }
  }

  const mouvement = (e) => {
    if (!doigts.current.has(e.pointerId)) return
    doigts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const g = geste.current
    const v = vue.current
    if (!g) return
    if (g.type === 'pince' && doigts.current.size >= 2) {
      const [a, b] = [...doigts.current.values()]
      const s = borner(g.s0 * Math.hypot(a.x - b.x, a.y - b.y) / g.d0, 1, ZOOM_MAX)
      const r = s / g.s0
      v.s = s
      v.x = g.c.x - (g.c.x - g.x0) * r
      v.y = g.c.y - (g.c.y - g.y0) * r
      appliquer()
    } else if (g.type === 'glisse') {
      const dx = e.clientX - g.px, dy = e.clientY - g.py
      if (Math.hypot(dx, dy) > 6) g.bouge = true
      if (v.s > 1) { v.x = g.x0 + dx; v.y = g.y0 + dy; bornerDeplacement() }
      else { v.x = 0; v.y = dy } // pas zoomé : glisser vers le bas pour fermer
      appliquer()
    }
  }

  const relache = (e) => {
    doigts.current.delete(e.pointerId)
    const g = geste.current
    const v = vue.current
    if (doigts.current.size === 1 && g?.type === 'pince') {
      // on passe de 2 doigts à 1 : on continue à déplacer
      const [p] = [...doigts.current.values()]
      geste.current = { type: 'glisse', px: p.x, py: p.y, x0: v.x, y0: v.y, bouge: true }
      return
    }
    if (doigts.current.size) return
    geste.current = null
    if (g?.type === 'glisse' && v.s === 1 && Math.abs(v.y) > 120) return onFermer()
    if (g?.type === 'glisse' && !g.bouge) {
      // double-tap : zoome à l'endroit touché, ou revient à la taille normale
      const maintenant = Date.now()
      const t = dernierTap.current
      if (maintenant - t.t < 320 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 30) {
        const c = depuisCentre(e)
        zoomerEn(v.s > 1 ? 1 : ZOOM_DOUBLE_TAP, c.x, c.y)
        bornerDeplacement()
        dernierTap.current = { t: 0, x: 0, y: 0 }
        return appliquer(true)
      }
      dernierTap.current = { t: maintenant, x: e.clientX, y: e.clientY }
    }
    if (v.s === 1) { v.x = 0; v.y = 0 }
    bornerDeplacement()
    appliquer(true)
  }

  // Molette / pavé tactile sur ordinateur
  const molette = (e) => {
    e.preventDefault()
    const c = depuisCentre(e)
    zoomerEn(borner(vue.current.s * Math.exp(-e.deltaY * 0.0025), 1, ZOOM_MAX), c.x, c.y)
    bornerDeplacement()
    appliquer()
  }

  useEffect(() => {
    const el = fond.current
    el?.addEventListener('wheel', molette, { passive: false })
    const clavier = (e) => { if (e.key === 'Escape') onFermer() }
    window.addEventListener('keydown', clavier)
    return () => { el?.removeEventListener('wheel', molette); window.removeEventListener('keydown', clavier) }
  }, [])

  // Enregistrer : menu de partage (iPhone/Android → « Enregistrer l'image » = galerie), sinon téléchargement
  const enregistrer = async () => {
    const nom = `discret-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.jpg`
    try {
      if (photo.octets) {
        const fichier = new File([photo.octets], nom, { type: 'image/jpeg' })
        if (navigator.canShare?.({ files: [fichier] })) {
          await navigator.share({ files: [fichier] })
          return
        }
      }
      const a = document.createElement('a')
      a.href = photo.url
      a.download = nom
      document.body.appendChild(a)
      a.click()
      a.remove()
      setMessage('Photo enregistrée')
    } catch (err) {
      if (err?.name !== 'AbortError') setMessage('Impossible d’enregistrer la photo')
    }
    setTimeout(() => setMessage(''), 2000)
  }

  return (
    <div className="visionneuse" ref={fond} role="dialog" aria-label="Photo en plein écran">
      <div className="visionneuse-zone" onPointerDown={appui} onPointerMove={mouvement} onPointerUp={relache} onPointerCancel={relache}>
        <img ref={img} src={photo.url} alt="Photo" draggable="false" />
      </div>
      <div className="visionneuse-barre">
        <button type="button" onClick={onFermer} aria-label="Fermer"><IconeFermer /></button>
        <button type="button" onClick={enregistrer} aria-label="Enregistrer dans la galerie"><IconeTelecharger /> Enregistrer</button>
      </div>
      {message && <p className="visionneuse-message">{message}</p>}
    </div>
  )
}
