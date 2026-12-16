const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function text(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function email(value) {
  return text(value, 254).toLowerCase();
}

function validDate(value) {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

function positiveInteger(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function nonNegativeMoney(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) : null;
}

function serviceList(value) {
  const values = Array.isArray(value) ? value : value ? [value] : [];
  return [...new Set(values.map((item) => text(item, 150)).filter(Boolean))].slice(0, 20);
}

export function validateContact(input = {}) {
  const data = {
    kind: "contact",
    firstName: text(input.firstName, 100),
    lastName: text(input.lastName, 100),
    email: email(input.email),
    company: text(input.company, 150),
    phone: text(input.phone, 40),
    services: serviceList(input.service),
    message: text(input.message, 5000),
  };
  const errors = [];
  if (!data.firstName) errors.push("firstName");
  if (!data.lastName) errors.push("lastName");
  if (!EMAIL_PATTERN.test(data.email)) errors.push("email");
  if (!data.message) errors.push("message");
  return errors.length ? { ok: false, errors } : { ok: true, data };
}

export function validateEstimate(input = {}) {
  const participantCount = positiveInteger(input.participantCount);
  const budgetCents = nonNegativeMoney(input.budgetEuros);
  const data = {
    kind: "estimate",
    firstName: text(input.firstName, 100),
    lastName: text(input.lastName, 100),
    email: email(input.email),
    company: text(input.company, 150),
    phone: text(input.phone, 40),
    eventTitle: text(input.eventTitle, 180),
    eventType: text(input.eventType, 100),
    eventDate: text(input.eventDate, 10),
    venue: text(input.venue, 200),
    participantCount,
    budgetCents,
    services: serviceList(input.services),
    message: text(input.message, 5000),
  };
  const errors = [];
  if (!data.firstName) errors.push("firstName");
  if (!data.lastName) errors.push("lastName");
  if (!EMAIL_PATTERN.test(data.email)) errors.push("email");
  if (!data.eventTitle) errors.push("eventTitle");
  if (!data.eventType) errors.push("eventType");
  if (!validDate(data.eventDate)) errors.push("eventDate");
  if (participantCount === null) errors.push("participantCount");
  if (budgetCents === null) errors.push("budgetEuros");
  if (!data.message) errors.push("message");
  return errors.length ? { ok: false, errors } : { ok: true, data };
}
