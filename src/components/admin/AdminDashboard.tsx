import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { QuoteManager } from "./QuoteManager";
import { SuperAdminManager } from "./SuperAdminManager";
import { useAdminAuth } from "./AdminAuth";

type Row = Record<string, string | number | boolean | null | undefined>;
type DashboardData = {
  events: Row[];
  profiles: Row[];
  services: Row[];
  statusHistory: Row[];
  quotes: Row[];
  emails: Row[];
  attachments: Row[];
  documents: Row[];
  gantt: Row[];
  reviews: Row[];
  jobs: Row[];
};

type Section =
  | "staff"
  | "requests"
  | "events"
  | "services"
  | "history"
  | "quotes"
  | "emails"
  | "documents"
  | "gantt"
  | "reviews"
  | "failures";

const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:3000";
const emptyDashboard: DashboardData = {
  events: [],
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
const eventStatuses = [
  "demande_recue",
  "en_preparation",
  "devis_envoye",
  "confirme",
  "en_production",
  "termine",
];
const sectionLabels: Record<Section, string> = {
  staff: "Gestion des administrateurs",
  requests: "Demandes reçues",
  events: "Dossiers",
  services: "Prestations et budgets",
  history: "Statuts et historique",
  quotes: "Devis",
  emails: "E-mails et pièces jointes",
  documents: "Documents",
  gantt: "Gantt",
  reviews: "Avis et Top commentaire",
  failures: "Erreurs d’envoi",
};

function formatDate(value: unknown) {
  if (!value) return "—";
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("fr-BE");
}

function formatMoney(value: unknown, currency = "EUR") {
  return new Intl.NumberFormat("fr-BE", { style: "currency", currency }).format(
    Number(value ?? 0) / 100,
  );
}

function Empty({ children = "Aucune donnée pour le moment." }: { children?: string }) {
  return (
    <p className="border border-dashed border-primary/30 p-5 text-sm text-muted">{children}</p>
  );
}

export function AdminDashboard() {
  const { token, profile, logout } = useAdminAuth();
  const [data, setData] = useState<DashboardData>(emptyDashboard);
  const [section, setSection] = useState<Section>("requests");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [ganttEventId, setGanttEventId] = useState("");
  const [ganttTitle, setGanttTitle] = useState("");
  const [ganttStart, setGanttStart] = useState("");
  const [ganttEnd, setGanttEnd] = useState("");

  const hasPermission = useCallback(
    (permission: string) =>
      profile?.role === "super_admin" || Boolean(profile?.permissions.includes(permission)),
    [profile],
  );

  const request = useCallback(
    async <T,>(path: string, options: RequestInit = {}): Promise<T> => {
      const response = await fetch(`${apiUrl}${path}`, {
        ...options,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...options.headers,
        },
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "L’opération Admin a échoué.");
      return payload as T;
    },
    [token],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await request<DashboardData>("/api/admin/dashboard"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Le tableau de bord est indisponible.");
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const availableSections = useMemo(
    () =>
      (Object.keys(sectionLabels) as Section[]).filter((candidate) => {
        if (candidate === "staff") return profile?.role === "super_admin";
        if (candidate === "quotes") return hasPermission("quotes.send");
        if (candidate === "services") return hasPermission("services.manage");
        if (candidate === "emails") return hasPermission("emails.attach");
        if (candidate === "documents") return hasPermission("documents.manage");
        if (candidate === "gantt") return hasPermission("gantt.manage");
        if (candidate === "reviews") return hasPermission("reviews.manage");
        return true;
      }),
    [hasPermission],
  );

  useEffect(() => {
    if (!availableSections.includes(section)) setSection("requests");
  }, [availableSections, section]);

  async function mutate(path: string, method: "POST" | "PATCH", body: object, message: string) {
    setError("");
    setNotice("");
    try {
      await request(path, { method, body: JSON.stringify(body) });
      setNotice(message);
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "La modification a échoué.");
    }
  }

  const requests = data.events.filter((event) => event.status === "demande_recue");
  const failedJobs = data.jobs.filter((job) => job.status === "echec");
  const failedQuotes = data.quotes.filter((quote) => quote.send_status === "echec");
  const failedEmails = data.emails.filter((email) => email.status === "echec");
  const topReview = data.reviews.find((review) => review.is_top === true);

  async function addGanttTask(event: FormEvent) {
    event.preventDefault();
    await mutate(
      "/api/admin/gantt",
      "POST",
      {
        eventId: ganttEventId,
        title: ganttTitle,
        startAt: new Date(ganttStart).toISOString(),
        endAt: new Date(ganttEnd).toISOString(),
        progress: 0,
      },
      "La tâche Gantt a été ajoutée.",
    );
    setGanttTitle("");
  }

  return (
    <main className="mx-auto min-h-screen max-w-[1500px] px-4 py-8 md:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-primary/20 pb-7 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-muted">Administration SAP</p>
          <h1 className="mt-2 text-4xl md:text-5xl">Tableau de bord</h1>
          <p className="mt-3 text-sm text-muted">
            {profile?.displayName} · {profile?.role === "super_admin" ? "Super Admin" : "Admin"}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            className="site-link border border-primary px-4 py-2"
            onClick={refresh}
            type="button"
          >
            Actualiser
          </button>
          <button
            className="site-link border border-primary px-4 py-2"
            onClick={logout}
            type="button"
          >
            Se déconnecter
          </button>
        </div>
      </header>

      <section className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Résumé">
        {[
          ["Demandes", requests.length],
          ["Dossiers", data.events.length],
          ["Devis en échec", failedQuotes.length],
          ["Erreurs", failedJobs.length + failedEmails.length],
        ].map(([label, value]) => (
          <div className="border border-primary/20 p-5" key={String(label)}>
            <p className="text-xs uppercase tracking-[0.15em] text-muted">{label}</p>
            <p className="mt-2 text-3xl">{value}</p>
          </div>
        ))}
      </section>

      <nav className="mt-7 flex gap-2 overflow-x-auto pb-2" aria-label="Modules Admin">
        {availableSections.map((item) => (
          <button
            className={`shrink-0 border px-4 py-3 text-sm ${section === item ? "border-primary bg-primary text-sand" : "border-primary/25"}`}
            key={item}
            onClick={() => setSection(item)}
            type="button"
          >
            {sectionLabels[item]}
          </button>
        ))}
      </nav>

      <div className="mt-5 min-h-8" aria-live="polite">
        {loading && <p>Chargement des données…</p>}
        {error && (
          <p className="border-l-4 border-red-700 pl-4 text-red-700" role="alert">
            {error}
          </p>
        )}
        {notice && <p className="border-l-4 border-green-700 pl-4 text-green-700">{notice}</p>}
      </div>

      {!loading && section === "staff" && profile?.role === "super_admin" && (
        <Module
          title="Gestion des administrateurs"
          description="Invitations, rôles, activation des comptes et permissions réservés au Super Admin."
        >
          <SuperAdminManager token={token} currentStaffId={profile.id} />
        </Module>
      )}

      {!loading && section === "requests" && (
        <Module
          title="Demandes reçues"
          description="Nouvelles demandes Contact et Estimate à traiter."
        >
          {requests.length ? (
            requests.map((event) => <EventCard event={event} key={String(event.id)} />)
          ) : (
            <Empty />
          )}
        </Module>
      )}

      {!loading && section === "events" && (
        <Module
          title="Dossiers d’événements"
          description="Responsables, budgets et avancement des dossiers accessibles."
        >
          {data.events.length ? (
            <div className="space-y-4">
              {data.events.map((event) => (
                <article className="border border-primary/20 p-5" key={String(event.id)}>
                  <EventCard event={event} />
                  <div className="mt-5 grid gap-4 md:grid-cols-2">
                    {hasPermission("events.assign") && (
                      <label>
                        Responsable
                        <select
                          className="contact-field"
                          value={String(event.assigned_admin_id ?? "")}
                          onChange={(change) =>
                            mutate(
                              `/api/admin/events/${event.id}/assignment`,
                              "PATCH",
                              { assignedAdminId: change.target.value || null },
                              "Le responsable a été modifié.",
                            )
                          }
                        >
                          <option value="">Non attribué</option>
                          {data.profiles
                            .filter((staff) => staff.is_active)
                            .map((staff) => (
                              <option key={String(staff.id)} value={String(staff.id)}>
                                {staff.display_name} · {staff.role}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                    {hasPermission("events.manage") && (
                      <label>
                        Statut
                        <select
                          className="contact-field"
                          value={String(event.status)}
                          onChange={(change) =>
                            mutate(
                              `/api/admin/events/${event.id}/status`,
                              "PATCH",
                              { status: change.target.value },
                              "Le statut a été modifié et ajouté à l’historique.",
                            )
                          }
                        >
                          {eventStatuses.map((status) => (
                            <option key={status}>{status}</option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <Empty />
          )}
        </Module>
      )}

      {!loading && section === "services" && (
        <Module
          title="Prestations et budgets"
          description="Catalogue actif et budgets indicatifs enregistrés dans Supabase."
        >
          {data.services.length ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {data.services.map((service) => (
                <article className="border border-primary/20 p-5" key={String(service.id)}>
                  <h3 className="text-xl">{service.name}</h3>
                  <p className="mt-2 text-sm text-muted">{service.description}</p>
                  <p className="mt-4 font-semibold">
                    À partir de{" "}
                    {formatMoney(service.base_budget_cents, String(service.currency || "EUR"))}
                  </p>
                  <p className="mt-2 text-xs uppercase tracking-wider">
                    {service.is_active ? "Active" : "Inactive"}
                  </p>
                </article>
              ))}
            </div>
          ) : (
            <Empty />
          )}
        </Module>
      )}

      {!loading && section === "history" && (
        <Module
          title="Statuts et historique"
          description="Historique immuable des changements de statut."
        >
          <DataList
            rows={data.statusHistory}
            fields={["event_id", "old_status", "new_status", "changed_at"]}
          />
        </Module>
      )}

      {!loading && section === "quotes" && (
        <Module
          title="Devis"
          description="Préparation, validation, envoi temporaire et nouvelle tentative."
        >
          <DataList
            rows={data.quotes}
            fields={["reference", "recipient_email", "send_status", "delivery_date"]}
          />
          <div className="mt-10 border-t border-primary/20 pt-6">
            <QuoteManager token={token} />
          </div>
        </Module>
      )}

      {!loading && section === "emails" && (
        <Module
          title="E-mails et pièces jointes"
          description="Messages rattachés aux dossiers et pièces jointes autorisées."
        >
          <h3 className="mb-3 text-xl">Messages</h3>
          <DataList
            rows={data.emails}
            fields={[
              "direction",
              "sender_email",
              "recipient_email",
              "subject",
              "status",
              "received_or_sent_at",
            ]}
          />
          <h3 className="mb-3 mt-8 text-xl">Pièces jointes</h3>
          <DataList
            rows={data.attachments}
            fields={["original_filename", "mime_type", "size_bytes", "created_at"]}
          />
        </Module>
      )}

      {!loading && section === "documents" && (
        <Module
          title="Documents"
          description="Documents privés des dossiers. Les devis ne sont jamais archivés ici."
        >
          <DataList
            rows={data.documents}
            fields={["kind", "original_filename", "mime_type", "size_bytes", "created_at"]}
          />
        </Module>
      )}

      {!loading && section === "gantt" && (
        <Module title="Gantt" description="Planification des tâches de production par dossier.">
          <form
            className="mb-8 grid gap-4 border border-primary/20 p-5 md:grid-cols-2"
            onSubmit={addGanttTask}
          >
            <label>
              Dossier
              <select
                className="contact-field"
                value={ganttEventId}
                onChange={(event) => setGanttEventId(event.target.value)}
                required
              >
                <option value="">Choisir</option>
                {data.events.map((event) => (
                  <option key={String(event.id)} value={String(event.id)}>
                    {event.reference} · {event.event_title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Tâche
              <input
                className="contact-field"
                value={ganttTitle}
                onChange={(event) => setGanttTitle(event.target.value)}
                required
              />
            </label>
            <label>
              Début
              <input
                className="contact-field"
                type="datetime-local"
                value={ganttStart}
                onChange={(event) => setGanttStart(event.target.value)}
                required
              />
            </label>
            <label>
              Fin
              <input
                className="contact-field"
                type="datetime-local"
                value={ganttEnd}
                onChange={(event) => setGanttEnd(event.target.value)}
                required
              />
            </label>
            <button
              className="site-link justify-center border border-primary px-5 py-3 md:col-span-2"
              type="submit"
            >
              Ajouter la tâche
            </button>
          </form>
          <DataList
            rows={data.gantt}
            fields={["title", "start_at", "end_at", "progress", "responsible_id"]}
          />
        </Module>
      )}

      {!loading && section === "reviews" && (
        <Module
          title="Avis et Top commentaire"
          description="Modération des avis et choix d’un seul commentaire mis en avant."
        >
          <div className="mb-6 border border-primary/20 p-5">
            <p className="text-xs uppercase tracking-wider text-muted">Top commentaire actuel</p>
            <p className="mt-2">
              {topReview
                ? `${topReview.display_first_name} — ${topReview.comment}`
                : "Aucun avis mis en avant."}
            </p>
          </div>
          {data.reviews.length ? (
            data.reviews.map((review) => (
              <article className="mb-4 border border-primary/20 p-5" key={String(review.id)}>
                <div className="flex flex-wrap justify-between gap-3">
                  <h3 className="text-xl">
                    {review.display_first_name} · {review.rating}/5
                  </h3>
                  <span>{review.status}</span>
                </div>
                <p className="mt-3 text-sm leading-6 text-muted">{review.comment}</p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <button
                    className="site-link border border-primary px-4 py-2"
                    onClick={() =>
                      mutate(
                        `/api/admin/reviews/${review.id}`,
                        "PATCH",
                        { status: "publie", isTop: false },
                        "L’avis a été publié.",
                      )
                    }
                    type="button"
                  >
                    Publier
                  </button>
                  <button
                    className="site-link border border-primary px-4 py-2"
                    onClick={() =>
                      mutate(
                        `/api/admin/reviews/${review.id}`,
                        "PATCH",
                        { status: "masque", isTop: false },
                        "L’avis a été masqué.",
                      )
                    }
                    type="button"
                  >
                    Masquer
                  </button>
                  <button
                    className="site-link border border-primary px-4 py-2"
                    onClick={() =>
                      mutate(
                        `/api/admin/reviews/${review.id}`,
                        "PATCH",
                        { status: "publie", isTop: true },
                        "Le Top commentaire a été modifié.",
                      )
                    }
                    type="button"
                  >
                    Choisir comme Top
                  </button>
                </div>
              </article>
            ))
          ) : (
            <Empty />
          )}
        </Module>
      )}

      {!loading && section === "failures" && (
        <Module
          title="Erreurs et échecs d’envoi"
          description="E-mails, devis et automatisations nécessitant une intervention."
        >
          <h3 className="mb-3 text-xl">Automatisations</h3>
          <DataList
            rows={failedJobs}
            fields={["kind", "status", "attempts", "last_error", "created_at"]}
          />
          <h3 className="mb-3 mt-8 text-xl">Devis</h3>
          <DataList
            rows={failedQuotes}
            fields={["reference", "recipient_email", "send_status", "delivery_date"]}
          />
          <h3 className="mb-3 mt-8 text-xl">E-mails</h3>
          <DataList
            rows={failedEmails}
            fields={["subject", "recipient_email", "status", "received_or_sent_at"]}
          />
        </Module>
      )}
    </main>
  );
}

function Module({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-6" aria-labelledby={`module-${title}`}>
      <div className="mb-6">
        <h2 id={`module-${title}`} className="text-3xl">
          {title}
        </h2>
        <p className="mt-2 text-sm text-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}

function EventCard({ event }: { event: Row }) {
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted">{event.reference}</p>
          <h3 className="mt-1 text-xl">{event.event_title}</h3>
        </div>
        <span className="border border-primary/30 px-3 py-1 text-xs">{event.status}</span>
      </div>
      <p className="mt-3 text-sm">
        {event.client_first_name} {event.client_last_name} · {event.client_email}
      </p>
      <p className="mt-2 text-sm text-muted">
        {event.event_type || event.request_type || event.source} ·{" "}
        {formatDate(event.event_start_at || event.created_at)}
      </p>
      {event.estimated_budget_cents != null && (
        <p className="mt-2 text-sm">Budget estimé : {formatMoney(event.estimated_budget_cents)}</p>
      )}
    </div>
  );
}

function DataList({ rows, fields }: { rows: Row[]; fields: string[] }) {
  if (!rows.length) return <Empty />;
  return (
    <div className="overflow-x-auto border border-primary/20">
      <table className="min-w-full text-left text-sm">
        <thead className="border-b border-primary/20">
          <tr>
            {fields.map((field) => (
              <th className="px-4 py-3 font-medium" key={field}>
                {field.replace(/_/g, " ")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr className="border-b border-primary/10 last:border-0" key={String(row.id ?? index)}>
              {fields.map((field) => (
                <td className="max-w-xs px-4 py-3 align-top" key={field}>
                  {field.includes("at") || field.includes("date")
                    ? formatDate(row[field])
                    : String(row[field] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
