-- Vérification en lecture seule du schéma SAP.
-- À exécuter après la migration initiale dans le SQL Editor Supabase.

-- 1. Tables attendues et RLS.
WITH expected(table_name) AS (
    VALUES
        ('profiles'), ('permissions'), ('profile_permissions'), ('services'),
        ('events'), ('event_status_history'), ('event_services'),
        ('event_collaborators'), ('email_messages'), ('email_attachments'),
        ('quote_deliveries'), ('event_documents'), ('gantt_tasks'),
        ('review_invitations'), ('reviews'), ('site_settings'), ('languages'),
        ('email_templates'), ('automation_jobs'), ('audit_logs')
), actual AS (
    SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
)
SELECT
    e.table_name,
    (a.table_name IS NOT NULL) AS table_exists,
    COALESCE(a.rls_enabled, false) AS rls_enabled
FROM expected e
LEFT JOIN actual a USING (table_name)
ORDER BY e.table_name;

-- Résultat attendu : 20 lignes avec table_exists=true et rls_enabled=true.

-- 2. Clés étrangères du modèle.
SELECT
    tc.table_name,
    tc.constraint_name,
    kcu.column_name,
    ccu.table_name AS referenced_table,
    ccu.column_name AS referenced_column
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON kcu.constraint_name = tc.constraint_name
 AND kcu.constraint_schema = tc.constraint_schema
JOIN information_schema.constraint_column_usage ccu
  ON ccu.constraint_name = tc.constraint_name
 AND ccu.constraint_schema = tc.constraint_schema
WHERE tc.constraint_schema = 'public'
  AND tc.constraint_type = 'FOREIGN KEY'
ORDER BY tc.table_name, tc.constraint_name;

-- 3. Politiques RLS installées.
SELECT schemaname, tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 4. Fonctions SECURITY DEFINER et search_path.
SELECT
    p.proname AS function_name,
    p.prosecdef AS security_definer,
    p.proconfig AS function_config,
    has_function_privilege('public', p.oid, 'EXECUTE') AS public_can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef = true
ORDER BY p.proname;

-- Résultat attendu : function_config contient search_path et public_can_execute=false.

-- 5. La table des devis ne doit contenir aucun PDF, contenu, chemin ou montant.
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'quote_deliveries'
ORDER BY ordinal_position;

-- Colonnes attendues uniquement : id, event_id, reference, delivery_date,
-- recipient_email, send_status, retry_claimed_at, retry_claim_token.

-- 6. Aucun bucket de devis ; bucket des documents privé.
SELECT id, name, public, file_size_limit
FROM storage.buckets
ORDER BY id;

-- Résultat attendu : event-documents public=false et aucun bucket de devis.

-- 7. Un seul Top commentaire possible.
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'reviews'
  AND indexname = 'reviews_single_top_idx';

-- 8. Statuts métier.
SELECT t.typname AS enum_name, e.enumlabel AS enum_value, e.enumsortorder
FROM pg_type t
JOIN pg_enum e ON e.enumtypid = t.oid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
  AND t.typname IN (
      'app_role', 'event_status', 'email_direction',
      'email_message_status', 'quote_send_status', 'review_status',
      'document_kind', 'automation_kind', 'job_status'
  )
ORDER BY t.typname, e.enumsortorder;

-- 9. Données de base.
SELECT code, label FROM public.permissions ORDER BY code;
SELECT code, label, is_default, is_active FROM public.languages ORDER BY code;

-- 10. Résumé numérique.
SELECT
    (SELECT count(*)
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'
       AND c.relname IN (
           'profiles', 'permissions', 'profile_permissions', 'services',
           'events', 'event_status_history', 'event_services',
           'event_collaborators', 'email_messages', 'email_attachments',
           'quote_deliveries', 'event_documents', 'gantt_tasks',
           'review_invitations', 'reviews', 'site_settings', 'languages',
           'email_templates', 'automation_jobs', 'audit_logs'
       )) AS expected_tables_present,
    (SELECT count(*)
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'
       AND c.relrowsecurity = true
       AND c.relname IN (
           'profiles', 'permissions', 'profile_permissions', 'services',
           'events', 'event_status_history', 'event_services',
           'event_collaborators', 'email_messages', 'email_attachments',
           'quote_deliveries', 'event_documents', 'gantt_tasks',
           'review_invitations', 'reviews', 'site_settings', 'languages',
           'email_templates', 'automation_jobs', 'audit_logs'
       )) AS expected_tables_with_rls;

-- Résultat attendu : 20 et 20.

-- 11. Durcissement Admin : le navigateur authentifié ne doit pas écrire
-- directement dans les tables métier privilégiées.
SELECT
    has_table_privilege('authenticated', 'public.events', 'UPDATE') AS events_direct_update_forbidden,
    has_table_privilege('authenticated', 'public.quote_deliveries', 'INSERT') AS quote_direct_insert_forbidden,
    has_table_privilege('authenticated', 'public.reviews', 'UPDATE') AS review_direct_update_forbidden,
    has_table_privilege('authenticated', 'public.gantt_tasks', 'INSERT') AS gantt_direct_insert_forbidden;
