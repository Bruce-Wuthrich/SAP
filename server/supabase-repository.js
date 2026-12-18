function assertResult(result) {
  if (result.error) throw result.error;
  return result.data;
}

export function createSupabaseRepository(client) {
  async function replaceStaffPermissions(profileId, permissions, actorId) {
    const deleted = await client.from("profile_permissions").delete().eq("profile_id", profileId);
    assertResult(deleted);
    if (!permissions.length) return;
    const inserted = await client.from("profile_permissions").insert(
      permissions.map((permissionCode) => ({
        profile_id: profileId,
        permission_code: permissionCode,
        granted_by: actorId,
      })),
    );
    assertResult(inserted);
  }

  async function recordStaffAudit(actorId, action, profileId, details) {
    const result = await client.from("audit_logs").insert({
      actor_id: actorId,
      action,
      entity_type: "profile",
      entity_id: profileId,
      details,
    });
    assertResult(result);
  }

  return {
    async createEvent(event) {
      const result = await client.from("events").insert(event).select("id, reference").single();
      return assertResult(result);
    },

    async findServicesByNames(names) {
      const result = await client
        .from("services")
        .select("id, name, base_budget_cents")
        .eq("is_active", true)
        .in("name", names);
      return assertResult(result) ?? [];
    },

    async addEventServices(eventId, services) {
      const rows = services.map((service) => ({
        event_id: eventId,
        service_id: service.id,
        service_name_snapshot: service.name,
        base_budget_cents_snapshot: service.base_budget_cents,
      }));
      const result = await client.from("event_services").insert(rows);
      assertResult(result);
    },

    async enqueueEmailRetry(eventId, kind, reason) {
      const result = await client.from("automation_jobs").insert({
        event_id: eventId,
        kind,
        status: "en_attente",
        last_error: reason.slice(0, 1000),
      });
      assertResult(result);
    },

    async createQuoteDelivery(metadata) {
      const result = await client
        .from("quote_deliveries")
        .insert(metadata)
        .select(
          "id, event_id, reference, delivery_date, recipient_email, send_status, retry_claimed_at, retry_claim_token",
        )
        .single();
      return assertResult(result);
    },

    async markQuoteSent(id, deliveryDate, actorId, claimToken) {
      const result = await client.rpc("mark_quote_sent", {
        quote_delivery_id: id,
        delivered_at: deliveryDate,
        actor_id: actorId,
        claim_token: claimToken,
      });
      return assertResult(result);
    },

    async markQuoteFailed(id, deliveryDate, claimToken) {
      const result = await client.rpc("mark_quote_failed", {
        quote_delivery_id: id,
        failed_at: deliveryDate,
        claim_token: claimToken,
      });
      return assertResult(result);
    },

    async claimQuoteRetry(id, claimedAt, claimToken) {
      const result = await client.rpc("claim_quote_retry", {
        quote_delivery_id: id,
        claimed_at: claimedAt,
        claim_token: claimToken,
      });
      return assertResult(result);
    },

    async getEventForQuote(eventId) {
      const result = await client
        .from("events")
        .select(
          "id, reference, status, client_first_name, client_last_name, client_email, event_title, event_start_at, venue",
        )
        .eq("id", eventId)
        .maybeSingle();
      return assertResult(result);
    },

    async getQuoteDelivery(quoteId) {
      const result = await client
        .from("quote_deliveries")
        .select(
          "id, event_id, reference, delivery_date, recipient_email, send_status, retry_claimed_at, retry_claim_token",
        )
        .eq("id", quoteId)
        .maybeSingle();
      return assertResult(result);
    },

    async canStaffAccessEvent(eventId, staffId) {
      const assignedResult = await client
        .from("events")
        .select("id")
        .eq("id", eventId)
        .eq("assigned_admin_id", staffId)
        .maybeSingle();
      const assigned = assertResult(assignedResult);
      if (assigned) return true;

      const collaboratorResult = await client
        .from("event_collaborators")
        .select("event_id")
        .eq("event_id", eventId)
        .eq("profile_id", staffId)
        .maybeSingle();
      return Boolean(assertResult(collaboratorResult));
    },

    async getPermissionCodes() {
      const result = await client.from("permissions").select("code").order("code");
      return (assertResult(result) ?? []).map((permission) => permission.code);
    },

    async getStaffProfile(staffId) {
      const result = await client
        .from("profiles")
        .select("id, role, display_name, is_active, created_at, updated_at")
        .eq("id", staffId)
        .maybeSingle();
      return assertResult(result);
    },

    async countActiveSuperAdmins() {
      const result = await client
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("role", "super_admin")
        .eq("is_active", true);
      if (result.error) throw result.error;
      return result.count ?? 0;
    },

    async getStaffManagement() {
      const [profilesResult, permissionsResult, grantsResult, authResult] = await Promise.all([
        client
          .from("profiles")
          .select("id, role, display_name, is_active, created_at, updated_at")
          .order("display_name"),
        client.from("permissions").select("code, label, description").order("label"),
        client.from("profile_permissions").select("profile_id, permission_code"),
        client.auth.admin.listUsers({ page: 1, perPage: 1000 }),
      ]);
      const profiles = assertResult(profilesResult) ?? [];
      const permissions = assertResult(permissionsResult) ?? [];
      const grants = assertResult(grantsResult) ?? [];
      if (authResult.error) throw authResult.error;
      const authUsers = new Map((authResult.data?.users ?? []).map((user) => [user.id, user]));
      const grantsByProfile = new Map();
      for (const grant of grants) {
        const current = grantsByProfile.get(grant.profile_id) ?? [];
        current.push(grant.permission_code);
        grantsByProfile.set(grant.profile_id, current);
      }
      return {
        permissions,
        users: profiles.map((profile) => {
          const authUser = authUsers.get(profile.id);
          return {
            id: profile.id,
            email: authUser?.email ?? "",
            displayName: profile.display_name,
            role: profile.role,
            isActive: profile.is_active,
            permissions: (grantsByProfile.get(profile.id) ?? []).sort(),
            createdAt: profile.created_at,
            updatedAt: profile.updated_at,
            lastSignInAt: authUser?.last_sign_in_at ?? null,
          };
        }),
      };
    },

    async inviteStaff(input, actorId) {
      const authResult = await client.auth.admin.inviteUserByEmail(input.email, {
        data: { display_name: input.displayName },
      });
      if (authResult.error) throw authResult.error;
      const user = authResult.data.user;
      if (!user?.id) throw new Error("Supabase did not return the invited user.");

      const profilePayload = {
        id: user.id,
        display_name: input.displayName,
        role: input.role,
        is_active: input.isActive,
      };
      const profileResult = await client
        .from("profiles")
        .upsert(profilePayload, { onConflict: "id" })
        .select("id, role, display_name, is_active, created_at, updated_at")
        .single();
      const profile = assertResult(profileResult);
      await replaceStaffPermissions(user.id, input.permissions, actorId);
      await recordStaffAudit(actorId, "staff.invited", user.id, {
        role: input.role,
        isActive: input.isActive,
        permissions: input.permissions,
      });
      return {
        id: profile.id,
        email: user.email ?? input.email,
        displayName: profile.display_name,
        role: profile.role,
        isActive: profile.is_active,
        permissions: input.permissions,
        createdAt: profile.created_at,
        updatedAt: profile.updated_at,
        lastSignInAt: null,
      };
    },

    async updateStaff(staffId, input, actorId) {
      const profilePayload = {
        id: staffId,
        display_name: input.displayName,
        role: input.role,
        is_active: input.isActive,
      };
      const profileResult = await client
        .from("profiles")
        .upsert(profilePayload, { onConflict: "id" })
        .select("id, role, display_name, is_active, created_at, updated_at")
        .single();
      const profile = assertResult(profileResult);
      await replaceStaffPermissions(staffId, input.permissions, actorId);
      await recordStaffAudit(actorId, "staff.updated", staffId, {
        role: input.role,
        isActive: input.isActive,
        permissions: input.permissions,
      });
      return {
        id: profile.id,
        displayName: profile.display_name,
        role: profile.role,
        isActive: profile.is_active,
        permissions: input.permissions,
        createdAt: profile.created_at,
        updatedAt: profile.updated_at,
      };
    },

    async getAdminDashboard(staff) {
      const hasGlobalAccess =
        staff.role === "super_admin" || staff.permissions.includes("events.view_all");
      let collaboratorIds = [];
      if (!hasGlobalAccess) {
        const collaboratorResult = await client
          .from("event_collaborators")
          .select("event_id")
          .eq("profile_id", staff.id);
        collaboratorIds = (assertResult(collaboratorResult) ?? []).map((row) => row.event_id);
      }

      let eventsQuery = client
        .from("events")
        .select(
          "id, reference, client_first_name, client_last_name, client_email, client_phone, event_title, event_description, event_start_at, event_end_at, venue, status, assigned_admin_id, source, request_type, company, event_type, participant_count, estimated_budget_cents, created_at, updated_at",
        );
      if (!hasGlobalAccess) {
        const filters = [`assigned_admin_id.eq.${staff.id}`];
        if (collaboratorIds.length) filters.push(`id.in.(${collaboratorIds.join(",")})`);
        eventsQuery = eventsQuery.or(filters.join(","));
      }
      const eventsResult = await eventsQuery.order("created_at", { ascending: false });
      const events = assertResult(eventsResult) ?? [];
      const eventIds = events.map((event) => event.id);

      const profilesResult = await client
        .from("profiles")
        .select("id, role, display_name, is_active")
        .order("display_name");
      const servicesResult = await client
        .from("services")
        .select(
          "id, name, slug, description, base_budget_cents, currency, is_active, display_order",
        )
        .order("display_order");

      async function eventRows(table, columns, orderColumn) {
        if (!eventIds.length) return [];
        let query = client.from(table).select(columns).in("event_id", eventIds);
        if (orderColumn) query = query.order(orderColumn, { ascending: false });
        return assertResult(await query) ?? [];
      }

      const [statusHistory, quotes, emails, attachments, documents, gantt, reviews, jobs] =
        await Promise.all([
          eventRows(
            "event_status_history",
            "id, event_id, old_status, new_status, changed_by, changed_at",
            "changed_at",
          ),
          eventRows(
            "quote_deliveries",
            "id, event_id, reference, delivery_date, recipient_email, send_status",
            "delivery_date",
          ),
          eventRows(
            "email_messages",
            "id, event_id, provider_message_id, direction, sender_email, recipient_email, subject, body_text, status, received_or_sent_at",
            "received_or_sent_at",
          ),
          eventRows(
            "email_attachments",
            "id, email_message_id, event_id, original_filename, mime_type, size_bytes, created_at",
            "created_at",
          ),
          eventRows(
            "event_documents",
            "id, event_id, kind, original_filename, mime_type, size_bytes, uploaded_by, created_at",
            "created_at",
          ),
          eventRows(
            "gantt_tasks",
            "id, event_id, title, description, start_at, end_at, responsible_id, progress, sort_order",
            "start_at",
          ),
          eventRows(
            "reviews",
            "id, event_id, display_first_name, rating, comment, status, is_top, submitted_at, moderated_at, moderated_by",
            "submitted_at",
          ),
          eventRows(
            "automation_jobs",
            "id, event_id, kind, status, run_after, attempts, last_error, created_at, processed_at",
            "created_at",
          ),
        ]);

      return {
        events,
        profiles: assertResult(profilesResult) ?? [],
        services: assertResult(servicesResult) ?? [],
        statusHistory,
        quotes,
        emails,
        attachments,
        documents,
        gantt,
        reviews,
        jobs,
      };
    },

    async assignEvent(eventId, assignedAdminId) {
      const result = await client
        .from("events")
        .update({ assigned_admin_id: assignedAdminId })
        .eq("id", eventId)
        .select("id, assigned_admin_id")
        .single();
      return assertResult(result);
    },

    async getEventStatus(eventId) {
      const result = await client.from("events").select("status").eq("id", eventId).maybeSingle();
      return assertResult(result)?.status ?? null;
    },

    async changeEventStatus(eventId, status, actorId) {
      const result = await client.rpc("change_event_status", {
        target_event_id: eventId,
        target_status: status,
        actor_id: actorId,
      });
      return assertResult(result);
    },

    async createGanttTask(task) {
      const result = await client.from("gantt_tasks").insert(task).select("*").single();
      return assertResult(result);
    },

    async getGanttTask(taskId) {
      const result = await client
        .from("gantt_tasks")
        .select(
          "id, event_id, title, description, start_at, end_at, responsible_id, progress, sort_order",
        )
        .eq("id", taskId)
        .maybeSingle();
      return assertResult(result);
    },

    async updateGanttTask(taskId, changes) {
      const result = await client
        .from("gantt_tasks")
        .update(changes)
        .eq("id", taskId)
        .select("*")
        .single();
      return assertResult(result);
    },

    async reorderGanttTasks(eventId, taskIds) {
      const result = await client.rpc("reorder_gantt_tasks", {
        target_event_id: eventId,
        ordered_task_ids: taskIds,
      });
      return assertResult(result);
    },

    async getReviewEvent(reviewId) {
      const result = await client
        .from("reviews")
        .select("event_id")
        .eq("id", reviewId)
        .maybeSingle();
      return assertResult(result);
    },

    async moderateReview(reviewId, changes, staffId) {
      const result = await client
        .from("reviews")
        .update({ ...changes, moderated_at: new Date().toISOString(), moderated_by: staffId })
        .eq("id", reviewId)
        .select("id, event_id, status, is_top, moderated_at, moderated_by")
        .single();
      return assertResult(result);
    },
  };
}
