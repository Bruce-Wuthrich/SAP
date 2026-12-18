-- Enforce the staff workflow and preserve the actor of status changes made by Express.
-- Add an atomic reorder operation for Gantt tasks.

BEGIN;

ALTER TABLE public.quote_deliveries
ADD COLUMN IF NOT EXISTS retry_claimed_at timestamptz,
ADD COLUMN IF NOT EXISTS retry_claim_token uuid;

CREATE OR REPLACE FUNCTION public.record_event_status_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    status_actor_id uuid;
BEGIN
    status_actor_id := COALESCE(
        auth.uid(),
        NULLIF(current_setting('app.status_actor_id', true), '')::uuid
    );

    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.event_status_history (
            event_id, old_status, new_status, changed_by
        ) VALUES (NEW.id, NULL, NEW.status, status_actor_id);
    ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
        INSERT INTO public.event_status_history (
            event_id, old_status, new_status, changed_by
        ) VALUES (NEW.id, OLD.status, NEW.status, status_actor_id);
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_event_status_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    status_actor_id uuid;
    expected_status public.event_status;
BEGIN
    IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
        RETURN NEW;
    END IF;

    status_actor_id := COALESCE(
        auth.uid(),
        NULLIF(current_setting('app.status_actor_id', true), '')::uuid
    );

    IF status_actor_id IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = status_actor_id
          AND profile.is_active = true
    ) THEN
        RAISE EXCEPTION 'Active staff actor required' USING ERRCODE = '42501';
    END IF;

    expected_status := CASE OLD.status
        WHEN 'demande_recue' THEN 'en_preparation'::public.event_status
        WHEN 'en_preparation' THEN 'devis_envoye'::public.event_status
        WHEN 'devis_envoye' THEN 'confirme'::public.event_status
        WHEN 'confirme' THEN 'en_production'::public.event_status
        WHEN 'en_production' THEN 'termine'::public.event_status
        ELSE NULL
    END;

    IF expected_status IS DISTINCT FROM NEW.status THEN
        RAISE EXCEPTION 'Invalid event status transition: % -> %', OLD.status, NEW.status
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS events_guard_status_transition ON public.events;
CREATE TRIGGER events_guard_status_transition
BEFORE UPDATE OF status ON public.events
FOR EACH ROW EXECUTE FUNCTION public.guard_event_status_transition();

CREATE OR REPLACE FUNCTION public.change_event_status(
    target_event_id uuid,
    target_status public.event_status,
    actor_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    current_status public.event_status;
    expected_status public.event_status;
    changed_event public.events;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = actor_id
          AND profile.is_active = true
    ) THEN
        RAISE EXCEPTION 'Active staff actor required' USING ERRCODE = '42501';
    END IF;

    SELECT event.status
    INTO current_status
    FROM public.events AS event
    WHERE event.id = target_event_id
    FOR UPDATE;

    IF current_status IS NULL THEN
        RAISE EXCEPTION 'Event not found' USING ERRCODE = 'P0002';
    END IF;

    expected_status := CASE current_status
        WHEN 'demande_recue' THEN 'en_preparation'::public.event_status
        WHEN 'en_preparation' THEN 'devis_envoye'::public.event_status
        WHEN 'devis_envoye' THEN 'confirme'::public.event_status
        WHEN 'confirme' THEN 'en_production'::public.event_status
        WHEN 'en_production' THEN 'termine'::public.event_status
        ELSE NULL
    END;

    IF expected_status IS DISTINCT FROM target_status THEN
        RAISE EXCEPTION 'Invalid event status transition: % -> %', current_status, target_status
            USING ERRCODE = '23514';
    END IF;

    PERFORM set_config('app.status_actor_id', actor_id::text, true);

    UPDATE public.events
    SET status = target_status
    WHERE id = target_event_id
    RETURNING * INTO changed_event;

    RETURN jsonb_build_object(
        'id', changed_event.id,
        'status', changed_event.status,
        'updated_at', changed_event.updated_at
    );
END;
$$;

DROP TRIGGER IF EXISTS quote_delivery_sync_event ON public.quote_deliveries;
DROP FUNCTION IF EXISTS public.sync_event_after_quote_delivery();

