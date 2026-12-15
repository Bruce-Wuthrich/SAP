import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";

async function withServer(app, run) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

function validContact() {
  return {
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.com",
    company: "",
    phone: "",
    service: "Event production",
    message: "We need help producing our launch event.",
  };
}

test("GET /health reports that the API is available", async () => {
  const app = createApp({ enquiryService: { create() {} }, allowedOrigins: [] });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
  });
});

test("POST /api/contact rejects an invalid payload without calling the service", async () => {
  let calls = 0;
  const app = createApp({
    enquiryService: {
      async create() {
        calls += 1;
      },
    },
    allowedOrigins: [],
  });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/contact`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ firstName: "Ada", email: "invalid" }),
    });
    assert.equal(response.status, 400);
    assert.deepEqual((await response.json()).fields.sort(), ["email", "lastName", "message"]);
    assert.equal(calls, 0);
  });
});

test("POST /api/contact creates the request and returns its reference", async () => {
  let received;
  const app = createApp({
    enquiryService: {
      async create(data) {
        received = data;
        return { reference: "EVT-ABC12345", notificationSent: true };
      },
    },
    allowedOrigins: [],
  });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/contact`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(validContact()),
    });
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), {
      success: true,
      reference: "EVT-ABC12345",
      notificationSent: true,
    });
    assert.equal(received.kind, "contact");
  });
});

test("POST /api/estimates accepts estimate requests", async () => {
  const app = createApp({
    enquiryService: {
      async create(data) {
        return {
          reference: data.kind === "estimate" ? "EVT-EST12345" : "",
          notificationSent: true,
        };
      },
    },
    allowedOrigins: [],
  });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/estimates`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        firstName: "Grace",
        lastName: "Hopper",
        email: "grace@example.com",
        eventTitle: "Technology conference",
        eventType: "Conference",
        eventDate: "2027-06-15",
        participantCount: "250",
        budgetEuros: "30000",
        services: [],
        message: "Details",
      }),
    });
    assert.equal(response.status, 201);
    assert.equal((await response.json()).reference, "EVT-EST12345");
  });
});

test("honeypot submissions are accepted without creating an event", async () => {
  let calls = 0;
  const app = createApp({
    enquiryService: {
      async create() {
        calls += 1;
      },
    },
    allowedOrigins: [],
  });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/contact`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...validContact(), website: "https://spam.example" }),
    });
    assert.equal(response.status, 202);
    assert.equal(calls, 0);
  });
});

test("Admin quote routes require a bearer token and the quotes.send permission", async () => {
  const authorizations = [];
  const app = createApp({
    enquiryService: { async create() {} },
    quoteService: {
      async prepare(body, staff) {
        return { ...body, staffId: staff.id, totalCents: 12100 };
      },
    },
    authorizeStaff: async (token, permission) => {
      authorizations.push([token, permission]);
      if (!token) {
        const error = new Error("Authentication required.");
        error.statusCode = 401;
        throw error;
      }
      return { id: "staff-1", role: "admin" };
    },
    allowedOrigins: [],
    enableRateLimit: false,
  });

  await withServer(app, async (baseUrl) => {
    const denied = await fetch(`${baseUrl}/api/admin/quotes/prepare`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ eventId: "event-1" }),
    });
    assert.equal(denied.status, 401);

    const allowed = await fetch(`${baseUrl}/api/admin/quotes/prepare`, {
      method: "POST",
      headers: {
        authorization: "Bearer valid-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ eventId: "event-1" }),
    });
    assert.equal(allowed.status, 200);
    assert.equal((await allowed.json()).totalCents, 12100);
  });

  assert.deepEqual(authorizations, [
    [null, "quotes.send"],
    ["valid-token", "quotes.send"],
  ]);
});

test("Admin can send and retry an approved quote through protected routes", async () => {
  const calls = [];
  const app = createApp({
    enquiryService: { async create() {} },
    quoteService: {
      async send(body, staff) {
        calls.push(["send", body, staff]);
        return { id: "quote-1", sendStatus: "envoye" };
      },
      async retry(id, body, staff) {
        calls.push(["retry", id, body, staff]);
        return { id, sendStatus: "envoye" };
      },
    },
    authorizeStaff: async () => ({ id: "staff-1", role: "admin" }),
    allowedOrigins: [],
    enableRateLimit: false,
  });

  await withServer(app, async (baseUrl) => {
    const headers = {
      authorization: "Bearer valid-token",
      "content-type": "application/json",
    };
    const sent = await fetch(`${baseUrl}/api/admin/quotes/event-1/send`, {
      method: "POST",
      headers,
      body: JSON.stringify({ eventId: "wrong", approved: true }),
    });
    assert.equal(sent.status, 200);

    const retried = await fetch(`${baseUrl}/api/admin/quotes/quote-1/retry`, {
      method: "POST",
      headers,
      body: JSON.stringify({ eventId: "event-1", approved: true }),
    });
    assert.equal(retried.status, 200);
  });

  assert.equal(calls[0][1].eventId, "event-1");
  assert.equal(calls[0][2].id, "staff-1");
  assert.equal(calls[1][1], "quote-1");
});
