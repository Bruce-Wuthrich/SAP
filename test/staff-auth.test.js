import test from "node:test";
import assert from "node:assert/strict";
import { authorizeStaff } from "../server/staff-auth.js";

function clientFor({ profile, permission = null, userError = null }) {
  return {
    auth: {
      async getUser() {
        return userError
          ? { data: { user: null }, error: userError }
          : { data: { user: { id: "user-1" } }, error: null };
      },
    },
    from(table) {
      if (table === "profiles") {
        return {
          select() {
            return {
              eq() {
                return { single: async () => ({ data: profile, error: null }) };
              },
            };
          },
        };
      }
      return {
        select() {
          return {
            eq() {
              return {
                eq(_column, requiredPermission) {
                  return {
                    maybeSingle: async () => ({
                      data:
                        permission === requiredPermission ? { permission_code: permission } : null,
                      error: null,
                    }),
                  };
                },
              };
            },
          };
        },
      };
    },
  };
}

test("authorizeStaff accepts an active Super Admin for every permission", async () => {
  const staff = await authorizeStaff(
    clientFor({ profile: { role: "super_admin", is_active: true } }),
    "token",
    "quotes.send",
  );
  assert.deepEqual(staff, { id: "user-1", role: "super_admin" });
});

test("authorizeStaff rejects inactive staff", async () => {
  await assert.rejects(
    () => authorizeStaff(clientFor({ profile: { role: "admin", is_active: false } }), "token"),
    (error) => error.statusCode === 403,
  );
});

test("authorizeStaff checks an Admin permission", async () => {
  const client = clientFor({
    profile: { role: "admin", is_active: true },
    permission: "events.manage",
  });
  const staff = await authorizeStaff(client, "token", "events.manage");
  assert.equal(staff.role, "admin");

  await assert.rejects(
    () => authorizeStaff(client, "token", "quotes.send"),
    (error) => error.statusCode === 403,
  );
});
