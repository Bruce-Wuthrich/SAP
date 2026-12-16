import test from "node:test";
import assert from "node:assert/strict";
import { validateQuoteDraft } from "../server/quote-validation.js";

function validDraft() {
  return {
    eventId: "11111111-1111-4111-8111-111111111111",
    recipientEmail: "client@example.com",
    subject: "Production de votre événement",
    introduction: "Voici notre proposition pour votre événement.",
    lineItems: [
      { description: "Direction créative", quantity: 1, unitPriceCents: 150000 },
      { description: "Production", quantity: 2, unitPriceCents: 75000 },
    ],
    taxRatePercent: 21,
    notes: "Offre valable 30 jours.",
  };
}

test("validateQuoteDraft normalizes a quote and calculates transient totals", () => {
  const result = validateQuoteDraft(validDraft());

  assert.equal(result.ok, true);
  assert.equal(result.data.subtotalCents, 300000);
  assert.equal(result.data.taxCents, 63000);
  assert.equal(result.data.totalCents, 363000);
  assert.equal(result.data.lineItems[0].description, "Direction créative");
});

test("validateQuoteDraft rejects invalid identifiers, recipients and amounts", () => {
  const result = validateQuoteDraft({
    ...validDraft(),
    eventId: "not-an-id",
    recipientEmail: "invalid",
    lineItems: [{ description: "", quantity: 0, unitPriceCents: -1 }],
  });

  assert.equal(result.ok, false);
  assert.deepEqual(result.errors.sort(), [
    "eventId",
    "lineItems.0.description",
    "lineItems.0.quantity",
    "lineItems.0.unitPriceCents",
    "recipientEmail",
  ]);
});
