# Cahier des charges — SAP Studio

**Projet :** site vitrine et outil de gestion pour une agence événementielle  
**Version :** 1.0  
**Date :** 15 décembre 2026  
**Dépôt local :** `C:\Users\bruce\Desktop\SAP`  
**Statut :** développement en cours

---

## 1. Présentation du projet

SAP Studio souhaite disposer d’une application web qui réunit :

1. un site public présentant l’agence, ses réalisations, ses prestations et ses budgets indicatifs ;
2. des formulaires publics pour contacter l’agence ou demander une estimation ;
3. un outil interne permettant au personnel de gérer les demandes et les événements ;
4. un système de devis envoyés par e-mail sans archivage du PDF ni de son contenu ;
5. le rattachement des échanges et pièces jointes aux dossiers d’événements ;
6. la planification de la production sous forme de diagramme de Gantt ;
7. la collecte et la modération des avis clients ;
8. une administration sécurisée avec des rôles Admin et Super Admin.

Les clients utilisent les formulaires et les e-mails sans créer de compte. Supabase Auth est réservé au personnel de l’agence.

---

## 2. Contexte et besoin

Les demandes clients, les devis, les réponses par e-mail, les documents et la planification d’un événement doivent être centralisés dans un dossier unique. Chaque dossier possède une référence de la forme :

```text
EVT-XXXXXXXXXX
```

Cette référence permet d’identifier l’événement dans l’application et de rattacher automatiquement les réponses reçues par e-mail.

L’application doit réduire les opérations manuelles, conserver un historique clair et garantir que chaque membre du personnel n’accède qu’aux informations autorisées.

---

## 3. Objectifs

### 3.1 Objectifs fonctionnels

- Présenter l’agence et ses prestations au public.
- Afficher les budgets indicatifs des prestations actives.
- Recevoir les demandes Contact et Estimate.
- Créer automatiquement un dossier après une demande valide.
- Envoyer une confirmation au client et une notification à l’équipe.
- Gérer les dossiers, les statuts, les prestations et les responsables.
- Produire et envoyer les devis sans les archiver.
- Rattacher les e-mails et les pièces jointes au bon dossier.
- Planifier la production avec un Gantt.
- Inviter le client à laisser un avis après l’événement.
- Permettre la modération et la mise en avant d’un avis.
- Gérer les comptes et permissions du personnel.

### 3.2 Objectifs techniques

- Utiliser React, TypeScript, Vite et Tailwind CSS pour l’interface.
- Utiliser Node.js et Express comme frontière serveur de confiance.
- Utiliser Supabase PostgreSQL, Auth et Storage.
- Utiliser Resend pour les e-mails sortants et entrants.
- Utiliser npm et `package-lock.json` comme gestionnaire et lockfile canoniques.
- Protéger les données avec la RLS Supabase et des contrôles côté serveur.
- Ne placer aucun secret dans React ou dans Git.
- Fournir des tests automatisés et une intégration continue.

---

## 4. Utilisateurs et rôles

### 4.1 Visiteur

Le visiteur peut :

- consulter le site public ;
- consulter les prestations, budgets indicatifs et avis publiés ;
- envoyer un formulaire Contact ;
- envoyer une demande Estimate ;
- déposer un avis grâce à un lien unique valide.

Le visiteur ne peut pas :

- accéder aux dossiers internes ;
- modifier les prestations ;
- consulter les échanges ou documents ;
- accéder à l’administration.

### 4.2 Client

Le client ne possède aucun compte. Il communique par formulaire et par e-mail.

Il peut :

- recevoir une confirmation avec la référence de son dossier ;
- recevoir un devis ou d’autres documents par e-mail ;
- répondre avec des questions ou des pièces jointes ;
- accepter, refuser ou demander une modification du devis ;
- laisser un avis via un lien unique après l’événement.

### 4.3 Admin

L’Admin possède un compte Supabase Auth actif. Ses actions dépendent de ses permissions.

Il peut notamment, selon ses droits :

- consulter les dossiers qui lui sont accessibles ;
- créer ou modifier un dossier ;
- gérer les prestations et budgets ;
- affecter des collaborateurs ;
- modifier le statut d’un événement ;
- préparer et envoyer un devis ;
- consulter et rattacher les e-mails ;
- gérer les documents autorisés ;
- gérer les tâches du Gantt ;
- modérer les avis.

### 4.4 Super Admin

