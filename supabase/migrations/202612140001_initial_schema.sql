-- ============================================================================
-- Agence événementielle — Supabase PostgreSQL
-- Architecture : React -> Express -> Supabase (PostgreSQL, Auth, Storage)
-- Référence pédagogique : schéma Supabase du PDF « Marketplace locale ».
--
-- Principes de sécurité :
--   * Supabase Auth est réservé aux Admins et Super Admins.
--   * Les clients n'ont jamais de compte.
--   * Les formulaires publics, réponses e-mail et avis passent par Express,
--     qui utilise la clé service_role. Cette clé ne va jamais dans React.
--   * RLS est activée sur toutes les tables du schéma public.
--   * Un devis n'est jamais archivé : ni PDF, ni contenu, ni copie en pièce jointe.
--     La table quote_deliveries conserve seulement sa relation au dossier, sa
--     référence, sa date, son destinataire et son statut d'envoi.
--
-- À exécuter dans le SQL Editor d'un projet Supabase neuf.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;


-- ============================================================================
-- 1. Types métier
-- ============================================================================

DO $$ BEGIN
    CREATE TYPE public.app_role AS ENUM ('admin', 'super_admin');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.event_status AS ENUM (
        'demande_recue',
        'en_preparation',
        'devis_envoye',
        'confirme',
        'en_production',
        'termine'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.email_direction AS ENUM ('entrant', 'sortant');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.email_message_status AS ENUM (
        'recu', 'a_rattacher', 'rattache', 'en_attente', 'envoye', 'echec'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.quote_send_status AS ENUM ('en_attente', 'envoye', 'echec');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.review_status AS ENUM ('en_attente', 'publie', 'masque');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.document_kind AS ENUM (
        'piece_jointe_client', 'document_agence', 'document_production'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.automation_kind AS ENUM (
        'confirmation_demande',
        'notification_admin',
        'rappel_evenement',
        'invitation_avis',
        'mise_a_jour_statut'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.job_status AS ENUM ('en_attente', 'en_cours', 'termine', 'echec');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


-- ============================================================================
-- 2. Fonctions utilitaires
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;


-- ============================================================================
-- 3. Comptes administrateurs liés à Supabase Auth
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.profiles (
    id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    role public.app_role NOT NULL DEFAULT 'admin',
    display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 120),
    is_active boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS profiles_set_updated_at ON public.profiles;
CREATE TRIGGER profiles_set_updated_at
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Tout nouveau compte Auth devient un Admin inactif. Il doit être activé par un
-- Super Admin via Express utilisant l'Admin API Supabase.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.profiles (id, role, display_name, is_active)
    VALUES (
        NEW.id,
        'admin'::public.app_role,
        COALESCE(
            NULLIF(NEW.raw_user_meta_data ->> 'display_name', ''),
            split_part(COALESCE(NEW.email, NEW.id::text), '@', 1)
        ),
        false
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE TABLE IF NOT EXISTS public.permissions (
    code text PRIMARY KEY,
    label text NOT NULL,
    description text
);

CREATE TABLE IF NOT EXISTS public.profile_permissions (
    profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    permission_code text NOT NULL REFERENCES public.permissions(code) ON DELETE CASCADE,
    granted_at timestamptz NOT NULL DEFAULT now(),
    granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    PRIMARY KEY (profile_id, permission_code)
);

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.is_active = true
    );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.role = 'super_admin'
          AND p.is_active = true
    );
$$;

CREATE OR REPLACE FUNCTION public.has_permission(required_code text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT public.is_super_admin()
        OR EXISTS (
            SELECT 1
            FROM public.profile_permissions pp
            JOIN public.profiles p ON p.id = pp.profile_id
            WHERE pp.profile_id = auth.uid()
              AND pp.permission_code = required_code
              AND p.is_active = true
        );
$$;


-- ============================================================================
-- 4. Prestations et budgets indicatifs
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.services (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 2 AND 150),
    slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
    description text NOT NULL,
    base_budget_cents integer NOT NULL CHECK (base_budget_cents >= 0),
    currency char(3) NOT NULL DEFAULT 'EUR' CHECK (currency ~ '^[A-Z]{3}$'),
    is_active boolean NOT NULL DEFAULT true,
    display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS services_public_idx
    ON public.services (is_active, display_order);

DROP TRIGGER IF EXISTS services_set_updated_at ON public.services;
CREATE TRIGGER services_set_updated_at
BEFORE UPDATE ON public.services
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- ============================================================================
-- 5. Dossiers d'événements sans compte client
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reference text NOT NULL UNIQUE CHECK (reference ~ '^EVT-[A-Z0-9-]{6,30}$'),
    client_first_name text NOT NULL CHECK (char_length(client_first_name) BETWEEN 1 AND 100),
    client_last_name text NOT NULL CHECK (char_length(client_last_name) BETWEEN 1 AND 100),
    client_email text NOT NULL CHECK (client_email = lower(client_email)),
    client_phone text,
    event_title text NOT NULL CHECK (char_length(event_title) BETWEEN 3 AND 180),
    event_description text,
    event_start_at timestamptz,
    event_end_at timestamptz,
    venue text,
    status public.event_status NOT NULL DEFAULT 'demande_recue',
    assigned_admin_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    source text NOT NULL DEFAULT 'formulaire_site'
        CHECK (source IN ('formulaire_site', 'email', 'creation_admin')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT events_dates_valid CHECK (
        event_end_at IS NULL OR event_start_at IS NULL OR event_end_at > event_start_at
    )
);

CREATE INDEX IF NOT EXISTS events_status_idx ON public.events(status);
CREATE INDEX IF NOT EXISTS events_assigned_admin_idx ON public.events(assigned_admin_id);
CREATE INDEX IF NOT EXISTS events_start_idx ON public.events(event_start_at);
CREATE INDEX IF NOT EXISTS events_email_idx ON public.events(lower(client_email));

DROP TRIGGER IF EXISTS events_set_updated_at ON public.events;
CREATE TRIGGER events_set_updated_at
BEFORE UPDATE ON public.events
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Historique immuable des changements de statut.
CREATE TABLE IF NOT EXISTS public.event_status_history (
    id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    old_status public.event_status,
    new_status public.event_status NOT NULL,
    changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS event_status_history_event_idx
    ON public.event_status_history(event_id, changed_at DESC);

CREATE OR REPLACE FUNCTION public.record_event_status_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.event_status_history (
            event_id, old_status, new_status, changed_by
        ) VALUES (NEW.id, NULL, NEW.status, auth.uid());
    ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
        INSERT INTO public.event_status_history (
            event_id, old_status, new_status, changed_by
        ) VALUES (NEW.id, OLD.status, NEW.status, auth.uid());
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS events_record_status_history ON public.events;
CREATE TRIGGER events_record_status_history
AFTER INSERT OR UPDATE OF status ON public.events
FOR EACH ROW EXECUTE FUNCTION public.record_event_status_history();

CREATE TABLE IF NOT EXISTS public.event_services (
    event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    service_id uuid NOT NULL REFERENCES public.services(id) ON DELETE RESTRICT,
    service_name_snapshot text NOT NULL,
    base_budget_cents_snapshot integer NOT NULL CHECK (base_budget_cents_snapshot >= 0),
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (event_id, service_id)
);

CREATE TABLE IF NOT EXISTS public.event_collaborators (
    event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (event_id, profile_id)
);

CREATE OR REPLACE FUNCTION public.can_access_event(target_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT public.is_super_admin()
        OR (
            public.has_permission('events.view_all')
            AND public.is_staff()
        )
        OR EXISTS (
            SELECT 1
            FROM public.events e
            WHERE e.id = target_event_id
              AND e.assigned_admin_id = auth.uid()
        )
        OR EXISTS (
            SELECT 1
            FROM public.event_collaborators ec
            WHERE ec.event_id = target_event_id
              AND ec.profile_id = auth.uid()
        );
$$;


-- ============================================================================
-- 6. E-mails et pièces jointes rattachées aux dossiers
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.email_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid REFERENCES public.events(id) ON DELETE SET NULL,
    provider_message_id text NOT NULL UNIQUE,
    thread_key text,
    direction public.email_direction NOT NULL,
    sender_email text NOT NULL,
    recipient_email text NOT NULL,
    subject text NOT NULL,
    body_text text,
    status public.email_message_status NOT NULL,
    received_or_sent_at timestamptz NOT NULL,
    matched_reference text,
    attached_manually_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT email_attached_status_valid CHECK (
        (event_id IS NULL AND status IN ('a_rattacher', 'echec', 'en_attente'))
        OR event_id IS NOT NULL
    )
);

CREATE INDEX IF NOT EXISTS email_messages_event_idx
    ON public.email_messages(event_id, received_or_sent_at DESC);
CREATE INDEX IF NOT EXISTS email_messages_unmatched_idx
    ON public.email_messages(status) WHERE event_id IS NULL;
CREATE INDEX IF NOT EXISTS email_messages_thread_idx ON public.email_messages(thread_key);

CREATE TABLE IF NOT EXISTS public.email_attachments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email_message_id uuid NOT NULL REFERENCES public.email_messages(id) ON DELETE CASCADE,
    event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    storage_path text NOT NULL UNIQUE,
    original_filename text NOT NULL,
    mime_type text NOT NULL,
    size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 26214400),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT email_attachments_no_quote CHECK (
        lower(original_filename) !~ '(devis|quote).*[.]pdf$'
    )
);

CREATE INDEX IF NOT EXISTS email_attachments_event_idx ON public.email_attachments(event_id);


-- ============================================================================
-- 7. Devis : métadonnées minimales uniquement
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.quote_deliveries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    reference text NOT NULL UNIQUE CHECK (char_length(reference) BETWEEN 4 AND 80),
    delivery_date timestamptz,
    recipient_email text NOT NULL,
    send_status public.quote_send_status NOT NULL DEFAULT 'en_attente'
);

CREATE INDEX IF NOT EXISTS quote_deliveries_event_idx ON public.quote_deliveries(event_id);
CREATE INDEX IF NOT EXISTS quote_deliveries_status_idx ON public.quote_deliveries(send_status);

-- Aucun champ PDF, URL, storage_path, contenu, montant ou JSON n'existe dans cette table.
-- La régénération se fait à partir des données métier actuelles puis le PDF temporaire
-- est supprimé après l'envoi.

CREATE OR REPLACE FUNCTION public.sync_event_after_quote_delivery()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.send_status = 'envoye'
       AND (TG_OP = 'INSERT' OR OLD.send_status IS DISTINCT FROM NEW.send_status) THEN
        UPDATE public.events
        SET status = 'devis_envoye'
        WHERE id = NEW.event_id
          AND status IN ('demande_recue', 'en_preparation');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS quote_delivery_sync_event ON public.quote_deliveries;
CREATE TRIGGER quote_delivery_sync_event
AFTER INSERT OR UPDATE OF send_status ON public.quote_deliveries
FOR EACH ROW EXECUTE FUNCTION public.sync_event_after_quote_delivery();


-- ============================================================================
-- 8. Documents autorisés du dossier (jamais les devis)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.event_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    kind public.document_kind NOT NULL,
    storage_path text NOT NULL UNIQUE,
    original_filename text NOT NULL,
    mime_type text NOT NULL,
    size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 52428800),
    uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT event_documents_no_quote CHECK (
        lower(original_filename) !~ '(devis|quote).*[.]pdf$'
    )
);

