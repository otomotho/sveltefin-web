# Dérive de la référence

- Référence : `jellyfin/jellyfin-web`
- Pin : `0a580ce` (2026-10-26, version amont `12.4.0`)
- Cible : `origin/master` → `4be956d` (2026-12-04, version amont `13.0.0`)
- Cible publiée : **non** — master est un canal de veille, pas une version publiée ; aucun bump automatique ne peut épingler ce commit.
- Commits entre les deux : 595
- Pin non ancêtre de master (tag de release sur une branche) : le delta est mesuré par comparaison à deux points (`git diff pin master`).
- Base commune : `aa03956`
- Généré par `node scripts/parity-drift.mjs` ; ne pas éditer à la main.
- Contrôle : `node scripts/parity-drift.mjs --check` (échoue si le rapport est périmé).

## Synthèse

| Catégorie | Pin | Cible | Ajouts | Retraits | Renommés | Modifiés | Manifeste |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Routes | 68 | 68 | 0 | 0 | 0 | 0 | à jour |
| Membres API | 116 | 107 | 4 | 13 | 0 | 1 | à jour |
| Locales | 108 | 109 | 1 | 0 | 0 | 0 | écart (1) |
| Plugins client | 15 | 15 | 0 | 0 | 0 | 0 | à jour |
| Fichiers | — | 368 | 53 | 45 | 14 | 256 | — |

**Périmètre** : 368 fichiers touchés, dont 174 dans `src/apps`/`src/components`.

**Impact écran** : 153 fichiers touchent un écran que nous implémentons (écrans 83, lecture 24, dashboard 22, layout 14, home sections 6, routes 4). C'est la dérive qui coûte.

## Commits

<details>
<summary>595 commits</summary>