Le Super Admin possède tous les droits de l’Admin. Il peut aussi :

- créer les comptes du personnel ;
- activer ou désactiver un compte ;
- attribuer les permissions ;
- consulter tous les dossiers ;
- gérer les paramètres du site ;
- gérer les langues et modèles d’e-mails ;
- consulter le journal d’audit.

La gestion des comptes est exclusivement réservée au Super Admin.

---

## 5. Périmètre fonctionnel

### 5.1 Site public

Le site public doit comprendre :

- une page d’accueil ;
- une présentation de l’approche de l’agence ;
- une sélection de réalisations ;
- une section consacrée aux prestations ;
- un accès au formulaire Contact ;
- un accès au formulaire Estimate ;
- l’affichage du Top commentaire lorsqu’un avis est sélectionné ;
- un pied de page avec les informations définitives de SAP Studio.

Le site doit être responsive et utilisable sur mobile, tablette et ordinateur.

### 5.2 Prestations et budgets

Chaque prestation comporte au minimum :

- un nom ;
- un slug ;
- une description ;
- un budget de base en centimes ;
- une devise ;
- un statut actif/inactif ;
- un ordre d’affichage.

Seules les prestations actives sont visibles publiquement. Lorsqu’une prestation est ajoutée à un dossier, son nom et son budget sont copiés sous forme de snapshot afin de préserver les valeurs utilisées au moment de la demande.

### 5.3 Formulaire Contact

Le formulaire Contact comprend :

- prénom ;
- nom ;
- adresse e-mail ;
- entreprise facultative ;
- téléphone facultatif ;
- prestation facultative ;
- message obligatoire ;
- champ honeypot invisible.

Après validation :

1. Express normalise et valide les données ;
2. une référence `EVT-...` est générée ;
3. un dossier est créé dans Supabase ;
4. les prestations reconnues sont associées au dossier ;
5. l’équipe reçoit une notification ;
6. le client reçoit une confirmation avec la référence ;
7. si Resend échoue, le dossier reste enregistré et une tâche de relance est créée.

### 5.4 Formulaire Estimate

Le formulaire Estimate comprend :

- prénom et nom ;
- adresse e-mail ;
- téléphone facultatif ;
- entreprise facultative ;
- nom de l’événement ;
- type d’événement ;
- date souhaitée ;
- lieu ou ville facultatif ;
- nombre estimé de participants ;
- budget indicatif en euros ;
- prestations souhaitées ;
- description détaillée ;
- champ honeypot invisible.

Le budget est converti en centimes avant l’enregistrement.

### 5.5 Dossiers d’événements

Chaque dossier doit contenir :

- une référence unique ;
- le type de demande : Contact ou Estimate ;
- les coordonnées du client ;
- l’entreprise éventuelle ;
- le titre et la description de l’événement ;
- le type d’événement ;
- les dates ;
- le lieu ;
- le nombre de participants ;
- le budget estimé ;
- les prestations et leurs snapshots ;
- le statut ;
- l’Admin responsable ;
- les collaborateurs ;
- l’historique des statuts ;
- les échanges, documents et tâches associés.

### 5.6 Statuts métier

Les statuts prévus sont :

1. `demande_recue` — demande reçue ;
2. `en_preparation` — en préparation ;
3. `devis_envoye` — devis envoyé ;
4. `confirme` — confirmé ;
5. `en_production` — en production ;
6. `termine` — terminé.

Chaque changement doit être enregistré avec l’ancien statut, le nouveau statut, l’auteur et la date. L’historique est en lecture seule pour les utilisateurs.

### 5.7 Devis

Le système doit permettre :

- la préparation du devis ;
- sa validation par un Admin autorisé ;
- la génération temporaire d’un PDF ;
- l’envoi par Resend ;
- l’affichage du statut d’envoi ;
- la régénération et la relance après un échec.

#### Règle obligatoire de non-archivage

Le devis ne doit pas être archivé. Il est interdit de conserver :

- le PDF ;
- le contenu du devis ;
- son binaire ;
- une URL ;
- un chemin Storage ;
- une représentation JSON complète ;
- une copie reçue par e-mail.

La base conserve uniquement :

- le dossier associé ;
- la référence ;
- la date d’envoi ;
- le destinataire ;
- le statut d’envoi.

Le fichier temporaire doit être supprimé après l’envoi, en cas de succès comme en cas d’échec.

### 5.8 E-mails entrants et sortants

Le système doit gérer :