CREATE INDEX IF NOT EXISTS event_documents_event_idx ON public.event_documents(event_id);


-- ============================================================================
-- 9. Planification Gantt
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.gantt_tasks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 180),
    description text,
    start_at timestamptz NOT NULL,
    end_at timestamptz NOT NULL,
    responsible_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    progress smallint NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT gantt_tasks_dates_valid CHECK (end_at >= start_at)
);

CREATE INDEX IF NOT EXISTS gantt_tasks_event_dates_idx
    ON public.gantt_tasks(event_id, start_at, end_at);
CREATE INDEX IF NOT EXISTS gantt_tasks_responsible_idx ON public.gantt_tasks(responsible_id);

DROP TRIGGER IF EXISTS gantt_tasks_set_updated_at ON public.gantt_tasks;
CREATE TRIGGER gantt_tasks_set_updated_at
BEFORE UPDATE ON public.gantt_tasks
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- ============================================================================
-- 10. Avis sans compte, lien unique et Top commentaire
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.review_invitations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL UNIQUE REFERENCES public.events(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    sent_at timestamptz,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT review_invitation_expiry_valid CHECK (expires_at > created_at)
);

CREATE TABLE IF NOT EXISTS public.reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL UNIQUE REFERENCES public.events(id) ON DELETE CASCADE,
    display_first_name text NOT NULL CHECK (char_length(display_first_name) BETWEEN 1 AND 80),
    rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment text NOT NULL CHECK (char_length(comment) BETWEEN 2 AND 3000),
    status public.review_status NOT NULL DEFAULT 'en_attente',
    is_top boolean NOT NULL DEFAULT false,
    submitted_at timestamptz NOT NULL DEFAULT now(),
    moderated_at timestamptz,
    moderated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT review_top_requires_published CHECK (NOT is_top OR status = 'publie')
);

