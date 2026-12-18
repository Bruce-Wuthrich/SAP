# SAP — Site et gestion d’événements

Application web d’agence événementielle comprenant :

- un site public React ;
- des formulaires de contact et de demande d’estimation ;
- un back-office pour le personnel ;
- un workflow métier des événements ;
- la gestion des devis envoyés par e-mail ;
- un planning Gantt ;
- la gestion sécurisée des comptes Admin et Super Admin.

## Technologies

- **Frontend** : React 19, TypeScript, Vite 8, Tailwind CSS 4
- **Backend** : Node.js 22, Express 5
- **Base de données et authentification** : Supabase / PostgreSQL
- **E-mails** : Resend
- **PDF** : PDFKit
- **Tests** : Node Test Runner
- **Gestionnaire de paquets** : npm

## Architecture

```text
Navigateur
   │
   ├── React ──────── Supabase Auth
   │                     personnel uniquement
   │
   └── Express ────── Supabase PostgreSQL
          │           clé service_role côté serveur
          │
          └────────── Resend
```

Les clients publics n’ont pas de compte Supabase Auth. L’authentification est réservée au personnel.

Les secrets serveur, notamment `SUPABASE_SERVICE_ROLE_KEY` et `RESEND_API_KEY`, ne doivent jamais être placés dans React, committés dans Git ou partagés publiquement.