- les confirmations de demande ;
- les notifications au personnel ;
- les devis ;
- les rappels ;
- les invitations d’avis ;
- les réponses entrantes ;
- les pièces jointes autorisées.

La route cible pour les événements entrants est :

```http
POST /webhooks/resend
```

Le webhook doit :

1. vérifier la signature Resend ;
2. rechercher la référence `EVT-...` dans le sujet, les en-têtes et le texte ;
3. rattacher automatiquement le message si le dossier est reconnu ;
4. placer le message dans `a_rattacher` si aucune référence n’est reconnue ;
5. permettre ensuite un rattachement manuel par un Admin autorisé ;
6. filtrer les copies de devis ;
7. vérifier le type MIME, la taille et le nom des pièces jointes.

### 5.9 Documents

Les documents autorisés sont stockés dans le bucket privé :

```text
event-documents
```

Le chemin doit suivre la structure :

```text
<event_uuid>/<nom-du-fichier>
```

Les fichiers sont accessibles uniquement aux personnes autorisées à consulter le dossier. Les devis sont interdits dans ce bucket.

### 5.10 Diagramme de Gantt

Le Gantt doit permettre de gérer :

- le titre d’une tâche ;
- sa description ;
- la date de début ;
- la date de fin ;
- le responsable ;
- la progression de 0 à 100 % ;
- l’ordre d’affichage ;
- le dossier associé.

La date de fin ne peut pas précéder la date de début.

### 5.11 Avis clients

Lorsqu’un événement devient `termine`, une invitation d’avis doit pouvoir être programmée.

Le parcours comprend :

1. la génération d’un jeton aléatoire ;
2. le stockage uniquement du hash du jeton ;
3. l’envoi d’un lien unique ;
4. une date d’expiration ;
5. une utilisation unique ;
6. un formulaire public sans compte ;
7. une note de 1 à 5 ;
8. un prénom affiché ;
9. un commentaire ;
10. une modération avant publication.

Un seul avis publié peut être marqué comme Top commentaire. Si aucun avis n’est sélectionné, le bloc Top commentaire ne doit pas apparaître sur le site public.

### 5.12 Automatisations

La table `automation_jobs` doit être traitée par un worker ou un service planifié.

Les types d’automatisation sont notamment :

- confirmation de demande ;
- notification Admin ;
- rappel d’événement ;
- invitation d’avis ;
- mise à jour de statut.

Chaque tâche conserve son statut, son nombre de tentatives, sa dernière erreur, sa date d’exécution prévue et sa date de traitement.

---

## 6. Architecture technique

### 6.1 Frontend

- React 19 ;
- TypeScript ;
- Vite ;
- Tailwind CSS v4 ;
- React Router ;
- composants fonctionnels ;
- responsive mobile-first ;
- thèmes clair et sombre ;
- états de chargement, succès, erreur et liste vide.

### 6.2 Backend

- Node.js 22 ;
- Express 5 ;
- validation et normalisation serveur ;
- Helmet ;
- CORS configurable ;
- rate limiting ;
- honeypot anti-spam ;
- client Supabase utilisant `service_role` ;
- client Resend ;
- contrôles de rôles et permissions.

### 6.3 Base de données et services

- Supabase PostgreSQL ;
- Supabase Auth pour le personnel uniquement ;
- Supabase Storage privé ;
- Row Level Security ;
- Resend pour les e-mails ;
- migrations SQL versionnées.

### 6.4 Gestionnaire de paquets

Le projet utilise exclusivement npm :

```text
package-lock.json
npm ci
npm run dev
npm run dev:api
npm run test
npm run typecheck
npm run build
npm run check
```

`pnpm-lock.yaml` ne doit pas être réintroduit.

---

## 7. Modèle de données

Le schéma principal comporte les tables suivantes :

1. `profiles` ;
2. `permissions` ;
3. `profile_permissions` ;
4. `services` ;
5. `events` ;
6. `event_status_history` ;
7. `event_services` ;
8. `event_collaborators` ;
9. `email_messages` ;
10. `email_attachments` ;
11. `quote_deliveries` ;
12. `event_documents` ;
13. `gantt_tasks` ;
14. `review_invitations` ;
15. `reviews` ;
16. `site_settings` ;
17. `languages` ;
18. `email_templates` ;
19. `automation_jobs` ;
20. `audit_logs`.

Les migrations canoniques sont :

