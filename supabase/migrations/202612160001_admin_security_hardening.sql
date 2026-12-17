-- Sécurisation complémentaire du tableau de bord Admin.
-- Les écritures métier privilégiées passent exclusivement par Express avec
-- vérification du JWT, du profil actif, de la permission et de l'accès au dossier.

BEGIN;

-- La lecture reste gouvernée par la RLS. Les navigateurs authentifiés ne peuvent
-- plus contourner Express pour falsifier un acteur, une affectation, un statut,
-- une livraison de devis ou une autre opération privilégiée.
REVOKE INSERT, UPDATE, DELETE ON
    public.profiles,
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
    public.reviews,
    public.services,
    public.site_settings,
    public.languages,
    public.email_templates,
    public.automation_jobs,
    public.audit_logs
FROM authenticated;

-- Corrige explicitement l'ancienne politique FOR ALL : un simple accès au
-- dossier ne suffit jamais pour supprimer une prestation.
DROP POLICY IF EXISTS event_services_access ON public.event_services;
DROP POLICY IF EXISTS event_services_read ON public.event_services;
DROP POLICY IF EXISTS event_services_insert ON public.event_services;
DROP POLICY IF EXISTS event_services_update ON public.event_services;
DROP POLICY IF EXISTS event_services_delete ON public.event_services;

CREATE POLICY event_services_read ON public.event_services
FOR SELECT TO authenticated
USING (public.can_access_event(event_id));

CREATE POLICY event_services_insert ON public.event_services
FOR INSERT TO authenticated
WITH CHECK (
    public.can_access_event(event_id)
    AND public.has_permission('events.manage')
);

CREATE POLICY event_services_update ON public.event_services
FOR UPDATE TO authenticated
USING (
    public.can_access_event(event_id)
    AND public.has_permission('events.manage')
)
WITH CHECK (
    public.can_access_event(event_id)
    AND public.has_permission('events.manage')
);

CREATE POLICY event_services_delete ON public.event_services
FOR DELETE TO authenticated
USING (
    public.can_access_event(event_id)
    AND public.has_permission('events.manage')
);

-- Une pièce jointe d'e-mail doit toujours pointer vers le même dossier que son
-- message parent. Cette vérification protège aussi les écritures service_role.
CREATE OR REPLACE FUNCTION public.enforce_email_attachment_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    parent_event_id uuid;
BEGIN
    SELECT event_id
    INTO parent_event_id
    FROM public.email_messages
    WHERE id = NEW.email_message_id;

    IF parent_event_id IS NULL OR parent_event_id IS DISTINCT FROM NEW.event_id THEN
        RAISE EXCEPTION 'Email attachment event does not match its parent message';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS email_attachments_event_consistency ON public.email_attachments;
CREATE TRIGGER email_attachments_event_consistency
BEFORE INSERT OR UPDATE OF email_message_id, event_id ON public.email_attachments
FOR EACH ROW EXECUTE FUNCTION public.enforce_email_attachment_event();

REVOKE ALL PRIVILEGES ON FUNCTION public.enforce_email_attachment_event()
FROM PUBLIC, anon, authenticated;

-- Une ligne publique de paramètres n'expose plus l'identifiant interne de la
-- personne qui l'a modifiée.
REVOKE SELECT ON public.site_settings FROM anon;
GRANT SELECT (key, value, updated_at) ON public.site_settings TO anon;

COMMIT;
