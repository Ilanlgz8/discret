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
