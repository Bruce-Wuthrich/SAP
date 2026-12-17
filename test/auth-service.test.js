import test from "node:test";
import assert from "node:assert/strict";
import { createAuthService } from "../src/services/authService.js";

test("auth service signs in, restores the session and signs out", async () => {
  const calls = [];
  const session = { access_token: "token-1", user: { email: "admin@example.com" } };
  const service = createAuthService({
    auth: {
      async signInWithPassword(credentials) {
        calls.push(["signIn", credentials]);
        return { data: { session }, error: null };
      },
      async getSession() {
        calls.push(["getSession"]);
        return { data: { session }, error: null };
      },
      async signOut() {
        calls.push(["signOut"]);
        return { error: null };
      },
    },
  });

  assert.equal((await service.signIn("admin@example.com", "secret")).access_token, "token-1");
  assert.equal((await service.restoreSession()).access_token, "token-1");
  await service.signOut();
  assert.deepEqual(calls, [
    ["signIn", { email: "admin@example.com", password: "secret" }],
    ["getSession"],
    ["signOut"],
  ]);
});

test("auth service surfaces Supabase authentication errors", async () => {
  const service = createAuthService({
    auth: {
      async signInWithPassword() {
        return { data: { session: null }, error: new Error("Invalid login credentials") };
      },
    },
  });

  await assert.rejects(() => service.signIn("bad@example.com", "bad"), /Invalid login credentials/);
});

test("auth service follows refreshed and signed-out Supabase sessions", async () => {
  let listener;
  let unsubscribed = false;
  const received = [];
  const service = createAuthService({
    auth: {
      onAuthStateChange(callback) {
        listener = callback;
        return {
          data: {
            subscription: {
              unsubscribe() {
                unsubscribed = true;
              },
            },
          },
        };
      },
    },
  });

  const unsubscribe = service.onAuthStateChange((session) =>
    received.push(session?.access_token ?? null),
  );
  listener("TOKEN_REFRESHED", { access_token: "token-2" });
  listener("SIGNED_OUT", null);
  unsubscribe();

  assert.deepEqual(received, ["token-2", null]);
  assert.equal(unsubscribed, true);
});
