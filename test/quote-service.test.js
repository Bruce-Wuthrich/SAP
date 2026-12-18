import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, access } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createQuoteService } from "../server/quote-service.js";

const draft = {
  eventId: "11111111-1111-4111-8111-111111111111",
  recipientEmail: "client@example.com",
  subject: "Votre devis",
  introduction: "Voici notre proposition.",
  lineItems: [{ description: "Production", quantity: 1, unitPriceCents: 250000 }],
  taxRatePercent: 21,
  notes: "Valable 30 jours.",
};

async function temporaryGenerator() {
  let generatedPath;
  return {
    get path() {
      return generatedPath;
    },
    async create() {
      const directory = await mkdtemp(join(tmpdir(), "sap-quote-test-"));
      generatedPath = join(directory, "quote.pdf");
      await writeFile(generatedPath, "%PDF-1.4 test");
      return generatedPath;
    },
  };
}

async function pathExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

test("quote preparation validates event access and returns only a transient preview", async () => {
  const accessChecks = [];
  const service = createQuoteService({
    repository: {
      async canStaffAccessEvent(eventId, staffId) {
        accessChecks.push([eventId, staffId]);
        return true;
      },
      async getEventForQuote() {
        return { id: draft.eventId, reference: "EVT-ABC123", event_title: "Lancement" };
      },
    },
    quoteMailer: {},
    pdfGenerator: {},
  });

  const preview = await service.prepare(draft, { id: "staff-1", role: "admin" });

  assert.deepEqual(accessChecks, [[draft.eventId, "staff-1"]]);
  assert.equal(preview.totalCents, 302500);
  assert.equal(preview.event.reference, "EVT-ABC123");
});

test("Admin with events.view_all can prepare a quote without direct assignment", async () => {
  let directAccessChecks = 0;
  const service = createQuoteService({
    repository: {
      async canStaffAccessEvent() {
        directAccessChecks += 1;
        return false;
      },
      async getEventForQuote() {
        return { id: draft.eventId, reference: "EVT-ABC123" };
      },
    },
    quoteMailer: {},
    pdfGenerator: {},
  });

  const preview = await service.prepare(draft, {
    id: "staff-1",
    role: "admin",
    permissions: ["quotes.send", "events.view_all"],
  });

  assert.equal(preview.event.reference, "EVT-ABC123");
  assert.equal(directAccessChecks, 0);
});

test("quote send requires the event to be in preparation", async () => {
  const service = createQuoteService({
    repository: {
      async canStaffAccessEvent() {
        return true;
      },
      async getEventForQuote() {
        return { id: draft.eventId, reference: "EVT-ABC123", status: "demande_recue" };
      },
    },
    quoteMailer: {},
    pdfGenerator: {},
  });

  await assert.rejects(
    () => service.send({ ...draft, approved: true }, { id: "staff-1", role: "admin" }),
    (error) => error.statusCode === 409 && /en_preparation/.test(error.message),
  );
});