```text
supabase/migrations/202612140001_initial_schema.sql
supabase/migrations/202612150001_enquiry_details.sql
```

Toute évolution après installation doit utiliser une nouvelle migration non destructive. La migration initiale ne doit pas être rejouée sur une base contenant des données.

---

## 8. Sécurité et confidentialité

### 8.1 Secrets

Les valeurs suivantes restent exclusivement côté serveur :

- `SUPABASE_SERVICE_ROLE_KEY` ;
- `RESEND_API_KEY` ;
- `RESEND_WEBHOOK_SECRET` ;
- tout token, mot de passe ou secret d’hébergement.

Elles ne doivent jamais être :

- incluses dans React ;
- ajoutées à Git ;
- copiées dans Discord ;
- exposées dans une capture d’écran ;
- écrites dans les logs.

### 8.2 Contrôle d’accès

- La RLS est activée sur toutes les tables exposées.
- Express vérifie également les rôles et permissions pour les opérations sensibles.
- Un Admin limité ne peut pas lire un dossier non autorisé.
- Un compte inactif est refusé.
- Seul un Super Admin gère les comptes.
- Les clients n’utilisent jamais Supabase Auth.

### 8.3 Formulaires publics

Les formulaires doivent utiliser :

- validation côté client et côté serveur ;
- longueurs maximales ;
- normalisation des valeurs ;
- limite de taille JSON ;
- rate limiting ;
- honeypot ;
- messages d’erreur ne révélant aucun détail interne.

### 8.4 Journalisation

Les logs ne doivent pas contenir le corps complet des formulaires, les clés secrètes ou les documents clients. Les actions administratives importantes sont enregistrées dans `audit_logs`.

---

## 9. Exigences non fonctionnelles

### 9.1 Responsive

L’application doit fonctionner au minimum sur :

- mobile à partir de 320 px ;
- tablette ;
- ordinateur portable ;
- grand écran.

### 9.2 Accessibilité

- navigation au clavier ;
- focus visible ;
- libellés liés aux champs ;
- états annoncés avec `aria-live` ;
- contraste suffisant ;
- respect de `prefers-reduced-motion` ;
- lien d’évitement vers le contenu ;
- structure sémantique cohérente.

### 9.3 Performance

- images converties en WebP ou AVIF selon le besoin ;
- dimensions adaptées aux écrans ;
- chargement différé des médias non prioritaires ;
- limitation des dépendances inutiles ;
- bundle surveillé pendant le développement.

### 9.4 Compatibilité

L’application doit être testée sur les versions récentes de Chrome, Firefox, Edge et Safari.

### 9.5 Langues

Le français est la langue initiale. La base doit permettre l’ajout et l’activation d’autres langues ainsi que des modèles d’e-mails associés.

---

## 10. Tests et qualité

### 10.1 Tests automatisés

Les tests doivent couvrir au minimum :

- validation Contact ;
- validation Estimate ;
- route `/health` ;
- création d’un dossier ;
- génération des références ;
- snapshot des prestations ;
- conversion du budget ;
- erreurs Supabase ;
- erreurs Resend et relances ;
- comptes inactifs ;
- permissions Admin ;
- droits Super Admin ;
- RLS ;
- transitions de statut ;
- devis non archivés ;
- webhook entrant ;
- avis et lien unique ;
- Top commentaire ;
- Gantt.

### 10.2 Commande de validation

```bash
npm ci
npm run check
npm audit --omit=dev
```

`npm run check` doit exécuter les tests, TypeScript et le build.

### 10.3 Intégration continue

Une GitHub Action doit exécuter à chaque pull request :

```bash
npm ci
npm run test
npm run typecheck
npm run build
npm audit --omit=dev
```

---

## 11. Déploiement

### 11.1 Frontend

- build Vite statique ;
- HTTPS ;
- fallback SPA pour `/formulaire` et `/admin` ;
- variable `VITE_API_URL` pointant vers le backend de production ;
- métadonnées et indexation configurées pour la production.

### 11.2 Backend

- service Node/Express séparé ;
- HTTPS ;
- secrets définis par l’hébergeur ;
- CORS limité aux domaines autorisés ;
- route `/health` disponible ;
- journaux sans données sensibles.

### 11.3 Supabase

- migrations installées dans l’ordre ;
- RLS et politiques vérifiées ;
- premier Super Admin créé après validation ;
- bucket `event-documents` privé ;
- sauvegarde et surveillance activées selon l’offre retenue.