-- Cette contrainte garantit qu'un seul avis peut être mis en avant à la fois.
CREATE UNIQUE INDEX IF NOT EXISTS reviews_single_top_idx
    ON public.reviews ((is_top)) WHERE is_top = true;
CREATE INDEX IF NOT EXISTS reviews_status_idx ON public.reviews(status, submitted_at DESC);

DROP TRIGGER IF EXISTS reviews_set_updated_at ON public.reviews;
CREATE TRIGGER reviews_set_updated_at
BEFORE UPDATE ON public.reviews
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Si un avis Top est masqué, le CHECK oblige l'application à retirer is_top dans
-- la même mise à jour. La page d'accueil n'affiche alors aucun bloc jusqu'au choix
-- d'un autre avis publié.


-- ============================================================================
-- 11. Paramètres, langues et modèles d'e-mails
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.site_settings (
    key text PRIMARY KEY,
    value jsonb NOT NULL,
    is_public boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

DROP TRIGGER IF EXISTS site_settings_set_updated_at ON public.site_settings;
CREATE TRIGGER site_settings_set_updated_at
BEFORE UPDATE ON public.site_settings
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.languages (
    code text PRIMARY KEY CHECK (code ~ '^[a-z]{2}(?:-[A-Z]{2})?$'),
    label text NOT NULL,
    is_default boolean NOT NULL DEFAULT false,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS languages_single_default_idx
    ON public.languages ((is_default)) WHERE is_default = true;

CREATE TABLE IF NOT EXISTS public.email_templates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    template_key text NOT NULL,
    language_code text NOT NULL REFERENCES public.languages(code) ON DELETE RESTRICT,
    subject_template text NOT NULL,
    body_template text NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (template_key, language_code)
);

DROP TRIGGER IF EXISTS email_templates_set_updated_at ON public.email_templates;
CREATE TRIGGER email_templates_set_updated_at
BEFORE UPDATE ON public.email_templates
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- ============================================================================
-- 12. Automatisations et journal d'audit
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.automation_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid REFERENCES public.events(id) ON DELETE CASCADE,
    kind public.automation_kind NOT NULL,
    status public.job_status NOT NULL DEFAULT 'en_attente',
    run_after timestamptz NOT NULL DEFAULT now(),
    attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 20),
    last_error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    processed_at timestamptz
);