test("approved quote is generated temporarily, sent and only delivery metadata is stored", async () => {
  const writes = [];
  const generator = await temporaryGenerator();
  const repository = {
    async canStaffAccessEvent() {
      return true;
    },
    async getEventForQuote() {
      return {
        id: draft.eventId,
        reference: "EVT-ABC123",
        status: "en_preparation",
        client_first_name: "Ada",
        client_last_name: "Lovelace",
      };
    },
    async createQuoteDelivery(metadata) {
      writes.push(["create", metadata]);
      return { id: "quote-1", ...metadata, send_status: "en_attente" };
    },
    async markQuoteSent(id, date, actorId, claimToken) {
      writes.push(["sent", { id, date, actorId, claimToken }]);
    },
    async markQuoteFailed(id) {
      writes.push(["failed", { id }]);
    },
  };
  const sent = [];
  const service = createQuoteService({
    repository,
    quoteMailer: {
      async sendQuote(message) {
        sent.push(message);
      },
    },
    pdfGenerator: generator,
    referenceFactory: () => "DEV-EVT-ABC123-001",
    now: () => new Date("2027-01-02T03:04:05.000Z"),
  });

  const result = await service.send({ ...draft, approved: true }, { id: "staff-1", role: "admin" });

  assert.deepEqual(result, {
    id: "quote-1",
    reference: "DEV-EVT-ABC123-001",
    recipientEmail: "client@example.com",
    sendStatus: "envoye",
    deliveryDate: "2027-01-02T03:04:05.000Z",
  });
  assert.equal(writes[0][0], "create");
  assert.deepEqual(
    {
      event_id: writes[0][1].event_id,
      reference: writes[0][1].reference,
      recipient_email: writes[0][1].recipient_email,
      send_status: writes[0][1].send_status,
      retry_claimed_at: writes[0][1].retry_claimed_at,
    },
    {
      event_id: draft.eventId,
      reference: "DEV-EVT-ABC123-001",
      recipient_email: "client@example.com",
      send_status: "en_attente",
      retry_claimed_at: "2027-01-02T03:04:05.000Z",
    },
  );
  assert.match(writes[0][1].retry_claim_token, /^[0-9a-f-]{36}$/);
  assert.equal(
    Object.keys(writes[0][1]).some((key) => /pdf|content|url|path|amount|total|json/i.test(key)),
    false,
  );
  assert.equal(sent[0].attachment.filename, "DEV-EVT-ABC123-001.pdf");
  assert.equal(Buffer.isBuffer(sent[0].attachment.content), true);
  assert.equal(await pathExists(generator.path), false);
  assert.deepEqual(writes[1], [
    "sent",
    {
      id: "quote-1",
      date: "2027-01-02T03:04:05.000Z",
      actorId: "staff-1",
      claimToken: writes[0][1].retry_claim_token,
    },
  ]);
});

test("failed quote email deletes the temporary PDF and marks metadata as failed", async () => {
  const generator = await temporaryGenerator();
  const writes = [];
  const service = createQuoteService({
    repository: {
      async canStaffAccessEvent() {
        return true;
      },
      async getEventForQuote() {
        return { id: draft.eventId, reference: "EVT-ABC123", status: "en_preparation" };
      },
      async createQuoteDelivery(metadata) {
        return { id: "quote-2", ...metadata };
      },
      async markQuoteSent() {},
      async markQuoteFailed(id, date) {
        writes.push({ id, date });
      },
    },
    quoteMailer: {
      async sendQuote() {
        throw new Error("provider unavailable");
      },
    },
    pdfGenerator: generator,
    referenceFactory: () => "DEV-EVT-ABC123-002",
    now: () => new Date("2027-01-02T03:04:05.000Z"),
  });

  await assert.rejects(
    () => service.send({ ...draft, approved: true }, { id: "staff-1", role: "admin" }),
    (error) => error.statusCode === 502 && error.quoteId === "quote-2",
  );
  assert.deepEqual(writes, [{ id: "quote-2", date: "2027-01-02T03:04:05.000Z" }]);
  assert.equal(await pathExists(generator.path), false);
});

test("quote cannot be sent without explicit Admin approval", async () => {
  const service = createQuoteService({
    repository: {},
    quoteMailer: {},
    pdfGenerator: {},
  });

  await assert.rejects(
    () => service.send(draft, { id: "staff-1", role: "admin" }),
    (error) => error.statusCode === 400 && /approval/i.test(error.message),
  );
});