-- Résultat attendu : false, false, false, false.

SELECT policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'event_services'
ORDER BY policyname;
-- Résultat attendu : politiques SELECT, INSERT, UPDATE et DELETE séparées.

SELECT tgname
FROM pg_trigger
WHERE tgrelid = 'public.email_attachments'::regclass
  AND tgname = 'email_attachments_event_consistency'
  AND NOT tgisinternal;
-- Résultat attendu : une ligne.

SELECT
    has_column_privilege('anon', 'public.site_settings', 'key', 'SELECT') AS public_key_visible,
    has_column_privilege('anon', 'public.site_settings', 'updated_by', 'SELECT') AS actor_hidden;
-- Résultat attendu : true, false.

-- 12. Workflow métier et Gantt : seuls les appels serveur peuvent exécuter
-- les opérations atomiques ajoutées par la quatrième migration.
SELECT
    to_regprocedure('public.change_event_status(uuid,public.event_status,uuid)') IS NOT NULL
        AS status_workflow_exists,
    to_regprocedure('public.claim_quote_retry(uuid,timestamptz,uuid)') IS NOT NULL
        AS quote_retry_claim_exists,
    to_regprocedure('public.mark_quote_failed(uuid,timestamptz,uuid)') IS NOT NULL
        AS quote_failure_workflow_exists,
    to_regprocedure('public.mark_quote_sent(uuid,timestamptz,uuid,uuid)') IS NOT NULL
        AS quote_workflow_exists,
    to_regprocedure('public.mark_quote_sent(uuid,timestamptz,uuid)') IS NULL
        AS legacy_quote_workflow_removed,
    to_regprocedure('public.reorder_gantt_tasks(uuid,uuid[])') IS NOT NULL
        AS gantt_reorder_exists;
-- Résultat attendu : true, true, true, true, true, true.

SELECT tgname
FROM pg_trigger
WHERE tgrelid = 'public.events'::regclass
  AND tgname = 'events_guard_status_transition'
  AND NOT tgisinternal;
-- Résultat attendu : une ligne.

SELECT tgname
FROM pg_trigger
WHERE tgrelid = 'public.quote_deliveries'::regclass
  AND tgname = 'quote_delivery_sync_event'
  AND NOT tgisinternal;
-- Résultat attendu : zéro ligne (ancien trigger supprimé).

SELECT tgname
FROM pg_trigger
WHERE tgrelid = 'public.gantt_tasks'::regclass
  AND tgname = 'gantt_tasks_append_sort_order'
  AND NOT tgisinternal;
-- Résultat attendu : une ligne.

SELECT conname, condeferrable, condeferred
FROM pg_constraint
WHERE conrelid = 'public.gantt_tasks'::regclass
  AND conname = 'gantt_tasks_event_sort_order_unique';
-- Résultat attendu : une ligne avec true, true.

SELECT
    has_function_privilege(
        'service_role',
        'public.change_event_status(uuid,public.event_status,uuid)',
        'EXECUTE'
    ) AS service_role_can_change_status,
    has_function_privilege(
        'authenticated',
        'public.change_event_status(uuid,public.event_status,uuid)',
        'EXECUTE'
    ) AS browser_cannot_change_status,
    has_function_privilege(
        'service_role',
        'public.claim_quote_retry(uuid,timestamptz,uuid)',
        'EXECUTE'
    ) AS service_role_can_claim_quote_retry,
    has_function_privilege(
        'authenticated',
        'public.claim_quote_retry(uuid,timestamptz,uuid)',
        'EXECUTE'
    ) AS browser_cannot_claim_quote_retry,
    has_function_privilege(
        'service_role',
        'public.mark_quote_failed(uuid,timestamptz,uuid)',
        'EXECUTE'
    ) AS service_role_can_mark_quote_failed,
    has_function_privilege(
        'authenticated',
        'public.mark_quote_failed(uuid,timestamptz,uuid)',
        'EXECUTE'
    ) AS browser_cannot_mark_quote_failed,
    has_function_privilege(
        'service_role',
        'public.mark_quote_sent(uuid,timestamptz,uuid,uuid)',
        'EXECUTE'
    ) AS service_role_can_mark_quote_sent,
    has_function_privilege(
        'authenticated',
        'public.mark_quote_sent(uuid,timestamptz,uuid,uuid)',
        'EXECUTE'
    ) AS browser_cannot_mark_quote_sent,
    has_function_privilege(
        'service_role',
        'public.reorder_gantt_tasks(uuid,uuid[])',
        'EXECUTE'
    ) AS service_role_can_reorder_gantt,
    has_function_privilege(
        'authenticated',
        'public.reorder_gantt_tasks(uuid,uuid[])',
        'EXECUTE'
    ) AS browser_cannot_reorder_gantt;
-- Résultat attendu : true, false, true, false, true, false, true, false, true, false.
