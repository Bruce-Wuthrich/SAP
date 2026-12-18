import test from "node:test";
import assert from "node:assert/strict";
import { createAdminService } from "../server/admin-service.js";

const admin = {
  id: "staff-1",
  role: "admin",
  displayName: "Ada",
  permissions: ["events.manage", "events.assign", "gantt.manage", "reviews.manage"],
};

test("admin dashboard returns every operational module scoped to the staff member", async () => {
  const expected = {
    events: [{ id: "event-1", status: "demande_recue" }],
    profiles: [],
    services: [],
    statusHistory: [],
    quotes: [],
    emails: [],
    attachments: [],
    documents: [],
    gantt: [],
    reviews: [],
    jobs: [],
  };
  const repository = {
    async getAdminDashboard(staff) {
      assert.equal(staff.id, "staff-1");
      return expected;
    },
  };

  const dashboard = await createAdminService(repository).dashboard(admin);
  assert.deepEqual(dashboard, expected);
});

test("admin service checks event access before assignment and status changes", async () => {
  const calls = [];
  const repository = {
    async canStaffAccessEvent(eventId, staffId) {
      calls.push(["access", eventId, staffId]);
      return true;
    },
    async assignEvent(eventId, assignedAdminId) {
      calls.push(["assign", eventId, assignedAdminId]);
      return { id: eventId, assigned_admin_id: assignedAdminId };
    },
    async getEventStatus(eventId) {
      calls.push(["current", eventId]);
      return "demande_recue";
    },
    async changeEventStatus(eventId, status, actorId) {
      calls.push(["status", eventId, status, actorId]);
      return { id: eventId, status };
    },
  };
  const service = createAdminService(repository);

  await service.assignEvent("event-1", "staff-2", admin);
  await service.updateEventStatus("event-1", "en_preparation", admin);

  assert.deepEqual(calls, [
    ["access", "event-1", "staff-1"],
    ["assign", "event-1", "staff-2"],
    ["access", "event-1", "staff-1"],
    ["current", "event-1"],
    ["status", "event-1", "en_preparation", "staff-1"],
  ]);
});

test("admin service rejects inaccessible events and invalid statuses", async () => {
  const service = createAdminService({
    async canStaffAccessEvent() {
      return false;
    },
  });

  await assert.rejects(
    () => service.assignEvent("event-1", "staff-2", admin),
    (error) => error.statusCode === 403,
  );
  await assert.rejects(
    () => service.updateEventStatus("event-1", "invented", { ...admin, role: "super_admin" }),
    (error) => error.statusCode === 400,
  );
});

test("admin service enforces the next business status and records the actor", async () => {
  const calls = [];
  const repository = {
    async canStaffAccessEvent() {
      return true;
    },
    async getEventStatus(eventId) {
      calls.push(["current", eventId]);
      return "demande_recue";
    },
    async changeEventStatus(eventId, status, actorId) {
      calls.push(["change", eventId, status, actorId]);
      return { id: eventId, status };
    },
  };
  const service = createAdminService(repository);

  await service.updateEventStatus("event-1", "en_preparation", admin);
  await assert.rejects(
    () => service.updateEventStatus("event-1", "confirme", admin),
    (error) => error.statusCode === 409 && /demande_recue.*en_preparation/.test(error.message),
  );

  assert.deepEqual(calls, [
    ["current", "event-1"],
    ["change", "event-1", "en_preparation", "staff-1"],
    ["current", "event-1"],
  ]);
});

test("admin service creates Gantt tasks and moderates reviews within the event scope", async () => {
  const calls = [];
  const repository = {
    async canStaffAccessEvent() {
      return true;
    },
    async createGanttTask(task) {
      calls.push(["gantt", task]);
      return { id: "task-1", ...task };
    },
    async getReviewEvent(reviewId) {
      calls.push(["review-event", reviewId]);
      return { event_id: "event-1" };
    },
    async moderateReview(reviewId, changes, staffId) {
      calls.push(["moderate", reviewId, changes, staffId]);
      return { id: reviewId, ...changes };
    },
  };
  const service = createAdminService(repository);
  const task = await service.createGanttTask(
    {
      eventId: "event-1",
      title: "Montage",
      startAt: "2027-01-01T10:00:00.000Z",
      endAt: "2027-01-01T12:00:00.000Z",
      progress: 10,
    },
    admin,
  );
  const review = await service.moderateReview("review-1", { status: "publie", isTop: true }, admin);

  assert.equal(task.id, "task-1");
  assert.equal(review.is_top, true);
  assert.equal(calls[0][0], "gantt");
  assert.deepEqual(calls[2], [
    "moderate",
    "review-1",
    { status: "publie", is_top: true },
    "staff-1",
  ]);
});

