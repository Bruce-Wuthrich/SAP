import { randomUUID } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import { validateQuoteDraft } from "./quote-validation.js";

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

  async function deliver({ draft, staff, existingDelivery = null }) {
    const prepared = normalizeDraft(draft);
    await ensureAccess(prepared.eventId, staff);
    const event = await repository.getEventForQuote(prepared.eventId);
    if (!event) throw new QuoteServiceError(404, "Event not found.");

    const reference = existingDelivery?.reference ?? referenceFactory(event.reference);
    const delivery =
      existingDelivery ??
      (await repository.createQuoteDelivery({
        event_id: prepared.eventId,
        reference,
        recipient_email: prepared.recipientEmail,
        send_status: "en_attente",
      }));

    let temporaryPath;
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
      const deliveryDate = now().toISOString();
      await repository.markQuoteSent(delivery.id, deliveryDate);
      return {
        id: delivery.id,
        reference,
        recipientEmail: prepared.recipientEmail,
        sendStatus: "envoye",
        deliveryDate,
      };
    } catch (error) {
      try {
        await repository.markQuoteFailed(delivery.id, now().toISOString());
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
      return deliver({ draft: input, staff });
    },

    async retry(quoteId, input, staff) {
      if (input?.approved !== true) {
        throw new QuoteServiceError(400, "Explicit Admin approval is required.");
      }
      const existingDelivery = await repository.getQuoteDelivery(quoteId);
      if (!existingDelivery) throw new QuoteServiceError(404, "Quote delivery not found.");
      if (existingDelivery.event_id !== input.eventId) {
        throw new QuoteServiceError(400, "Quote and event do not match.");
      }
      return deliver({ draft: input, staff, existingDelivery });
    },
  };
}
