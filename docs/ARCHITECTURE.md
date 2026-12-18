# Architecture technique SAP

## 1. Objectif

Cette architecture couvre le parcours du cahier des charges : présentation des prestations et budgets indicatifs, demandes client sans compte, dossiers d’événements, devis envoyés par e-mail sans archivage, réponses et pièces jointes rattachées au dossier, planification Gantt, avis par lien unique, administration et Super Administration.

## 2. Principes obligatoires

- Les clients n’ont pas de compte Supabase Auth.
- Supabase Auth est réservé aux Admins et Super Admins.
- React ne reçoit jamais la clé `service_role`, la clé Resend ni le secret des webhooks.
- Les écritures publiques passent par Express après validation, limitation de débit et contrôle anti-spam.
- La RLS reste activée sur toutes les tables du schéma `public`.
- Les autorisations sont contrôlées par la RLS et par Express pour les opérations sensibles.
- Un devis est généré temporairement, envoyé, puis détruit. Ni le PDF ni son contenu ne sont archivés.
- Les appels externes sont mis en file dans `automation_jobs`; les triggers PostgreSQL n’envoient aucun e-mail directement.

## 3. Composants

### React + Vite

Responsabilités :

- pages publiques et responsive ;
- lecture publique des prestations actives, budgets indicatifs, paramètres publics et avis publiés ;
- formulaires Contact, Estimate et avis ;
- authentification du personnel avec Supabase Auth ;
- tableau de bord Admin/Super Admin ;
- états de chargement, succès et erreur.

Accès autorisé :

- clé Supabase publiable uniquement ;
- lectures publiques filtrées par RLS ;
- lectures et modifications du personnel avec le JWT Supabase ;
- appels HTTPS vers Express pour toutes les écritures publiques et les opérations privilégiées.

### Express

Express est la frontière serveur de confiance et doit être déployé séparément du frontend statique.

Responsabilités :

- validation et normalisation des requêtes ;
- rate limiting, anti-spam et journalisation sans données personnelles ;
- création des références `EVT-...` et des dossiers ;
- utilisation serveur de `SUPABASE_SERVICE_ROLE_KEY` ;
- génération temporaire des devis ;
- envoi des e-mails avec Resend ;
- réception et vérification des webhooks Resend ;
- rattachement automatique ou manuel des réponses ;
- traitement de `automation_jobs` ;
- gestion des comptes Auth via l’Admin API, réservée au Super Admin.

Routes cibles :

| Méthode | Route | Accès | Rôle |
|---|---|---|---|
| POST | `/api/contact` | Public protégé | Créer une demande de contact et un dossier |
| POST | `/api/estimates` | Public protégé | Créer une demande d’estimation et un dossier |
| POST | `/api/reviews/:token` | Lien unique | Déposer un avis |
| GET | `/api/admin/session` | Personnel actif | Restaurer le profil, le rôle et les permissions |
| GET | `/api/admin/dashboard` | Personnel actif | Charger les modules autorisés du tableau de bord |
| PATCH | `/api/admin/events/:eventId/assignment` | `events.assign` | Affecter un responsable |
| PATCH | `/api/admin/events/:eventId/status` | `events.manage` | Appliquer uniquement la prochaine transition autorisée et alimenter l’historique avec l’auteur |
| POST | `/api/admin/gantt` | `gantt.manage` | Ajouter une tâche avec dates et responsable |
| PATCH | `/api/admin/gantt/:taskId` | `gantt.manage` | Modifier la progression, le responsable, les dates ou le contenu d’une tâche |
| POST | `/api/admin/gantt/reorder` | `gantt.manage` | Réordonner atomiquement les tâches d’un événement |
| PATCH | `/api/admin/reviews/:reviewId` | `reviews.manage` | Publier, masquer ou choisir le Top commentaire |
| POST | `/api/admin/quotes/prepare` | `quotes.send` | Valider et prévisualiser les totaux sans enregistrer le contenu |
| POST | `/api/admin/quotes/:eventId/send` | Admin autorisé | Générer, envoyer puis supprimer un devis temporaire |
| POST | `/api/admin/quotes/:quoteId/retry` | Admin autorisé | Régénérer et renvoyer un devis en échec |
| POST | `/api/admin/emails/:messageId/attach` | Admin autorisé | Rattacher manuellement un e-mail |
| POST | `/api/super-admin/users` | Super Admin | Créer un compte administrateur |
| PATCH | `/api/super-admin/users/:id` | Super Admin | Activer, désactiver ou modifier un compte |
| POST | `/webhooks/resend` | Signature Resend | Recevoir les événements et e-mails entrants |
| GET | `/health` | Public | Vérifier le service sans exposer de secret |

Transitions manuelles autorisées :

```text
demande_recue → en_preparation → devis_envoye → confirme → en_production → termine
```

L’envoi réussi d’un devis fait passer automatiquement le dossier de `en_preparation` à `devis_envoye`. L’opération est atomique et l’Admin ayant approuvé l’envoi est enregistré comme auteur.

