import test from "node:test";
import assert from "node:assert/strict";
import { createSupabaseRepository } from "../server/supabase-repository.js";

function resolvedQuery(result) {
  return {
    then(resolve) {
      return Promise.resolve(result).then(resolve);
    },
  };
}

test("Supabase repository writes events, service snapshots and retry jobs", async () => {
  const operations = [];
  const client = {
    from(table) {
      return {
        insert(payload) {
          operations.push([table, "insert", payload]);
          if (table === "events") {
            return {
              select() {
                return {
                  single: async () => ({
                    data: { id: "event-1", reference: "EVT-ABC12345" },
                    error: null,
                  }),
                };
              },
            };
          }
          return resolvedQuery({ error: null });
        },
        select() {
          assert.equal(table, "services");
          return {
            eq() {
              return {
                in(_column, names) {
                  operations.push([table, "find", names]);
                  return resolvedQuery({
                    data: [{ id: "service-1", name: names[0], base_budget_cents: 50000 }],
                    error: null,
                  });
                },
              };
            },
          };
        },
      };
    },
  };
  const repository = createSupabaseRepository(client);

  const event = await repository.createEvent({ reference: "EVT-ABC12345" });
  const services = await repository.findServicesByNames(["Event production"]);
  await repository.addEventServices(event.id, services);
  await repository.enqueueEmailRetry(event.id, "confirmation_demande", "provider unavailable");

  assert.equal(event.id, "event-1");
  assert.deepEqual(operations[2][2], [
    {
      event_id: "event-1",
      service_id: "service-1",
      service_name_snapshot: "Event production",
      base_budget_cents_snapshot: 50000,
    },
  ]);
  assert.deepEqual(operations[3][2], {
    event_id: "event-1",
    kind: "confirmation_demande",
    status: "en_attente",
    last_error: "provider unavailable",
  });
});

test("Supabase repository surfaces database errors", async () => {
  const client = {
    from() {
      return {
        insert() {
          return {
            select() {
              return {
                single: async () => ({ data: null, error: new Error("database unavailable") }),
              };
            },
          };
        },
      };
    },
  };
  const repository = createSupabaseRepository(client);

  await assert.rejects(() => repository.createEvent({}), /database unavailable/);
});

