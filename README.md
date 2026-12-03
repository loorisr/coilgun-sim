# Simulateur de coilgun multi-étages

Simulateur web (HTML/JS pur, sans compilation) d'un coilgun à plusieurs étages : circuit RLC par étage, inductance variable avec la position du projectile, saturation du fer, coupure IGBT ou thyristor, et optimiseur (Nelder–Mead étage par étage puis global).

## Fichiers
- `index.html` : la page
- `style.css` : la mise en forme
- `sim.js` : le modèle physique et l'optimiseur
- `app.js` : l'interface (formulaires, tableau, tracés, animation)

## Mise en ligne sur GitHub Pages
1. Créer un dépôt et y déposer tous les fichiers à la racine.
2. Settings → Pages → Source : « Deploy from a branch », branche `main`, dossier `/ (root)`.
3. La page est servie à `https://<utilisateur>.github.io/<dépôt>/`.

En local, il suffit d'ouvrir `index.html` dans un navigateur.

## Limites
Résultats indicatifs (±30 %) : inductance par la formule de Wheeler, perméabilité effective approchée, pas de frottement, d'inductance mutuelle ni de courants de Foucault. À valider avec FEMM pour un dimensionnement précis.

Sécurité : les condensateurs chargés restent dangereux même débranchés. Prévoir une résistance de décharge et ne jamais viser une personne ou un animal.
