# Historique de la V2 (session de développement V2.2) — passage de relais pour la V3

Ce fichier complète `CLAUDE.md` : il garde ce que la session V2.2 a appris et qui ne figure
pas ailleurs. Une nouvelle session doit lire `CLAUDE.md` en entier, puis ce fichier.

## 1. État au 2026-12-06 (fin de la V2)

- **Production = V2.2.** `main` a été avancé (avance rapide) jusqu'au commit `c42edf3` de la
  branche `claude/planning-v2.2-lznwhf`. Déploiement de production Vercel :
  `dpl_2KhTk5M9A6WGR77AnmUB6TE2AikY` (READY), servi sur `planning-v2-1.vercel.app`.
- L'utilisateur a confirmé sur son iPhone que la V2.2 tourne (« Aujourd'hui » en bleu).
- Sauvegarde faite par l'utilisateur juste avant la mise en production :
  `planning-sauvegarde-2026-12-06.json` (sur son téléphone, pas dans le dépôt).
- **Retour arrière possible** (Vercel → redéployer en production un ancien déploiement) :
  - `dpl_BezSpj1wMjLDwyGjrdvmquTEXBwa` : V2.1.1 + bouton d'export seul ;
  - `dpl_A8S1C664stpgYGUprY5d2DALoBKC` : V2.1.1 d'origine.
  Puis, si besoin, réimport de la sauvegarde (Réglages → Données → Importer).
- 244 tests Vitest au vert (`npm test`) : `src/lib/parser.test.js` (date fixe jeudi
  15/10/2026) et `src/lib/storage.test.js` (migration V2.1.1 → V2.2).

## 2. Ce qui n'a pas été vérifié (à garder en tête)

- Le chemin IA (Gemini) n'a plus été testé en réel depuis octobre 2026 : le conteneur de
  développement ne joint pas l'API Gemini. Seul l'utilisateur, sur l'app, l'exerce.
- La migration n'a pas été testée sur une preview avec les vraies données de l'utilisateur
  (il a préféré publier directement) ; elle est couverte par `storage.test.js` + sauvegarde.
- Il restait à confirmer que ses données de production sont intactes (« Tout afficher »).

## 3. Reste à faire de la V2 (étape 5, non commencée)

- Bug : la période de décompte globale s'applique à toutes les catégories ; elle ne doit
  concerner que les vacances.
- Le sélecteur de mois doit montrer visuellement qu'il est cliquable.
- En continu : enrichir le parser à partir du journal « Phrases passées par l'IA » que
  l'utilisateur copie depuis Réglages. Méthode imposée : proposer d'abord les phrases et le
  résultat attendu sous forme de tests, les faire valider, puis coder.

## 4. Savoir-faire technique acquis pendant la session

**Connecteur Vercel (MCP)**
- Projet `planning-v2-1` = `prj_uI9E3wkpDEDsykDv48uKQQzbAHRC`. Équipe
  `team_qQEGMEAbwGddXGuqkqdUmzV1` (« fanta29-s-projects »).
- Ne pas passer `teamId` à la plupart des outils (sinon 403). Exception :
  `get_runtime_logs` exige `teamId` et fonctionne avec celui ci-dessus.
- Plan Hobby : les journaux d'exécution ne sont gardés qu'environ 1 h.
- Previews protégées (Vercel Authentication) : donner à l'utilisateur un lien de partage
  via `get_access_to_vercel_url` (valable ~23 h).
- Variable `GEMINI_API_KEY` présente pour Production et Preview (clé côté serveur
  uniquement, jamais dans le code client).
- Vercel Sandbox (pour appeler l'API de la preview depuis l'extérieur du conteneur) :
  écrire la sortie dans un fichier puis `read_session_file` (les journaux de commande
  expirent) ; prévoir un délai de sandbox long (> 15 min).

**Tests navigateur**
- Playwright préinstallé (Chromium `/opt/pw-browsers`) : utilisé pour mesurer
  l'ouverture/le changement de mois (profil iPhone, CPU ×4) et vérifier le rechargement
  automatique du service worker.
- Ne pas faire `pkill -f "vite preview"` : cela tue le shell de la session.

**Gemini (vérifié le 2026-12-06)**
- Principal `gemini-3.5-flash-lite` (thinkingLevel `minimal`, délai 5 s), secours
  `gemini-3.8-flash` (thinkingLevel `low`, 8 s), puis principal retenté après 800 ms.
- `gemini-2.5-flash` (ancienne production) est retiré, redirigé vers 3.5-flash-lite
  depuis le 2026-12-01. Une famille Gemini 4 (payante) existe ; pas nécessaire ici.
- Quotas du niveau gratuit non publiés par modèle : à lire dans AI Studio.

## 5. Problèmes rencontrés et leur cause (pour ne pas les refaire)

- « Aujourd'hui » pas bleu sur iPhone : le service worker servait l'ancienne version sans
  recharger → `virtual:pwa-register` avec rechargement automatique (`src/main.jsx`).
- Erreur brute « 503 » affichée : secours non déclenché faute de délai → délai de 5 s,
  reprises, messages simples (« Le service est surchargé… »), phrase conservée.
- Parser, erreurs corrigées : suppression visant un vendredi de 2027 pour « 22/10 »
  (candidats d'année seulement pour les événements) ; « soir » corrigé en « noir » ;
  « DES » effacé comme mot vide ; dates « à partir du / jusqu'au » mangées par l'étape des
  dates simples ; « 10 » accepté comme libellé lors du découpage (exiger des lettres) ;
  plantage de `describeDate` sur une fin nulle ; ancien pastel #FFE5E5 nommé « saumon ».
- La règle des couleurs a changé deux fois avant la règle définitive (couleur propre à
  l'événement, voir `CLAUDE.md`). Ne pas la rouvrir.

## 6. Préférences de l'utilisateur (manière de travailler)

- Interne en médecine, peu à l'aise avec le code : français, vouvoiement, explications
  simples sans jargon, manipulations hors code détaillées (où cliquer), puis attendre.
- Il teste sur iPhone via les liens de partage de preview ; il ne veut agir lui-même que
  pour ce qui se fait sur son téléphone.
- Il valide les comportements par lots (A/B/C…) : présenter des choix numérotés, courts,
  avec une recommandation.
- Rien en production sans son « fusionne » ; avant fusion, rappeler la sauvegarde.

## 7. Point de départ pour la V3

Voir « Roadmap après la V2.2 » dans `CLAUDE.md` : comptes Supabase (région UE),
synchronisation Mac ↔ iPhone, chaque nouvel utilisateur part d'un calendrier vide.
Préparé dès la V2 : toute la persistance passe par `src/lib/storage.js` (état
`planning_state_v21`, journal `planning_journal_v1`, export/import JSON) ; c'est le seul
module à remplacer. Points à trancher avec l'utilisateur avant de coder : fournisseur et
région, mode de connexion (lien magique par e-mail, Apple…), reprise des données locales
existantes au premier login, comportement hors ligne, coût (offre gratuite), et le volet
données personnelles (RGPD : mentions, effacement du compte).