CREATE INDEX IF NOT EXISTS automation_jobs_worker_idx
    ON public.automation_jobs(status, run_after);
CREATE INDEX IF NOT EXISTS automation_jobs_event_idx ON public.automation_jobs(event_id);

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    action text NOT NULL,
    entity_type text NOT NULL,
    entity_id uuid,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_logs_entity_idx
    ON public.audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx ON public.audit_logs(actor_id, created_at DESC);

-- Quand un dossier devient terminé, on programme l'envoi de l'invitation d'avis.
CREATE OR REPLACE FUNCTION public.enqueue_review_invitation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.status = 'termine' AND OLD.status IS DISTINCT FROM NEW.status THEN
        INSERT INTO public.automation_jobs (event_id, kind, status, run_after)
        SELECT NEW.id, 'invitation_avis', 'en_attente', now()
        WHERE NOT EXISTS (
            SELECT 1
            FROM public.automation_jobs j
            WHERE j.event_id = NEW.id
              AND j.kind = 'invitation_avis'
              AND j.status IN ('en_attente', 'en_cours', 'termine')
        );
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS events_enqueue_review_invitation ON public.events;
CREATE TRIGGER events_enqueue_review_invitation
AFTER UPDATE OF status ON public.events
FOR EACH ROW EXECUTE FUNCTION public.enqueue_review_invitation();


