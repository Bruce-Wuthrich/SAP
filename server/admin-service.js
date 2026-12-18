const EVENT_STATUSES = new Set([
  "demande_recue",
  "en_preparation",
  "devis_envoye",
  "confirme",
  "en_production",
  "termine",
]);

const NEXT_EVENT_STATUS = new Map([
  ["demande_recue", "en_preparation"],
  ["en_preparation", "devis_envoye"],
  ["devis_envoye", "confirme"],
  ["confirme", "en_production"],
  ["en_production", "termine"],
]);

const REVIEW_STATUSES = new Set(["en_attente", "publie", "masque"]);
const STAFF_ROLES = new Set(["admin", "super_admin"]);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class AdminServiceError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function requiredText(value, label) {
  const normalized = String(value ?? "").trim();
  if (!normalized) throw new AdminServiceError(400, `${label} is required.`);
  return normalized;
}

function normalizeGanttTitle(value) {
  const title = requiredText(value, "Task title");
  if (title.length < 2 || title.length > 180) {
    throw new AdminServiceError(400, "Task title must contain between 2 and 180 characters.");
  }
  return title;
}

function ensureSuperAdmin(staff) {
  if (staff?.role !== "super_admin") {
    throw new AdminServiceError(403, "Super Admin access required.");
  }
}

async function normalizeStaffInput(input, repository, { requireEmail = false } = {}) {
  const displayName = requiredText(input?.displayName, "Display name");
  if (displayName.length < 2 || displayName.length > 120) {
    throw new AdminServiceError(400, "Display name must contain between 2 and 120 characters.");
  }
  if (!STAFF_ROLES.has(input?.role)) {
    throw new AdminServiceError(400, "Invalid staff role.");
  }

  if (!Array.isArray(input?.permissions)) {
    throw new AdminServiceError(400, "Staff permissions must be a list.");
  }
  const requestedPermissions = [...new Set(input.permissions)].sort();
  const availablePermissions = await repository.getPermissionCodes();
  if (requestedPermissions.some((permission) => !availablePermissions.includes(permission))) {
    throw new AdminServiceError(400, "Invalid staff permission.");
  }

  const normalized = {
    displayName,
    role: input.role,
    isActive: Boolean(input?.isActive),
    permissions: input.role === "super_admin" ? [] : requestedPermissions,
  };
  if (requireEmail) {
    const email = requiredText(input?.email, "Email").toLowerCase();
    if (!EMAIL_PATTERN.test(email)) throw new AdminServiceError(400, "Invalid staff email.");
    normalized.email = email;
  }
  return normalized;
}