CREATE OR REPLACE FUNCTION public.claim_quote_retry(
    quote_delivery_id uuid,
    claimed_at timestamptz,
    claim_token uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    claimed_delivery public.quote_deliveries;
BEGIN
    UPDATE public.quote_deliveries AS quote
    SET send_status = 'en_attente',
        delivery_date = NULL,
        retry_claimed_at = claimed_at,
        retry_claim_token = claim_token
    WHERE quote.id = quote_delivery_id
      AND (
          quote.send_status = 'echec'
          OR (
              quote.send_status = 'en_attente'
              AND quote.retry_claimed_at IS NOT NULL
              AND quote.retry_claimed_at <= claimed_at - interval '15 minutes'
          )
      )
    RETURNING quote.* INTO claimed_delivery;

    IF claimed_delivery.id IS NULL THEN
        RETURN NULL;
    END IF;

    RETURN jsonb_build_object(
        'id', claimed_delivery.id,
        'event_id', claimed_delivery.event_id,
        'reference', claimed_delivery.reference,
        'recipient_email', claimed_delivery.recipient_email,
        'send_status', claimed_delivery.send_status,
        'delivery_date', claimed_delivery.delivery_date,
        'retry_claimed_at', claimed_delivery.retry_claimed_at,
        'retry_claim_token', claimed_delivery.retry_claim_token
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_quote_failed(
    quote_delivery_id uuid,
    failed_at timestamptz,
    claim_token uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    failed_delivery public.quote_deliveries;
BEGIN
    UPDATE public.quote_deliveries AS quote
    SET send_status = 'echec',
        delivery_date = failed_at,
        retry_claimed_at = NULL,
        retry_claim_token = NULL
    WHERE quote.id = quote_delivery_id
      AND quote.send_status = 'en_attente'
      AND quote.retry_claim_token = claim_token
    RETURNING quote.* INTO failed_delivery;

    IF failed_delivery.id IS NULL THEN
        RETURN NULL;
    END IF;

    RETURN jsonb_build_object(
        'id', failed_delivery.id,
        'event_id', failed_delivery.event_id,
        'send_status', failed_delivery.send_status,
        'delivery_date', failed_delivery.delivery_date
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_quote_sent(
    quote_delivery_id uuid,
    delivered_at timestamptz,
    actor_id uuid,
    claim_token uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    delivery public.quote_deliveries;
BEGIN
    SELECT quote.*
    INTO delivery
    FROM public.quote_deliveries AS quote
    WHERE quote.id = quote_delivery_id
    FOR UPDATE;

    IF delivery.id IS NULL THEN
        RAISE EXCEPTION 'Quote delivery not found' USING ERRCODE = 'P0002';
    END IF;

    IF delivery.send_status <> 'en_attente'
       OR delivery.retry_claim_token IS DISTINCT FROM claim_token THEN
        RAISE EXCEPTION 'Quote delivery is not owned by this claim' USING ERRCODE = '23514';
    END IF;

    PERFORM public.change_event_status(
        delivery.event_id,
        'devis_envoye'::public.event_status,
        actor_id
    );

    UPDATE public.quote_deliveries AS quote
    SET send_status = 'envoye',
        delivery_date = delivered_at,
        retry_claimed_at = NULL,
        retry_claim_token = NULL
    WHERE quote.id = quote_delivery_id
    RETURNING quote.* INTO delivery;

    RETURN jsonb_build_object(
        'id', delivery.id,
        'event_id', delivery.event_id,
        'send_status', delivery.send_status,
        'delivery_date', delivery.delivery_date
    );
END;
$$;

WITH ranked_tasks AS (
    SELECT
        task.id,
        (row_number() OVER (
            PARTITION BY task.event_id
            ORDER BY task.sort_order, task.start_at, task.id
        ) - 1)::integer AS normalized_order
    FROM public.gantt_tasks AS task
)
UPDATE public.gantt_tasks AS task
SET sort_order = ranked.normalized_order
FROM ranked_tasks AS ranked
WHERE task.id = ranked.id
  AND task.sort_order IS DISTINCT FROM ranked.normalized_order;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.gantt_tasks'::regclass
          AND conname = 'gantt_tasks_event_sort_order_unique'
    ) THEN
        ALTER TABLE public.gantt_tasks
        ADD CONSTRAINT gantt_tasks_event_sort_order_unique
        UNIQUE (event_id, sort_order)
        DEFERRABLE INITIALLY DEFERRED;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.append_gantt_sort_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    PERFORM 1
    FROM public.events AS event
    WHERE event.id = NEW.event_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Event not found' USING ERRCODE = 'P0002';
    END IF;

    SELECT COALESCE(max(task.sort_order), -1) + 1
    INTO NEW.sort_order
    FROM public.gantt_tasks AS task
    WHERE task.event_id = NEW.event_id;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS gantt_tasks_append_sort_order ON public.gantt_tasks;
CREATE TRIGGER gantt_tasks_append_sort_order
BEFORE INSERT ON public.gantt_tasks
FOR EACH ROW EXECUTE FUNCTION public.append_gantt_sort_order();

CREATE OR REPLACE FUNCTION public.reorder_gantt_tasks(
    target_event_id uuid,
    ordered_task_ids uuid[]
)
RETURNS SETOF public.gantt_tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    requested_count integer;
    matching_count integer;
    total_count integer;
BEGIN
    requested_count := COALESCE(array_length(ordered_task_ids, 1), 0);
    IF requested_count = 0 THEN
        RAISE EXCEPTION 'At least one Gantt task is required' USING ERRCODE = '22023';
    END IF;

    IF (
        SELECT count(DISTINCT ordered.task_id)
        FROM unnest(ordered_task_ids) AS ordered(task_id)
    ) <> requested_count THEN
        RAISE EXCEPTION 'Gantt task identifiers must be unique' USING ERRCODE = '22023';
    END IF;

    PERFORM 1
    FROM public.events AS event
    WHERE event.id = target_event_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Event not found' USING ERRCODE = 'P0002';
    END IF;

    PERFORM 1
    FROM public.gantt_tasks AS task
    WHERE task.event_id = target_event_id
    FOR UPDATE;

    SELECT count(*), count(*) FILTER (WHERE task.id = ANY(ordered_task_ids))
    INTO total_count, matching_count
    FROM public.gantt_tasks AS task
    WHERE task.event_id = target_event_id;

    IF total_count <> requested_count THEN
        RAISE EXCEPTION 'The complete current Gantt task set is required'
            USING ERRCODE = '40001';
    END IF;

    IF matching_count <> requested_count THEN
        RAISE EXCEPTION 'Every Gantt task must belong to the selected event'
            USING ERRCODE = '23514';
    END IF;

    UPDATE public.gantt_tasks AS task
    SET sort_order = ordered.position - 1
    FROM unnest(ordered_task_ids) WITH ORDINALITY AS ordered(id, position)
    WHERE task.id = ordered.id
      AND task.event_id = target_event_id;

    RETURN QUERY
    SELECT task.*
    FROM public.gantt_tasks AS task
    WHERE task.event_id = target_event_id
    ORDER BY task.sort_order, task.start_at, task.id;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_event_status_transition()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.append_gantt_sort_order()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.claim_quote_retry(uuid, timestamptz, uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_quote_retry(uuid, timestamptz, uuid)
TO service_role;

REVOKE ALL ON FUNCTION public.mark_quote_failed(uuid, timestamptz, uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_quote_failed(uuid, timestamptz, uuid)
TO service_role;

REVOKE ALL ON FUNCTION public.mark_quote_sent(uuid, timestamptz, uuid, uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_quote_sent(uuid, timestamptz, uuid, uuid)
TO service_role;

REVOKE ALL ON FUNCTION public.change_event_status(uuid, public.event_status, uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_event_status(uuid, public.event_status, uuid)
TO service_role;

REVOKE ALL ON FUNCTION public.reorder_gantt_tasks(uuid, uuid[])
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reorder_gantt_tasks(uuid, uuid[])
TO service_role;

COMMIT;