| Commit | Sujet |
| --- | --- |
| `4be956d` | Backport pull request #8806 from jellyfin-web/release-12.z |
| `7a551eb` | Merge pull request #8861 from thornbill/fix-avatar-upload |
| `0a3df63` | Backport pull request #8859 from jellyfin-web/release-12.z |
| `b10b9e2` | Backport pull request #8844 from jellyfin-web/release-12.z |
| `9262668` | Backport pull request #8823 from jellyfin-web/release-12.z |
| `4ea5aff` | Backport pull request #8588 from jellyfin-web/release-12.z |
| `b66503f` | Merge pull request #8862 from thornbill/deprecated-fetch-query |
| `996dbc3` | Merge pull request #8863 from thornbill/rip-apiclient-6 |
| `e69c4fd` | Merge remote-tracking branch 'upstream/master' into deprecated-fetch-query |
| `8fd95e1` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `6d967b1` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `f3f03b1` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `9b28d56` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `4debba1` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `9dc0d36` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `f9c8b3d` | Fix plugin page casing and items container refresh context |
| `6624e2c` | Suppress deprecated warnings |
| `3a31627` | Add Grid wrapper component |
| `c75e9ec` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `67920ed` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `c70ab65` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `a405d62` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `8022a5d` | Translated using Weblate (Galician) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/gl/ |
| `c970e47` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `0ba6ca6` | Translated using Weblate (Danish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/da/ |
| `a1669f3` | Translated using Weblate (Thai) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/th/ |
| `2298f9d` | Translated using Weblate (Danish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/da/ |
| `3c422e6` | Translated using Weblate (Czech) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/cs/ |
| `0cf7d36` | Translated using Weblate (Czech) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/cs/ |
| `9c92d2e` | Translated using Weblate (Czech) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/cs/ |
| `4a0861b` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `5481eb1` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `874830b` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `b9437b7` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `684de0f` | Translated using Weblate (Swahili) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/sw/ |
| `f8ece1f` | Translated using Weblate (Armenian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hy/ |
| `ebda619` | Translated using Weblate (Armenian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hy/ |
| `e2772d0` | Backport pull request #8803 from jellyfin-web/release-12.z |
| `4a9a78b` | Translated using Weblate (Armenian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hy/ |
| `380dc45` | Translated using Weblate (Armenian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hy/ |
| `b9fc9a1` | Translated using Weblate (Armenian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hy/ |
| `c5b5455` | Translated using Weblate (Armenian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hy/ |
| `fd9035a` | Translated using Weblate (Armenian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hy/ |
| `decb43f` | Merge pull request #8330 from dkanada/book-toc |
| `63cf82d` | Merge pull request #8860 from thornbill/user-config-crash |
| `d92ac7a` | Remove unused serverConfig method in userSettings |
| `fd07431` | Translated using Weblate (Armenian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hy/ |
| `d9203aa` | Merge pull request #8819 from jellyfin/renovate/jellyfin-sdk-0.x |
| `6b24096` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `97f910a` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `64c6c1d` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `3ed1159` | Update dependency @jellyfin/sdk to v0.0.0-unstable.202611190623 |
| `71090c6` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `d90bba7` | Translated using Weblate (Armenian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hy/ |
| `47f9b56` | Translated using Weblate (Armenian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hy/ |
| `c07b25c` | Sort imports |
| `82e902e` | Remove additional ajax usage |
| `c732553` | Remove additional getURL usages |
| `d68d49e` | Suppress Grid deprecation warnings |
| `7d5049a` | Fix toThrowError deprecations |
| `06f657e` | Fix swiper unresolved import warnings |
| `3df66b9` | Fix query client deprecations |
| `8924b4c` | Fix base64 encoding user images for upload |
| `e13486c` | Refactor branding page to use file utils |
| `506f207` | Fix crash when updating user config |
| `f34d0ce` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `62849e4` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `e6c3a43` | Translated using Weblate (Finnish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fi/ |
| `ab03ade` | Merge pull request #8857 from thornbill/swiper-scroller |
| `c86e88a` | Merge pull request #8833 from thornbill/rip-apiclient-5 |
| `65ce4ac` | Fix section header element and card option normalization |
| `00a3fac` | Fix missing SD login validation |
| `0a72aeb` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `3deff27` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `d18c6af` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `ef0d29f` | Refactor SectionContainer to use swiper based scroller |
| `9ac5ac0` | Translated using Weblate (Indonesian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/id/ |
| `79acd53` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `bd17a4a` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `e9c5a40` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `ef609b3` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `5220e7a` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `46878fd` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `69293ef` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `c0f04a3` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `7d9dee0` | Translated using Weblate (Polish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/pl/ |
| `c54fd7f` | Translated using Weblate (English (United Kingdom)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/en_GB/ |
| `b67d044` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `ecf9957` | Translated using Weblate (Czech) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/cs/ |
| `513624f` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `35e24e2` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `c01fa9c` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `70d942d` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `9608acb` | Merge pull request #8825 from heyhippari/fix/polyfills-before-jsx-runtime |
| `54a6dfe` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `8044e2f` | Translated using Weblate (Georgian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ka/ |
| `bc6bdc4` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `c1b007c` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `0f173fd` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `1de690b` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `bf38c76` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `a854b8c` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `cdd2483` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `0ea7c7d` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `c355777` | Translated using Weblate (Romanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ro/ |
| `f215b48` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `b71bb29` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `acb4ba5` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `a8006d7` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `77d820e` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `9c5c5c3` | Translated using Weblate (Vietnamese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/vi/ |
| `99b98fc` | Fix grouping options not returning data |
| `d2679be` | Migrate components getUrl to SDK |
| `54948f8` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `b0898d4` | Migrate components ajax to SDK |
| `c0b965b` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `4cc40ed` | Migrate components getURL to SDK |
| `281f75f` | Load polyfills before the JSX runtime import |
| `f1bb636` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `28158ec` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `a953a95` | Migrate DOM utils to TypeScript (#8769) |
| `3feee2f` | Translated using Weblate (Hungarian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hu/ |
| `0e68daf` | Merge pull request #8797 from heyhippari/feat/typescript-syncplay-helper |
| `cedbe9c` | Merge pull request #8798 from heyhippari/feat/typescript-legacy-polyfills |
| `e3c9be6` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `ff0d12b` | Translated using Weblate (Arabic) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ar/ |
| `e279f64` | Translated using Weblate (Italian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/it/ |
| `9678913` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `d5cf3c2` | Translated using Weblate (Greek) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/el/ |
| `88210b9` | Translated using Weblate (Catalan) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ca/ |
| `2941cd0` | Merge pull request #8815 from jellyfin/renovate/ci-deps |
| `2e7ae22` | Merge pull request #8768 from heyhippari/feat/typescript-castsenderapi |
| `e549184` | Merge pull request #8770 from thornbill/rip-apiclient-4 |
| `ac17f6a` | Merge pull request #8771 from thornbill/task-colors |
| `e6c9917` | Merge pull request #8793 from jellyfin/renovate/caniuse-lite-1.x |
| `5427629` | Update CatChen/eslint-suggestion-action action to v4.1.39 |
| `b2da916` | Merge pull request #8783 from heyhippari/feat/typescript-syncplay-generic-player |
| `bbd19c5` | Merge pull request #8691 from dkanada/persons-tab |
| `67bd439` | Update dependency vitest to v4 [SECURITY] (#8454) |
| `2c63429` | Translated using Weblate (Slovak) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/sk/ |
| `c1dfa7e` | Translated using Weblate (Russian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ru/ |
| `3f08e91` | Translated using Weblate (Galician) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/gl/ |
| `a3649ab` | Translated using Weblate (French) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fr/ |
| `54d2453` | Translated using Weblate (French (Canada)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fr_CA/ |
| `1af443a` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `be2551e` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `2b59d30` | Replace null types with Nullable |
| `8e9c867` | Merge remote-tracking branch 'upstream/master' into feat/typescript-castsenderapi |
| `802085c` | Merge pull request #8529 from heyhippari/feat/add-testing-library |
| `7a54d44` | Merge pull request #8377 from thornbill/catppuccin |
| `34705b5` | Translated using Weblate (Latvian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lv/ |
| `2a86aaa` | Merge pull request #8795 from thornbill/nullable-type |
| `167433c` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `ee936f2` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `564a078` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `1499824` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `4837593` | Convert legacy polyfills to TypeScript |
| `d92a669` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `c6dc8d4` | Add generic nullable type |
| `6b7fb98` | Update dependency caniuse-lite to v1.0.30001820 |
| `6a0e5fb` | Merge pull request #8792 from thornbill/unused-details |
| `4a573f9` | Remove unused files |
| `3247cfb` | Translated using Weblate (Turkish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/tr/ |
| `9336f8c` | Translated using Weblate (Catalan) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ca/ |
| `4f9e5d5` | Translated using Weblate (Ukrainian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/uk/ |
| `ffa85a1` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `32bc7cd` | Translated using Weblate (German) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/de/ |
| `85862aa` | Fix task last run being end time instead of start time |
| `326718a` | Translated using Weblate (Arabic) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ar/ |
| `bea762b` | Translated using Weblate (Swedish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/sv/ |
| `73c5b1c` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `ec5c2d0` | Translated using Weblate (Spanish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/es/ |
| `7c34825` | Translated using Weblate (Danish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/da/ |
| `c067a73` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `0659f35` | Migrate SyncPlay GenericPlayer to TypeScript |
| `7320e43` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `63a4dac` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `649df8c` | add persons tab to movie and show libraries |
| `c410baf` | Translated using Weblate (Dutch) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/nl/ |
| `a9db6a0` | Improve discoverability of server management and user menu (#8531) |
| `a900646` | Merge pull request #8780 from jellyfin/renovate/actions-stale-11.x |
| `6ea98f8` | Merge pull request #8779 from jellyfin/renovate/actions-setup-node-7.x |
| `4c5dd22` | Merge pull request #8778 from jellyfin/renovate/webpack |
| `b46c9a8` | Merge pull request #8777 from jellyfin/renovate/axios-1.x |
| `962370b` | Merge pull request #8775 from jellyfin/renovate/postcss |
| `54225d1` | Update actions/stale action to v11 |
| `5a55e85` | Update actions/setup-node action to v7 |
| `7b69ebe` | Update dependency sass-loader to v17.1.0 |
| `4245781` | Update dependency axios to v1.21.0 |
| `78bc137` | Update dependency postcss to v8.5.32 |
| `27efa66` | Merge pull request #8774 from jellyfin/renovate/autoprefixer-10.x |
| `a2ec24f` | Merge pull request #8773 from jellyfin/renovate/ci-deps |
| `c3f4c91` | Update dependency autoprefixer to v10.6.2 |
| `84fe622` | Merge pull request #8772 from jellyfin/renovate/hls.js-1.x |
| `fc694a9` | Update CI dependencies |
| `c26b9b4` | Merge pull request #8744 from jellyfin/renovate/sass |
| `6eaf4cb` | Update dependency hls.js to v1.7.4 |
| `89f8ba7` | Merge pull request #8743 from jellyfin/renovate/linters |
| `efd8876` | Merge pull request #8766 from heyhippari/fix/remove-unused-files |
| `9f4ff9c` | Migrate fetch utils and NativeShell to Typescript (#8720) |
| `38158bb` | Merge pull request #8555 from heyhippari/fix/service-worker |
| `f32aa48` | Update Sass to v1.107.0 |
| `a3d7b25` | Fix scheduled tasks not using theme colors |
| `92f125c` | Migrate getJSON usages in dashboard app to SDK |
| `6634096` | Migrate getURL usages in legacy app to SDK |
| `a2f49ed` | Migrate getJSON usages in legacy app to SDK |
| `cac25d9` | Update Linters |
| `2067273` | Address cleanup feedback |
| `9ca89e0` | Migrate lazyLoaderIntersectionObserver to TypeScript |
| `8a00eba` | Migrate playmethodhelper to TypeScript |
| `617ec03` | Migrate castSenderApi to TypeScript |
| `c9bb0e4` | Remove unreferenced files |
| `5c4beb6` | Merge remote-tracking branch 'upstream/master' into feat/add-testing-library |
| `c267974` | Merge pull request #8759 from thornbill/rip-apiclient-3 |
| `9b937b6` | Merge pull request #8760 from thornbill/sdk-cleanup |
| `b964742` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `fdafdd4` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `ff2a608` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `80a30c9` | Remove local getAuthenticationApi function |
| `3017fde` | Remove obsolete PrimaryImageTag checks |
| `bf6af37` | Migrate login page to SDK |
| `980af07` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `da308d4` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `c710e5c` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `ce18b97` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `5257281` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `1198a2a` | Merge pull request #8730 from thornbill/rip-fetch-items |
| `f118ce6` | Merge pull request #7600 from brandon1024/metadata-editor-button-align |
| `f59064e` | Merge pull request #8547 from heyhippari/feat/typescript-aliases |
| `d8ccdc4` | Merge pull request #8749 from jellyfin/apiclient |
| `887b0d0` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `894b38d` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `fbd884b` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `ad4b5b0` | Fix Shows tab |
| `c9b552d` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `1f2d9bc` | Translated using Weblate (Czech) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/cs/ |
| `ab96674` | Translated using Weblate (Catalan) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ca/ |
| `fb34d1c` | Merge pull request #8742 from jellyfin/renovate/libbitsub-1.x |
| `7d554e2` | Merge pull request #8741 from jellyfin/renovate/globals-17.x |
| `8df9099` | Merge pull request #8740 from jellyfin/renovate/es-check-9.x |
| `3652d55` | Merge pull request #8739 from jellyfin/renovate/core-js-3.x |
| `cf579b7` | Merge pull request #8738 from jellyfin/renovate/autoprefixer-10.x |
| `b62e6c5` | Merge pull request #8737 from jellyfin/renovate/markdown-it-14.x |
| `d331b62` | Merge pull request #8736 from jellyfin/renovate/major-webpack |
| `4902d2b` | Update dependency libbitsub to v1.13.0 |
| `670645a` | Update dependency globals to v17.13.0 |
| `c7333e0` | Update dependency es-check to v9.8.1 |
| `9575f7e` | Update dependency core-js to v3.51.0 |
| `fc15ba1` | Update dependency autoprefixer to v10.6.1 |
| `b3f1d17` | Update dependency @types/markdown-it to v14.2.0 |
| `6b8fe6b` | Update Webpack |
| `eff035e` | Merge pull request #8733 from jellyfin/renovate/jellyfin-sdk-0.x |
| `578d499` | Merge pull request #8734 from jellyfin/renovate/webpack |
| `ae6db66` | Update Webpack |
| `7669954` | Update dependency @jellyfin/sdk to v0.0.0-unstable.202610291827 |
| `a6a7b2f` | Merge pull request #8312 from jellyfin/renovate/tanstack-query-monorepo |
| `a8d5c32` | Merge pull request #8663 from jellyfin/renovate/postcss |
| `4ba96fa` | Merge pull request #8434 from jellyfin/renovate/npm-react-router-dom-vulnerability |
| `910cd01` | Update dependency postcss to v8.5.31 |
| `4add8c8` | Merge pull request #8731 from jellyfin/renovate/caniuse-lite-1.x |
| `83a5f1d` | Update tanstack-query monorepo to v5.104.5 |
| `6a04fec` | Merge pull request #7726 from jellyfin/renovate/major-postcss |
| `75f47f6` | Merge pull request #8583 from jellyfin/renovate/npm-axios-vulnerability |
| `baa8e9e` | Merge pull request #8582 from jellyfin/renovate/npm-markdown-it-vulnerability |
| `579340a` | Merge pull request #8694 from jellyfin/renovate/jellyfin-jellyfin-packaging-digest |
| `e7265a5` | Update dependency caniuse-lite to v1.0.30001819 |
| `69822c5` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `79079f0` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `11f0815` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `41e64b6` | Merge pull request #8516 from jellyfin/renovate/ci-deps |
| `1c1c77e` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `29de498` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `55e8efc` | limit css scope and tweak chapter link generation |
| `b7c955a` | Move and rename use items hook |
| `ed0b116` | Extract studios hook from useFetchItems |
| `b1413b3` | Extract query filter hooks from useFetchItems |
| `29fca45` | Extract items view by type hook from useFetchItems |
| `fe5ebfc` | Extract move playlist item hook from useFetchItems |
| `05dd697` | Extract toggle favorite and played hooks from useFetchItems |
| `399c214` | Extract timers hook from useFetchItems |
| `0b193b0` | Extract section hooks from useFetchItems |
| `a6ba74e` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `b098fd2` | Merge remote-tracking branch 'upstream/master' into feat/typescript-aliases |
| `735549f` | Merge pull request #8722 from thornbill/rip-apiclient-2 |
| `4c23d97` | Remove legacy apiClient from useApi hook |
| `cf33728` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `a63d6c6` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `fdae331` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `1f342e0` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `7c331bf` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `f04b4b2` | Migrate getItems utility to sdk (#8719) |
| `172512e` | migrate all artist requests to person endpoints (#8682) |
| `d0447e9` | fix eslint warnings and flag them as errors (#8161) |
| `cc422ad` | Translated using Weblate (Czech) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/cs/ |
| `b29df6f` | Migrate getItems utility to sdk |
| `4f2e613` | Translated using Weblate (Hungarian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hu/ |
| `11e0355` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `5f404f4` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `4a745fe` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `ff9d268` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `d51e4ab` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `bcb9eac` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `cf47833` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `af89bba` | Merge pull request #8713 from thornbill/rip-apiclient-0 |
| `e32ef4d` | Update CI dependencies |
| `15f517f` | Update jellyfin/jellyfin-packaging digest to 12a5fb7 |
| `da25c40` | Merge pull request #8700 from thornbill/rip-apiclient |
| `3bf30f7` | Move apiclient utils to lib |
| `13600d9` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `dd596f7` | Update translation files |
| `4f182cf` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `9021ee4` | Translated using Weblate (Chinese (Traditional Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hant/ |
| `b37b505` | Translated using Weblate (Chinese (Traditional Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hant/ |
| `5457887` | Translated using Weblate (Chinese (Traditional Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hant/ |
| `2f5f1bc` | Translated using Weblate (Chinese (Traditional Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hant/ |
| `3cf3e8a` | Translated using Weblate (Chinese (Traditional Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hant/ |
| `abe2c7e` | Translated using Weblate (Chinese (Traditional Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hant/ |
| `41da503` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `dc12308` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `7435f29` | Update dependency postcss-preset-env to v11 |
| `1ef586b` | Update dependency axios to v1.20.0 [SECURITY] |
| `df5675b` | Update dependency react-router-dom to v6.30.6 [SECURITY] |
| `cb30987` | Update dependency markdown-it to v14.3.3 [SECURITY] |
| `89c5bf3` | Translated using Weblate (Danish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/da/ |
| `32587a2` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `51d7729` | Translated using Weblate (Malay) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ms/ |
| `7f34f02` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `b290955` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `4642a7d` | Remove window.ApiClient usages |
| `16ea6ef` | Remove ApiClient global usages |
| `0878e33` | Translated using Weblate (Turkish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/tr/ |
| `23a35c9` | Add proper init error handling |
| `5ab0379` | Merge pull request #8665 from jellyfin/renovate/jellyfin-sdk-0.x |
| `8d73543` | Update import for AuthenticationInfoDto |
| `6cfbc67` | Update dependency @jellyfin/sdk to v0.0.0-unstable.202610230344 |
| `0c363cb` | Translated using Weblate (Estonian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/et/ |
| `b813c0b` | Translated using Weblate (Estonian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/et/ |
| `17aae05` | Replace isRelativeDay with date-fns isYesterday (#8286) |
| `65bd97a` | Backport pull request #8558 from jellyfin-web/release-12.z |
| `427b14b` | Backport pull request #8650 from jellyfin-web/release-12.z |
| `651076a` | Backport pull request #8649 from jellyfin-web/release-12.z |
| `eb4e71f` | Backport pull request #8644 from jellyfin-web/release-12.z |
| `f34f455` | Backport pull request #8537 from jellyfin-web/release-12.z |
| `3658ea4` | Backport pull request #8347 from jellyfin-web/release-12.z |
| `92f6034` | Add catppuccin latte to config.json |
| `700cede` | ux: right align form dialog buttons |
| `614fa46` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `763b4a3` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `53961ab` | Add catppuccin latte theme |
| `52791ed` | Add catppuccin frappe theme |
| `4d7aafb` | Use catppuccin values for status colors |
| `b6d9559` | Add catppuccin mocha theme |
| `f3735a5` | Refactor base catppuccin theme |
| `9aec03c` | Add catppuccin macchiato theme |
| `d071252` | Cleanup global variables (#8544) |
| `34a0d9b` | Added loading spinner when video is buffering (#7487) |
| `ecc5200` | Added translation using Weblate (Khmer (Central)) |
| `18d42fd` | Merge pull request #8358 from Grinv/use-date-fns-for-week-number |
| `ee8efb4` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `c951c16` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `54c4a54` | Merge pull request #8416 from jellyfin/renovate/hls.js-1.x |
| `92f3374` | Update dependency hls.js to v1.7.3 |
| `9bc6093` | Merge pull request #8586 from jellyfin/renovate/caniuse-lite-1.x |
| `4e4fb81` | Translated using Weblate (Hindi) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hi/ |
| `ab932d9` | Translated using Weblate (Hindi) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hi/ |
| `f21682a` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `fcee5df` | Translated using Weblate (French) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fr/ |
| `5b0ec46` | Translated using Weblate (French) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fr/ |
| `57994d6` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `b131fb7` | Update dependency caniuse-lite to v1.0.30001815 |
| `e7a146f` | Translated using Weblate (French) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fr/ |
| `293be76` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `5fd5c40` | Translated using Weblate (French) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fr/ |
| `e74f66f` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `319dbfc` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `fb9fff4` | Translated using Weblate (Dutch) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/nl/ |
| `fc80bae` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `d93e8b4` | Translated using Weblate (Czech) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/cs/ |
| `3f2e88c` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `66c1c33` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `1e507c5` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `19ecc67` | Backport pull request #8592 from jellyfin-web/release-12.z |
| `6f2d5ee` | Backport pull request #8591 from jellyfin-web/release-12.z |
| `2de4eec` | Backport pull request #8573 from jellyfin-web/release-12.z |
| `40afc1b` | Backport pull request #8570 from jellyfin-web/release-12.z |
| `e474957` | Backport pull request #8568 from jellyfin-web/release-12.z |
| `6433a7a` | Backport pull request #8564 from jellyfin-web/release-12.z |
| `010c897` | Backport pull request #8553 from jellyfin-web/release-12.z |
| `b9d9ea8` | Backport pull request #8412 from jellyfin-web/release-12.z |
| `4ae51bb` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `622bb5a` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `412fb30` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `49144a3` | Translated using Weblate (Tamil) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ta/ |
| `69b2897` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `9e8335f` | Translated using Weblate (Finnish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fi/ |
| `dd6d1d6` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `22cbab0` | Translated using Weblate (Portuguese (Brazil)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/pt_BR/ |
| `f31c048` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `4c6d87e` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `c5b85dd` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `fca925f` | Translated using Weblate (Slovak) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/sk/ |
| `c4c6af0` | Translated using Weblate (Slovak) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/sk/ |
| `0dbac58` | Translated using Weblate (Slovak) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/sk/ |
| `52a0fab` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `0fcb8b3` | Translated using Weblate (English (United States)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/en_US/ |
| `4023d14` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `8bc2772` | Translated using Weblate (Bosnian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/bs/ |
| `efc0260` | Translated using Weblate (Macedonian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/mk/ |
| `3d327e9` | Translated using Weblate (Serbian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/sr/ |
| `13ad81d` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `520d57f` | Translated using Weblate (Slovenian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/sl/ |
| `bb5134f` | Translated using Weblate (Dutch) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/nl/ |
| `08738b2` | Translated using Weblate (Croatian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/hr/ |
| `35e07a4` | Translated using Weblate (Bulgarian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/bg/ |
| `1dd1bed` | Translated using Weblate (Thai) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/th/ |
| `4ce0835` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `1b75f8d` | Translated using Weblate (Thai) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/th/ |
| `b943cff` | Merge pull request #8512 from jellyfin/renovate/pin-dependencies |
| `621a908` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `30c9d9c` | Pin jellyfin/jellyfin-packaging action to f06be4d |
| `7e890e3` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `4e0ec6e` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `e466eb9` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `9c1ae84` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `f15ff0b` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `0e533c2` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `9b4c027` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `778c8f5` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `9227af1` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `c097844` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `140e8f9` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `4e2831e` | modify eslint and webpack config files (#8337) |
| `2015a2a` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `c645525` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `e782a62` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `ab0a46f` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `98db2f0` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `9d7622b` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `96e1baf` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `34a9fd7` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `94c50d4` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `0f02a28` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `f561955` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `facbe2f` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `d94cbdf` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `7445a83` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `755be4e` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `ea0f59d` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `2096bfa` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `6460e54` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `5346302` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `bb5168f` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `4ae0330` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `51c69e7` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `abfa012` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `665655d` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `6cb2d94` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `6c0fb2a` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `e79f2bd` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `9717c8a` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `253f927` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `1b723c4` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `3ab02bf` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `c47897b` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `07535f9` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `2555e5e` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `d5ff08a` | Migrate app entry point to TypeScript |
| `f837903` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `6d2b592` | Backport pull request #8550 from jellyfin-web/release-12.z |
| `f8792e8` | Backport pull request #8533 from jellyfin-web/release-12.z |
| `f75ba69` | Backport pull request #8526 from jellyfin-web/release-12.z |
| `37bf9d2` | Backport pull request #8522 from jellyfin-web/release-12.z |
| `79ed82e` | Backport pull request #8521 from jellyfin-web/release-12.z |
| `a510fba` | Backport pull request #8519 from jellyfin-web/release-12.z |
| `58ee5a4` | Backport pull request #8494 from jellyfin-web/release-12.z |
| `8d232d9` | Backport pull request #8493 from jellyfin-web/release-12.z |
| `b924dc5` | Backport pull request #8487 from jellyfin-web/release-12.z |
| `e1ff80a` | Remove jQuery ($) global |
| `134e6ad` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `02bc79a` | Fix es5 compat import |
| `8e51885` | Fix player source removal |
| `8464271` | Remove Hls global |
| `cae05b1` | Remove jQuery global |
| `802545b` | Remove Events global |
| `b44fb6d` | Remove unused globals |
| `aae78f7` | Remove legacy Windows UWP app global |
| `dfe1d47` | Mark all globals readonly |
| `ea73c8b` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `839563a` | Translated using Weblate (Danish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/da/ |
| `7994fcd` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `5129c78` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `d5b0c9a` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `dd8a312` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `b230145` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `bd3c8e2` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `8a5c9d7` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `120eebb` | Translated using Weblate (Japanese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ja/ |
| `aa08526` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `e0b7c44` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `418705b` | Improve test suite for AdvancedDrawerSection and add renderWithRouter test utility |
| `2e92742` | Update React Testing Library and jest-dom |
| `43eebfe` | Improve test to align with testing-library standards |
| `91a543c` | Adds 100% test coverage to AdvancedDrawerSection.tsx |
| `df2bfb6` | Prepare tests to leverage @testing-library standard |
| `63892cb` | Translated using Weblate (Chinese (Traditional Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hant/ |
| `11b4c1c` | Translated using Weblate (Chinese (Traditional Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hant/ |
| `bc44488` | Translated using Weblate (Chinese (Traditional Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hant/ |
| `1ac54a8` | Translated using Weblate (Chinese (Traditional Han script, Hong Kong)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hant_HK/ |
| `cbc62b6` | Translated using Weblate (Polish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/pl/ |
| `4f4c25e` | Merge pull request #8515 from thornbill/gh-template-updates |
| `1721d54` | Merge pull request #8511 from jellyfin/renovate/jellyfin-sdk-0.x |
| `f75f701` | Update issue and PR templates |
| `b2fea9f` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `e460514` | Update dependency @jellyfin/sdk to v0.0.0-unstable.202609160935 |
| `30aeebd` | Translated using Weblate (Luxembourgish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lb/ |
| `d260766` | Translated using Weblate (Chinese (Traditional Han script, Hong Kong)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hant_HK/ |
| `820c0fa` | Translated using Weblate (Portuguese (Brazil)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/pt_BR/ |
| `ff2ea02` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `4cf96d3` | Translated using Weblate (French) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fr/ |
| `b541889` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `1260988` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `39aba4e` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `0b67b5a` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `6b36cdf` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `8179c64` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `f128087` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `a46ea96` | Translated using Weblate (Chinese (Simplified Han script)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/zh_Hans/ |
| `b240887` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `466a837` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `6eb38f5` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `bdfd315` | Translated using Weblate (Czech) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/cs/ |
| `d777c88` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `d62bf26` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `5ea14b4` | Translated using Weblate (Turkish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/tr/ |
| `3279146` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `1840085` | Translated using Weblate (Turkish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/tr/ |
| `bfd798e` | Translated using Weblate (Belarusian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/be/ |
| `f0f7b22` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `77f7482` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `c553419` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `5c89853` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `425962b` | Translated using Weblate (Russian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ru/ |
| `ab37b7e` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `1e58579` | Backport pull request #8483 from jellyfin-web/release-12.z |
| `2c8c726` | Backport pull request #8470 from jellyfin-web/release-12.z |
| `45c679a` | Translated using Weblate (Luxembourgish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lb/ |
| `d924b44` | Translated using Weblate (Luxembourgish) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lb/ |
| `424fcf9` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `71a9d97` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `23b7be6` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `4e68469` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `6c4965e` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `8001974` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `1fc1d0e` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `27b40d3` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `44d1386` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `ec16835` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `3a400b3` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `937f603` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `7495086` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `e29d88b` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `0880962` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `17103e9` | Translated using Weblate (Czech) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/cs/ |
| `63b6118` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `002bc15` | Translated using Weblate (Urdu (Pakistan)) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/ur_PK/ |
| `7ffe1b0` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `b195d8c` | Backport pull request #8448 from jellyfin-web/release-12.z |
| `0975c97` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `8650ec1` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `ad86819` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `5a2e4f9` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `3bddedd` | Merge pull request #8442 from jellyfin/fix/project-automation-v2 |
| `6b4d340` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `b24b70d` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `e418927` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `06c728c` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `d3368a6` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `7a070d6` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `8abb1a2` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `1bc78c0` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `feac8b2` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `25d1ce4` | add org project automation |
| `12b3189` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `f06a8c1` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `7ef69c1` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `518847a` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `17be1ea` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `9f48a7b` | Translated using Weblate (Faroese) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/fo/ |
| `ca33aff` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `25ea945` | Translated using Weblate (Slovak) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/sk/ |
| `14f315d` | Translated using Weblate (Punjabi) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/pa/ |
| `88db1e6` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `5783c29` | Bump version to 13.0 |
| `511b3d5` | Use date-fns getISOWeek for the week number |
| `5e46390` | migrate BookToc to React component |

</details>

## Routes

Mesure : `src/apps/*/routes/**` et `routes.ts` de la référence à chaque commit, contre `src/lib/router/routes.manifest.json`.

### Ajoutées à la référence (0)

Aucun.

### Retirées de la référence (0)

Aucun.

### Renommées (0)

Aucun.

### Modifiées (même chemin) (0)

Aucun.

### Manifeste `src/lib/router/routes.manifest.json`

- Référence déclarée : `jellyfin/jellyfin-web@0a580ce`
- 68 routes au manifeste.
- Contre le pin : 0 manquante, 0 en trop.
- Contre master : 0 manquante, 0 en trop.

## Membres API

Mesure : `apiClient.*` régénéré depuis `src/` de la référence à chaque commit, contre `parity/api.json`.

Les « références chez nous » comptent les occurrences de `.<membre>` dans notre `src/`.

### Ajoutés à la référence (4)

| Membre | Type | Fichiers appelants |
| --- | --- | --- |
| `getGenres` | method | 3 |
| `getPerson` | method | 1 |
| `getRecordingFolders` | method | 1 |
| `getStudios` | method | 1 |

### Retirés de la référence (13)

| Membre | Type | Fichiers appelants | Références chez nous |
| --- | --- | --- | --- |
| `authenticateUserByName` | method | 1 | 1 |
| `cancelPackageInstallation` | method | 1 | 0 |
| `getAlbumArtists` | method | 1 | 0 |
| `getArtist` | method | 1 | 0 |
| `getArtists` | method | 1 | 1 |
| `getNamedConfiguration` | method | 1 | 10 |
| `getPublicUsers` | method | 1 | 0 |
| `getQuickConnect` | method | 1 | 0 |
| `getRootFolder` | method | 1 | 0 |
| `quickConnect` | method | 1 | 0 |
| `restartServer` | method | 1 | 1 |
| `updateItem` | method | 1 | 2 |
| `updateUserPolicy` | method | 1 | 5 |

### Type modifié (1)

| Membre | Pin | Cible |
| --- | --- | --- |
| `onAuthenticated` | property | method |

### Manifeste `parity/api.json`

- 116 membres au manifeste, 116 au pin mesuré.
- Manquants au manifeste : aucun.
- En trop : aucun.
- Divergents (type ou fichiers) : aucun.

Un membre retiré de la référence sort du périmètre que la référence appelle ; il n’est pas retiré du serveur Jellyfin pour autant.

## Locales

Mesure : `src/strings/*.json` de la référence à chaque commit, contre notre `src/strings`.

### Ajoutées à la référence (1)

| Locale |
| --- |
| `km` |

### Retirées de la référence (0)

Aucun.

### Locales livrées (`src/strings`)

- 108 locales livrées.
- Contre le pin : 0 manquante, 0 en trop.
- Contre master : 1 manquante, 0 en trop.

- À copier depuis la référence (master) : `km`

## Plugins client

Mesure : `config.json.plugins` de la référence à chaque commit, contre `parity/plugins.json`.

### Ajoutés à la référence (0)

Aucun.

### Retirés de la référence (0)

Aucun.

### Renommés (0)

Aucun.

### Modifiés (0)

Aucun.

### Manifeste `parity/plugins.json`

- 15 plugins au manifeste, 15 au pin mesuré.
- Manquants : aucun.
- En trop : aucun.
- Divergents : aucun.

## Fichiers

368 fichiers : 53 ajoutés, 256 modifiés, 45 supprimés, 14 renommés.

- Écrans implémentés : 153
- Autre code : 137
- Bruit (docs, traductions, CI, tests, dépendances) : 78

Légende des statuts : A = ajouté, M = modifié, D = supprimé, R = renommé.

### Écrans implémentés (153)

| Statut | Fichier | Zone |
| --- | --- | --- |
| M | `src/apps/dashboard/components/widgets/ItemCountsWidget.tsx` | dashboard |
| M | `src/apps/dashboard/controllers/livetvtuner.js` | dashboard |
| M | `src/apps/dashboard/features/devices/components/DeviceCard.tsx` | dashboard |
| M | `src/apps/dashboard/features/plugins/api/usePackageInfo.ts` | dashboard |
| M | `src/apps/dashboard/features/sessions/utils/getSessionNowPlayingStreamInfo.ts` | dashboard |
| M | `src/apps/dashboard/features/tasks/components/Task.tsx` | dashboard |
| M | `src/apps/dashboard/features/tasks/components/TaskLastRan.tsx` | dashboard |
| M | `src/apps/dashboard/features/users/api/useAuthProviders.ts` | dashboard |
| M | `src/apps/dashboard/features/users/api/usePasswordResetProviders.ts` | dashboard |
| M | `src/apps/dashboard/features/users/components/Access.tsx` | dashboard |
| M | `src/apps/dashboard/features/users/components/ParentalControl.tsx` | dashboard |
| M | `src/apps/dashboard/routes/branding/index.tsx` | dashboard |
| M | `src/apps/dashboard/routes/devices/index.tsx` | dashboard |
| M | `src/apps/dashboard/routes/index.tsx` | dashboard |
| M | `src/apps/dashboard/routes/keys/index.tsx` | dashboard |
| M | `src/apps/dashboard/routes/libraries/index.tsx` | dashboard |
| M | `src/apps/dashboard/routes/livetv/index.tsx` | dashboard |
| M | `src/apps/dashboard/routes/plugins/index.tsx` | dashboard |
| M | `src/apps/dashboard/routes/plugins/plugin.tsx` | dashboard |
| M | `src/apps/dashboard/routes/tasks/task.tsx` | dashboard |
| M | `src/apps/dashboard/routes/users/edit.tsx` | dashboard |
| M | `src/apps/legacy/controllers/edititemmetadata.js` | écrans |
| M | `src/apps/legacy/controllers/favorites.js` | écrans |
| M | `src/apps/legacy/controllers/itemDetails/index.js` | écrans |
| M | `src/apps/legacy/controllers/list.js` | écrans |
| M | `src/apps/legacy/controllers/livetv/livetvchannels.js` | écrans |
| M | `src/apps/legacy/controllers/livetv/livetvguide.js` | écrans |
| M | `src/apps/legacy/controllers/livetv/livetvrecordings.js` | écrans |
| M | `src/apps/legacy/controllers/livetv/livetvschedule.js` | écrans |
| M | `src/apps/legacy/controllers/livetv/livetvseriestimers.js` | écrans |
| M | `src/apps/legacy/controllers/livetv/livetvsuggested.js` | écrans |
| M | `src/apps/legacy/controllers/movies/moviecollections.js` | écrans |
| M | `src/apps/legacy/controllers/movies/moviegenres.js` | écrans |
| M | `src/apps/legacy/controllers/movies/movies.js` | écrans |
| M | `src/apps/legacy/controllers/movies/moviesrecommended.js` | écrans |
| M | `src/apps/legacy/controllers/music/musicalbums.js` | écrans |
| M | `src/apps/legacy/controllers/music/musicartists.js` | écrans |
| M | `src/apps/legacy/controllers/music/musicgenres.js` | écrans |
| M | `src/apps/legacy/controllers/music/musicplaylists.js` | écrans |
| M | `src/apps/legacy/controllers/music/musicrecommended.js` | écrans |
| M | `src/apps/legacy/controllers/music/songs.js` | écrans |
| M | `src/apps/legacy/controllers/playback/video/index.js` | écrans |
| M | `src/apps/legacy/controllers/session/login/index.js` | écrans |
| M | `src/apps/legacy/controllers/session/resetPassword/index.js` | écrans |
| M | `src/apps/legacy/controllers/shows/episodes.js` | écrans |
| M | `src/apps/legacy/controllers/shows/tvgenres.js` | écrans |
| M | `src/apps/legacy/controllers/shows/tvrecommended.js` | écrans |
| M | `src/apps/legacy/controllers/shows/tvshows.js` | écrans |
| M | `src/apps/legacy/controllers/shows/tvstudios.js` | écrans |
| M | `src/apps/legacy/controllers/shows/tvupcoming.js` | écrans |
| M | `src/apps/legacy/controllers/user/display/index.js` | écrans |
| M | `src/apps/legacy/controllers/user/home/index.js` | écrans |
| M | `src/apps/legacy/controllers/user/playback/index.js` | écrans |
| M | `src/apps/legacy/controllers/user/subtitles/index.js` | écrans |
| M | `src/apps/legacy/features/playback/utils/mediaSegmentManager.ts` | lecture |
| D | `src/apps/legacy/features/search/api/useArtistsSearch.ts` | écrans |
| M | `src/apps/legacy/features/search/api/usePeopleSearch.ts` | écrans |
| M | `src/apps/legacy/features/search/api/useSearchItems.ts` | écrans |
| M | `src/apps/legacy/routes/session/forgotPassword/index.tsx` | routes |
| M | `src/apps/legacy/routes/user/settings/index.tsx` | routes |
| M | `src/apps/legacy/routes/user/userprofile.tsx` | routes |
| M | `src/apps/modern/components/AppToolbar/menus/RemotePlayMenu.tsx` | écrans |
| M | `src/apps/modern/components/AppToolbar/menus/SyncPlayMenu.tsx` | écrans |
| M | `src/apps/modern/components/AppToolbar/RemotePlayButton.tsx` | écrans |
| D | `src/apps/modern/features/details/components/buttons/CancelSeriesTimerButton.tsx` | écrans |
| D | `src/apps/modern/features/details/components/buttons/CancelTimerButton.tsx` | écrans |
| D | `src/apps/modern/features/details/components/buttons/DownloadButton.tsx` | écrans |
| D | `src/apps/modern/features/details/components/buttons/InstantMixButton.tsx` | écrans |
| D | `src/apps/modern/features/details/components/buttons/MoreCommandsButton.tsx` | écrans |
| D | `src/apps/modern/features/details/components/buttons/PlayOrResumeButton.tsx` | écrans |
| D | `src/apps/modern/features/details/components/buttons/PlayTrailerButton.tsx` | écrans |
| D | `src/apps/modern/features/details/components/buttons/ShuffleButton.tsx` | écrans |
| D | `src/apps/modern/features/details/components/buttons/SplitVersionsButton.tsx` | écrans |
| D | `src/apps/modern/features/details/hooks/api/useGetItemByType.ts` | écrans |
| M | `src/apps/modern/features/libraries/components/AlphabetPicker.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/filter/FilterButton.tsx` | écrans |
| A | `src/apps/modern/features/libraries/components/filter/FiltersPersonKinds.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/filter/FiltersStatus.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/GenresSectionContainer.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/GuideView.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/ItemsView.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/LibraryToolbar.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/LibraryViewMenu.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/NewCollectionButton.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/NewPlaylistButton.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/ProgramsSectionView.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/SortButton.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/SuggestionsSectionView.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/UpcomingView.tsx` | écrans |
| M | `src/apps/modern/features/libraries/components/ViewSettingsButton.tsx` | écrans |
| M | `src/apps/modern/features/libraries/constants/libraryRoutes.ts` | écrans |
| A | `src/apps/modern/features/libraries/constants/personKinds.ts` | écrans |
| M | `src/apps/modern/features/libraries/constants/views/movies.ts` | écrans |
| M | `src/apps/modern/features/libraries/constants/views/tvshows.ts` | écrans |
| A | `src/apps/modern/features/libraries/hooks/api/useItems.ts` | écrans |
| A | `src/apps/modern/features/libraries/hooks/api/useItemsViewByType.ts` | écrans |
| A | `src/apps/modern/features/libraries/hooks/api/useMovePlaylistItem.ts` | écrans |
| A | `src/apps/modern/features/libraries/hooks/api/useQueryFilters.ts` | écrans |
| A | `src/apps/modern/features/libraries/hooks/api/useQueryFiltersLegacy.ts` | écrans |
| A | `src/apps/modern/features/libraries/hooks/api/useSections.ts` | écrans |
| A | `src/apps/modern/features/libraries/hooks/api/useStudios.ts` | écrans |
| A | `src/apps/modern/features/libraries/hooks/api/useTimers.ts` | écrans |
| A | `src/apps/modern/features/libraries/hooks/api/useToggleFavorite.ts` | écrans |
| A | `src/apps/modern/features/libraries/hooks/api/useTogglePlayed.ts` | écrans |
| M | `src/apps/modern/features/libraries/hooks/useLibrary.tsx` | écrans |
| M | `src/apps/modern/features/libraries/utils/upcomingEpisodes.ts` | écrans |
| M | `src/apps/modern/features/preferences/hooks/useDisplaySettings.ts` | écrans |
| M | `src/apps/modern/routes/home.tsx` | routes |
| M | `src/components/homesections/homesections.js` | home sections |
| M | `src/components/homesections/sections/activeRecordings.ts` | home sections |
| M | `src/components/homesections/sections/liveTv.ts` | home sections |
| M | `src/components/homesections/sections/nextUp.ts` | home sections |
| M | `src/components/homesections/sections/recentlyAdded.ts` | home sections |
| M | `src/components/homesections/sections/resume.ts` | home sections |
| M | `src/components/playback/displayMirrorManager.ts` | lecture |
| M | `src/components/playback/playbackmanager.js` | lecture |
| D | `src/components/playback/playmethodhelper.js` | lecture |
| A | `src/components/playback/playMethodHelper.ts` | lecture |
| M | `src/components/playback/skipsegment.ts` | lecture |
| M | `src/components/router/appRouter.js` | layout |
| M | `src/components/slideshow/slideshow.js` | écrans |
| M | `src/components/themeMediaPlayer.js` | lecture |
| M | `src/plugins/bookPlayer/BookOsd/BookOsd.tsx` | lecture |
| A | `src/plugins/bookPlayer/BookToc/BookToc.scss` | lecture |
| A | `src/plugins/bookPlayer/BookToc/BookToc.tsx` | lecture |
| M | `src/plugins/bookPlayer/plugin.js` | lecture |
| D | `src/plugins/bookPlayer/tableOfContents.js` | lecture |
| M | `src/plugins/bookPlayer/template.html` | lecture |
| R | `src/plugins/chromecastPlayer/castSenderApi.js` → `src/plugins/chromecastPlayer/castSenderApi.ts` | lecture |
| M | `src/plugins/chromecastPlayer/plugin.js` | lecture |
| M | `src/plugins/comicsPlayer/plugin.js` | lecture |
| M | `src/plugins/experimentalWarnings/plugin.js` | lecture |
| M | `src/plugins/htmlAudioPlayer/plugin.js` | lecture |
| M | `src/plugins/htmlVideoPlayer/plugin.js` | lecture |
| M | `src/plugins/syncPlay/core/Controller.js` | lecture |
| D | `src/plugins/syncPlay/core/Helper.js` | lecture |
| A | `src/plugins/syncPlay/core/Helper.ts` | lecture |
| R | `src/plugins/syncPlay/core/players/GenericPlayer.js` → `src/plugins/syncPlay/core/players/GenericPlayer.ts` | lecture |
| M | `src/plugins/syncPlay/core/QueueCore.js` | lecture |
| M | `src/scripts/libraryMenu.js` | layout |
| A | `src/themes/_catppuccin/_theme.scss` | layout |
| A | `src/themes/_catppuccin/theme.ts` | layout |
| A | `src/themes/catppuccin-frappe/index.ts` | layout |
| A | `src/themes/catppuccin-frappe/theme.scss` | layout |
| A | `src/themes/catppuccin-latte/index.ts` | layout |
| A | `src/themes/catppuccin-latte/theme.scss` | layout |
| A | `src/themes/catppuccin-macchiato/index.ts` | layout |
| A | `src/themes/catppuccin-macchiato/theme.scss` | layout |
| A | `src/themes/catppuccin-mocha/index.ts` | layout |
| A | `src/themes/catppuccin-mocha/theme.scss` | layout |
| M | `src/themes/index.ts` | layout |
| M | `src/themes/styles.d.ts` | layout |
| M | `src/utils/dashboard.js` | dashboard |

### Autre code (137)

| Statut | Fichier | Zone |
| --- | --- | --- |
| M | `.escheckrc` | code |
| M | `src/components/cardbuilder/Card/cardHelper.ts` | code |
| M | `src/components/channelMapper/channelMapper.js` | code |
| M | `src/components/collectionEditor/collectionEditor.js` | code |
| A | `src/components/common/Grid.tsx` | code |
| A | `src/components/common/ItemsScroller.tsx` | code |
| M | `src/components/common/SectionContainer.tsx` | code |
| M | `src/components/dashboard/users/UserCardBox.tsx` | code |
| M | `src/components/dashboard/users/UserPasswordForm.tsx` | code |
| M | `src/components/directorybrowser/directorybrowser.js` | code |
| M | `src/components/displaySettings/displaySettings.js` | code |
| M | `src/components/favoriteitems.js` | code |
| M | `src/components/filterdialog/filterdialog.js` | code |
| M | `src/components/formdialog.scss` | code |
| D | `src/components/groupedcards.js` | code |
| M | `src/components/homeScreenSettings/homeScreenSettings.js` | code |
| M | `src/components/htmlMediaHelper.js` | code |
| M | `src/components/imageUploader/imageUploader.js` | code |
| M | `src/components/indicators/useIndicator.tsx` | code |
| M | `src/components/itemContextMenu.js` | code |
| M | `src/components/itemidentifier/itemidentifier.js` | code |
| R | `src/components/lazyLoader/lazyLoaderIntersectionObserver.js` → `src/components/lazyLoader/lazyLoaderIntersectionObserver.ts` | code |
| M | `src/components/libraryoptionseditor/libraryoptionseditor.js` | code |
| M | `src/components/libraryoptionseditor/libraryoptionseditor.template.html` | code |
| D | `src/components/mediainfo/MediaInfoStats.tsx` | code |
| D | `src/components/mediainfo/SecondaryMediaInfo.tsx` | code |
| M | `src/components/mediainfo/StarIcons.tsx` | code |
| D | `src/components/mediainfo/useMediaInfoStats.tsx` | code |
| M | `src/components/mediainfo/usePrimaryMediaInfo.tsx` | code |
| D | `src/components/mediainfo/useSecondaryMediaInfo.tsx` | code |
| M | `src/components/mediaLibraryCreator/mediaLibraryCreator.js` | code |
| M | `src/components/mediaLibraryEditor/mediaLibraryEditor.js` | code |
| M | `src/components/metadataEditor/metadataEditor.js` | code |
| M | `src/components/metadataEditor/metadataEditor.template.html` | code |
| M | `src/components/multiSelect/multiSelect.js` | code |
| M | `src/components/notifications/notifications.js` | code |
| M | `src/components/playerstats/playerstats.js` | code |
| M | `src/components/playlisteditor/playlisteditor.ts` | code |
| M | `src/components/recordingcreator/recordingfields.js` | code |
| M | `src/components/remotecontrol/remotecontrol.js` | code |
| D | `src/components/sanitizeFilename.js` | code |
| M | `src/components/ServerContentPage.tsx` | code |
| M | `src/components/subtitleeditor/subtitleeditor.js` | code |
| M | `src/components/toolbar/AppUserMenu.tsx` | code |
| M | `src/components/tunerPicker.js` | code |
| M | `src/components/tvproviders/schedulesdirect.js` | code |
| M | `src/components/tvproviders/xmltv.js` | code |
| M | `src/components/UserAvatar.tsx` | code |
| D | `src/components/userdatabuttons/userdatabuttons.js` | code |
| D | `src/components/userdatabuttons/userdatabuttons.scss` | code |
| M | `src/components/viewContainer.js` | code |
| M | `src/components/viewManager/viewManager.js` | code |
| M | `src/config.json` | code |
| A | `src/constants/configurationKey.ts` | code |
| A | `src/constants/domError.ts` | code |
| M | `src/elements/emby-itemscontainer/emby-itemscontainer.js` | code |
| M | `src/elements/emby-itemscontainer/ItemsContainer.tsx` | code |
| M | `src/elements/emby-playstatebutton/PlayedButton.tsx` | code |
| M | `src/elements/emby-progressbar/AutoTimeProgressBar.tsx` | code |
| M | `src/elements/emby-ratingbutton/FavoriteButton.tsx` | code |
| D | `src/elements/emby-scrollbuttons/ScrollButtons.tsx` | code |
| D | `src/elements/emby-scroller/Scroller.tsx` | code |
| D | `src/elements/ItemsScrollerContainerElement.tsx` | code |
| M | `src/global.d.ts` | code |
| D | `src/hooks/api/libraryHooks/index.ts` | code |
| D | `src/hooks/api/libraryHooks/useGetDownload.ts` | code |
| D | `src/hooks/api/liveTvHooks/index.ts` | code |
| D | `src/hooks/api/liveTvHooks/useCancelSeriesTimer.ts` | code |
| D | `src/hooks/api/liveTvHooks/useCancelTimer.ts` | code |
| D | `src/hooks/api/liveTvHooks/useGetChannel.ts` | code |
| D | `src/hooks/api/liveTvHooks/useGetSeriesTimer.ts` | code |
| D | `src/hooks/api/liveTvHooks/useGetTimer.ts` | code |
| A | `src/hooks/api/usePublicUsers.ts` | code |
| D | `src/hooks/api/videosHooks/index.ts` | code |
| D | `src/hooks/api/videosHooks/useDeleteAlternateSources.ts` | code |
| M | `src/hooks/useApi.tsx` | code |
| D | `src/hooks/useFetchItems.ts` | code |
| M | `src/hooks/useLocale.tsx` | code |
| M | `src/hooks/useQuickConnect.ts` | code |
| M | `src/hooks/useUserSettings.tsx` | code |
| D | `src/index.d.ts` | code |
| D | `src/index.jsx` | code |
| A | `src/index.ts` | code |
| M | `src/lib/jellyfin-apiclient/connectionManager.js` | code |
| M | `src/lib/jellyfin-apiclient/ServerConnections.js` | code |
| R | `src/utils/jellyfin-apiclient/backdropImage.ts` → `src/lib/jellyfin-apiclient/utils/backdropImage.ts` | code |
| R | `src/utils/jellyfin-apiclient/compat.ts` → `src/lib/jellyfin-apiclient/utils/compat.ts` | code |
| R | `src/utils/jellyfin-apiclient/createApiClient.ts` → `src/lib/jellyfin-apiclient/utils/createApiClient.ts` | code |
| A | `src/lib/jellyfin-apiclient/utils/getItems.ts` | code |
| A | `src/lib/jellyfin-apiclient/utils/legacyItemsQuery.ts` | code |
| R | `src/lib/legacy/domParserTextHtml.js` → `src/lib/legacy/domParserTextHtml.ts` | code |
| R | `src/lib/legacy/elementAppendPrepend.js` → `src/lib/legacy/elementAppendPrepend.ts` | code |
| R | `src/lib/legacy/focusPreventScroll.js` → `src/lib/legacy/focusPreventScroll.ts` | code |
| D | `src/lib/legacy/htmlMediaElement.js` | code |
| A | `src/lib/legacy/htmlMediaElement.ts` | code |
| R | `src/lib/legacy/keyboardEvent.js` → `src/lib/legacy/keyboardEvent.ts` | code |
| D | `src/lib/legacy/mediaQueryList.js` | code |
| A | `src/lib/legacy/mediaQueryList.ts` | code |
| R | `src/lib/legacy/patchHeaders.js` → `src/lib/legacy/patchHeaders.ts` | code |
| R | `src/lib/legacy/vendorStyles.js` → `src/lib/legacy/vendorStyles.ts` | code |
| M | `src/lib/scroller/index.js` | code |
| M | `src/scripts/autoBackdrops.js` | code |
| M | `src/scripts/browser.d.ts` | code |
| M | `src/scripts/browser.js` | code |
| M | `src/scripts/browserDeviceProfile.js` | code |
| M | `src/scripts/clipboard.js` | code |
| M | `src/scripts/datetime.js` | code |
| M | `src/scripts/deleteHelper.js` | code |
| M | `src/scripts/editorsidebar.js` | code |
| M | `src/scripts/itemsByName.js` | code |
| M | `src/scripts/keyboardNavigation.js` | code |
| M | `src/scripts/libraryBrowser.js` | code |
| M | `src/scripts/playlistViewer.js` | code |
| A | `src/scripts/settings/types/webSettings.d.ts` | code |
| M | `src/scripts/settings/userSettings.js` | code |
| R | `src/scripts/shell.js` → `src/scripts/shell.ts` | code |
| D | `src/serviceworker.js` | code |
| A | `src/test/renderWithRouter.tsx` | code |
| A | `src/test/setup.ts` | code |
| A | `src/types/assets.d.ts` | code |
| D | `src/types/base/common/shared/types.ts` | code |
| M | `src/types/cardOptions.ts` | code |
| M | `src/types/dataAttributes.ts` | code |
| M | `src/types/library.ts` | code |
| M | `src/types/libraryTab.ts` | code |
| A | `src/types/nullable.ts` | code |
| M | `src/types/playOptions.ts` | code |
| M | `src/utils/array.ts` | code |
| D | `src/utils/dom.js` | code |
| A | `src/utils/dom.ts` | code |
| M | `src/utils/events.ts` | code |
| R | `src/utils/fetch.js` → `src/utils/fetch.ts` | code |
| M | `src/utils/file.ts` | code |
| D | `src/utils/jellyfin-apiclient/getItems.ts` | code |
| A | `src/utils/remoteSearch.ts` | code |
| D | `src/utils/sdk/authentication-api.ts` | code |
| A | `src/utils/serviceWorker.ts` | code |

### Bruit (docs, traductions, CI) (78)

| Statut | Fichier | Zone |
| --- | --- | --- |
| M | `.github/ISSUE_TEMPLATE/1-bug-report.yml` | CI |
| M | `.github/pull_request_template.md` | docs |
| M | `.github/workflows/__codeql.yml` | CI |
| M | `.github/workflows/__deploy.yml` | CI |
| M | `.github/workflows/__package.yml` | CI |
| M | `.github/workflows/__quality_checks.yml` | CI |
| A | `.github/workflows/project-automation.yml` | CI |
| M | `.github/workflows/pull_request.yml` | CI |
| M | `.github/workflows/schedule.yml` | CI |
| M | `CONTRIBUTORS.md` | docs |
| M | `eslint.config.mjs` | build |
| M | `package-lock.json` | dépendances |
| M | `package.json` | dépendances |
| A | `src/apps/dashboard/components/drawer/sections/AdvancedDrawerSection.test.tsx` | tests |
| A | `src/lib/jellyfin-apiclient/utils/getItems.test.ts` | tests |
| A | `src/lib/jellyfin-apiclient/utils/legacyItemsQuery.test.ts` | tests |
| M | `src/strings/ar.json` | traductions |
| M | `src/strings/be-by.json` | traductions |
| M | `src/strings/bg-bg.json` | traductions |
| M | `src/strings/bs.json` | traductions |
| M | `src/strings/ca.json` | traductions |
| M | `src/strings/cs.json` | traductions |
| M | `src/strings/da.json` | traductions |
| M | `src/strings/de.json` | traductions |
| M | `src/strings/el.json` | traductions |
| M | `src/strings/en_US.json` | traductions |
| M | `src/strings/en-gb.json` | traductions |
| M | `src/strings/en-us.json` | traductions |
| M | `src/strings/es.json` | traductions |
| M | `src/strings/et.json` | traductions |
| M | `src/strings/fi.json` | traductions |
| M | `src/strings/fo.json` | traductions |
| M | `src/strings/fr-ca.json` | traductions |
| M | `src/strings/fr.json` | traductions |
| M | `src/strings/gl.json` | traductions |
| M | `src/strings/hi-in.json` | traductions |
| M | `src/strings/hr.json` | traductions |
| M | `src/strings/hu.json` | traductions |
| M | `src/strings/hy.json` | traductions |
| M | `src/strings/id.json` | traductions |
| M | `src/strings/it.json` | traductions |
| M | `src/strings/ja.json` | traductions |
| M | `src/strings/ka.json` | traductions |
| A | `src/strings/km.json` | traductions |
| M | `src/strings/lb.json` | traductions |
| M | `src/strings/lt-lt.json` | traductions |
| M | `src/strings/lv.json` | traductions |
| M | `src/strings/mk.json` | traductions |
| M | `src/strings/ms.json` | traductions |
| M | `src/strings/nl.json` | traductions |
| M | `src/strings/pa.json` | traductions |
| M | `src/strings/pl.json` | traductions |
| M | `src/strings/pt-br.json` | traductions |
| M | `src/strings/ro.json` | traductions |
| M | `src/strings/ru.json` | traductions |
| M | `src/strings/sk.json` | traductions |
| M | `src/strings/sl-si.json` | traductions |
| M | `src/strings/sr.json` | traductions |
| M | `src/strings/sv.json` | traductions |
| M | `src/strings/sw.json` | traductions |
| M | `src/strings/ta.json` | traductions |
| M | `src/strings/th.json` | traductions |
| M | `src/strings/tr.json` | traductions |
| M | `src/strings/uk.json` | traductions |
| M | `src/strings/ur_PK.json` | traductions |
| M | `src/strings/vi.json` | traductions |
| M | `src/strings/zh-cn.json` | traductions |
| M | `src/strings/zh-hk.json` | traductions |
| M | `src/strings/zh-tw.json` | traductions |
| A | `src/test/renderWithRouter.test.tsx` | tests |
| A | `src/utils/array.test.ts` | tests |
| M | `src/utils/events.test.ts` | tests |
| A | `src/utils/fetch.test.ts` | tests |
| A | `src/utils/serviceWorker.test.ts` | tests |
| M | `tsconfig.json` | build |
| M | `vite.config.ts` | build |
| M | `webpack.common.js` | build |
| M | `webpack.prod.js` | build |

## Limites

- La mesure lit les sources à deux commits sans les compiler : un membre API fourni par le SDK mais jamais appelé dans `src/` n’apparaît pas.
- Le classement des fichiers est une heuristique de chemin. Un utilitaire partagé (`src/scripts/*`, `src/elements/*`) peut impacter un écran sans être classé « écran ».
- `parity/api.json` décrit ce que la référence appelle, pas la surface du serveur : un membre retiré ici peut rester disponible côté Jellyfin.
- Le rapport est lié au couple de commits : il est périmé dès que `master` avance. `--check` échoue alors volontairement.
- Hors ligne, `--offline` mesure sur les refs locales ; si le cache est superficiel, le script tente de l’approfondir au lieu de mentir sur le nombre de commits.
- Depuis la politique « on épingle les releases », le pin est souvent un tag de branche `release-x.y` : il n’est pas un ancêtre de master. Le delta est alors une comparaison à deux points, pas une liste de commits « en avance ».
