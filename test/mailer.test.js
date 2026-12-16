import test from "node:test";
import assert from "node:assert/strict";
import { createMailer } from "../server/mailer.js";

test("mailer sends a team notification and client confirmation with the event reference", async () => {
  const messages = [];
  const resend = {
    emails: {
      async send(message) {
        messages.push(message);
        return { data: { id: `mail-${messages.length}` }, error: null };
      },
    },
  };
  const mailer = createMailer(resend, {
    from: "SAP Studio <contact@sap.example>",
    contactEmail: "team@sap.example",
  });
  const enquiry = {
    reference: "EVT-ABC12345",
    kind: "contact",
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.com",
    phone: "",
    company: "",
    services: ["Event production"],
    message: "A launch event.",
  };

  await mailer.sendTeamNotification(enquiry);
  await mailer.sendClientConfirmation(enquiry);

  assert.equal(messages[0].to, "team@sap.example");
  assert.equal(messages[0].replyTo, "ada@example.com");
  assert.match(messages[0].subject, /EVT-ABC12345/);
  assert.equal(messages[1].to, "ada@example.com");
  assert.match(messages[1].text, /EVT-ABC12345/);
});

test("mailer surfaces Resend errors so the request can queue a retry", async () => {
  const resend = {
    emails: {
      async send() {
        return { data: null, error: { message: "Resend unavailable" } };
      },
    },
  };
  const mailer = createMailer(resend, {
    from: "SAP <contact@sap.example>",
    contactEmail: "team@sap.example",
  });

  await assert.rejects(
    () =>
      mailer.sendClientConfirmation({
        reference: "EVT-ABC12345",
        firstName: "Ada",
        email: "ada@example.com",
      }),
    /Resend unavailable/,
  );
});

test("mailer sends a generated quote as an attachment without a URL or storage path", async () => {
  let message;
  const mailer = createMailer(
    {
      emails: {
        async send(payload) {
          message = payload;
          return { data: { id: "mail-quote" }, error: null };
        },
      },
    },
    { from: "SAP <contact@sap.example>", contactEmail: "team@sap.example" },
  );

  await mailer.sendQuote({
    to: "client@example.com",
    subject: "[DEV-001] Votre devis",
    text: "Veuillez trouver votre devis en pièce jointe.",
    reference: "DEV-001",
    attachment: { filename: "DEV-001.pdf", content: Buffer.from("pdf") },
  });

  assert.equal(message.to, "client@example.com");
  assert.equal(message.attachments[0].filename, "DEV-001.pdf");
  assert.equal(Buffer.isBuffer(message.attachments[0].content), true);
  assert.equal("path" in message.attachments[0], false);
  assert.equal("url" in message.attachments[0], false);
});
