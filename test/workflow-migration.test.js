import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migrationUrl = new URL(
  "../supabase/migrations/202612170001_event_workflow_gantt.sql",
  import.meta.url,
);
const leaseMigrationUrl = new URL(
  "../supabase/migrations/202612180001_quote_retry_lease.sql",
  import.meta.url,
);

async function migrationSql() {
  return readFile(migrationUrl, "utf8");
}

async function leaseMigrationSql() {
  return readFile(leaseMigrationUrl, "utf8");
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

test("quote retry claims use an additive expiring database lease migration", async () => {
  const originalSql = await migrationSql();
  const sql = await leaseMigrationSql();
  assert.doesNotMatch(originalSql, /retry_claimed_at/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS retry_claimed_at timestamptz/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS retry_claim_token uuid/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.mark_quote_sent\(uuid, timestamptz, uuid\)/);
  assert.match(sql, /DROP FUNCTION IF EXISTS public\.mark_quote_sent\(uuid, timestamptz, uuid\)/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.claim_quote_retry\(/);
  assert.match(sql, /retry_claimed_at <= claimed_at - interval '15 minutes'/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.mark_quote_failed\(/);
  assert.match(sql, /retry_claim_token = claim_token/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.claim_quote_retry[^;]+TO service_role/s);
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
