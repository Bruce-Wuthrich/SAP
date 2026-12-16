function assertSent(result) {
  if (result.error) {
    throw new Error(result.error.message || "Email provider error");
  }
  return result.data;
}

function teamText(enquiry) {
  return [
    `Reference: ${enquiry.reference}`,
    `Request: ${enquiry.kind}`,
    `Client: ${enquiry.firstName} ${enquiry.lastName}`,
    `Email: ${enquiry.email}`,
    `Phone: ${enquiry.phone || "Not provided"}`,
    `Company: ${enquiry.company || "Not provided"}`,
    `Services: ${enquiry.services?.join(", ") || "Not selected"}`,
    "",
    enquiry.message,
  ].join("\n");
}

export function createMailer(resend, { from, contactEmail }) {
  return {
    async sendTeamNotification(enquiry) {
      const result = await resend.emails.send({
        from,
        to: contactEmail,
        replyTo: enquiry.email,
        subject: `[${enquiry.reference}] New ${enquiry.kind} request`,
        text: teamText(enquiry),
      });
      return assertSent(result);
    },

    async sendClientConfirmation(enquiry) {
      const result = await resend.emails.send({
        from,
        to: enquiry.email,
        subject: `We received your request — ${enquiry.reference}`,
        text: [
          `Hello ${enquiry.firstName},`,
          "",
          "Thank you for contacting SAP Studio. We received your request.",
          `Your reference is ${enquiry.reference}. Please keep it in the subject of future replies.`,
          "",
          "Our team will get back to you as soon as possible.",
        ].join("\n"),
      });
      return assertSent(result);
    },

    async sendQuote({ to, subject, text, reference, attachment }) {
      const result = await resend.emails.send({
        from,
        to,
        subject,
        text: `${text}\n\nRéférence du devis : ${reference}`,
        attachments: [attachment],
      });
      return assertSent(result);
    },
  };
}