test("failed delivery can be regenerated and retried without storing a second quote", async () => {
  const generator = await temporaryGenerator();
  let createCalls = 0;
  const sent = [];
  const claims = [];
  const service = createQuoteService({
    repository: {
      async getQuoteDelivery() {
        return {
          id: "quote-3",
          event_id: draft.eventId,
          reference: "DEV-EVT-ABC123-003",
          recipient_email: draft.recipientEmail,
          send_status: "echec",
        };
      },
      async claimQuoteRetry(id, _claimedAt, claimToken) {
        claims.push(id);
        return {
          id,
          event_id: draft.eventId,
          reference: "DEV-EVT-ABC123-003",
          recipient_email: draft.recipientEmail,
          send_status: "en_attente",
          retry_claim_token: claimToken,
        };
      },
      async canStaffAccessEvent() {
        return true;
      },
      async getEventForQuote() {
        return { id: draft.eventId, reference: "EVT-ABC123", status: "en_preparation" };
      },
      async createQuoteDelivery() {
        createCalls += 1;
      },
      async markQuoteSent(id) {
        sent.push(id);
      },
      async markQuoteFailed() {},
    },
    quoteMailer: { async sendQuote() {} },
    pdfGenerator: generator,
    now: () => new Date("2027-01-03T03:04:05.000Z"),
  });

  const result = await service.retry(
    "quote-3",
    { ...draft, approved: true },
    { id: "staff-1", role: "admin" },
  );

  assert.equal(result.reference, "DEV-EVT-ABC123-003");
  assert.equal(result.sendStatus, "envoye");
  assert.equal(createCalls, 0);
  assert.deepEqual(claims, ["quote-3"]);
  assert.deepEqual(sent, ["quote-3"]);
  assert.equal(await pathExists(generator.path), false);
});

test("malformed quote retry is rejected before the atomic claim", async () => {
  let claims = 0;
  const service = createQuoteService({
    repository: {
      async getQuoteDelivery() {
        return {
          id: "quote-malformed",
          event_id: draft.eventId,
          reference: "DEV-MALFORMED",
          send_status: "echec",
        };
      },
      async canStaffAccessEvent() {
        return true;
      },
      async claimQuoteRetry() {
        claims += 1;
      },
    },
    quoteMailer: {},
    pdfGenerator: {},
  });

  await assert.rejects(
    () =>
      service.retry(
        "quote-malformed",
        { ...draft, recipientEmail: "invalid", approved: true },
        { id: "staff-1", role: "admin" },
      ),
    (error) => error.statusCode === 400,
  );
  assert.equal(claims, 0);
});

test("unauthorized quote retry is rejected before the atomic claim", async () => {
  let claims = 0;
  const service = createQuoteService({
    repository: {
      async getQuoteDelivery() {
        return {
          id: "quote-denied",
          event_id: draft.eventId,
          reference: "DEV-DENIED",
          send_status: "echec",
        };
      },
      async canStaffAccessEvent() {
        return false;
      },
      async claimQuoteRetry() {
        claims += 1;
      },
    },
    quoteMailer: {},
    pdfGenerator: {},
  });

  await assert.rejects(
    () =>
      service.retry(
        "quote-denied",
        { ...draft, approved: true },
        { id: "staff-1", role: "admin", permissions: [] },
      ),
    (error) => error.statusCode === 403,
  );
  assert.equal(claims, 0);
});

test("ineligible event quote retry is rejected before the atomic claim", async () => {
  let claims = 0;
  const service = createQuoteService({
    repository: {
      async getQuoteDelivery() {
        return {
          id: "quote-status",
          event_id: draft.eventId,
          reference: "DEV-STATUS",
          send_status: "echec",
        };
      },
      async canStaffAccessEvent() {
        return true;
      },
      async getEventForQuote() {
        return { id: draft.eventId, reference: "EVT-STATUS", status: "devis_envoye" };
      },
      async claimQuoteRetry() {
        claims += 1;
      },
    },
    quoteMailer: {},
    pdfGenerator: {},
  });

  await assert.rejects(
    () =>
      service.retry(
        "quote-status",
        { ...draft, approved: true },
        { id: "staff-1", role: "admin", permissions: [] },
      ),
    (error) => error.statusCode === 409,
  );
  assert.equal(claims, 0);
});

