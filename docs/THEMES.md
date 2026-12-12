# Thèmes — palettes, contrastes et écarts à la référence

> Référence : `jellyfin/jellyfin-web@6d967b1` (`src/themes/*`, `src/styles/*`,
> `src/config.json`). Ce document fixe ce que la parité ne peut pas couvrir : la
> lisibilité. Il est la contrepartie de `tests/unit/theme-contrast.test.ts`.

## Rôles des tokens

| Token | Usage | Contrainte |
|---|---|---|
| `--color-accent` | Aplats et bordures : pilule active, bouton plein, bordure au survol | Aucune contrainte texte directe ; le texte posé dessus utilise `--color-on-accent` |
| `--color-accent-text` | Tout ce qui est **du texte** : liens, eyebrow, numéros, libellés colorés | ≥ 4,5:1 sur `--color-bg`, `--color-surface` et `--color-surface-raised` |
| `--color-accent-soft` | Surface teintée (pilule active, avatar) | Le texte posé dessus est `--color-text`, jamais `--color-accent` |
| `--color-on-accent` | Texte sur un aplat `--color-accent` | ≥ 4,5:1 sur `--color-accent` |
| `--color-focus` | Anneau de focus clavier | ≥ 3:1 sur les trois surfaces |

Les 10 thèmes conservent une seule palette : `--color-accent` reste la couleur de la
référence ; `--color-accent-text` n'en est qu'une variante plus sombre ou plus claire,
calculée pour le texte et déclarée en dur dans chaque `src/themes/<id>.css`.

## Écarts de la référence

Les tableaux ci-dessous listent **les paires de la référence qui échouent AA**, la valeur
d'origine, la valeur retenue pour le texte et le ratio avant/après (`bg`, `surface`,
`surface-raised`). Les thèmes absents n'ont aucun écart de texte : leur
`--color-accent-text` est identique à `--color-accent`.

### Apple TV (`appletv`)

| Paire | Valeur d’origine | Ratio avant | Valeur retenue | Ratio après |
|---|---|---|---|---|
| accent / bg | `#00a4dc` | 2.28 | `#004b64` | 7.65 |
| accent / surface | `#00a4dc` | 2.38 | `#004b64` | 7.97 |
| accent / raised | `#00a4dc` | 1.51 | `#004b64` | 5.05 |
| focus / bg | `#00a4dc` | 2.28 | `#004b64` | 7.65 |
| accent / accent-soft | `#00a4dc` | 1.98 | usage : `--color-text` | — |

`#004b64` est `primary.dark #00729a` de la référence assombri jusqu'à passer AA sur
l'en-tête `#bcbcbc`.

### Blue Radiance (`blueradiance`)

| Paire | Valeur d’origine | Ratio avant | Valeur retenue | Ratio après |
|---|---|---|---|---|
| accent / bg | `#00a4dc` | 4.45 | `#33b6e3` | 5.42 |

`#33b6e3` est `primary.light` de la référence, une variante déjà présente dans la palette.

### Catppuccin - Latte (`catppuccin-latte`)

| Paire | Valeur d’origine | Ratio avant | Valeur retenue | Ratio après |
|---|---|---|---|---|
| accent / bg | `#209fb5` | 2.78 | `#1557c0` | 5.88 |
| accent / surface | `#209fb5` | 2.58 | `#1557c0` | 5.47 |
| accent / raised | `#209fb5` | 2.37 | `#1557c0` | 5.03 |
| focus / bg | `#209fb5` | 2.78 | `#1557c0` | 5.88 |
| accent / accent-soft | `#209fb5` | 2.15 | usage : `--color-text` | — |

`#1557c0` est le `blue #1e66f5` Catppuccin assombri ; la palette conserve une identité
bleue au lieu du sapphire utilisé pour les aplats.

### Light (`light`)

| Paire | Valeur d’origine | Ratio avant | Valeur retenue | Ratio après |
|---|---|---|---|---|
| accent / bg | `#00a4dc` | 2.55 | `#006b8f` | 5.36 |
| accent / surface | `#00a4dc` | 2.33 | `#006b8f` | 4.90 |
| accent / raised | `#00a4dc` | 2.33 | `#006b8f` | 4.90 |
| focus / bg | `#00a4dc` | 2.55 | `#006b8f` | 5.36 |
| accent / accent-soft | `#00a4dc` | 1.95 | usage : `--color-text` | — |

`#006b8f` est `primary.dark #00729a` de la référence légèrement assombri pour passer AA
sur `#e8e8e8` (il lui manquait 0,06).

### WMC (`wmc`)

| Paire | Valeur d’origine | Ratio avant | Valeur retenue | Ratio après |
|---|---|---|---|---|
| accent / bg | `#00a4dc` | 4.30 | `#33b6e3` | 5.24 |
| accent / accent-soft | `#00a4dc` | 3.85 | usage : `--color-text` | — |

Comme Blue Radiance, `primary.light` règle le manque de 0,20 sur le fond `#0f3562`.

### Thèmes sans écart accent/fond

