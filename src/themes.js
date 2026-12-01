// Thèmes de conversation (partagés : quand l'un change, l'autre le voit aussi).
// Les couleurs sont dans styles.css ([data-theme="..."]) ; ici, le nom affiché et l'aperçu.
export const THEMES = {
  minuit: { nom: 'Minuit', apercu: 'apercu-minuit' },
  amour: { nom: 'Amour', apercu: 'apercu-amour' },
  nature: { nom: 'Nature', apercu: 'apercu-nature' },
  ocean: { nom: 'Océan', apercu: 'apercu-ocean' },
  sunset: { nom: 'Coucher de soleil', apercu: 'apercu-sunset' },
  nuit: { nom: 'Nuit noire', apercu: 'apercu-nuit' },
  clair: { nom: 'Clair', apercu: 'apercu-clair' },
}
export const THEME_DEFAUT = 'minuit'

export const REACTIONS = ['❤️', '😂', '😮', '😢', '👍', '🔥']

// Messages éphémères (réglage partagé, appliqué par le serveur aux messages envoyés ensuite)
export const EPHEMERES = {
  off: { nom: 'Désactivé', detail: 'Les messages restent (effacement après 7 jours sans activité).' },
  vu: { nom: 'Après avoir été vu', detail: 'Effacé environ 1 minute après que l’autre l’a vu.' },
  86400: { nom: '24 heures', detail: 'Effacé 24 h après l’envoi.' },
  172800: { nom: '48 heures', detail: 'Effacé 48 h après l’envoi.' },
  604800: { nom: '7 jours', detail: 'Effacé 7 jours après l’envoi.' },
}
export const ORDRE_EPHEMERES = ['off', 'vu', '86400', '172800', '604800']
