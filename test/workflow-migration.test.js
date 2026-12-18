import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migrationUrl = new URL(
  "../supabase/migrations/202612170001_event_workflow_gantt.sql",
  import.meta.url,
);

async function migrationSql() {
  return readFile(migrationUrl, "utf8");
}

test("workflow migration globally guards linear event status changes", async () => {
  const sql = await migrationSql();
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.guard_event_status_transition\(\)/);
  assert.match(sql, /BEFORE UPDATE OF status ON public\.events/);
  assert.match(sql, /DROP TRIGGER IF EXISTS quote_delivery_sync_event/);
});

test("quote delivery RPC attributes the actor and advances the event atomically", async () => {
  const sql = await migrationSql();
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.mark_quote_sent\(/);
  assert.match(sql, /delivery\.send_status <> 'en_attente'/);
  assert.match(sql, /PERFORM public\.change_event_status\(/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.mark_quote_sent[^;]+TO service_role/s);
});

test("Gantt insertion appends tasks with a database-enforced unique order", async () => {
  const sql = await migrationSql();
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.append_gantt_sort_order\(\)/);
  assert.match(sql, /BEFORE INSERT ON public\.gantt_tasks/);
  assert.match(sql, /UNIQUE \(event_id, sort_order\)[\s\S]+DEFERRABLE INITIALLY DEFERRED/);
});

test("Gantt reorder requires the complete current task set", async () => {
  const sql = await migrationSql();
  assert.match(sql, /total_count integer/);
  assert.match(sql, /IF total_count <> requested_count THEN/);
  assert.match(sql, /FOR UPDATE/);
});
