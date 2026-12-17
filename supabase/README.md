# Supabase — SAP

## Schéma canonique

```text
supabase/migrations/202612140001_initial_schema.sql
supabase/migrations/202612150001_enquiry_details.sql
supabase/migrations/202612160001_admin_security_hardening.sql
```

La migration initiale crée les types, les 20 tables métier, les contraintes, les index, les triggers, les politiques RLS, les privilèges et le bucket privé `event-documents`. La deuxième ajoute les champs propres aux demandes Contact et Estimate. La troisième impose Express comme unique frontière d’écriture Admin et renforce les politiques et contraintes associées.

## Installation sur un projet vide

1. Ouvrir le projet dans le Dashboard Supabase.
2. Ouvrir **SQL Editor** puis **New query**.
3. Copier tout le contenu de la migration initiale.
4. Exécuter une seule fois.
5. Exécuter ensuite `202612150001_enquiry_details.sql`.
6. Exécuter `202612160001_admin_security_hardening.sql`.
7. Exécuter enfin `supabase/tests/verify_schema.sql`.

Ne jamais placer `SUPABASE_SERVICE_ROLE_KEY` dans React, un fichier suivi par Git ou une capture publique.

## Projet déjà initialisé

Ne pas modifier puis rejouer la migration initiale pour faire évoluer une base contenant des données. Créer une nouvelle migration non destructive dans `supabase/migrations/`.

## Premier Super Admin

Après l’import et les vérifications :

1. créer le compte dans Supabase Auth ;
2. récupérer son UUID ;
3. exécuter :

```sql
UPDATE public.profiles
SET role = 'super_admin', is_active = true
WHERE id = '<uuid-du-compte>';
```

Cette opération n’est pas incluse automatiquement afin de ne pas inventer de compte ni de secret.

## Vérifications applicatives encore nécessaires

Le contrôle SQL ne remplace pas les tests avec de vrais JWT. Tester ensuite :

- visiteur anonyme ;
- Admin inactif ;
- Admin limité ;
- Admin avec permissions ;
- Super Admin ;
- backend Express avec `service_role`.

Les formulaires publics, les liens d’avis, les webhooks Resend et les automatisations doivent passer par Express.
