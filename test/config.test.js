import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../server/config.js";

test("loadConfig requires server secrets and parses allowed origins", () => {
  const config = loadConfig({
    PORT: "4000",
    FRONTEND_URL: "http://localhost:8443,https://sap.example",
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
    RESEND_API_KEY: "resend-key",
    RESEND_FROM_EMAIL: "SAP Studio <contact@sap.example>",
    CONTACT_EMAIL: "team@sap.example",
  });

  assert.equal(config.port, 4000);
  assert.deepEqual(config.allowedOrigins, ["http://localhost:8443", "https://sap.example"]);
});

test("loadConfig reports every missing required variable without exposing values", () => {
  assert.throws(
    () => loadConfig({ PORT: "3000" }),
    /SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, RESEND_FROM_EMAIL, CONTACT_EMAIL, FRONTEND_URL/,
  );
});