`catppuccin-frappe`, `catppuccin-macchiato`, `catppuccin-mocha`, `dark` et `purplehaze`
gardent `--color-accent-text: var(--color-accent)` : leurs paires accent/fond passent
toutes AA (minimum 5,70). Pour `dark`, l'ancien `accent / accent-soft` (4,21) est supprimé
par le passage de l'avatar à `--color-text` ; les quatre autres thèmes n'avaient aucun
écart.

## Paires décoratives exemptées

`--color-accent` n'est pas du texte. Les paires suivantes ne sont pas testées comme
texte, avec leur justification :

| Paire exemptée | Justification |
|---|---|
| accent / bg | Aplat ou bordure uniquement (pilule active, bordure de survol). Le texte d'un aplat passe par `--color-on-accent`. |
| accent / surface | Aplat ou bordure uniquement. |
| accent / surface-raised | Aplat ou bordure uniquement. |
| accent / accent-soft | Ancien avatar/initiales. Il utilise désormais `--color-text` sur `accent-soft` ; plus aucun texte accent sur ce fond. |

L'ancien écart `accent / accent-soft` restait sous AA pour `dark` (4,21), `wmc` (3,85),
`appletv` (1,98), `light` (1,95) et `catppuccin-latte` (2,15). Il est supprimé par le
changement d'usage, pas par une couleur inventée.

## Application

- Le texte accentué utilise `--color-accent-text` : liens globaux, eyebrow, numéros de
  cartes, titres d'état.
- Les aplats gardent `--color-accent` : marque, boutons pleins, bordure de survol.
- L'avatar (`UserArea`) utilise `--color-text` sur `--color-accent-soft`.
- Dans `light`, `appletv` et `catppuccin-latte`, `--color-focus` reprend
  `--color-accent-text` pour que l'anneau clavier atteigne 3:1.
- `tests/unit/theme-contrast.test.ts` exige AA sur les 14 paires texte/contrôle de chaque
  thème et refuse qu'une paire exemptée soit en même temps exigée.

## Couches de tokens de la refonte « salle de projection » (M0)

Trois couches additives vivent dans `src/lib/styles/tokens/` et sont importées par
`DetailsHero.svelte` (donc chargées avec l'écran détail, pas dans le CSS initial — voir
`docs/perf.md`) :

| Couche | Fichier | Contenu |
|---|---|---|
| 1. Primitives | `tokens/primitive.css` | Rampe d'encre et accent en **oklch**. Aucun composant ne les lit directement. |
| 2. Sémantique | `tokens/semantic.css` | `--sf-bg`, `--sf-surface`, `--sf-text`, `--sf-text-muted`, `--sf-border`, `--sf-overlay`. |
| 3. Cinéma | `tokens/cinema.css` | `--sf-scrim-top/bottom`, `--sf-glass-tint/blur/sat/border`, `--sf-elev-1..3`, `--sf-dur-*`, `--sf-ease-*`, plus les couleurs du hero. |

**Pont documenté** : chaque token sémantique pointe sur le token de thème correspondant
(`--sf-bg: var(--color-bg)`, etc.). Un composant peut donc écrire `var(--sf-text)` et suivre
les dix thèmes ; `src/themes/*.css` continue de surcharger `--color-*` et reste la seule
source de palette. Aucun `--color-*` n'est redéfini dans les couches, sauf **localement**
dans le hero cinéma (voir ci-dessous), ce qui ne touche pas le reste de l'application.

**La salle de projection est sombre par construction** : les tokens `--sf-cinema-*` et les
scrims ne suivent pas le thème. Le hero remplace, pour son seul sous-arbre, `--color-text`,
`--color-surface`, `--color-focus`, etc. par leurs équivalents cinéma — les plugins d'actions
(note, collection) restent lisibles même en thème clair. Le verre (`backdrop-filter`) est
réservé à la barre d'actions flottante, avec repli opaque si `backdrop-filter` manque ou si
`prefers-reduced-transparency: reduce`. Aucun `backdrop-filter` sur les cartes ni sur la
vidéo.

Paires vérifiées par `theme-contrast.test.ts` (pire backdrop = blanc pur sous la barre) :

| Paire | Ratio |
|---|---|
| texte cinéma / scrim bas | 19,16 |
| texte atténué / scrim bas | 12,05 |
| accent / scrim bas | 7,11 |
| danger / scrim bas | 9,13 |
| focus / scrim bas | 19,16 |
| texte / verre composé sur blanc | 11,53 |
| texte atténué / verre composé sur blanc | 8,03 |
| texte / repli opaque du verre | 17,97 |

## Défaut sombre

Une session neuve (aucun `appTheme` stocké) démarre en **`dark`**, même si le système
préfère le clair : c'est le défaut de l'expérience cinéma. Le choix utilisateur reste
souverain — un thème explicite (dont `light`) gagne, et `auto` suit toujours
`prefers-color-scheme` quand il est choisi explicitement. La résolution est appliquée deux
fois, de façon identique : script d'amorce de `src/app.html` (pas de flash) et
`resolveTheme()` dans `src/lib/theme/index.ts`.

Le bloc `@media (prefers-color-scheme: light)` de `tokens.css` ne sert plus qu'au cas sans
JavaScript (aucun `data-theme` posé).
