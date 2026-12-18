-- Add durable ownership leases for quote delivery attempts without rewriting
-- the previously deployed workflow migration.

BEGIN;

ALTER TABLE public.quote_deliveries
ADD COLUMN IF NOT EXISTS retry_claimed_at timestamptz,
ADD COLUMN IF NOT EXISTS retry_claim_token uuid;

REVOKE ALL ON FUNCTION public.mark_quote_sent(uuid, timestamptz, uuid)
FROM PUBLIC, anon, authenticated, service_role;
DROP FUNCTION IF EXISTS public.mark_quote_sent(uuid, timestamptz, uuid);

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

COMMIT;
