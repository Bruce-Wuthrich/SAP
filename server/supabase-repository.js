function assertResult(result) {
  if (result.error) throw result.error;
  return result.data;
}

export function createSupabaseRepository(client) {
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
        .select("id, event_id, reference, delivery_date, recipient_email, send_status")
        .single();
      return assertResult(result);
    },

    async markQuoteSent(id, deliveryDate) {
      const result = await client
        .from("quote_deliveries")
        .update({ send_status: "envoye", delivery_date: deliveryDate })
        .eq("id", id);
      assertResult(result);
    },

    async markQuoteFailed(id, deliveryDate) {
      const result = await client
        .from("quote_deliveries")
        .update({ send_status: "echec", delivery_date: deliveryDate })
        .eq("id", id);
      assertResult(result);
    },

    async getEventForQuote(eventId) {
      const result = await client
        .from("events")
        .select(
          "id, reference, client_first_name, client_last_name, client_email, event_title, event_start_at, venue",
        )
        .eq("id", eventId)
        .maybeSingle();
      return assertResult(result);
    },

    async getQuoteDelivery(quoteId) {
      const result = await client
        .from("quote_deliveries")
        .select("id, event_id, reference, delivery_date, recipient_email, send_status")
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
  };
}