La documentation technique détaillée se trouve dans [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Fonctionnalités principales

### Site public

- présentation de l’agence et de ses services ;
- thème clair et sombre ;
- formulaire de contact ;
- demande d’estimation ;
- interface responsive.

### Administration

- connexion du personnel avec Supabase Auth ;
- tableau de bord limité selon les permissions ;
- affectation des dossiers ;
- historique des changements de statut ;
- préparation, génération et envoi des devis ;
- reprise sécurisée d’un envoi en échec ;
- création et gestion des tâches Gantt ;
- gestion des comptes réservée au Super Admin.

### Workflow métier

Les statuts suivent obligatoirement cet ordre :

```text
demande_recue
→ en_preparation
→ devis_envoye
→ confirme
→ en_production
→ termine
```

Les transitions sont contrôlées dans React, Express et PostgreSQL. Chaque changement conserve l’auteur et la date dans l’historique.

L’envoi réussi d’un devis fait passer l’événement de `en_preparation` à `devis_envoye` dans une opération PostgreSQL atomique.

### Planning Gantt

Le back-office permet de :

- filtrer les tâches par événement ;
- créer une tâche ;
- choisir les dates de début et de fin ;
- affecter un membre actif du personnel ;
- modifier la progression de 0 à 100 % ;
- réordonner les tâches.

L’ordre est protégé en base de données. Une nouvelle tâche est ajoutée atomiquement à la fin de la liste de son événement.

## Prérequis

- Node.js **22** ;
- npm ;
- un projet Supabase ;
- un compte Resend ;
- les variables d’environnement nécessaires.

## Installation locale

### 1. Installer les dépendances

```bash
npm ci
```

### 2. Configurer l’environnement

Copier `.env.example` vers `.env`, puis renseigner les valeurs locales :

```env
# Frontend public
VITE_API_URL=http://localhost:3000
VITE_CONTACT_EMAIL=
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=

# Backend Express
PORT=3000
FRONTEND_URL=http://localhost:8443
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
RESEND_API_KEY=
RESEND_FROM_EMAIL=
RESEND_WEBHOOK_SECRET=
CONTACT_EMAIL=
```

Seules les variables commençant par `VITE_` peuvent être exposées au navigateur. La clé `service_role`, la clé Resend et les secrets de webhook restent uniquement côté serveur.

Pour tester Resend sans domaine vérifié, le champ d’expéditeur peut utiliser le format autorisé par Resend, par exemple :

```env
RESEND_FROM_EMAIL=SAP <onboarding@resend.dev>
```

Les restrictions du compte Resend peuvent alors limiter les destinataires autorisés.

### 3. Installer la base Supabase

Dans **Supabase → SQL Editor**, exécuter les migrations dans cet ordre :

```text
supabase/migrations/202612140001_initial_schema.sql
supabase/migrations/202612150001_enquiry_details.sql
supabase/migrations/202612160001_admin_security_hardening.sql
supabase/migrations/202612170001_event_workflow_gantt.sql
supabase/migrations/202612180001_quote_retry_lease.sql
```

Exécuter ensuite le script de vérification :

```text
supabase/tests/verify_schema.sql
```

Le script `supabase/tests/verify_schema.sql` contrôle ensuite les tables, la RLS, les fonctions et leurs privilèges.

### 4. Créer le premier Super Admin

Créer d’abord le compte dans Supabase Auth, récupérer son UUID, puis exécuter :

```sql
UPDATE public.profiles
SET role = 'super_admin', is_active = true
WHERE id = '<uuid-du-compte>';
```

Ne jamais inscrire un véritable UUID, mot de passe ou secret dans le dépôt.

## Lancer le projet

### Frontend

```bash
npm run dev
```

Adresse locale habituelle :

```text
http://localhost:8443
```

Pages principales :

```text
/             site public
/formulaire   contact et estimation
/admin        connexion et back-office
```

### API Express

Dans un second terminal :

```bash
npm run dev:api
```

L’API utilise par défaut :

```text
http://localhost:3000
```

Vérification de disponibilité :

```text
GET http://localhost:3000/health
```

## Commandes npm

| Commande | Description |
|---|---|
| `npm run dev` | Démarre Vite en développement |
| `npm run dev:api` | Démarre l’API Express |
| `npm run test` | Exécute les tests automatisés |
| `npm run typecheck` | Vérifie les types TypeScript |
| `npm run build` | Produit le build frontend |
| `npm run format` | Formate les fichiers avec oxfmt |
| `npm run format:check` | Vérifie le formatage |
| `npm run check` | Lance les tests, le typecheck et le build |
| `npm audit --omit=dev` | Audite les dépendances de production |

## Structure du projet

```text
SAP/
├── docs/                 documentation technique
├── server/               services Express et accès Supabase
├── src/                  application React
│   └── components/admin/ back-office
├── supabase/
│   ├── migrations/       migrations PostgreSQL
│   └── tests/            vérifications du schéma
├── test/                 tests Node.js
├── .env.example          modèle de configuration
├── server.js             démarrage de l’API
└── package.json          scripts et dépendances npm
```

## Sécurité

- les opérations privilégiées passent par Express ;
- les permissions sont contrôlées côté API et avec la RLS Supabase ;
- seul un Super Admin peut gérer les comptes du personnel ;
- un nouveau profil reste inactif jusqu’à son activation ;
- les fonctions PostgreSQL privilégiées retirent l’exécution à `PUBLIC`, `anon` et `authenticated` ;
- les devis PDF sont temporaires et supprimés après traitement ;
- une reprise de devis utilise un bail atomique de 15 minutes avec un jeton propriétaire ;
- un traitement interrompu peut être repris après expiration du bail, sans qu’un ancien traitement puisse écraser le nouveau ;
- une livraison acceptée par le fournisseur n’est jamais reclassée automatiquement en échec si la confirmation SQL est incertaine.

## Validation avant livraison

Exécuter au minimum :

```bash
npm ci
npm run check
npm run format:check
npm audit --omit=dev
git diff --check
```

La validation statique du SQL ne remplace pas l’exécution réelle des migrations et de `verify_schema.sql` sur le projet Supabase cible.

## Documentation complémentaire

- [`CAHIER_DES_CHARGES.md`](CAHIER_DES_CHARGES.md) — besoins fonctionnels ;
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — architecture et parcours de données ;
- [`.env.example`](.env.example) — variables d’environnement attendues.