test("quote repository loads the current event status", async () => {
  let selectedColumns = "";
  const client = {
    from(table) {
      assert.equal(table, "events");
      return {
        select(columns) {
          selectedColumns = columns;
          return {
            eq() {
              return {
                async maybeSingle() {
                  return {
                    data: { id: "event-1", reference: "EVT-1", status: "en_preparation" },
                    error: null,
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const repository = createSupabaseRepository(client);

  const event = await repository.getEventForQuote("event-1");

  assert.equal(event.status, "en_preparation");
  assert.match(selectedColumns, /status/);
});

test("quote repository marks failure only for the owning claim", async () => {
  const operations = [];
  const client = {
    async rpc(name, payload) {
      operations.push([name, payload]);
      return { data: { id: payload.quote_delivery_id, send_status: "echec" }, error: null };
    },
  };
  const repository = createSupabaseRepository(client);

  await repository.markQuoteFailed(
    "quote-1",
    "2027-01-03T03:04:05.000Z",
    "22222222-2222-4222-8222-222222222222",
  );

  assert.deepEqual(operations, [
    [
      "mark_quote_failed",
      {
        quote_delivery_id: "quote-1",
        failed_at: "2027-01-03T03:04:05.000Z",
        claim_token: "22222222-2222-4222-8222-222222222222",
      },
    ],
  ]);
});

test("quote repository atomically claims failed or stale deliveries through a lease RPC", async () => {
  const operations = [];
  const client = {
    async rpc(name, payload) {
      operations.push([name, payload]);
      return {
        data: {
          id: payload.quote_delivery_id,
          event_id: "event-1",
          reference: "DEV-001",
          send_status: "en_attente",
          retry_claimed_at: payload.claimed_at,
        },
        error: null,
      };
    },
  };
  const repository = createSupabaseRepository(client);

  const claimed = await repository.claimQuoteRetry(
    "quote-1",
    "2027-01-03T12:00:00.000Z",
    "22222222-2222-4222-8222-222222222222",
  );

  assert.equal(claimed.send_status, "en_attente");
  assert.deepEqual(operations, [
    [
      "claim_quote_retry",
      {
        quote_delivery_id: "quote-1",
        claimed_at: "2027-01-03T12:00:00.000Z",
        claim_token: "22222222-2222-4222-8222-222222222222",
      },
    ],
  ]);
});

test("quote repository stores and updates delivery metadata without quote content", async () => {
  const operations = [];
  const client = {
    async rpc(name, payload) {
      operations.push(["rpc", name, payload]);
      return { data: { id: payload.quote_delivery_id, send_status: "envoye" }, error: null };
    },
    from(table) {
      return {
        insert(payload) {
          operations.push([table, "insert", payload]);
          return {
            select(columns) {
              operations.push([table, "select", columns]);
              return {
                single: async () => ({
                  data: { id: "quote-1", ...payload },
                  error: null,
                }),
              };
            },
          };
        },
        update(payload) {
          operations.push([table, "update", payload]);
          const query = {
            eq(column, value) {
              operations.push([table, "eq", { column, value }]);
              return query;
            },
            then(resolve) {
              return Promise.resolve({ error: null }).then(resolve);
            },
          };
          return query;
        },
      };
    },
  };
  const repository = createSupabaseRepository(client);
  const metadata = {
    event_id: "event-1",
    reference: "DEV-EVT-ABC123-001",
    recipient_email: "client@example.com",
    send_status: "en_attente",
  };

  const created = await repository.createQuoteDelivery(metadata);
  await repository.markQuoteSent(
    created.id,
    "2027-01-02T03:04:05.000Z",
    "staff-1",
    "22222222-2222-4222-8222-222222222222",
  );
  await repository.markQuoteFailed(
    created.id,
    "2027-01-03T03:04:05.000Z",
    "22222222-2222-4222-8222-222222222222",
  );

  assert.deepEqual(operations[0], ["quote_deliveries", "insert", metadata]);
  assert.equal(
    Object.keys(operations[0][2]).some((key) =>
      /pdf|content|url|path|amount|total|json/i.test(key),
    ),
    false,
  );
  assert.deepEqual(operations[2], [
    "rpc",
    "mark_quote_sent",
    {
      quote_delivery_id: "quote-1",
      delivered_at: "2027-01-02T03:04:05.000Z",
      actor_id: "staff-1",
      claim_token: "22222222-2222-4222-8222-222222222222",
    },
  ]);
  assert.deepEqual(operations[3], [
    "rpc",
    "mark_quote_failed",
    {
      quote_delivery_id: "quote-1",
      failed_at: "2027-01-03T03:04:05.000Z",
      claim_token: "22222222-2222-4222-8222-222222222222",
    },
  ]);
});

test("quote repository loads metadata and limits Admin access to assigned events", async () => {
  const operations = [];
  const client = {
    from(table) {
      const filters = [];
      const query = {
        eq(column, value) {
          filters.push([column, value]);
          return query;
        },
        async maybeSingle() {
          operations.push([table, filters]);
          if (table === "events" && filters.some(([column]) => column === "assigned_admin_id")) {
            return { data: { id: "event-1" }, error: null };
          }
          if (table === "events") {
            return { data: { id: "event-1", reference: "EVT-ABC123" }, error: null };
          }
          if (table === "quote_deliveries") {
            return {
              data: { id: "quote-1", event_id: "event-1", reference: "DEV-001" },
              error: null,
            };
          }
          return { data: null, error: null };
        },
      };
      return {
        select() {
          return query;
        },
      };
    },
  };
  const repository = createSupabaseRepository(client);

  const event = await repository.getEventForQuote("event-1");
  const delivery = await repository.getQuoteDelivery("quote-1");
  const allowed = await repository.canStaffAccessEvent("event-1", "staff-1");

  assert.equal(event.reference, "EVT-ABC123");
  assert.equal(delivery.reference, "DEV-001");
  assert.equal(allowed, true);
  assert.deepEqual(operations[2], [
    "events",
    [
      ["id", "event-1"],
      ["assigned_admin_id", "staff-1"],
    ],
  ]);
});

test("admin repository returns scoped dashboard modules and supports protected mutations", async () => {
  const operations = [];
  const rows = {
    event_collaborators: [{ event_id: "event-2" }],
    events: [{ id: "event-1", status: "demande_recue" }],
    profiles: [{ id: "staff-1", display_name: "Ada", role: "admin", is_active: true }],
    services: [{ id: "service-1", name: "Production", base_budget_cents: 50000 }],
    event_status_history: [],
    quote_deliveries: [],
    email_messages: [],
    email_attachments: [],
    event_documents: [],
    gantt_tasks: [],
    reviews: [{ id: "review-1", event_id: "event-1", status: "en_attente" }],
    automation_jobs: [{ id: "job-1", event_id: "event-1", status: "echec" }],
  };
  const client = {
    from(table) {
      const query = {
        select(columns) {
          operations.push([table, "select", columns]);
          return query;
        },
        eq(column, value) {
          operations.push([table, "eq", column, value]);
          return query;
        },
        in(column, values) {
          operations.push([table, "in", column, values]);
          return query;
        },
        or(filter) {
          operations.push([table, "or", filter]);
          return query;
        },
        order(column) {
          operations.push([table, "order", column]);
          return query;
        },
        update(payload) {
          operations.push([table, "update", payload]);
          return query;
        },
        insert(payload) {
          operations.push([table, "insert", payload]);
          return query;
        },
        single: async () => ({ data: { id: "created-1" }, error: null }),
        maybeSingle: async () => ({
          data: table === "reviews" ? { event_id: "event-1" } : { id: "event-1" },
          error: null,
        }),
        then(resolve) {
          return Promise.resolve({ data: rows[table] ?? [], error: null }).then(resolve);
        },
      };
      return query;
    },
  };
  const repository = createSupabaseRepository(client);
  const dashboard = await repository.getAdminDashboard({
    id: "staff-1",
    role: "admin",
    permissions: ["events.manage"],
  });
  await repository.assignEvent("event-1", "staff-2");
  await repository.createGanttTask({ event_id: "event-1", title: "Montage" });
  assert.deepEqual(await repository.getReviewEvent("review-1"), { event_id: "event-1" });
  await repository.moderateReview("review-1", { status: "publie", is_top: true }, "staff-1");

  assert.equal(dashboard.events.length, 1);
  assert.equal(dashboard.profiles.length, 1);
  assert.equal(dashboard.reviews.length, 1);
  assert.equal(dashboard.jobs[0].status, "echec");
  assert.equal(
    operations.some(([table, action]) => table === "events" && action === "or"),
    true,
  );
  assert.equal(
    operations.some(([table, action]) => table === "gantt_tasks" && action === "insert"),
    true,
  );
});

test("admin repository changes status through the audited workflow and manages Gantt tasks", async () => {
  const operations = [];
  const client = {
    async rpc(name, payload) {
      operations.push(["rpc", name, payload]);
      return { data: { id: "event-1", status: payload.target_status }, error: null };
    },
    from(table) {
      const query = {
        select(columns) {
          operations.push([table, "select", columns]);
          return query;
        },
        update(payload) {
          operations.push([table, "update", payload]);
          return query;
        },
        eq(column, value) {
          operations.push([table, "eq", column, value]);
          return query;
        },
        async maybeSingle() {
          if (table === "events") return { data: { status: "demande_recue" }, error: null };
          return {
            data: {
              id: "task-1",
              event_id: "event-1",
              start_at: "2027-01-01T10:00:00.000Z",
              end_at: "2027-01-01T12:00:00.000Z",
            },
            error: null,
          };
        },
        async single() {
          return { data: { id: "task-1", progress: 50 }, error: null };
        },
      };
      return query;
    },
  };
  const repository = createSupabaseRepository(client);

  assert.equal(await repository.getEventStatus("event-1"), "demande_recue");
  await repository.changeEventStatus("event-1", "en_preparation", "staff-1");
  assert.equal((await repository.getGanttTask("task-1")).event_id, "event-1");
  await repository.updateGanttTask("task-1", { progress: 50 });
  await repository.reorderGanttTasks("event-1", ["task-2", "task-1"]);

  assert.deepEqual(
    operations.filter(([kind]) => kind === "rpc"),
    [
      [
        "rpc",
        "change_event_status",
        {
          target_event_id: "event-1",
          target_status: "en_preparation",
          actor_id: "staff-1",
        },
      ],
      [
        "rpc",
        "reorder_gantt_tasks",
        { target_event_id: "event-1", ordered_task_ids: ["task-2", "task-1"] },
      ],
    ],
  );
});

test("Super Admin repository lists, invites and updates staff accounts", async () => {
  const operations = [];
  const rows = {
    permissions: [
      { code: "events.manage", label: "Gérer les dossiers", description: "Modifier les dossiers" },
    ],
    profiles: [
      {
        id: "root-1",
        role: "super_admin",
        display_name: "Root",
        is_active: true,
        created_at: "2027-01-01",
        updated_at: "2027-01-01",
      },
    ],
    profile_permissions: [],
  };
  const client = {
    auth: {
      admin: {
        async listUsers() {
          operations.push(["auth", "list"]);
          return {
            data: {
              users: [
                {
                  id: "root-1",
                  email: "root@example.com",
                  last_sign_in_at: "2027-01-02",
                },
              ],
            },
            error: null,
          };
        },
        async inviteUserByEmail(email, options) {
          operations.push(["auth", "invite", email, options]);
          return { data: { user: { id: "staff-2", email } }, error: null };
        },
      },
    },
    from(table) {
      const query = {
        select(columns, options) {
          operations.push([table, "select", columns, options]);
          query.options = options;
          return query;
        },
        order(column) {
          operations.push([table, "order", column]);
          return query;
        },
        eq(column, value) {
          operations.push([table, "eq", column, value]);
          return query;
        },
        upsert(payload) {
          operations.push([table, "upsert", payload]);
          query.result = { data: payload, error: null };
          return query;
        },
        delete() {
          operations.push([table, "delete"]);
          query.result = { data: null, error: null };
          return query;
        },
        insert(payload) {
          operations.push([table, "insert", payload]);
          query.result = { data: payload, error: null };
          return query;
        },
        async maybeSingle() {
          return { data: rows.profiles[0], error: null };
        },
        async single() {
          return query.result ?? { data: rows.profiles[0], error: null };
        },
        then(resolve) {
          if (query.options?.head)
            return Promise.resolve({ data: null, error: null, count: 1 }).then(resolve);
          return Promise.resolve(query.result ?? { data: rows[table] ?? [], error: null }).then(
            resolve,
          );
        },
      };
      return query;
    },
  };
  const repository = createSupabaseRepository(client);

  const management = await repository.getStaffManagement();
  const invited = await repository.inviteStaff(
    {
      email: "admin@example.com",
      displayName: "Admin",
      role: "admin",
      isActive: true,
      permissions: ["events.manage"],
    },
    "root-1",
  );
  await repository.updateStaff(
    "staff-2",
    {
      displayName: "Admin Deux",
      role: "admin",
      isActive: false,
      permissions: [],
    },
    "root-1",
  );

  assert.equal(management.users[0].email, "root@example.com");
  assert.equal(management.permissions[0].code, "events.manage");
  assert.equal(invited.id, "staff-2");
  assert.deepEqual(await repository.getPermissionCodes(), ["events.manage"]);
  assert.equal((await repository.getStaffProfile("staff-2")).id, "root-1");
  assert.equal(await repository.countActiveSuperAdmins(), 1);
  assert.equal(
    operations.some(([table, action]) => table === "audit_logs" && action === "insert"),
    true,
  );
});
