import { useEffect, useMemo, useState } from "react";

type Row = Record<string, string | number | boolean | null | undefined>;
type Mutate = (
  path: string,
  method: "POST" | "PATCH",
  body: object,
  message: string,
) => Promise<boolean>;

const statusLabels: Record<string, string> = {
  demande_recue: "Demande reçue",
  en_preparation: "En préparation",
  devis_envoye: "Devis envoyé",
  confirme: "Confirmé",
  en_production: "En production",
  termine: "Terminé",
};

const nextStatus: Record<string, string | undefined> = {
  demande_recue: "en_preparation",
  en_preparation: "devis_envoye",
  devis_envoye: "confirme",
  confirme: "en_production",
  en_production: "termine",
  termine: undefined,
};

function formatDate(value: unknown) {
  if (!value) return "—";
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("fr-BE");
}

export function StatusWorkflow({
  events,
  history,
  profiles,
  canManage,
  mutate,
}: {
  events: Row[];
  history: Row[];
  profiles: Row[];
  canManage: boolean;
  mutate: Mutate;
}) {
  const [eventId, setEventId] = useState("");

  useEffect(() => {
    if (!events.length) {
      setEventId("");
      return;
    }
    if (!events.some((event) => String(event.id) === eventId)) {
      setEventId(String(events[0].id));
    }
  }, [eventId, events]);

  const selectedEvent = events.find((event) => String(event.id) === eventId);
  const selectedHistory = useMemo(
    () => history.filter((entry) => String(entry.event_id) === eventId),
    [eventId, history],
  );
  const profileNames = useMemo(
    () => new Map(profiles.map((profile) => [String(profile.id), String(profile.display_name)])),
    [profiles],
  );
  const followingStatus = selectedEvent ? nextStatus[String(selectedEvent.status)] : undefined;

  if (!events.length) {
    return (
      <p className="border border-dashed border-primary/30 p-5 text-sm text-muted">
        Aucun dossier.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <label className="block max-w-xl">
        Dossier
        <select
          className="contact-field"
          value={eventId}
          onChange={(event) => setEventId(event.target.value)}
        >
          {events.map((event) => (
            <option key={String(event.id)} value={String(event.id)}>
              {event.reference} · {event.event_title}
            </option>
          ))}
        </select>
      </label>

      {selectedEvent && (
        <div className="border border-primary/20 p-5">
          <p className="text-xs uppercase tracking-wider text-muted">Statut actuel</p>
          <p className="mt-2 text-2xl">{statusLabels[String(selectedEvent.status)]}</p>
          {canManage && followingStatus && (
            <button
              className="site-link mt-5 border border-primary px-4 py-2"
              type="button"
              onClick={() =>
                mutate(
                  `/api/admin/events/${selectedEvent.id}/status`,
                  "PATCH",
                  { status: followingStatus },
                  `Le dossier est passé au statut « ${statusLabels[followingStatus]} » .`,
                )
              }
            >
              Passer à « {statusLabels[followingStatus]} »
            </button>
          )}
          {!followingStatus && <p className="mt-4 text-sm text-muted">Ce dossier est terminé.</p>}
        </div>
      )}

      <div className="overflow-x-auto border border-primary/20">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-primary/20">
            <tr>
              <th className="px-4 py-3 font-medium">Ancien statut</th>
              <th className="px-4 py-3 font-medium">Nouveau statut</th>
              <th className="px-4 py-3 font-medium">Auteur</th>
              <th className="px-4 py-3 font-medium">Date</th>
            </tr>
          </thead>
          <tbody>
            {selectedHistory.map((entry) => (
              <tr className="border-b border-primary/10 last:border-0" key={String(entry.id)}>
                <td className="px-4 py-3">
                  {entry.old_status ? statusLabels[String(entry.old_status)] : "Création"}
                </td>
                <td className="px-4 py-3">{statusLabels[String(entry.new_status)]}</td>
                <td className="px-4 py-3">
                  {entry.changed_by
                    ? profileNames.get(String(entry.changed_by)) || "Personnel inconnu"
                    : "Automatisation"}
                </td>
                <td className="px-4 py-3">{formatDate(entry.changed_at)}</td>
              </tr>
            ))}
            {!selectedHistory.length && (
              <tr>
                <td className="px-4 py-5 text-muted" colSpan={4}>
                  Aucun changement enregistré pour ce dossier.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
