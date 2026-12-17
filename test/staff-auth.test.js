import test from "node:test";
import assert from "node:assert/strict";
import { authorizeStaff } from "../server/staff-auth.js";

function clientFor({ profile, permissions = [], userError = null }) {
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
              return Promise.resolve({
                data: permissions.map((permissionCode) => ({ permission_code: permissionCode })),
                error: null,
              });
            },
          };
        },
      };
    },
  };
}

test("authorizeStaff accepts an active Super Admin for every permission", async () => {
  const staff = await authorizeStaff(
    clientFor({ profile: { role: "super_admin", display_name: "Root", is_active: true } }),
    "token",
    "quotes.send",
  );
  assert.equal(staff.id, "user-1");
  assert.equal(staff.role, "super_admin");
});

test("authorizeStaff rejects inactive staff", async () => {
  await assert.rejects(
    () =>
      authorizeStaff(
        clientFor({ profile: { role: "admin", display_name: "Ada", is_active: false } }),
        "token",
      ),
    (error) => error.statusCode === 403,
  );
});

test("authorizeStaff checks an Admin permission", async () => {
  const client = clientFor({
    profile: { role: "admin", display_name: "Ada", is_active: true },
    permissions: ["events.manage", "events.view_all"],
  });
  const staff = await authorizeStaff(client, "token", "events.manage");
  assert.equal(staff.role, "admin");
  assert.deepEqual(staff.permissions, ["events.manage", "events.view_all"]);

  await assert.rejects(
    () => authorizeStaff(client, "token", "quotes.send"),
    (error) => error.statusCode === 403,
  );
});

test("authorizeStaff returns the active staff profile and all permissions for session restore", async () => {
  const staff = await authorizeStaff(
    clientFor({
      profile: { role: "admin", display_name: "Ada", is_active: true },
      permissions: ["events.manage", "quotes.send"],
    }),
    "token",
  );

  assert.deepEqual(staff, {
    id: "user-1",
    role: "admin",
    displayName: "Ada",
    permissions: ["events.manage", "quotes.send"],
  });
});

test("authorizeStaff identifies a Super Admin without duplicating SQL permissions", async () => {
  const staff = await authorizeStaff(
    clientFor({
      profile: { role: "super_admin", display_name: "Root", is_active: true },
    }),
    "token",
  );

  assert.equal(staff.role, "super_admin");
  assert.deepEqual(staff.permissions, []);
});
