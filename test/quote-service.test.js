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
        client_first_name: "Ada",
        client_last_name: "Lovelace",
      };
    },
    async createQuoteDelivery(metadata) {
      writes.push(["create", metadata]);
      return { id: "quote-1", ...metadata, send_status: "en_attente" };
    },
    async markQuoteSent(id, date) {
      writes.push(["sent", { id, date }]);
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
  assert.deepEqual(writes[0], [
    "create",
    {
      event_id: draft.eventId,
      reference: "DEV-EVT-ABC123-001",
      recipient_email: "client@example.com",
      send_status: "en_attente",
    },
  ]);
  assert.equal(
    Object.keys(writes[0][1]).some((key) => /pdf|content|url|path|amount|total|json/i.test(key)),
    false,
  );
  assert.equal(sent[0].attachment.filename, "DEV-EVT-ABC123-001.pdf");
  assert.equal(Buffer.isBuffer(sent[0].attachment.content), true);
  assert.equal(await pathExists(generator.path), false);
  assert.equal(writes[1][0], "sent");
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
        return { id: draft.eventId, reference: "EVT-ABC123" };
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
      async canStaffAccessEvent() {
        return true;
      },
      async getEventForQuote() {
        return { id: draft.eventId, reference: "EVT-ABC123" };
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
  assert.deepEqual(sent, ["quote-3"]);
  assert.equal(await pathExists(generator.path), false);
});