export function createAdminService(repository) {
  async function ensureEventAccess(eventId, staff) {
    if (staff.role === "super_admin" || staff.permissions.includes("events.view_all")) return;
    if (!(await repository.canStaffAccessEvent(eventId, staff.id))) {
      throw new AdminServiceError(403, "Event access denied.");
    }
  }

  async function normalizeResponsible(responsibleId) {
    if (!responsibleId) return null;
    const normalizedResponsibleId = requiredText(responsibleId, "Responsible id");
    const responsible = await repository.getStaffProfile(normalizedResponsibleId);
    if (!responsible?.is_active) {
      throw new AdminServiceError(400, "The responsible person must be active staff.");
    }
    return normalizedResponsibleId;
  }

  return {
    async dashboard(staff) {
      return repository.getAdminDashboard(staff);
    },

    async listStaff(staff) {
      ensureSuperAdmin(staff);
      return repository.getStaffManagement();
    },

    async createStaff(input, staff) {
      ensureSuperAdmin(staff);
      const normalized = await normalizeStaffInput(input, repository, { requireEmail: true });
      return repository.inviteStaff(normalized, staff.id);
    },

    async updateStaff(staffId, input, staff) {
      ensureSuperAdmin(staff);
      const normalizedStaffId = requiredText(staffId, "Staff id");
      const normalized = await normalizeStaffInput(input, repository);
      if (
        normalizedStaffId === staff.id &&
        (!normalized.isActive || normalized.role !== "super_admin")
      ) {
        throw new AdminServiceError(400, "You cannot deactivate or demote your own account.");
      }
      const current = await repository.getStaffProfile(normalizedStaffId);
      if (!current) throw new AdminServiceError(404, "Staff account not found.");
      if (
        current.role === "super_admin" &&
        current.is_active &&
        (!normalized.isActive || normalized.role !== "super_admin") &&
        (await repository.countActiveSuperAdmins()) <= 1
      ) {
        throw new AdminServiceError(400, "The last active Super Admin cannot be changed.");
      }
      return repository.updateStaff(normalizedStaffId, normalized, staff.id);
    },

    async assignEvent(eventId, assignedAdminId, staff) {
      const normalizedEventId = requiredText(eventId, "Event id");
      await ensureEventAccess(normalizedEventId, staff);
      return repository.assignEvent(
        normalizedEventId,
        assignedAdminId ? String(assignedAdminId).trim() : null,
      );
    },

    async updateEventStatus(eventId, status, staff) {
      const normalizedEventId = requiredText(eventId, "Event id");
      if (!EVENT_STATUSES.has(status)) {
        throw new AdminServiceError(400, "Invalid event status.");
      }
      await ensureEventAccess(normalizedEventId, staff);
      const currentStatus = await repository.getEventStatus(normalizedEventId);
      if (!currentStatus) throw new AdminServiceError(404, "Event not found.");
      const nextStatus = NEXT_EVENT_STATUS.get(currentStatus);
      if (nextStatus !== status) {
        throw new AdminServiceError(
          409,
          nextStatus
            ? `Status ${currentStatus} can only move to ${nextStatus}.`
            : `Status ${currentStatus} is final.`,
        );
      }
      return repository.changeEventStatus(normalizedEventId, status, staff.id);
    },

    async createGanttTask(input, staff) {
      const eventId = requiredText(input?.eventId, "Event id");
      const title = normalizeGanttTitle(input?.title);
      const startAt = requiredText(input?.startAt, "Start date");
      const endAt = requiredText(input?.endAt, "End date");
      if (Number.isNaN(Date.parse(startAt)) || Number.isNaN(Date.parse(endAt))) {
        throw new AdminServiceError(400, "Invalid Gantt dates.");
      }
      if (Date.parse(endAt) < Date.parse(startAt)) {
        throw new AdminServiceError(400, "Gantt end date must follow its start date.");
      }
      const progress = Number(input?.progress ?? 0);
      if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
        throw new AdminServiceError(400, "Gantt progress must be between 0 and 100.");
      }
      await ensureEventAccess(eventId, staff);
      const responsibleId = await normalizeResponsible(input?.responsibleId);
      return repository.createGanttTask({
        event_id: eventId,
        title,
        description: String(input?.description ?? "").trim() || null,
        start_at: startAt,
        end_at: endAt,
        responsible_id: responsibleId,
        progress,
      });
    },

    async updateGanttTask(taskId, input, staff) {
      const normalizedTaskId = requiredText(taskId, "Task id");
      const task = await repository.getGanttTask(normalizedTaskId);
      if (!task) throw new AdminServiceError(404, "Gantt task not found.");
      await ensureEventAccess(task.event_id, staff);

      const changes = {};
      if (Object.hasOwn(input ?? {}, "title")) {
        changes.title = normalizeGanttTitle(input.title);
      }
      if (Object.hasOwn(input ?? {}, "description")) {
        changes.description = String(input.description ?? "").trim() || null;
      }
      if (Object.hasOwn(input ?? {}, "responsibleId")) {
        changes.responsible_id = await normalizeResponsible(input.responsibleId);
      }
      if (Object.hasOwn(input ?? {}, "progress")) {
        const progress = Number(input.progress);
        if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
          throw new AdminServiceError(400, "Gantt progress must be between 0 and 100.");
        }
        changes.progress = progress;
      }
      if (Object.hasOwn(input ?? {}, "startAt")) {
        changes.start_at = requiredText(input.startAt, "Start date");
      }
      if (Object.hasOwn(input ?? {}, "endAt")) {
        changes.end_at = requiredText(input.endAt, "End date");
      }
      const startAt = changes.start_at ?? task.start_at;
      const endAt = changes.end_at ?? task.end_at;
      if (Number.isNaN(Date.parse(startAt)) || Number.isNaN(Date.parse(endAt))) {
        throw new AdminServiceError(400, "Invalid Gantt dates.");
      }
      if (Date.parse(endAt) < Date.parse(startAt)) {
        throw new AdminServiceError(400, "Gantt end date must follow its start date.");
      }
      if (!Object.keys(changes).length) {
        throw new AdminServiceError(400, "No Gantt changes were provided.");
      }
      return repository.updateGanttTask(normalizedTaskId, changes);
    },

    async reorderGanttTasks(eventId, taskIds, staff) {
      const normalizedEventId = requiredText(eventId, "Event id");
      if (!Array.isArray(taskIds) || taskIds.length === 0) {
        throw new AdminServiceError(400, "Task identifiers are required.");
      }
      const normalizedTaskIds = taskIds.map((taskId) => requiredText(taskId, "Task id"));
      if (new Set(normalizedTaskIds).size !== normalizedTaskIds.length) {
        throw new AdminServiceError(400, "Task identifiers must be unique.");
      }
      await ensureEventAccess(normalizedEventId, staff);
      return repository.reorderGanttTasks(normalizedEventId, normalizedTaskIds);
    },

    async moderateReview(reviewId, input, staff) {
      const normalizedReviewId = requiredText(reviewId, "Review id");
      if (!REVIEW_STATUSES.has(input?.status)) {
        throw new AdminServiceError(400, "Invalid review status.");
      }
      if (input?.isTop && input.status !== "publie") {
        throw new AdminServiceError(400, "A Top review must be published.");
      }
      const review = await repository.getReviewEvent(normalizedReviewId);
      if (!review) throw new AdminServiceError(404, "Review not found.");
      await ensureEventAccess(review.event_id, staff);
      return repository.moderateReview(
        normalizedReviewId,
        { status: input.status, is_top: Boolean(input.isTop) },
        staff.id,
      );
    },
  };
}
