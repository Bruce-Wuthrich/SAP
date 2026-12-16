const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cleanText(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export function validateQuoteDraft(input = {}) {
  const errors = [];
  const eventId = cleanText(input.eventId, 36);
  const recipientEmail = cleanText(input.recipientEmail, 254).toLowerCase();
  const subject = cleanText(input.subject, 180);
  const introduction = cleanText(input.introduction, 2000);
  const notes = cleanText(input.notes, 2000);
  const taxRatePercent = Number(input.taxRatePercent ?? 0);
  const sourceItems = Array.isArray(input.lineItems) ? input.lineItems.slice(0, 50) : [];

  if (!UUID_PATTERN.test(eventId)) errors.push("eventId");
  if (!EMAIL_PATTERN.test(recipientEmail)) errors.push("recipientEmail");
  if (subject.length < 3) errors.push("subject");
  if (introduction.length < 3) errors.push("introduction");
  if (sourceItems.length === 0) errors.push("lineItems");
  if (!Number.isFinite(taxRatePercent) || taxRatePercent < 0 || taxRatePercent > 100) {
    errors.push("taxRatePercent");
  }

  const lineItems = sourceItems.map((item, index) => {
    const description = cleanText(item?.description, 300);
    const quantity = Number(item?.quantity);
    const unitPriceCents = Number(item?.unitPriceCents);
    if (!description) errors.push(`lineItems.${index}.description`);
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 100000) {
      errors.push(`lineItems.${index}.quantity`);
    }
    if (!Number.isInteger(unitPriceCents) || unitPriceCents < 0 || unitPriceCents > 100000000) {
      errors.push(`lineItems.${index}.unitPriceCents`);
    }
    return { description, quantity, unitPriceCents };
  });

  if (errors.length > 0) return { ok: false, errors: [...new Set(errors)] };

  const subtotalCents = lineItems.reduce(
    (total, item) => total + item.quantity * item.unitPriceCents,
    0,
  );
  const taxCents = Math.round((subtotalCents * taxRatePercent) / 100);

  return {
    ok: true,
    data: {
      eventId,
      recipientEmail,
      subject,
      introduction,
      lineItems,
      taxRatePercent,
      notes,
      subtotalCents,
      taxCents,
      totalCents: subtotalCents + taxCents,
    },
  };
}