### Supabase PostgreSQL

Responsabilités :

- source de vérité métier ;
- relations, contraintes et index ;
- Auth pour le personnel ;
- RLS et permissions ;
- historique append-only des statuts ;
- file d’automatisation ;
- stockage privé des documents autorisés.

Le schéma canonique se trouve dans :

```text
supabase/migrations/202612140001_initial_schema.sql
```

### Supabase Storage

- bucket privé `event-documents` ;
- chemin : `<event_uuid>/<nom-sécurisé>` ;
- accès selon le dossier et la permission ;
- URL signée de courte durée ;
- contrôle serveur du type MIME, de la signature réelle, de la taille et du nom ;
- aucun bucket pour les devis.

### Resend

Responsabilités :

- confirmations de demandes ;
- envoi des devis temporaires ;
- notifications et rappels ;
- invitations d’avis ;
- webhooks d’état d’envoi ;
- réception des réponses si le domaine et la fonction inbound sont configurés.

## 4. Parcours des données

### Demande publique

1. React envoie les données à Express.
2. Express valide, limite le débit et applique l’anti-spam.
3. Express crée la référence et le dossier avec la clé serveur.
4. Express associe les prestations sélectionnées et leur budget snapshot.
5. Express ajoute les notifications à `automation_jobs`.
6. Le worker envoie les e-mails avec Resend et met à jour leur statut.

### Devis

1. Un Admin autorisé demande l’envoi.
2. Express relit les données métier courantes et enregistre une livraison avec un bail de traitement ; une reprise revendique atomiquement une livraison en échec ou un bail expiré depuis 15 minutes.
3. Chaque bail possède un jeton unique : seul son propriétaire peut confirmer l’envoi ou enregistrer l’échec.
4. Express génère le PDF dans un emplacement temporaire.
5. Resend envoie le PDF au client.
6. Express enregistre uniquement référence, date, destinataire et statut, puis fait avancer le dossier atomiquement.
7. Un échec fournisseur rend la livraison réessayable ; un succès fournisseur dont la confirmation SQL est incertaine n’est jamais reclassé en échec.
8. Le fichier temporaire est supprimé, succès ou échec compris.

### Réponse par e-mail

1. Resend appelle `/webhooks/resend`.
2. Express vérifie la signature avant de lire le contenu.
3. La référence `EVT-...` est recherchée dans le sujet, les en-têtes et le texte.
4. Les copies de devis et leur contenu sont filtrés et non archivés.
5. Un message reconnu est rattaché au dossier ; sinon il passe à `a_rattacher`.
6. Les pièces jointes autorisées sont analysées puis stockées dans le bucket privé.

### Avis

1. Le passage d’un événement à `termine` ajoute un job d’invitation.
2. Le worker génère un jeton aléatoire ; seul son hash est stocké.
3. Le client reçoit le lien unique sans créer de compte.
4. Express consomme le jeton une seule fois dans une transaction.
5. L’avis reste `en_attente` jusqu’à modération.
6. La base garantit qu’un seul avis publié peut être Top commentaire.

## 5. Variables d’environnement

Le navigateur utilise seulement :

```text
VITE_API_URL
VITE_SUPABASE_URL
VITE_SUPABASE_PUBLISHABLE_KEY
```

Le serveur utilise :

```text
PORT
FRONTEND_URL
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
RESEND_API_KEY
RESEND_WEBHOOK_SECRET
CONTACT_EMAIL
```

## 6. Déploiement

- Frontend : build Vite statique avec fallback SPA pour `/formulaire` et `/admin`.
- Backend : service Node.js séparé exécutant Express.
- Base/Auth/Storage : projet Supabase.
- Domaine e-mail : domaine Resend vérifié.
- Secrets : variables de l’hébergeur, jamais dans Git ou React.

## 7. Ordre d’implémentation

1. Importer et vérifier le schéma Supabase.
2. Créer le premier Super Admin.
3. Ajouter le client Supabase React pour les lectures publiques.
4. Structurer Express par routes, services et middlewares.
5. Implémenter Contact puis Estimate avec tests.
6. Implémenter Auth et les écrans Admin.
7. Implémenter le workflow devis temporaire.
8. Implémenter les webhooks et e-mails entrants.
9. Implémenter Gantt, avis et automatisations.
10. Exécuter les tests complets de rôle, RLS et parcours métier.

## 8. Critères d’acceptation d’architecture

- Aucun secret serveur dans le bundle React.
- Aucune écriture publique directe dans Supabase.
- Toutes les tables publiques ont la RLS.
- Un Admin limité ne peut pas accéder à un dossier non autorisé.
- Seul un Super Admin gère les comptes.
- Aucun devis ni copie de devis n’est conservé.
- Les pièces jointes sont privées et rattachées à un dossier accessible.
- Les appels Resend sont exécutés hors transaction et peuvent être réessayés.
