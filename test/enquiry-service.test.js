import test from "node:test";
import assert from "node:assert/strict";
import { createEnquiryService } from "../server/enquiry-service.js";

test("contact creates a referenced event, snapshots matching services and sends both emails", async () => {
  const calls = [];
  const repository = {
    async createEvent(event) {
      calls.push(["createEvent", event]);
      return { id: "event-1", reference: event.reference };
    },
    async findServicesByNames(names) {
      calls.push(["findServicesByNames", names]);
      return [{ id: "service-1", name: names[0], base_budget_cents: 50000 }];
    },
    async addEventServices(eventId, services) {
      calls.push(["addEventServices", eventId, services]);
    },
    async enqueueEmailRetry() {
      throw new Error("retry must not be queued after successful sends");
    },
  };
  const mailer = {
    async sendTeamNotification(event) {
      calls.push(["sendTeamNotification", event.reference]);
    },
    async sendClientConfirmation(event) {
      calls.push(["sendClientConfirmation", event.reference]);
    },
  };
  const service = createEnquiryService({
    repository,
    mailer,
    createReference: () => "EVT-ABC12345",
  });

  const result = await service.create({
    kind: "contact",
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.com",
    company: "Analytical Events",
    phone: "+32 470 00 00 00",
    services: ["Event production"],
    message: "A launch event.",
  });

  assert.deepEqual(result, { reference: "EVT-ABC12345", notificationSent: true });
  assert.equal(calls[0][1].request_type, "contact");
  assert.equal(calls[0][1].company, "Analytical Events");
  assert.equal(calls[0][1].event_title, "Contact request — Ada Lovelace");
  assert.equal(calls.filter(([name]) => name === "addEventServices").length, 1);
  assert.equal(calls.filter(([name]) => name.startsWith("send")).length, 2);
});

test("estimate maps planning fields to the event record", async () => {
  let createdEvent;
  const repository = {
    async createEvent(event) {
      createdEvent = event;
      return { id: "event-2", reference: event.reference };
    },
    async findServicesByNames() {
      return [];
    },
    async addEventServices() {},
    async enqueueEmailRetry() {},
  };
  const mailer = {
    async sendTeamNotification() {},
    async sendClientConfirmation() {},
  };
  const service = createEnquiryService({
    repository,
    mailer,
    createReference: () => "EVT-XYZ98765",
  });

  await service.create({
    kind: "estimate",
    firstName: "Grace",
    lastName: "Hopper",
    email: "grace@example.com",
    company: "",
    phone: "",
    eventTitle: "Technology conference",
    eventType: "Conference",
    eventDate: "2027-06-15",
    venue: "Brussels",
    participantCount: 250,
    budgetCents: 3_000_000,
    services: [],
    message: "A one-day conference.",
  });

  assert.equal(createdEvent.request_type, "estimate");
  assert.equal(createdEvent.event_type, "Conference");
  assert.equal(createdEvent.event_start_at, "2027-06-15T12:00:00.000Z");
  assert.equal(createdEvent.participant_count, 250);
  assert.equal(createdEvent.estimated_budget_cents, 3_000_000);
});

test("email failure keeps the event and queues a retry", async () => {
  let retry;
  const repository = {
    async createEvent(event) {
      return { id: "event-3", reference: event.reference };
    },
    async findServicesByNames() {
      return [];
    },
    async addEventServices() {},
    async enqueueEmailRetry(eventId, kind, reason) {
      retry = { eventId, kind, reason };
    },
  };
  const mailer = {
    async sendTeamNotification() {
      throw new Error("provider unavailable");
    },
    async sendClientConfirmation() {},
  };
  const service = createEnquiryService({
    repository,
    mailer,
    createReference: () => "EVT-RETRY123",
  });

  const result = await service.create({
    kind: "contact",
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.com",
    company: "",
    phone: "",
    services: [],
    message: "A launch event.",
  });

  assert.deepEqual(result, { reference: "EVT-RETRY123", notificationSent: false });
  assert.equal(retry.eventId, "event-3");
  assert.equal(retry.kind, "notification_admin");
  assert.match(retry.reason, /provider unavailable/);
});
