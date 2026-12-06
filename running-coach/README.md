# Running Coach

Application de coaching running personnel, installable sur iPhone (PWA). Elle construit un programme vers ton objectif (10 km mi-janvier 2027), l'adapte après chaque séance et prépare le jour de course. Toutes les données restent sur ton téléphone.

## Ce que fait l'application

| Domaine | Fonctionnement |
|---|---|
| **Questionnaire** | Profil, niveau, fréquence cardiaque, objectif, disponibilités. Tout est modifiable plus tard (Profil). |
| **Bilan initial** | Niveau estimé, score d'endurance, points forts, axes de travail, potentiel réaliste. S'il manque des repères, l'app propose un **test de départ non maximal** (20 min à allure de conversation). |
| **Programme** | Calculé par des règles sportives, sans IA : phases (calibrage, base, développement, affûtage, course), 2 à 4 séances par semaine, jamais deux séances dures d'affilée, volume en hausse de 10 % par semaine au maximum, semaine allégée toutes les 4 semaines, course/marche pour les débutants. |
| **Fiches séance** | Objectif, durée, distance estimée, échauffement détaillé, corps de séance **répétition par répétition**, récupérations, retour au calme, allures et FC cibles, conseils. Le renforcement se fait sans matériel. |
| **Calendrier** | Semaine visuelle, statuts (à faire, faite, manquée, reportée), déplacement d'une séance avec un avertissement si deux séances dures se suivent, report, allègement. |
| **Séance manquée** | Détectée automatiquement. La séance clé est replacée dans la semaine sans empiler deux séances dures ; sinon elle est abandonnée, jamais rattrapée en force. |
| **Adaptation** | Après chaque compte rendu, le coach compare l'effort ressenti à l'effort prévu, puis la fatigue, les douleurs et la charge sur 4 semaines (ratio aigu/chronique). Il décide de progresser (seulement après 2 bonnes séances), maintenir, alléger ou ajouter de la récupération. |
| **Douleur** | Une douleur vive, importante ou récurrente suspend la course pendant 7 jours (le renforcement doux reste possible) et l'app recommande un avis médical. Les symptômes graves (douleur thoracique, malaise…) déclenchent un message « appelle le 15 ou le 112 ». |
| **Suivi** | Compte rendu complet : distance, durée, allure, FC moyenne et max, difficulté 1-10, fatigue, sensations, douleurs, commentaire. Graphiques de volume, de plus longue sortie et d'allure en endurance, tous tirés de **tes données réelles uniquement**. |
| **Coach (chat)** | Répond à partir de ton profil, de ton programme et de ton historique. Par défaut il fonctionne **hors ligne avec des règles** ; le coach IA (Claude) est une option. Les boutons proposés appliquent l'action (alléger, reporter, repos, signaler une douleur). |
| **Course** | Niveau de préparation, séances clés restantes, affûtage, fiche jour J (échauffement, allure réaliste km par km, hydratation, gestion de l'effort, check-list), saisie du résultat, bilan et objectifs suivants (10 km plus rapide, semi, endurance). |
| **Garmin** | Import de fichiers **FIT, GPX, TCX et CSV** avec détection des doublons. Synchronisation automatique par l'API personnelle officielle de Garmin, si tu la configures. |

## Architecture

```
running-coach/
├── src/
│   ├── engine/        Logique sportive pure, testée : physiologie (VDOT, zones), bilan,
│   │                  générateur de plan, séances, charge, adaptation, replanification,
│   │                  sécurité, course, coach local
│   ├── importers/     Lecture FIT (SDK officiel Garmin), GPX, TCX, CSV, déduplication
│   ├── lib/           Types, stockage IndexedDB, état de l'app (store), appels serveur
│   ├── screens/       Écrans (onboarding, accueil, programme, séance, progression, coach…)
│   └── components/    UI, icônes, graphiques
├── api/               Fonctions serveur Vercel : les secrets vivent ici et seulement ici
│   ├── _lib/          Contrôle du code d'accès, client Garmin
│   ├── status.ts      État du serveur
│   ├── garmin/        status.ts, activities.ts (lecture seule)
│   └── coach.ts       Coach IA (facultatif)
└── public/            Manifest, service worker, icônes
```

**Séparation des données.** Chaque domaine a sa propre clé IndexedDB : `profile` (données personnelles), `goals`, `availability`, `activities` (données sportives), `plan`, `coach` (état de progression), `chat` et `settings`. Le moteur (`src/engine`) ne fait aucun appel réseau. L'IA ne reçoit qu'un résumé et ne calcule rien. Les connexions externes passent uniquement par `api/`.

**Sécurité**
- Ton mot de passe Garmin n'est jamais demandé.
- Les clés (Garmin, Anthropic) sont des variables d'environnement chiffrées sur Vercel, lues uniquement par les fonctions serveur. Elles n'apparaissent ni dans le navigateur ni dans Git (`.env*` est ignoré).
- Les fonctions serveur exigent ton code d'accès personnel (`APP_ACCESS_CODE`, comparé en temps constant) et refusent tout si ce code n'est pas configuré.
- Le jeton Garmin (valable 24 h) est renouvelé automatiquement, y compris si Garmin répond 401.
- L'export de sauvegarde n'inclut pas le code d'accès. Le service worker ne met jamais `/api` en cache.

## Développement local

```bash
npm install
npm run dev        # http://localhost:5173 (sans les fonctions serveur)
npm test           # 33 tests : moteur, importeurs, persistance
npm run build      # vérification TypeScript + build de production
```

Pour tester aussi les fonctions serveur en local : `npx vercel dev`, avec un fichier `.env.local` basé sur `.env.example`. Ce fichier ne doit jamais être commité.

## Déploiement (gratuit) sur Vercel

1. Crée un compte sur vercel.com (plan Hobby gratuit) et connecte GitHub.
2. **Add New → Project →** importe le dépôt `MEDIA`.
3. **Root Directory : `running-coach`**. Le framework Vite est détecté automatiquement.
4. **Settings → Environment Variables** (toutes facultatives, l'app fonctionne sans) :

| Variable | Rôle |
|---|---|
| `APP_ACCESS_CODE` | Code personnel long (20 caractères ou plus) qui protège les fonctions serveur. Nécessaire pour Garmin et pour l'IA. |
| `GARMIN_PERSONAL_API_KEY` | Clé de l'API personnelle Garmin (voir plus bas). |
| `ANTHROPIC_API_KEY` | Clé API du coach IA. |
| `COACH_MODEL` | Modèle du coach IA (défaut `claude-opus-5-5`). |

5. **Deploy**. Tu obtiens une adresse en `https://…vercel.app` (HTTPS, nécessaire pour la PWA).

Coût : 0 € pour l'hébergement. Seul le coach IA, s'il est activé, est payant à l'usage.

## Installer sur iPhone

1. Ouvre l'adresse Vercel dans **Safari** (pas Chrome).
2. Touche **Partager** (carré avec une flèche), puis **Sur l'écran d'accueil**, puis **Ajouter**.
3. Lance l'app depuis l'icône : elle s'ouvre en plein écran, fonctionne hors connexion (programme, séances, comptes rendus, coach local) et garde tes données.
4. Recommandé : Profil → Réglages → **Exporter** une sauvegarde de temps en temps. iOS conserve les données des apps installées sur l'écran d'accueil, mais une sauvegarde protège en cas de changement de téléphone.

## Garmin

### Option 1 : import de fichiers (aucune configuration)
Dans Garmin Connect, ouvre une activité, puis l'engrenage, puis **Exporter le fichier original** (.fit), **GPX** ou **TCX**. Pour plusieurs activités : Activités → **Exporter en CSV**. Ensuite, dans l'app : Progression → icône d'import. Les doublons sont ignorés. Ajoute ensuite ton ressenti à chaque séance, car c'est lui qui guide l'adaptation.

### Option 2 : synchronisation automatique (API personnelle Garmin)
Garmin propose une API personnelle officielle, en lecture seule, pour un usage individuel :
1. Dans Garmin Connect (version web), ouvre les paramètres du compte, section **API personnelle**, et génère une clé. Choisis sa durée de validité (de 30 jours à 1 an).
2. Dans Vercel, ajoute `GARMIN_PERSONAL_API_KEY` (la clé) et `APP_ACCESS_CODE`, puis redéploie.
3. Dans l'app : Profil → Réglages → saisis le code d'accès. Ensuite, Profil → Garmin indique l'état de la connexion. Active la synchronisation et touche **Synchroniser maintenant** (30 dernières activités).

Le serveur échange la clé contre un jeton de 24 h, garde ce jeton en mémoire et le renouvelle seul.

**Expiration de la clé** : génère-en une nouvelle dans Garmin Connect, remplace la variable sur Vercel et redéploie.

**Déconnecter Garmin** : désactive la synchronisation dans l'app, puis supprime la clé dans Garmin Connect (révocation réelle) et la variable sur Vercel.

> Ce client n'a pas encore été testé contre l'API Garmin réelle : il faut ta clé pour cela. Il suit le fonctionnement publié (échange `ApiKey` contre un jeton, puis appels `Bearer` à la liste des activités). La conversion des champs est défensive. Si la synchronisation renvoie une erreur, l'écran Garmin l'affiche telle quelle, et l'import de fichiers reste disponible dans tous les cas.

## Coach IA : coûts

Le coach local, à base de règles, est gratuit, hors ligne et toujours prioritaire pour la sécurité : les messages qui évoquent des symptômes graves ne sont jamais envoyés à l'IA. Le coach IA reformule et explique, mais ne modifie jamais le programme.

| Modèle (`COACH_MODEL`) | Prix (entrée / sortie, par million de jetons) | Coût approximatif par message* |
|---|---|---|
| `claude-opus-5-5` (défaut) | 4 $ / 20 $ | ~2 à 3 centimes |
| `claude-haiku-5-5` | 0,10 $ / 0,50 $ | moins de 0,1 centime |

\*Environ 4 000 jetons de contexte en entrée et 300 à 600 en sortie. À 10 messages par jour avec Opus, compte environ 6 à 9 € par mois ; avec Haiku, quelques centimes. Pour encadrer la dépense, fixe une limite de crédit dans la console Anthropic.

Pour l'activer :
1. Crée une clé API sur console.anthropic.com et ajoute-la dans Vercel (`ANTHROPIC_API_KEY`).
2. Dans l'app : Profil → Réglages → **Utiliser le coach IA**.

Avec les modèles Opus et Fable, le serveur active le repli automatique côté API (`fallbacks: "default"`, bêta `server-side-fallback-2026-07-01`) : si une demande est refusée par un filtre de sécurité, un autre modèle répond à sa place. En cas d'erreur, l'app bascule sur le coach local.

## Limites connues

- Pas de synchronisation entre plusieurs appareils : les données sont locales. L'export et la restauration de sauvegarde servent à transférer.
- Les fichiers importés ne contiennent pas ton ressenti, qu'il faut compléter à la main.
- Les zones cardiaques sans FC max mesurée reposent sur une estimation selon l'âge, signalée comme telle.
- Cette application ne remplace pas un avis médical.
