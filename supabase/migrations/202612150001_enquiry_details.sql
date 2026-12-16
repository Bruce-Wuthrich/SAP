-- Enrichit les dossiers créés par les formulaires Contact et Estimate.
-- Migration non destructive à exécuter après 202612140001_initial_schema.sql.

ALTER TABLE public.events
    ADD COLUMN IF NOT EXISTS request_type text NOT NULL DEFAULT 'contact',
    ADD COLUMN IF NOT EXISTS company text,
    ADD COLUMN IF NOT EXISTS event_type text,
    ADD COLUMN IF NOT EXISTS participant_count integer,
    ADD COLUMN IF NOT EXISTS estimated_budget_cents integer;

DO $$ BEGIN
    ALTER TABLE public.events
        ADD CONSTRAINT events_request_type_valid
        CHECK (request_type IN ('contact', 'estimate'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE public.events
        ADD CONSTRAINT events_participant_count_valid
        CHECK (participant_count IS NULL OR participant_count > 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE public.events
        ADD CONSTRAINT events_estimated_budget_valid
        CHECK (estimated_budget_cents IS NULL OR estimated_budget_cents >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS events_request_type_idx
    ON public.events(request_type, created_at DESC);