### 11.4 Resend

- domaine vérifié ;
- adresse d’expédition réelle ;
- adresse de réception ;
- webhook entrant ;
- secret webhook ;
- suivi des échecs et nouvelles tentatives.

---

## 12. Variables d’environnement

### 12.1 Frontend

```env
VITE_API_URL=
VITE_CONTACT_EMAIL=
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
```

### 12.2 Backend

```env
PORT=
FRONTEND_URL=
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
RESEND_API_KEY=
RESEND_FROM_EMAIL=
RESEND_WEBHOOK_SECRET=
CONTACT_EMAIL=
```

Le fichier `.env.example` documente les noms, mais ne contient aucune vraie valeur secrète.

---

## 13. Hors périmètre initial

Sont exclus du MVP sauf demande ultérieure :

- création de comptes clients ;
- paiement en ligne ;
- archivage des PDF de devis ;
- messagerie instantanée séparée des e-mails ;
- application mobile native ;
- génération automatique d’un devis sans validation humaine ;
- exposition de la clé `service_role` au navigateur.

---

## 14. Livrables attendus

- code source React/TypeScript ;
- backend Express ;
- migrations Supabase ;
- script SQL de vérification ;
- tests automatisés ;
- workflow CI ;
- `.env.example` ;
- documentation d’architecture ;
- documentation d’installation ;
- documentation de déploiement ;
- guide d’utilisation Admin/Super Admin ;
- rapport des tests finaux.

---

## 15. Phasage recommandé

### Phase 1 — Fondation

- dépendances et npm ;
- TypeScript et build ;
- architecture ;
- schéma Supabase ;
- configuration des environnements.

### Phase 2 — Demandes publiques

- Contact ;
- Estimate ;
- création des dossiers ;
- notifications et confirmations ;
- prestations et budgets publics.

### Phase 3 — Administration

- Auth ;
- premier Super Admin ;
- rôles et permissions ;
- tableau de bord ;
- dossiers et statuts.

### Phase 4 — Production événementielle

- devis ;
- e-mails entrants ;
- documents ;
- Gantt ;
- automatisations.

### Phase 5 — Avis et finalisation

- invitations d’avis ;
- modération ;
- Top commentaire ;
- tests complets ;
- CI ;
- SEO, accessibilité et déploiement.

---

## 16. Critères d’acceptation globaux

Le projet est considéré comme terminé lorsque :

- [ ] le site public est responsive et accessible ;
- [ ] les prestations et budgets proviennent de Supabase ;
- [ ] Contact crée un dossier et envoie les e-mails attendus ;
- [ ] Estimate crée un dossier avec ses informations métier ;
- [ ] aucun client ne doit créer de compte ;
- [ ] un Admin inactif ne peut pas accéder à l’administration ;
- [ ] un Admin limité ne peut pas accéder aux dossiers non autorisés ;
- [ ] seul le Super Admin gère les comptes ;
- [ ] les six statuts et leur historique fonctionnent ;
- [ ] les devis sont envoyés sans archivage du PDF ou du contenu ;
- [ ] les réponses e-mail sont rattachées automatiquement ou manuellement ;
- [ ] les pièces jointes autorisées sont privées ;
- [ ] le Gantt est utilisable ;
- [ ] les avis utilisent un lien unique, expirant et consommable une fois ;
- [ ] un seul Top commentaire peut être sélectionné ;
- [ ] les automatisations peuvent être relancées après un échec ;
- [ ] toutes les tables exposées sont protégées par RLS ;
- [ ] aucun secret n’est présent dans Git ou le bundle frontend ;
- [ ] `npm ci` réussit ;
- [ ] les tests, TypeScript et le build passent ;
- [ ] le parcours complet est validé sur les vrais services Supabase et Resend ;
- [ ] le frontend, le backend et les webhooks sont déployés et vérifiés.

---

## 17. Définition de « terminé » pour une fonctionnalité

Une fonctionnalité est terminée uniquement si :

1. son comportement correspond au cahier des charges ;
2. les droits d’accès sont vérifiés côté serveur et dans la base ;
3. les états chargement, vide, succès et erreur sont traités ;
4. les tests automatisés associés passent ;
5. TypeScript et le build passent ;
6. aucune donnée sensible n’est exposée ;
7. la documentation utile est mise à jour ;
8. le résultat est vérifié sur l’environnement cible lorsque des services externes sont concernés.