-- ============================================================================
-- 13. Aide Storage : vérifie que le premier dossier est un event_id accessible
-- ============================================================================

CREATE OR REPLACE FUNCTION public.can_access_event_storage(object_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
    event_uuid uuid;
BEGIN
    event_uuid := ((storage.foldername(object_name))[1])::uuid;
    RETURN public.can_access_event(event_uuid);
EXCEPTION WHEN OTHERS THEN
    RETURN false;
END;
$$;


-- ============================================================================
-- 14. Row Level Security
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_collaborators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gantt_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.languages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Profils : les membres actifs peuvent voir l'annuaire ; seul un Super Admin
-- peut modifier les comptes, rôles, activations et permissions.
DROP POLICY IF EXISTS profiles_staff_read ON public.profiles;
CREATE POLICY profiles_staff_read ON public.profiles
FOR SELECT TO authenticated USING (public.is_staff());

DROP POLICY IF EXISTS profiles_super_admin_write ON public.profiles;
CREATE POLICY profiles_super_admin_write ON public.profiles
FOR ALL TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS permissions_staff_read ON public.permissions;
CREATE POLICY permissions_staff_read ON public.permissions
FOR SELECT TO authenticated USING (public.is_staff());

DROP POLICY IF EXISTS permissions_super_admin_write ON public.permissions;
CREATE POLICY permissions_super_admin_write ON public.permissions
FOR ALL TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS profile_permissions_own_or_super_read ON public.profile_permissions;
CREATE POLICY profile_permissions_own_or_super_read ON public.profile_permissions
FOR SELECT TO authenticated
USING (profile_id = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS profile_permissions_super_write ON public.profile_permissions;
CREATE POLICY profile_permissions_super_write ON public.profile_permissions
FOR ALL TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

-- Prestations : lecture publique des prestations actives ; modification selon droit.
DROP POLICY IF EXISTS services_public_read ON public.services;
CREATE POLICY services_public_read ON public.services
FOR SELECT USING (is_active = true OR public.has_permission('services.manage'));

DROP POLICY IF EXISTS services_manage ON public.services;
CREATE POLICY services_manage ON public.services
FOR ALL TO authenticated
USING (public.has_permission('services.manage'))
WITH CHECK (public.has_permission('services.manage'));

-- Dossiers et tables enfants.
DROP POLICY IF EXISTS events_read ON public.events;
CREATE POLICY events_read ON public.events
FOR SELECT TO authenticated USING (public.can_access_event(id));

DROP POLICY IF EXISTS events_create ON public.events;
CREATE POLICY events_create ON public.events
FOR INSERT TO authenticated
WITH CHECK (public.has_permission('events.create'));

DROP POLICY IF EXISTS events_update ON public.events;
CREATE POLICY events_update ON public.events
FOR UPDATE TO authenticated
USING (public.can_access_event(id) AND public.has_permission('events.manage'))
WITH CHECK (public.can_access_event(id) AND public.has_permission('events.manage'));

DROP POLICY IF EXISTS events_delete ON public.events;
CREATE POLICY events_delete ON public.events
FOR DELETE TO authenticated
USING (public.is_super_admin());

-- Historique append-only : lecture autorisée selon le dossier, aucune politique
-- INSERT/UPDATE/DELETE pour les utilisateurs. Seul le trigger écrit les lignes.
DROP POLICY IF EXISTS event_status_history_read ON public.event_status_history;
CREATE POLICY event_status_history_read ON public.event_status_history
FOR SELECT TO authenticated
USING (public.can_access_event(event_id));

DROP POLICY IF EXISTS event_services_access ON public.event_services;
CREATE POLICY event_services_access ON public.event_services
FOR ALL TO authenticated
USING (public.can_access_event(event_id))
WITH CHECK (public.can_access_event(event_id) AND public.has_permission('events.manage'));

DROP POLICY IF EXISTS event_collaborators_access ON public.event_collaborators;
CREATE POLICY event_collaborators_access ON public.event_collaborators
FOR SELECT TO authenticated USING (public.can_access_event(event_id));

DROP POLICY IF EXISTS event_collaborators_manage ON public.event_collaborators;
CREATE POLICY event_collaborators_manage ON public.event_collaborators
FOR ALL TO authenticated
USING (public.can_access_event(event_id) AND public.has_permission('events.assign'))
WITH CHECK (public.can_access_event(event_id) AND public.has_permission('events.assign'));

DROP POLICY IF EXISTS email_messages_access ON public.email_messages;
CREATE POLICY email_messages_access ON public.email_messages
FOR SELECT TO authenticated
USING (
    (event_id IS NOT NULL AND public.can_access_event(event_id))
    OR (event_id IS NULL AND public.has_permission('emails.attach'))
);

DROP POLICY IF EXISTS email_messages_manage ON public.email_messages;
CREATE POLICY email_messages_manage ON public.email_messages
FOR UPDATE TO authenticated
USING (
    public.has_permission('emails.attach')
    AND (event_id IS NULL OR public.can_access_event(event_id))
)
WITH CHECK (
    public.has_permission('emails.attach')
    AND (event_id IS NULL OR public.can_access_event(event_id))
);

DROP POLICY IF EXISTS email_attachments_access ON public.email_attachments;
CREATE POLICY email_attachments_access ON public.email_attachments
FOR SELECT TO authenticated USING (public.can_access_event(event_id));

DROP POLICY IF EXISTS quote_deliveries_access ON public.quote_deliveries;
CREATE POLICY quote_deliveries_access ON public.quote_deliveries
FOR SELECT TO authenticated USING (public.can_access_event(event_id));

DROP POLICY IF EXISTS quote_deliveries_manage ON public.quote_deliveries;
CREATE POLICY quote_deliveries_manage ON public.quote_deliveries
FOR ALL TO authenticated
USING (public.can_access_event(event_id) AND public.has_permission('quotes.send'))
WITH CHECK (public.can_access_event(event_id) AND public.has_permission('quotes.send'));

DROP POLICY IF EXISTS event_documents_access ON public.event_documents;
CREATE POLICY event_documents_access ON public.event_documents
FOR SELECT TO authenticated USING (public.can_access_event(event_id));

DROP POLICY IF EXISTS event_documents_manage ON public.event_documents;
CREATE POLICY event_documents_manage ON public.event_documents
FOR ALL TO authenticated
USING (public.can_access_event(event_id) AND public.has_permission('documents.manage'))
WITH CHECK (public.can_access_event(event_id) AND public.has_permission('documents.manage'));

DROP POLICY IF EXISTS gantt_tasks_access ON public.gantt_tasks;
CREATE POLICY gantt_tasks_access ON public.gantt_tasks
FOR SELECT TO authenticated USING (public.can_access_event(event_id));

DROP POLICY IF EXISTS gantt_tasks_manage ON public.gantt_tasks;
CREATE POLICY gantt_tasks_manage ON public.gantt_tasks
FOR ALL TO authenticated
USING (public.can_access_event(event_id) AND public.has_permission('gantt.manage'))
WITH CHECK (public.can_access_event(event_id) AND public.has_permission('gantt.manage'));

-- Invitations : jamais exposées au client ni au navigateur public.
DROP POLICY IF EXISTS review_invitations_staff_read ON public.review_invitations;
CREATE POLICY review_invitations_staff_read ON public.review_invitations
FOR SELECT TO authenticated
USING (public.has_permission('reviews.manage') AND public.can_access_event(event_id));

-- Avis publiés visibles publiquement ; modération réservée aux détenteurs du droit.
-- Les privilèges de colonnes plus bas empêchent anon de lire event_id,
-- moderated_by et les autres données internes.
DROP POLICY IF EXISTS reviews_public_read ON public.reviews;
CREATE POLICY reviews_public_read ON public.reviews
FOR SELECT TO anon
USING (status = 'publie');

DROP POLICY IF EXISTS reviews_staff_read ON public.reviews;
CREATE POLICY reviews_staff_read ON public.reviews
FOR SELECT TO authenticated
USING (
    public.is_staff()
    AND (
        status = 'publie'
        OR (public.has_permission('reviews.manage') AND public.can_access_event(event_id))
    )
);

DROP POLICY IF EXISTS reviews_manage ON public.reviews;
CREATE POLICY reviews_manage ON public.reviews
FOR UPDATE TO authenticated
USING (public.has_permission('reviews.manage') AND public.can_access_event(event_id))
WITH CHECK (public.has_permission('reviews.manage') AND public.can_access_event(event_id));

-- Paramètres publics, langues et modèles.
DROP POLICY IF EXISTS site_settings_public_read ON public.site_settings;
CREATE POLICY site_settings_public_read ON public.site_settings
FOR SELECT USING (is_public = true OR public.is_staff());

DROP POLICY IF EXISTS site_settings_super_manage ON public.site_settings;
CREATE POLICY site_settings_super_manage ON public.site_settings
FOR ALL TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS languages_public_read ON public.languages;
CREATE POLICY languages_public_read ON public.languages
FOR SELECT USING (is_active = true OR public.is_super_admin());

DROP POLICY IF EXISTS languages_super_manage ON public.languages;
CREATE POLICY languages_super_manage ON public.languages
FOR ALL TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS email_templates_staff_read ON public.email_templates;
CREATE POLICY email_templates_staff_read ON public.email_templates
FOR SELECT TO authenticated USING (public.is_staff());

DROP POLICY IF EXISTS email_templates_super_manage ON public.email_templates;
CREATE POLICY email_templates_super_manage ON public.email_templates
FOR ALL TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS automation_jobs_staff_read ON public.automation_jobs;
CREATE POLICY automation_jobs_staff_read ON public.automation_jobs
FOR SELECT TO authenticated
USING (
    public.is_super_admin()
    OR (event_id IS NOT NULL AND public.can_access_event(event_id))
);

DROP POLICY IF EXISTS audit_logs_super_read ON public.audit_logs;
CREATE POLICY audit_logs_super_read ON public.audit_logs
FOR SELECT TO authenticated USING (public.is_super_admin());


-- ============================================================================
-- 15. Privilèges SQL explicites
-- ============================================================================

-- Lecture publique limitée aux données filtrées par RLS.
GRANT SELECT ON public.services, public.site_settings, public.languages
TO anon, authenticated;

-- Les visiteurs ne reçoivent jamais les identifiants de dossier ni les données
-- de modération d'un avis. On retire d'abord les privilèges hérités des
-- valeurs par défaut Supabase, puis on accorde seulement six colonnes.
REVOKE ALL PRIVILEGES ON public.reviews FROM anon;
GRANT SELECT (id, display_first_name, rating, comment, submitted_at, is_top)
ON public.reviews TO anon;
GRANT SELECT ON public.reviews TO authenticated;

-- Tables d'administration : les politiques RLS restent obligatoires.
GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.profiles,
    public.permissions,
    public.profile_permissions,
    public.events,
    public.event_services,
    public.event_collaborators,
    public.email_messages,
    public.email_attachments,
    public.quote_deliveries,
    public.event_documents,
    public.gantt_tasks,
    public.review_invitations,
    public.email_templates,
    public.automation_jobs,
    public.audit_logs
TO authenticated;

-- Historique de statut en lecture seule pour les membres autorisés.
GRANT SELECT ON public.event_status_history TO authenticated;

GRANT INSERT, UPDATE, DELETE ON public.services, public.reviews,
    public.site_settings, public.languages TO authenticated;

GRANT USAGE, SELECT ON SEQUENCE public.audit_logs_id_seq TO authenticated;

-- Les fonctions SECURITY DEFINER ne conservent pas le droit EXECUTE implicite
-- accordé à PUBLIC par PostgreSQL. Seules les fonctions utilisées par les
-- politiques RLS sont rendues appelables aux rôles nécessaires.
REVOKE ALL PRIVILEGES ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.record_event_status_history() FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.sync_event_after_quote_delivery() FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.enqueue_review_invitation() FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.is_staff() FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.is_super_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.has_permission(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.can_access_event(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.can_access_event_storage(text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.has_permission(text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_access_event(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_access_event_storage(text) TO authenticated, service_role;

-- Aucune insertion anonyme directe dans events ou reviews : Express valide les
-- formulaires, génère les références/tokens, limite le débit, écrit avec
-- service_role et n'expose jamais cette clé au navigateur.


-- ============================================================================
-- 16. Supabase Storage privé pour les documents des dossiers
-- Chemin obligatoire : <event_uuid>/<nom-de-fichier>
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('event-documents', 'event-documents', false, 52428800)
ON CONFLICT (id) DO UPDATE SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit;

DROP POLICY IF EXISTS event_documents_storage_read ON storage.objects;
CREATE POLICY event_documents_storage_read ON storage.objects
FOR SELECT TO authenticated
USING (
    bucket_id = 'event-documents'
    AND public.can_access_event_storage(name)
);

DROP POLICY IF EXISTS event_documents_storage_insert ON storage.objects;
CREATE POLICY event_documents_storage_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
    bucket_id = 'event-documents'
    AND public.can_access_event_storage(name)
    AND public.has_permission('documents.manage')
    AND lower(name) !~ '(devis|quote).*[.]pdf$'
);

DROP POLICY IF EXISTS event_documents_storage_update ON storage.objects;
CREATE POLICY event_documents_storage_update ON storage.objects
FOR UPDATE TO authenticated
USING (
    bucket_id = 'event-documents'
    AND public.can_access_event_storage(name)
    AND public.has_permission('documents.manage')
)
WITH CHECK (
    bucket_id = 'event-documents'
    AND public.can_access_event_storage(name)
    AND public.has_permission('documents.manage')
    AND lower(name) !~ '(devis|quote).*[.]pdf$'
);

DROP POLICY IF EXISTS event_documents_storage_delete ON storage.objects;
CREATE POLICY event_documents_storage_delete ON storage.objects
FOR DELETE TO authenticated
USING (
    bucket_id = 'event-documents'
    AND public.can_access_event_storage(name)
    AND public.has_permission('documents.manage')
);


-- ============================================================================
-- 17. Données de base réexécutables
-- ============================================================================

INSERT INTO public.permissions (code, label, description) VALUES
    ('events.create', 'Créer des dossiers', 'Créer manuellement un dossier événement'),
    ('events.manage', 'Gérer les dossiers', 'Modifier les dossiers accessibles'),
    ('events.view_all', 'Voir tous les dossiers', 'Accéder à tous les dossiers'),
    ('events.assign', 'Affecter les dossiers', 'Affecter responsables et collaborateurs'),
    ('services.manage', 'Gérer les prestations', 'Modifier prestations et budgets indicatifs'),
    ('quotes.send', 'Gérer les devis', 'Valider, générer et envoyer les devis'),
    ('emails.attach', 'Rattacher les e-mails', 'Rattacher manuellement les messages non reconnus'),
    ('documents.manage', 'Gérer les documents', 'Ajouter et supprimer les documents autorisés'),
    ('gantt.manage', 'Gérer le Gantt', 'Créer et modifier les tâches de production'),
    ('reviews.manage', 'Gérer les avis', 'Publier, masquer et mettre en avant un avis')
ON CONFLICT (code) DO UPDATE SET
    label = EXCLUDED.label,
    description = EXCLUDED.description;

INSERT INTO public.languages (code, label, is_default, is_active)
VALUES ('fr', 'Français', true, true)
ON CONFLICT (code) DO UPDATE SET
    label = EXCLUDED.label,
    is_default = EXCLUDED.is_default,
    is_active = EXCLUDED.is_active;

-- Amorçage du premier Super Admin :
-- 1. Créer le compte dans Supabase Auth depuis le Dashboard.
-- 2. Exécuter dans le SQL Editor :
--      UPDATE public.profiles
--      SET role = 'super_admin', is_active = true
--      WHERE id = '<uuid-du-compte>';
-- 3. Ensuite, tous les autres comptes sont créés/activés par le Super Admin via
--    une route Express sécurisée utilisant supabase.auth.admin.

-- Fin du fichier.