test("admin service updates Gantt progress and reorders tasks inside one event", async () => {
  const calls = [];
  const repository = {
    async canStaffAccessEvent() {
      return true;
    },
    async getGanttTask(taskId) {
      calls.push(["load", taskId]);
      return {
        id: taskId,
        event_id: "event-1",
        title: "Montage",
        description: null,
        start_at: "2027-01-01T10:00:00.000Z",
        end_at: "2027-01-01T12:00:00.000Z",
        responsible_id: null,
        progress: 10,
        sort_order: 0,
      };
    },
    async getStaffProfile(staffId) {
      calls.push(["responsible", staffId]);
      return { id: staffId, is_active: true };
    },
    async updateGanttTask(taskId, changes) {
      calls.push(["update", taskId, changes]);
      return { id: taskId, ...changes };
    },
    async reorderGanttTasks(eventId, taskIds) {
      calls.push(["reorder", eventId, taskIds]);
      return taskIds.map((id, sortOrder) => ({ id, sort_order: sortOrder }));
    },
  };
  const service = createAdminService(repository);

  const updated = await service.updateGanttTask(
    "task-1",
    { progress: 60, responsibleId: "staff-2" },
    admin,
  );
  await service.reorderGanttTasks("event-1", ["task-2", "task-1"], admin);

  assert.equal(updated.progress, 60);
  assert.deepEqual(calls, [
    ["load", "task-1"],
    ["responsible", "staff-2"],
    ["update", "task-1", { progress: 60, responsible_id: "staff-2" }],
    ["reorder", "event-1", ["task-2", "task-1"]],
  ]);
});

test("admin service rejects invalid Gantt updates and duplicate reorder identifiers", async () => {
  const repository = {
    async getGanttTask() {
      return {
        id: "task-1",
        event_id: "event-1",
        start_at: "2027-01-01T10:00:00.000Z",
        end_at: "2027-01-01T12:00:00.000Z",
      };
    },
    async canStaffAccessEvent() {
      return true;
    },
    async getStaffProfile(staffId) {
      return { id: staffId, is_active: false };
    },
  };
  const service = createAdminService(repository);

  await assert.rejects(
    () => service.updateGanttTask("task-1", { title: "x".repeat(181) }, admin),
    (error) => error.statusCode === 400 && /between 2 and 180/.test(error.message),
  );
  await assert.rejects(
    () => service.updateGanttTask("task-1", { progress: 101 }, admin),
    (error) => error.statusCode === 400,
  );
  await assert.rejects(
    () => service.updateGanttTask("task-1", { responsibleId: "staff-inactive" }, admin),
    (error) => error.statusCode === 400 && /active staff/.test(error.message),
  );
  await assert.rejects(
    () => service.reorderGanttTasks("event-1", ["task-1", "task-1"], admin),
    (error) => error.statusCode === 400,
  );
});

test("Super Admin lists staff and permission definitions", async () => {
  const repository = {
    async getStaffManagement() {
      return {
        users: [{ id: "staff-1", email: "root@example.com", role: "super_admin" }],
        permissions: [{ code: "events.manage", label: "Gérer les dossiers" }],
      };
    },
  };
  const service = createAdminService(repository);

  const result = await service.listStaff({ ...admin, role: "super_admin" });

  assert.equal(result.users[0].email, "root@example.com");
  assert.equal(result.permissions[0].code, "events.manage");
  await assert.rejects(
    () => service.listStaff(admin),
    (error) => error.statusCode === 403,
  );
});

test("Super Admin invites an Admin with validated permissions", async () => {
  const calls = [];
  const repository = {
    async getPermissionCodes() {
      return ["events.manage", "quotes.send"];
    },
    async inviteStaff(input, actorId) {
      calls.push([input, actorId]);
      return { id: "staff-2", email: input.email, ...input };
    },
  };
  const service = createAdminService(repository);
  const superAdmin = { ...admin, id: "root-1", role: "super_admin" };

  const created = await service.createStaff(
    {
      email: " New.Admin@Example.com ",
      displayName: " Nouvelle Admin ",
      role: "admin",
      isActive: true,
      permissions: ["quotes.send", "events.manage", "quotes.send"],
    },
    superAdmin,
  );

  assert.equal(created.email, "new.admin@example.com");
  assert.deepEqual(calls, [
    [
      {
        email: "new.admin@example.com",
        displayName: "Nouvelle Admin",
        role: "admin",
        isActive: true,
        permissions: ["events.manage", "quotes.send"],
      },
      "root-1",
    ],
  ]);
});

test("Super Admin updates staff without allowing unsafe self changes", async () => {
  const calls = [];
  const repository = {
    async getPermissionCodes() {
      return ["events.manage"];
    },
    async getStaffProfile(id) {
      return { id, role: "admin", is_active: true };
    },
    async updateStaff(id, input, actorId) {
      calls.push([id, input, actorId]);
      return { id, ...input };
    },
  };
  const service = createAdminService(repository);
  const superAdmin = { ...admin, id: "root-1", role: "super_admin" };

  await service.updateStaff(
    "staff-2",
    {
      displayName: "Ada Admin",
      role: "admin",
      isActive: false,
      permissions: ["events.manage"],
    },
    superAdmin,
  );
  assert.equal(calls[0][0], "staff-2");
  assert.equal(calls[0][1].isActive, false);

  await assert.rejects(
    () =>
      service.updateStaff(
        "root-1",
        { displayName: "Root", role: "super_admin", isActive: false, permissions: [] },
        superAdmin,
      ),
    (error) => error.statusCode === 400,
  );
  await assert.rejects(
    () =>
      service.updateStaff(
        "root-1",
        { displayName: "Root", role: "admin", isActive: true, permissions: [] },
        superAdmin,
      ),
    (error) => error.statusCode === 400,
  );
});

test("Super Admin service rejects malformed permission payloads", async () => {
  const service = createAdminService({
    async getPermissionCodes() {
      return ["events.manage"];
    },
  });

  await assert.rejects(
    () =>
      service.createStaff(
        {
          email: "admin@example.com",
          displayName: "Admin",
          role: "admin",
          isActive: true,
          permissions: { code: "events.manage" },
        },
        { ...admin, role: "super_admin" },
      ),
    (error) => error.statusCode === 400,
  );
});
