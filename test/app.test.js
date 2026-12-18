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

test("Admin session and dashboard routes reject anonymous users and return scoped data", async () => {
  const authorizations = [];
  const app = createApp({
    enquiryService: { async create() {} },
    adminService: {
      async dashboard(staff) {
        return { events: [{ id: "event-1" }], staffId: staff.id };
      },
    },
    authorizeStaff: async (token, permission) => {
      authorizations.push([token, permission]);
      if (!token) {
        const error = new Error("Authentication required.");
        error.statusCode = 401;
        throw error;
      }
      return {
        id: "staff-1",
        role: "admin",
        displayName: "Ada",
        permissions: ["events.manage"],
      };
    },
    allowedOrigins: [],
    enableRateLimit: false,
  });

  await withServer(app, async (baseUrl) => {
    assert.equal((await fetch(`${baseUrl}/api/admin/session`)).status, 401);
    const headers = { authorization: "Bearer valid-token" };
    const session = await fetch(`${baseUrl}/api/admin/session`, { headers });
    assert.equal(session.status, 200);
    assert.equal((await session.json()).displayName, "Ada");

    const dashboard = await fetch(`${baseUrl}/api/admin/dashboard`, { headers });
    assert.equal(dashboard.status, 200);
    assert.equal((await dashboard.json()).staffId, "staff-1");
  });

  assert.deepEqual(authorizations, [
    [null, null],
    ["valid-token", null],
    ["valid-token", null],
  ]);
});

test("future Admin mutations are protected by their specific permissions", async () => {
  const authorizations = [];
  const calls = [];
  const app = createApp({
    enquiryService: { async create() {} },
    adminService: {
      async assignEvent(eventId, assignedAdminId, staff) {
        calls.push(["assign", eventId, assignedAdminId, staff.id]);
        return { id: eventId };
      },
      async updateEventStatus(eventId, status, staff) {
        calls.push(["status", eventId, status, staff.id]);
        return { id: eventId };
      },
      async createGanttTask(body, staff) {
        calls.push(["gantt", body, staff.id]);
        return { id: "task-1" };
      },
      async moderateReview(reviewId, body, staff) {
        calls.push(["review", reviewId, body, staff.id]);
        return { id: reviewId };
      },
    },
    authorizeStaff: async (token, permission) => {
      authorizations.push([token, permission]);
      return { id: "staff-1", role: "admin", permissions: [permission] };
    },
    allowedOrigins: [],
    enableRateLimit: false,
  });

  await withServer(app, async (baseUrl) => {
    const headers = {
      authorization: "Bearer valid-token",
      "content-type": "application/json",
    };
    assert.equal(
      (
        await fetch(`${baseUrl}/api/admin/events/event-1/assignment`, {
          method: "PATCH",
          headers,
          body: JSON.stringify({ assignedAdminId: "staff-2" }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/admin/events/event-1/status`, {
          method: "PATCH",
          headers,
          body: JSON.stringify({ status: "en_preparation" }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/admin/gantt`, {
          method: "POST",
          headers,
          body: JSON.stringify({ eventId: "event-1", title: "Montage" }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/admin/reviews/review-1`, {
          method: "PATCH",
          headers,
          body: JSON.stringify({ status: "publie", isTop: true }),
        })
      ).status,
      200,
    );
  });

  assert.deepEqual(
    authorizations.map((entry) => entry[1]),
    ["events.assign", "events.manage", "gantt.manage", "reviews.manage"],
  );
  assert.equal(calls.length, 4);
});

test("Gantt update and reorder routes require gantt.manage", async () => {
  const calls = [];
  const permissions = [];
  const app = createApp({
    enquiryService: { async create() {} },
    adminService: {
      async updateGanttTask(taskId, body, staff) {
        calls.push(["update", taskId, body, staff.id]);
        return { id: taskId, ...body };
      },
      async reorderGanttTasks(eventId, taskIds, staff) {
        calls.push(["reorder", eventId, taskIds, staff.id]);
        return taskIds;
      },
    },
    authorizeStaff: async (_token, permission) => {
      permissions.push(permission);
      return { id: "staff-1", role: "admin", permissions: [permission] };
    },
    allowedOrigins: [],
    enableRateLimit: false,
  });

  await withServer(app, async (baseUrl) => {
    const headers = {
      authorization: "Bearer valid-token",
      "content-type": "application/json",
    };
    const updated = await fetch(`${baseUrl}/api/admin/gantt/task-1`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ progress: 75, responsibleId: "staff-2" }),
    });
    assert.equal(updated.status, 200);

    const reordered = await fetch(`${baseUrl}/api/admin/gantt/reorder`, {
      method: "POST",
      headers,
      body: JSON.stringify({ eventId: "event-1", taskIds: ["task-2", "task-1"] }),
    });
    assert.equal(reordered.status, 200);
  });

  assert.deepEqual(permissions, ["gantt.manage", "gantt.manage"]);
  assert.deepEqual(calls, [
    ["update", "task-1", { progress: 75, responsibleId: "staff-2" }, "staff-1"],
    ["reorder", "event-1", ["task-2", "task-1"], "staff-1"],
  ]);
});

test("authenticated dashboard refreshes do not consume the public form rate limit", async () => {
  const app = createApp({
    enquiryService: { async create() {} },
    adminService: {
      async dashboard() {
        return { events: [] };
      },
    },
    authorizeStaff: async () => ({
      id: "staff-1",
      role: "admin",
      displayName: "Ada",
      permissions: [],
    }),
    allowedOrigins: [],
  });

  await withServer(app, async (baseUrl) => {
    const headers = { authorization: "Bearer valid-token" };
    for (let index = 0; index < 12; index += 1) {
      const response = await fetch(`${baseUrl}/api/admin/dashboard`, { headers });
      assert.equal(response.status, 200);
    }
  });
});

test("Super Admin routes list, invite and update staff through protected endpoints", async () => {
  const calls = [];
  const app = createApp({
    enquiryService: { async create() {} },
    adminService: {
      async listStaff(staff) {
        calls.push(["list", staff.id]);
        return { users: [], permissions: [] };
      },
      async createStaff(body, staff) {
        calls.push(["create", body, staff.id]);
        return { id: "staff-2", email: body.email };
      },
      async updateStaff(id, body, staff) {
        calls.push(["update", id, body, staff.id]);
        return { id, ...body };
      },
    },
    authorizeStaff: async (token, permission) => {
      assert.equal(permission, null);
      if (!token) {
        const error = new Error("Authentication required.");
        error.statusCode = 401;
        throw error;
      }
      return { id: "root-1", role: "super_admin", permissions: [] };
    },
    allowedOrigins: [],
    enableRateLimit: false,
  });

  await withServer(app, async (baseUrl) => {
    assert.equal((await fetch(`${baseUrl}/api/super-admin/users`)).status, 401);
    const headers = {
      authorization: "Bearer valid-token",
      "content-type": "application/json",
    };
    assert.equal((await fetch(`${baseUrl}/api/super-admin/users`, { headers })).status, 200);
    assert.equal(
      (
        await fetch(`${baseUrl}/api/super-admin/users`, {
          method: "POST",
          headers,
          body: JSON.stringify({ email: "admin@example.com" }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/super-admin/users/staff-2`, {
          method: "PATCH",
          headers,
          body: JSON.stringify({ isActive: false }),
        })
      ).status,
      200,
    );
  });

  assert.deepEqual(
    calls.map((entry) => entry[0]),
    ["list", "create", "update"],
  );
  assert.equal(calls[2][1], "staff-2");
});