test("quote retry authorizes the delivery event before exposing metadata", async () => {
  const checkedEvents = [];
  const service = createQuoteService({
    repository: {
      async getQuoteDelivery() {
        return {
          id: "quote-hidden",
          event_id: "11111111-1111-4111-8111-111111111111",
          reference: "DEV-HIDDEN",
          send_status: "envoye",
        };
      },
      async canStaffAccessEvent(eventId) {
        checkedEvents.push(eventId);
        return false;
      },
    },
    quoteMailer: {},
    pdfGenerator: {},
  });

  await assert.rejects(
    () =>
      service.retry(
        "quote-hidden",
        { ...draft, approved: true },
        { id: "staff-1", role: "admin", permissions: [] },
      ),
    (error) => error.statusCode === 403,
  );
  assert.deepEqual(checkedEvents, ["11111111-1111-4111-8111-111111111111"]);
});

test("stale pending quote retry can acquire a new lease", async () => {
  const generator = await temporaryGenerator();
  const now = new Date("2027-01-03T12:00:00.000Z");
  let claims = 0;
  let sends = 0;
  const service = createQuoteService({
    now: () => now,
    repository: {
      async getQuoteDelivery() {
        return {
          id: "quote-stale",
          event_id: draft.eventId,
          reference: "DEV-STALE",
          send_status: "en_attente",
          retry_claimed_at: "2027-01-03T11:40:00.000Z",
        };
      },
      async canStaffAccessEvent() {
        return true;
      },
      async getEventForQuote() {
        return { id: draft.eventId, reference: "EVT-STALE", status: "en_preparation" };
      },
      async claimQuoteRetry(id, claimedAt, claimToken) {
        claims += 1;
        assert.equal(id, "quote-stale");
        assert.equal(claimedAt, now.toISOString());
        assert.match(claimToken, /^[0-9a-f-]{36}$/);
        return {
          id,
          event_id: draft.eventId,
          reference: "DEV-STALE",
          send_status: "en_attente",
          retry_claimed_at: claimedAt,
          retry_claim_token: claimToken,
        };
      },
      async markQuoteSent() {},
      async markQuoteFailed() {},
    },
    quoteMailer: {
      async sendQuote() {
        sends += 1;
      },
    },
    pdfGenerator: generator,
  });

  await service.retry(
    "quote-stale",
    { ...draft, approved: true },
    { id: "staff-1", role: "admin", permissions: [] },
  );

  assert.equal(claims, 1);
  assert.equal(sends, 1);
});

test("fresh pending quote retry keeps its active lease", async () => {
  const now = new Date("2027-01-03T12:00:00.000Z");
  let claims = 0;
  const service = createQuoteService({
    now: () => now,
    repository: {
      async getQuoteDelivery() {
        return {
          id: "quote-fresh",
          event_id: draft.eventId,
          reference: "DEV-FRESH",
          send_status: "en_attente",
          retry_claimed_at: "2027-01-03T11:59:00.000Z",
        };
      },
      async canStaffAccessEvent() {
        return true;
      },
      async claimQuoteRetry() {
        claims += 1;
      },
    },
    quoteMailer: {},
    pdfGenerator: {},
  });

  await assert.rejects(
    () =>
      service.retry(
        "quote-fresh",
        { ...draft, approved: true },
        { id: "staff-1", role: "admin", permissions: [] },
      ),
    (error) => error.statusCode === 409 && /already being retried/.test(error.message),
  );
  assert.equal(claims, 0);
});

test("quote retry rejects deliveries that are not failed", async () => {
  let claims = 0;
  const service = createQuoteService({
    repository: {
      async getQuoteDelivery() {
        return {
          id: "quote-sent",
          event_id: draft.eventId,
          reference: "DEV-EVT-ABC123-SENT",
          send_status: "envoye",
        };
      },
      async canStaffAccessEvent() {
        return true;
      },
      async claimQuoteRetry() {
        claims += 1;
      },
    },
    quoteMailer: {},
    pdfGenerator: {},
  });

  await assert.rejects(
    () =>
      service.retry("quote-sent", { ...draft, approved: true }, { id: "staff-1", role: "admin" }),
    (error) => error.statusCode === 409 && /failed quote delivery/.test(error.message),
  );
  assert.equal(claims, 0);
});

