import test from "node:test";
import assert from "node:assert/strict";
import { validateContact, validateEstimate } from "../server/validation.js";

test("validateContact accepts the fields sent by the contact form without subject", () => {
  const result = validateContact({
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.com",
    company: "Analytical Events",
    phone: "+32 470 00 00 00",
    service: "Event production",
    message: "We need help producing our launch event.",
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.email, "ada@example.com");
  assert.equal(result.data.kind, "contact");
});

test("validateContact rejects invalid email addresses and missing required fields", () => {
  const result = validateContact({ firstName: "Ada", email: "invalid", message: "" });

  assert.equal(result.ok, false);
  assert.deepEqual(result.errors.sort(), ["email", "lastName", "message"]);
});

test("validateEstimate accepts a complete estimate request", () => {
  const result = validateEstimate({
    firstName: "Grace",
    lastName: "Hopper",
    email: "grace@example.com",
    phone: "+32 470 00 00 00",
    company: "Compiler Events",
    eventTitle: "Technology conference",
    eventType: "Conference",
    eventDate: "2027-06-15",
    venue: "Brussels",
    participantCount: "250",
    budgetEuros: "30000",
    services: ["Creative direction", "Event production"],
    message: "A one-day conference with an evening reception.",
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.participantCount, 250);
  assert.equal(result.data.budgetCents, 3_000_000);
  assert.equal(result.data.kind, "estimate");
});

test("validateEstimate rejects invalid numeric and date values", () => {
  const result = validateEstimate({
    firstName: "Grace",
    lastName: "Hopper",
    email: "grace@example.com",
    eventTitle: "Conference",
    eventType: "Conference",
    eventDate: "not-a-date",
    participantCount: "0",
    budgetEuros: "-1",
    message: "Details",
  });

  assert.equal(result.ok, false);
  assert.deepEqual(result.errors.sort(), ["budgetEuros", "eventDate", "participantCount"]);
});
