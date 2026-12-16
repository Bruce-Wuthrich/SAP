import { randomBytes } from "node:crypto";

export function createEventReference() {
  return `EVT-${randomBytes(5).toString("hex").toUpperCase()}`;
}

function eventRecord(enquiry, reference) {
  const isEstimate = enquiry.kind === "estimate";
  return {
    reference,
    request_type: enquiry.kind,
    client_first_name: enquiry.firstName,
    client_last_name: enquiry.lastName,
    client_email: enquiry.email,
    client_phone: enquiry.phone || null,
    company: enquiry.company || null,
    event_title: isEstimate
      ? enquiry.eventTitle
      : `Contact request — ${enquiry.firstName} ${enquiry.lastName}`,
    event_type: isEstimate ? enquiry.eventType : null,
    event_description: enquiry.message,
    event_start_at: isEstimate ? `${enquiry.eventDate}T12:00:00.000Z` : null,
    venue: isEstimate ? enquiry.venue || null : null,
    participant_count: isEstimate ? enquiry.participantCount : null,
    estimated_budget_cents: isEstimate ? enquiry.budgetCents : null,
    source: "formulaire_site",
  };
}

function errorMessage(result) {
  return result.reason instanceof Error ? result.reason.message : String(result.reason);
}

export function createEnquiryService({
  repository,
  mailer,
  createReference = createEventReference,
}) {
  return {
    async create(enquiry) {
      const created = await repository.createEvent(eventRecord(enquiry, createReference()));
      const services = enquiry.services.length
        ? await repository.findServicesByNames(enquiry.services)
        : [];

      if (services.length) {
        await repository.addEventServices(created.id, services);
      }

      const emailJobs = [
        {
          kind: "notification_admin",
          promise: mailer.sendTeamNotification({ ...enquiry, ...created }),
        },
        {
          kind: "confirmation_demande",
          promise: mailer.sendClientConfirmation({ ...enquiry, ...created }),
        },
      ];
      const emailResults = await Promise.allSettled(emailJobs.map((job) => job.promise));
      for (const [index, result] of emailResults.entries()) {
        if (result.status === "rejected") {
          await repository.enqueueEmailRetry(
            created.id,
            emailJobs[index].kind,
            errorMessage(result),
          );
        }
      }

      return {
        reference: created.reference,
        notificationSent: emailResults.every((result) => result.status === "fulfilled"),
      };
    },
  };
}
