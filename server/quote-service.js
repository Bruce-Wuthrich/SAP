import { randomUUID } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import { validateQuoteDraft } from "./quote-validation.js";

const RETRY_LEASE_MS = 15 * 60 * 1000;

function retryLeaseExpired(delivery, currentDate) {
  if (delivery?.send_status !== "en_attente" || !delivery.retry_claimed_at) return false;
  const claimedAt = new Date(delivery.retry_claimed_at).getTime();
  return Number.isFinite(claimedAt) && claimedAt <= currentDate.getTime() - RETRY_LEASE_MS;
}

class QuoteServiceError extends Error {
  constructor(statusCode, message, details = {}) {
    super(message);
    this.statusCode = statusCode;
    Object.assign(this, details);
  }
}

function defaultReference(eventReference) {
  return `DEV-${eventReference}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

async function removeTemporaryFile(path) {
  if (!path) return;
  try {
    await unlink(path);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
}

export function createQuoteService({
  repository,
  quoteMailer,
  pdfGenerator,
  referenceFactory = defaultReference,
  now = () => new Date(),
}) {
  function normalizeDraft(input) {
    const result = validateQuoteDraft(input);
    if (!result.ok) {
      throw new QuoteServiceError(400, "Please check the quote fields.", {
        fields: result.errors,
      });
    }
    return result.data;
  }

  async function ensureAccess(eventId, staff) {
    if (staff?.role === "super_admin" || staff?.permissions?.includes("events.view_all")) return;
    const allowed = await repository.canStaffAccessEvent(eventId, staff?.id);
    if (!allowed) throw new QuoteServiceError(403, "You cannot access this event.");
  }

  async function prepareDelivery(input, staff) {
    const prepared = normalizeDraft(input);
    await ensureAccess(prepared.eventId, staff);
    const event = await repository.getEventForQuote(prepared.eventId);
    if (!event) throw new QuoteServiceError(404, "Event not found.");
    if (event.status !== "en_preparation") {
      throw new QuoteServiceError(409, "The event must be en_preparation before sending a quote.");
    }
    return { prepared, event };
  }

  async function deliver({ prepared, event, staff, existingDelivery = null }) {
    const reference = existingDelivery?.reference ?? referenceFactory(event.reference);
    const delivery =
      existingDelivery ??
      (await repository.createQuoteDelivery({
        event_id: prepared.eventId,
        reference,
        recipient_email: prepared.recipientEmail,
        send_status: "en_attente",
        retry_claimed_at: now().toISOString(),
        retry_claim_token: randomUUID(),
      }));

    let temporaryPath;
    let providerAccepted = false;
    try {
      temporaryPath = await pdfGenerator.create({ ...prepared, event, reference });
      const content = await readFile(temporaryPath);
      await quoteMailer.sendQuote({
        to: prepared.recipientEmail,
        subject: `[${reference}] ${prepared.subject}`,
        text: prepared.introduction,
        reference,
        attachment: { filename: `${reference}.pdf`, content },
      });
      providerAccepted = true;
      const deliveryDate = now().toISOString();
      await repository.markQuoteSent(
        delivery.id,
        deliveryDate,
        staff.id,
        delivery.retry_claim_token,
      );
      return {
        id: delivery.id,
        reference,
        recipientEmail: prepared.recipientEmail,
        sendStatus: "envoye",
        deliveryDate,
      };
    } catch (error) {
      if (providerAccepted) {
        throw new QuoteServiceError(
          502,
          "The quote was accepted by the email provider, but confirmation is uncertain. Do not retry automatically.",
          {
            quoteId: delivery.id,
            reference,
            deliveryStateUncertain: true,
            cause: error,
          },
        );
      }
      try {
        await repository.markQuoteFailed(
          delivery.id,
          now().toISOString(),
          delivery.retry_claim_token,
        );
      } catch {
        // The original generation or provider error remains the useful response.
      }
      throw new QuoteServiceError(502, "The quote could not be sent. Please try again.", {
        quoteId: delivery.id,
        reference,
        cause: error,
      });
    } finally {
      await removeTemporaryFile(temporaryPath);
    }
  }

  return {
    async prepare(input, staff) {
      const prepared = normalizeDraft(input);
      await ensureAccess(prepared.eventId, staff);
      const event = await repository.getEventForQuote(prepared.eventId);
      if (!event) throw new QuoteServiceError(404, "Event not found.");
      return { ...prepared, event };
    },

    async send(input, staff) {
      if (input?.approved !== true) {
        throw new QuoteServiceError(400, "Explicit Admin approval is required.");
      }
      const preparedDelivery = await prepareDelivery(input, staff);
      return deliver({ ...preparedDelivery, staff });
    },

    async retry(quoteId, input, staff) {
      if (input?.approved !== true) {
        throw new QuoteServiceError(400, "Explicit Admin approval is required.");
      }
      const existingDelivery = await repository.getQuoteDelivery(quoteId);
      if (!existingDelivery) throw new QuoteServiceError(404, "Quote delivery not found.");
      await ensureAccess(existingDelivery.event_id, staff);
      if (existingDelivery.event_id !== input.eventId) {
        throw new QuoteServiceError(400, "Quote and event do not match.");
      }
      const claimTime = now();
      const failedDelivery = existingDelivery.send_status === "echec";
      const staleDelivery = retryLeaseExpired(existingDelivery, claimTime);
      if (!failedDelivery && !staleDelivery) {
        if (existingDelivery.send_status === "en_attente") {
          throw new QuoteServiceError(409, "This quote delivery is already being retried.");
        }
        throw new QuoteServiceError(409, "Only a failed quote delivery can be retried.");
      }
      const preparedDelivery = await prepareDelivery(input, staff);
      const claimToken = randomUUID();
      const claimedDelivery = await repository.claimQuoteRetry(
        quoteId,
        claimTime.toISOString(),
        claimToken,
      );
      if (!claimedDelivery) {
        throw new QuoteServiceError(409, "This quote delivery is already being retried.");
      }
      return deliver({ ...preparedDelivery, staff, existingDelivery: claimedDelivery });
    },
  };
}
