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

test("quote repository stores and updates delivery metadata without quote content", async () => {
  const operations = [];
  const client = {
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
          return {
            async eq(column, value) {
              operations.push([table, "eq", { column, value }]);
              return { error: null };
            },
          };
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
  await repository.markQuoteSent(created.id, "2027-01-02T03:04:05.000Z");
  await repository.markQuoteFailed(created.id, "2027-01-03T03:04:05.000Z");

  assert.deepEqual(operations[0], ["quote_deliveries", "insert", metadata]);
  assert.equal(
    Object.keys(operations[0][2]).some((key) =>
      /pdf|content|url|path|amount|total|json/i.test(key),
    ),
    false,
  );
  assert.deepEqual(operations[2], [
    "quote_deliveries",
    "update",
    {
      send_status: "envoye",
      delivery_date: "2027-01-02T03:04:05.000Z",
    },
  ]);
  assert.deepEqual(operations[4], [
    "quote_deliveries",
    "update",
    { send_status: "echec", delivery_date: "2027-01-03T03:04:05.000Z" },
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
