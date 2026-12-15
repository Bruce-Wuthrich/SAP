import test from "node:test";
import assert from "node:assert/strict";
import { readFile, unlink } from "node:fs/promises";
import { createQuotePdfGenerator } from "../server/quote-pdf.js";

test("PDF generator creates a temporary readable PDF without choosing a permanent path", async () => {
  const generator = createQuotePdfGenerator();
  const path = await generator.create({
    reference: "DEV-EVT-ABC123-001",
    recipientEmail: "client@example.com",
    subject: "Votre devis",
    introduction: "Voici notre proposition.",
    lineItems: [{ description: "Production", quantity: 1, unitPriceCents: 250000 }],
    taxRatePercent: 21,
    subtotalCents: 250000,
    taxCents: 52500,
    totalCents: 302500,
    notes: "Valable 30 jours.",
    event: {
      reference: "EVT-ABC123",
      client_first_name: "Ada",
      client_last_name: "Lovelace",
      event_title: "Lancement",
    },
  });

  const content = await readFile(path);
  assert.equal(content.subarray(0, 4).toString(), "%PDF");
  assert.match(path, /sap-quote-/);
  await unlink(path);
});