test("concurrent quote retry loses the atomic claim before sending", async () => {
  let sends = 0;
  const service = createQuoteService({
    repository: {
      async getQuoteDelivery() {
        return {
          id: "quote-4",
          event_id: draft.eventId,
          reference: "DEV-EVT-ABC123-004",
          send_status: "echec",
        };
      },
      async claimQuoteRetry() {
        return null;
      },
      async canStaffAccessEvent() {
        return true;
      },
      async getEventForQuote() {
        return { id: draft.eventId, reference: "EVT-ABC123", status: "en_preparation" };
      },
    },
    quoteMailer: {
      async sendQuote() {
        sends += 1;
      },
    },
    pdfGenerator: {},
  });

  await assert.rejects(
    () => service.retry("quote-4", { ...draft, approved: true }, { id: "staff-1", role: "admin" }),
    (error) => error.statusCode === 409 && /already being retried/.test(error.message),
  );
  assert.equal(sends, 0);
});

test("two concurrent quote retries send only one email", async () => {
  const generator = await temporaryGenerator();
  let deliveryStatus = "echec";
  let sends = 0;
  const repository = {
    async getQuoteDelivery() {
      return {
        id: "quote-race",
        event_id: draft.eventId,
        reference: "DEV-EVT-RACE",
        send_status: deliveryStatus,
      };
    },
    async claimQuoteRetry(_id, _claimedAt, claimToken) {
      if (deliveryStatus !== "echec") return null;
      deliveryStatus = "en_attente";
      return {
        id: "quote-race",
        event_id: draft.eventId,
        reference: "DEV-EVT-RACE",
        send_status: deliveryStatus,
        retry_claim_token: claimToken,
      };
    },
    async canStaffAccessEvent() {
      return true;
    },
    async getEventForQuote() {
      return { id: draft.eventId, reference: "EVT-RACE", status: "en_preparation" };
    },
    async markQuoteSent() {
      deliveryStatus = "envoye";
    },
    async markQuoteFailed() {
      deliveryStatus = "echec";
    },
  };
  const service = createQuoteService({
    repository,
    quoteMailer: {
      async sendQuote() {
        sends += 1;
      },
    },
    pdfGenerator: generator,
  });
  const input = { ...draft, approved: true };
  const staff = { id: "staff-1", role: "admin" };

  const results = await Promise.allSettled([
    service.retry("quote-race", input, staff),
    service.retry("quote-race", input, staff),
  ]);

  assert.equal(sends, 1);
  assert.equal(deliveryStatus, "envoye");
  assert.deepEqual(results.map((result) => result.status).sort(), ["fulfilled", "rejected"]);
});

test("successful provider send is never marked failed when database finalization is uncertain", async () => {
  const generator = await temporaryGenerator();
  let failedWrites = 0;
  const service = createQuoteService({
    repository: {
      async canStaffAccessEvent() {
        return true;
      },
      async getEventForQuote() {
        return { id: draft.eventId, reference: "EVT-ABC123", status: "en_preparation" };
      },
      async createQuoteDelivery(metadata) {
        return { id: "quote-5", ...metadata };
      },
      async markQuoteSent() {
        throw new Error("database response lost");
      },
      async markQuoteFailed() {
        failedWrites += 1;
      },
    },
    quoteMailer: { async sendQuote() {} },
    pdfGenerator: generator,
  });

  await assert.rejects(
    () => service.send({ ...draft, approved: true }, { id: "staff-1", role: "admin" }),
    (error) =>
      error.statusCode === 502 &&
      error.deliveryStateUncertain === true &&
      /do not retry/i.test(error.message),
  );
  assert.equal(failedWrites, 0);
  assert.equal(await pathExists(generator.path), false);
});
