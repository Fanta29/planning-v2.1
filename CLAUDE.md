# CLAUDE.md — Planning (PWA de calendrier personnel)

Lis ce fichier en entier avant toute modification.

**La V2 est terminée (V2.2 en production le 2026-12-06). La prochaine version est la V3.**
Lis ensuite `docs/HISTORIQUE-V2.md` : passage de relais de la session V2 (état de la
production, retour arrière, ce qui n'a pas été vérifié, savoir-faire Vercel, préférences).

## Contexte

- App « Planning » : calendrier personnel piloté en langage naturel. React 18 + Vite 5, PWA
  (vite-plugin-pwa), déployée sur Vercel depuis GitHub (`Fanta29/planning-v2.1`).
- Version en production : **V2.2** (publiée le 2026-12-06). Avant : V2.1.1 (+ bouton d'export).
- L'utilisateur est interne en médecine, peu expérimenté en code : expliquer simplement,
  sans jargon, et donner les manipulations hors code (Vercel, GitHub, AI Studio, iPhone)
  étape par étape, avec l'endroit exact où cliquer, puis attendre sa confirmation.
- Vision produit : l'app démarre vide ; chaque utilisateur définit tout en langage naturel
  (catégories, couleurs, règles récurrentes).
- **Principe central : le code comprend d'abord, l'IA (Gemini) n'est appelée qu'en dernier recours.**

## Règles de travail

1. Ne jamais pousser sur `main`. Travailler sur la branche de développement (session
   actuelle : `claude/planning-v3-69125`). Vercel crée une preview à chaque push ;
   l'utilisateur teste sur iPhone.
2. **Mise en production (décision de l'utilisateur, 2026-12-21) : ne plus lui demander « fusionne ».**
   Dès qu'il valide un changement sur la preview, fusionner (avance rapide de `main`) et vérifier
   la production soi-même. Exception : un changement du format des données ou une étape risquée
   pour ses données (migration, V3/Supabase) → rappeler la sauvegarde et attendre son accord.
3. Commits petits, un sujet par commit.
4. Ne jamais casser les données existantes (clé localStorage `planning_state_v21`). Tout
   changement de format = migration qui conserve catégories, règles, exceptions, notes.
5. S'arrêter après chaque étape : dire ce qui a été fait et quoi vérifier.
6. **Vercel : faire soi-même toutes les vérifications et manipulations via le connecteur
   Vercel** (variables d'environnement, déploiements, protection, logs). Ne demander à
   l'utilisateur d'agir que pour ce qui se fait sur son iPhone.
7. **Pour faire tester : donner directement un lien de partage de la preview** (outil
   `get_access_to_vercel_url`, valable ~23 h ; les previews sont protégées par Vercel
   Authentication). Adresse stable de la branche :
   `planning-v2-1-git-claude-planning-v3-69125-fanta29-s-projects.vercel.app`.
   Projet Vercel : `planning-v2-1` (`prj_uI9E3wkpDEDsykDv48uKQQzbAHRC`). Ne pas passer
   `teamId` aux outils Vercel : les appels sans `teamId` fonctionnent.
8. La preview a une autre adresse que la production : elle ne voit pas les données de
   l'utilisateur. Pour tester sur ses vraies données : export JSON depuis l'app habituelle,
   import sur la preview (Réglages → Données).

### Checklist avant une mise en production risquée pour les données (migration, V3)

1. Prévenir l'utilisateur que la V2.2 paraît prête.
2. Confirmer, preuves à l'appui (tests), que ses données de production — catégories,
   règles (avec exceptions), vacances, événements, notes, réglages — seront conservées.
3. Lui faire tester la migration sur la preview avec ses vraies données importées.
4. Lui rappeler de faire un **export de sauvegarde depuis son app habituelle juste avant
   de fusionner**.
5. Fusionner seulement après son accord explicite (pour ces cas-là uniquement).

## Architecture (état V2.2 en cours)

```
api/parse.js        Vercel Function : appelle Gemini avec GEMINI_API_KEY (clé côté serveur uniquement)
src/main.jsx        point d'entrée React
src/App.jsx         toute l'interface + logique calendrier
src/lib/parser.js   parser natif (sans IA) — tests : src/lib/parser.test.js (npm test)
src/lib/actions.js  application des actions (parser et IA), fonction pure
src/lib/dates.js    fonctions de dates
src/lib/storage.js  SEUL point de contact avec la persistance (localStorage aujourd'hui)
src/lib/perf.js     mesures de vitesse en mémoire (Réglages → Diagnostic de vitesse)
vercel.json         région des fonctions : cdg1 (Paris)
vite.config.js      PWA : precache de l'app shell, AUCUN runtimeCaching
```

Flux d'une phrase : saisie (footer) → `handleSubmit` → `callAI` (POST `/api/parse` avec la
phrase, les catégories, la date du jour) → Gemini renvoie `{ actions[], feedback }` →
`applyActions(state, actions)` produit le nouvel état → `setState` → sauvegarde
(`saveState`) → la grille (`MonthGrid`) recalcule les cases du mois via `getDayContent`.

Modèle de données (`planning_state_v21`) :
- `categories[]` : `{ id, name, pillColor, cellColor, kind: work|vacation|neutral, subkind: stage|regular|garde|null }`
- `recurringRules[]` : `{ id, categoryId, weekdays[0=lundi..6], startDate, endDate, exceptions[], pillColor?, cellColor? }`
- `events[]` : `{ id, categoryId, label, startDate, endDate, pillColor?, cellColor? }` (dates
  `AAAA-MM-JJ`, pas d'heure ; couleur facultative propre à l'événement)
- `dayNotes[]` : `{ id, date, text }`
- `backgrounds[]` : `{ id, color, weekdays[]|null, startDate, endDate, exceptions[] }` (fonds de
  case ; absent des anciennes données → liste vide)
- `settings` : `{ vacationPeriod: 'civil'|'university'|{startDay,startMonth,startYear?,endDay,endMonth,endYear?}, theme }`
  (période de décompte commune aux vacances, stages et travail ; sans année = revient chaque année)

## Décisions prises (ne pas rouvrir)

- Pas de sélecteur de modèle IA dans l'interface.
- Pas de `runtimeCaching` dans le Service Worker (il rejouait des appels API et brûlait le
  quota). Ne jamais mettre en cache les appels `/api/*`.
- Pas de LLM local (WebLLM, Transformers.js) : trop lourd, WebGPU insuffisant, qualité faible.
- Décompte des vacances : année civile par défaut, configurable dans les réglages. **Ne comptent
  pas : samedis, dimanches, jours fériés** (décision du 2026-12-21) ; un jour couvert par deux
  périodes de vacances compte une fois. Seules les cases décomptées sont colorées en vacances
  (pas les samedis, dimanches, fériés ; pas de pastille vacances ces jours-là).
- La couleur est toujours choisie par l'utilisateur. Le comportement (travail / vacances /
  neutre) est déduit des mots, jamais de la couleur.
- Comportements à préserver : badges travail masqués pendant les vacances ; « X en vacances »
  sur une catégorie existante ajoute des exceptions à sa règle récurrente (pas de vacances
  perso) ; message « Rien trouvé » si une action échoue.
- **Le parser ne devine jamais** : s'il hésite ou s'il manque une pièce, il pose une question
  courte (« Quel événement et quelle date ? », « Quelle date pour « inscription » ? »,
  « Quelles dates pour les vacances ? »). Ce principe vaut partout.
- **Objectif** : le parser comprend tout ; l'IA ne sert qu'en tout dernier recours. Pour
  chaque nouveau type de phrase complexe : proposer d'abord les phrases et le résultat
  attendu sous forme de tests, les faire valider par l'utilisateur, puis coder.
- **Couleurs (règle définitive, pour toutes les catégories)** : chaque type d'événement garde
  la couleur avec laquelle il a été créé ; sans couleur, un nouvel événement reprend cette
  couleur. Une couleur donnée pour un type existant (« mercredi en rouge foot ») s'applique
  uniquement à cet événement-là (champ `pillColor`/`cellColor` de l'événement ou de la règle) ;
  elle ne modifie jamais le type, ni les événements déjà créés, ni les règles existantes.
  Changer la couleur d'un type pour de bon (« mets le stage en bleu ») : message « Changer une
  couleur n'est pas encore possible » (voir « Idées pour plus tard »). Vaut pour le parser
  et pour l'IA.
- **Le parser comprend toutes les façons naturelles de dire une même chose** : majuscules,
  accents ou non, abréviations, tirets ou non (week-end / weekend / WE / w-e…).
- **« sauf »** et équivalents (à part, a part, excepté, hormis, mis à part, en dehors de) :
  dates, périodes, jours ou week-end exclus. Sur une règle existante identique, on ajoute
  l'exception au lieu de créer une 2e règle.
- **Jours** : « tous les jours » / « chaque jour » = 7 jours ; « en semaine » = lundi →
  vendredi ; « tous les week-ends » = samedi + dimanche ; « sauf le week-end » (et variantes)
  retire samedi et dimanche ; « du lundi au vendredi » = règle.
- **« pas de foot le 23/10 »** : retire uniquement cette occurrence (exception sur la règle,
  ou suppression de l'événement ponctuel) ; si rien ce jour-là, message.
- **Plusieurs dates dans une phrase** : un événement par date ; « le 12 et le 13 » sans mois
  = prochaine occurrence de ces jours (aujourd'hui inclus).
- **« X en vacances »** : X inconnu, ou catégorie sans règle récurrente → question, rien
  n'est retiré.
- **Maître de stage absent (M1–M6, validé le 2026-12-21)** : « Goff (est/sera) en vacances / absent(e) /
  en congé(s) du … » → la catégorie dont le nom contient « Goff » est suspendue (exceptions), ce ne
  sont pas les vacances de l'utilisateur ; plusieurs catégories → « Lequel : A ou B ? » ; inconnu →
  question. « mon maître de stage est en vacances du … » sans nom → le seul stage actif ces jours-là
  (plusieurs → « Quel stage : … ? », aucun → message). « stage Goff » = « stages Goff ».
- **Fond de case** : « en fond vert les lundis » colore le fond des cases des jours concernés
  (liste `backgrounds`), comme les vacances perso. Ce n'est ni une catégorie ni une pastille.
- **Garde, astreinte** : travail (décomptées), sous-type `garde`, mais ce sont des
  exceptions : les vacances ne les suppriment pas et ne les masquent pas (elles restent
  visibles et comptées), et elles ne sont pas exclues des jours fériés. Permanence et rotation
  restent neutres. « vacation pro » ≠ « vacances ».
- **Plage sans année** = période dont la fin n'est pas encore passée (validé).
- **Mots du travail** (liste complète, identique dans `parser.js` et `api/parse.js`) :
  travail, travailler, taf, taffer, taffe, boulot, bosser, job, work, working, stage, internat,
  externat, consultation, consult, RDV pro, rendez-vous pro, examen, partiel, oral,
  soutenance, mission, contrat, prestation, mandat, déplacement pro, voyage pro, déplacement
  professionnel, business trip, HAD, visite, tournée, vacation pro (+ C10) ; sous-type garde :
  garde, gardes, astreinte, astreintes. Sous-type stage : stage, internat, externat. Au pluriel
  aussi (« stages Goff »). **G2 (2026-12-21) : réunion, meeting, briefing, présentation, formation,
  séminaire, conf, conférence, cours, td, tp, RCP, staff, séance, atelier pro ne sont PLUS du
  travail (non comptés)** — liste `NOT_WORK_ANYMORE`.
- **G1** : l'IA ne range jamais en stage à partir d'un nom seul (personne, sigle) → non compté.
- **G3** : « X ne compte pas / ne compte plus / n'est pas un stage / n'est ni un stage ni du travail »
  → non compté ; « X est un stage » → stage ; « X compte comme travail » → travail. Jours et
  couleur inchangés.
- **G4** : réparation à l'ouverture / import (`repairPluralWorkKinds`) : catégorie loisir au nom
  « stages … » (pluriel) → stage ; catégorie travail dont le nom ne contient qu'un mot retiré
  (réunion…) → non compté.
- Sigles en majuscules jamais corrigés comme fautes de frappe (« GRIF » ≠ « gris »).
- **Mots des vacances** : vacances, vacance, vacs, vac, congés, congé, CP, repos (casse et
  accents ignorés). Mots de 3 lettres ou moins jamais corrigés à l'aveugle (« vas »).
- **Décisions du 2026-12-06** (lot A/B/C validé par l'utilisateur) :
  - C1 « foot le lundi » (sans date) = chaque lundi ; « lundi » seul = le prochain.
  - C2 off, RTT, jour off, pont, récup : PAS des vacances (neutres).
  - C3 « repos de garde » / « repos post-garde » : neutre (ni vacances, ni travail).
  - C4 « X le week-end » : question « Ce week-end seulement, ou tous les week-ends ? » ;
    « ce week-end » = ce week-end ; « le week-end prochain » = samedi + dimanche suivants.
  - C5 « dans quinze jours » / « dans 15 jours » = 14 jours.
  - C6 « fin / début / mi- + mois » : question (trop vague).
  - C7 « la semaine du 21/12 » = lundi → dimanche ; « cette semaine » aussi.
  - C8 « arrête le foot » : la règle s'arrête hier (plus de foot à partir d'aujourd'hui), le
    passé reste. « X se termine / finit le … » : dernier jour = cette date.
    « plus de X à partir du … » : dernier jour = la veille.
  - C9 « annule » seul (et variantes) = bouton Annuler.
  - C10 travail : bloc, HDJ, hôpital de jour, consultations, urgences, SAU, réa, DES
    (en majuscules), contre-visite ; demi-garde = garde.
  - Négations « plus de X le … », « pas X le … », « je n'ai pas X le … » = « pas de X le … ».
  - Plusieurs consignes dans une phrase (« foot vendredi et tennis mardi ») : découpées
    seulement si chaque morceau est compris seul avec un nom.
  - Jour + date (« lundi 19/10 ») = une seule date ; si le jour ne correspond pas : question.
  - Moments (matin, midi, après-midi, soir) ajoutés au libellé : « foot (soir) ».
  - Sigles en majuscules jamais effacés (« cours DES »).
  - Questions (« qu'est-ce que j'ai demain ? ») : message « je ne sais pas encore répondre ».
  - **Garde-fou** : un mot de grammaire ou de temps non traité qui reste dans le libellé
    (suis, passe, plus, pas, lieu, prochain, mois, peut-être, faut…, liste `GUARD_WORDS`)
    → jamais d'ajout silencieux : IA (ou question hors ligne).

## Avancement V2.2

- [x] Étape 1 — Diagnostic de lenteur (voir ci-dessous). Fondu du changement de mois rétabli
      en CSS (180 ms, sans délai, respecte « Réduire les animations »).
- [x] Export / import JSON (Réglages → Données), logique dans `src/lib/storage.js`.
- [x] Étape 2 — **Ordre décidé par l'utilisateur après mesure (choix 1b) : principal
      `gemini-3.5-flash-lite` (thinkingLevel `minimal`), secours `gemini-3.8-flash`
      (thinkingLevel `low` : `minimal` n'existe pas sur ce modèle)** sur 429/503/délai,
      `responseJsonSchema`, clé en en-tête, fonction en région `cdg1` (Paris).
      Identifiants vérifiés le 2026-10-15 (ai.google.dev : models, pricing, thinking).
      Quotas du free tier non publiés par modèle : à lire dans AI Studio.
      Délai max de 5 s sur le principal, puis secours (504 interne).
      Test réel sur la preview le 2026-10-15 (12 phrases) : gemini-3.8-flash a répondu 1 fois
      sur 12 (« 503 forte demande » ou délai dépassé, puis 429 quota après ~10 appels) ;
      Flash-Lite répond en 1,0 à 2,5 s avec 0 jeton de réflexion. Qualité Flash-Lite : correct
      sur foot/vendredis, cours de sport (bornes), vacances (plage), stage chez X, Montalvo en
      vacances ; faux sur « retire les vas du … au … » (exceptions au lieu de supprimer les
      vacances), « en fond vert les lundis » (demande une catégorie), « vert pastel » (mis en
      fond au lieu de la pastille), « décale le foot au jeudi », « garde le 12/11 » (rien).
      Dates sans année : l'IA met l'année courante même si la date est passée (07/10 → 2026).
- [x] Étape 3 + 4 — Parser natif `src/lib/parser.js` (`interpret(texte, état, 'AAAA-MM-JJ')`
      → ok / missing / ai), application des actions `src/lib/actions.js`, dates
      `src/lib/dates.js`. Tests : `npm test` (Vitest, `src/lib/parser.test.js`, date fixe
      jeudi 15/10/2026). **Lancer les tests à chaque modification du parser.**
      Règles de dates : date sans année = prochaine occurrence (aujourd'hui inclus), sauf
      suppression : date la plus proche d'aujourd'hui, passée ou future (autre année seulement
      pour retrouver un événement ponctuel existant ; corrigé le 2026-12-21) ; plage = celle dont la fin n'est pas passée ;
      jour de semaine seul = un seul événement, le prochain, aujourd'hui inclus ; « tous les
      / les mercredis » = règle. Les mêmes règles sont données à l'IA dans le prompt.
      Hors ligne vérifié (ouverture + parser). Heures : rien pour l'instant (voir « Idées
      pour plus tard ») ; l'heure reste ajoutée au libellé des événements ponctuels.
- [x] IA en échec : principal, secours, puis principal retenté ; message simple côté app
      (« Le service est surchargé… »), phrase gardée ; indicateur « ⚡ secours ».
- [x] « Aujourd'hui : JJ/MM » cliquable (retour au mois en cours, jour sélectionné).
- [x] Mises à jour : `src/main.jsx` enregistre le service worker via `virtual:pwa-register`
      → la page se recharge seule sur la nouvelle version (vérif. à chaque retour dans l'app
      et toutes les heures). Avant, l'iPhone gardait l'ancienne version en cache.
- [x] Réglages : « Comprises sans IA : X % » et journal local des phrases passées par l'IA
      (clé `planning_journal_v1`, 200 max) avec « Copier la liste » : l'utilisateur l'envoie
      pour enrichir le parser.
- [x] Phrases complexes (tests validés par l'utilisateur, puis codés) : « sauf » et
      équivalents, plusieurs dates, « pas de … le … », « X en vacances » inconnu ou sans
      règle, tous les jours / en semaine / week-ends. Couleur par événement. 114 tests.
      Encore confiés à l'IA : « un vendredi sur deux », « semaines paires », exception sur une
      date simple, suppression d'une récurrence entière par dates.
- [x] Bouton d'export publié en production le 2026-12-06 (`main` = `claude/export-production`),
      à la demande de l'utilisateur. Puis `main` fusionné dans la V2.2 (conflit App.jsx : version
      V2.2 gardée). Tests de migration V2.1.1 → V2.2 : `src/lib/storage.test.js`.
- [x] Lot « toutes les façons d'écrire » (2026-12-06) : sonde de ~180 phrases, ~20 erreurs
      silencieuses corrigées, formes nouvelles (dates 7-12 / 07.12 / 20-27/12, entre…et,
      mois, semaines, fêtes, abréviations lun/mar/…/tlj/ds/dem/sem pro, renommer, jusqu'au,
      à partir du, durées), décisions C1–C10, garde-fou. 244 tests.
- [x] Mise en production de la V2.2 le 2026-12-06 (choix de l'utilisateur : « toute la V2.2,
      sauvegarde d'abord » ; export de sauvegarde fait par l'utilisateur avant publication).
      `main` avancé jusqu'à la branche V2.2. La migration n'a pas été testée sur la preview avec
      ses vraies données (il a préféré publier directement) : couverte par `storage.test.js`.
      Retour arrière possible : redéployer sur Vercel le déploiement de production précédent
      (bouton d'export seul), puis réimporter la sauvegarde si besoin.
      Modèles Gemini revérifiés le 2026-12-06 : 3.5-flash-lite et 3.8-flash toujours en service ;
      gemini-2.5-flash (production V2.1.1) retiré, redirigé vers 3.5-flash-lite depuis le 1/12.
- [x] 2026-12-21 (branche V3) : **décision utilisateur : la période de
      décompte choisie (civile / universitaire / personnalisée) s'applique à TOUT** (vacances,
      stages, travail), titres « Stages 2026-2027 » etc. Sélecteur de mois : fond teinté + flèche ▾
      (option a). Chemin IA retesté en réel depuis le conteneur (hôte `planning-v2-1.vercel.app`
      autorisé) : Flash-Lite répond ; un 503 du principal a été rattrapé par les reprises (~5 s).
      **Publié en production le 2026-12-21** (« fusionne », sauvegarde rappelée) : `main` = `f06800f`,
      déploiement `dpl_HXDUZTRv17PzFKdg34RUG44eWZJn`. Retour arrière : redéployer
      `dpl_5Pqa2eYbvnqebqExK7AaJVu5m4ZV` (V2.2 du 2026-12-06).
- [x] 2026-12-21 : encadrés Stages / Travail de l'écran calendrier : les catégories à 0 sur la
      période sont masquées ; si toutes sont à 0, ligne « Aucun événement sur la période » (encadré
      gardé). Total inchangé. Publié en production (`main` = `6fab92e`,
      `dpl_7beyWvffBEpqUKPa5KJQy1opw1Z5` ; retour arrière : `dpl_HXDUZTRv17PzFKdg34RUG44eWZJn`).
      Rappel : jours fériés jamais comptés pour stage/travail (sauf garde) — 01/11 et 01/05 inclus.
- [x] 2026-12-21 : déplacer (tests validés T1, T2) : « décale le X au jeudi » sans X à venir (ni règle
      en cours ni événement futur) → « Il n'y a pas de X à déplacer. » ; plusieurs règles → « Quel X
      déplacer : celui du mardi ou celui du vendredi ? ». T3 : consigne Gemini (rythmes → aucune
      action + « pas encore possible » ; déplacer sans jamais supprimer). Vérifié en réel après
      publication : Gemini renvoie bien `actions: []` sur les deux phrases. NB : « un vendredi sur
      deux » et « décale le foot au jeudi » (une règle) étaient DÉJÀ compris par le parser ; mes essais
      précédents appelaient l'API directement, sans parser. Publié : `main` = `3d016cc`,
      `dpl_NT5d1H7fsjUzANca8gXpwsgSpj7V` (retour arrière : `dpl_7beyWvffBEpqUKPa5KJQy1opw1Z5`). 248 tests.
- [x] 2026-12-21 : nouvelle icône (« P » blanc sur dégradé bleu → corail, image fournie par
      l'utilisateur, recadrée en carré plein, coins complétés). Une seule icône possible pour une app
      web sur iPhone (pas de version jour/nuit). Publié : `main` = `9049d62`,
      `dpl_DpMPJmS2u8de2tbp7XfDmUoN8vRE` (retour arrière : `dpl_NT5d1H7fsjUzANca8gXpwsgSpj7V`).
      **Attention iPhone** : l'icône ne se met à jour qu'en supprimant puis rajoutant l'app, et cette
      suppression peut effacer ses données → toujours exporter avant, réimporter après.
- [x] 2026-12-21 : période personnalisée avec **année** de début et de fin (dates fixes ; ancien
      réglage sans année toujours lu, revient chaque année, années ajoutées à la 1re modification).
      Calcul dans `src/lib/period.js` (tests `period.test.js`). Diagnostic de vitesse masqué sur
      `planning-v2-1.vercel.app` (visible sur les previews). Publié : `main` = `d5068e6`,
      `dpl_GHydiCLdZf36HjnHue25oKA7JqHh` (retour arrière : `dpl_DpMPJmS2u8de2tbp7XfDmUoN8vRE`). 253 tests.
- [x] 2026-12-21 : journal « Phrases passées par l'IA » masqué sur l'app réelle (toujours enregistré
      dans `planning_journal_v1`, visible sur les previews ; une ligne à changer pour le réafficher).
      Publié : `main` = `45289cf`, `dpl_3mgqxgtyBpwQ4rhJW4aLBJHxhiAt`
      (retour arrière : `dpl_GHydiCLdZf36HjnHue25oKA7JqHh`).
- [x] 2026-12-21 : bug du pluriel : « stages Goff » était créé en loisir (jamais compté). Mots du
      travail reconnus au pluriel (publié, `main` = `2e56b57`). Réparation des catégories déjà
      créées (`repairPluralWorkKinds` dans `parser.js`, appliquée par `storage.js` à l'ouverture et à
      l'import ; touche seulement les catégories neutres au nom contenant un mot du travail au
      pluriel). Retirer une date sans année récente (« retire X le 11/12 » le 21/12, X = règle) visait
      l'année suivante : corrigé. 267 tests. Publié (« fusionne ») : `main` = `121c1a2`,
      `dpl_J6c7mgwbgE6NznULp5NyprBz3ufc` (retour arrière : `dpl_CpApkpLewgQVHrgGUKcRnmxzwjXC`).
- [x] 2026-12-21 : maître de stage absent (M1–M6) et vacances sans week-ends ni fériés. Publié
      (« fusionne direct ») : `main` = `dab0337`, `dpl_AGkJFJZCBgM7phk7PZhUZcQdGB4P`
      (retour arrière : `dpl_J6c7mgwbgE6NznULp5NyprBz3ufc`). 282 tests.
- [x] 2026-12-21 : vacances colorées seulement les jours décomptés. Publié : `main` = `186472b`,
      `dpl_6jLkzn8EZH4DteP6vmvAE7BA3gym` (retour arrière : `dpl_AGkJFJZCBgM7phk7PZhUZcQdGB4P`).
- [x] 2026-12-21 : G1–G4 (ce qui est compté) + sigles jamais corrigés (« GRIF »). Vérifié en
      production : « réunion SASPAS » sort du travail, « GRIF ne compte pas » le retire des stages.
      Publié : `main` = `ba2bfab`, `dpl_9Ys5n5mLGTnsW7Qnp2G2Fcrq4r3T`
      (retour arrière : `dpl_6jLkzn8EZH4DteP6vmvAE7BA3gym`). 293 tests.
- [ ] Étape 5 — Interface (reste) : décompte global limité aux vacances, sélecteur de mois visiblement
      cliquable, résumé « ce que l'app a compris » + Annuler, journal local des phrases non
      comprises / passées par l'IA.

Mesure iPhone avant étape 2 (gemini-2.5-flash, iad1) : 2,5 à 3,4 s par phrase, dont
2,3 à 2,8 s dans Gemini (220 à 340 jetons de réflexion) ; ouverture 498 ms ; changement de
mois 16 à 19 ms.

### Étape 1 — mesures (Chromium, profil iPhone, processeur ralenti ×4)

| Moment                          | Avant          | Après         |
|---------------------------------|----------------|---------------|
| Ouverture (calendrier affiché)  | 384 ms, 2 rendus (ordinateur puis mobile) | 163 ms, 1 rendu |
| Changement de mois              | ~170 ms (délai fixe de 120 ms + 3 rendus) | ~90 ms (immédiat) |
| Compteurs annuels (données lourdes, CPU normal) | 14,4 ms | 2,3 ms |
| Après envoi, partie app (API simulée) | ~140 ms | ~105 ms |

Conclusion : pas de calcul lourd commun ; la lenteur côté app venait du double rendu à
l'ouverture, du délai artificiel au changement de mois et de rendus inutiles (toute la
grille redessinée à chaque lettre tapée). L'envoi de phrase est dominé par Gemini (à
confirmer sur iPhone via Réglages → Diagnostic de vitesse, qui affiche la durée Gemini, les
jetons de réflexion et les démarrages à froid).

## Idées pour plus tard (non décidées, ne pas implémenter)

- **Heures** : ajouter un champ « heure » facultatif aux événements et aux règles
  (« 19:00 » ou « 09:00-12:00 »), affiché devant le nom (« 19h foot »). Le parser reconnaît
  déjà « à 19h », « 19h30 », « 9h-12h », « de 9h à 12h ».
- **Changement de couleur** d'une catégorie (« mets le stage en bleu »).
- **Rythmes** : tous les 15 jours, une semaine sur deux, semaines paires, tous les mois, le
  1er de chaque mois, tous les ans (anniversaires) — le modèle de données ne sait pas les
  stocker ; aujourd'hui message « pas encore possible ».
- **Répondre aux questions** (« qu'est-ce que j'ai demain ? », « combien de jours de vacances ? »).

## Roadmap après la V2.2 (NE PAS implémenter sans demande)

V3 — multi-comptes :
- comptes utilisateurs avec Supabase (authentification), région UE ;
- synchronisation Mac ↔ iPhone (aujourd'hui tout est en localStorage, rien n'est synchronisé) ;
- chaque nouvel utilisateur part d'un calendrier vide.

Conséquence dès maintenant : tout accès aux données passe par `src/lib/storage.js`, pour
pouvoir remplacer localStorage par Supabase sans réécrire le reste.

## Développement local

```bash
npm install
npm run dev        # http://localhost:5173 (l'API /api/parse n'existe qu'avec `vercel dev`)
npm run build && npm run preview
```
