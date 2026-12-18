import { FormEvent, useEffect, useMemo, useState } from "react";

type Row = Record<string, string | number | boolean | null | undefined>;
type Mutate = (
  path: string,
  method: "POST" | "PATCH",
  body: object,
  message: string,
) => Promise<boolean>;

function formatDate(value: unknown) {
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value ?? "—") : date.toLocaleString("fr-BE");
}

export function GanttManager({
  events,
  profiles,
  tasks,
  mutate,
}: {
  events: Row[];
  profiles: Row[];
  tasks: Row[];
  mutate: Mutate;
}) {
  const [eventId, setEventId] = useState("");
  const [title, setTitle] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [responsibleId, setResponsibleId] = useState("");

  useEffect(() => {
    if (!events.length) {
      setEventId("");
      return;
    }
    if (!events.some((event) => String(event.id) === eventId)) {
      setEventId(String(events[0].id));
    }
  }, [eventId, events]);

  const activeProfiles = profiles.filter((profile) => profile.is_active === true);
  const profileNames = useMemo(
    () => new Map(profiles.map((profile) => [String(profile.id), String(profile.display_name)])),
    [profiles],
  );
  const visibleTasks = useMemo(
    () =>
      tasks
        .filter((task) => String(task.event_id) === eventId)
        .sort(
          (left, right) =>
            Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0) ||
            String(left.start_at).localeCompare(String(right.start_at)),
        ),
    [eventId, tasks],
  );

  async function createTask(event: FormEvent) {
    event.preventDefault();
    const created = await mutate(
      "/api/admin/gantt",
      "POST",
      {
        eventId,
        title,
        startAt: new Date(startAt).toISOString(),
        endAt: new Date(endAt).toISOString(),
        responsibleId: responsibleId || null,
        progress: 0,
      },
      "La tâche Gantt a été ajoutée.",
    );
    if (created) {
      setTitle("");
      setStartAt("");
      setEndAt("");
      setResponsibleId("");
    }
  }

  async function moveTask(index: number, direction: -1 | 1) {
    const destination = index + direction;
    if (destination < 0 || destination >= visibleTasks.length) return;
    const reordered = visibleTasks.map((task) => String(task.id));
    [reordered[index], reordered[destination]] = [reordered[destination], reordered[index]];
    await mutate(
      "/api/admin/gantt/reorder",
      "POST",
      { eventId, taskIds: reordered },
      "L’ordre des tâches a été modifié.",
    );
  }

  if (!events.length) {
    return (
      <p className="border border-dashed border-primary/30 p-5 text-sm text-muted">
        Aucun dossier.
      </p>
    );
  }

  return (
    <div>
      <label className="mb-6 block max-w-xl">
        Filtrer par événement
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

      <form
        className="mb-8 grid gap-4 border border-primary/20 p-5 md:grid-cols-2"
        onSubmit={createTask}
      >
        <label className="md:col-span-2">
          Tâche
          <input
            className="contact-field"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
          />
        </label>
        <label>
          Début
          <input
            className="contact-field"
            type="datetime-local"
            value={startAt}
            onChange={(event) => setStartAt(event.target.value)}
            required
          />
        </label>
        <label>
          Fin
          <input
            className="contact-field"
            type="datetime-local"
            value={endAt}
            onChange={(event) => setEndAt(event.target.value)}
            required
          />
        </label>
        <label className="md:col-span-2">
          Responsable
          <select
            className="contact-field"
            value={responsibleId}
            onChange={(event) => setResponsibleId(event.target.value)}
          >
            <option value="">Non attribué</option>
            {activeProfiles.map((profile) => (
              <option key={String(profile.id)} value={String(profile.id)}>
                {profile.display_name}
              </option>
            ))}
          </select>
        </label>
        <button
          className="site-link justify-center border border-primary px-5 py-3 md:col-span-2"
          type="submit"
        >
          Ajouter la tâche
        </button>
      </form>

      <div className="space-y-4">
        {visibleTasks.map((task, index) => (
          <article className="border border-primary/20 p-5" key={String(task.id)}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 className="text-xl">{task.title}</h3>
                <p className="mt-2 text-sm text-muted">
                  {formatDate(task.start_at)} → {formatDate(task.end_at)}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  className="site-link border border-primary px-3 py-2 disabled:opacity-40"
                  disabled={index === 0}
                  onClick={() => moveTask(index, -1)}
                  type="button"
                  aria-label={`Monter la tâche ${task.title}`}
                >
                  ↑
                </button>
                <button
                  className="site-link border border-primary px-3 py-2 disabled:opacity-40"
                  disabled={index === visibleTasks.length - 1}
                  onClick={() => moveTask(index, 1)}
                  type="button"
                  aria-label={`Descendre la tâche ${task.title}`}
                >
                  ↓
                </button>
              </div>
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <label>
                Responsable
                <select
                  className="contact-field"
                  value={String(task.responsible_id ?? "")}
                  onChange={(event) =>
                    mutate(
                      `/api/admin/gantt/${task.id}`,
                      "PATCH",
                      { responsibleId: event.target.value || null },
                      "Le responsable de la tâche a été modifié.",
                    )
                  }
                >
                  <option value="">Non attribué</option>
                  {activeProfiles.map((profile) => (
                    <option key={String(profile.id)} value={String(profile.id)}>
                      {profile.display_name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Progression
                <select
                  className="contact-field"
                  value={String(task.progress ?? 0)}
                  onChange={(event) =>
                    mutate(
                      `/api/admin/gantt/${task.id}`,
                      "PATCH",
                      { progress: Number(event.target.value) },
                      "La progression de la tâche a été modifiée.",
                    )
                  }
                >
                  {Array.from({ length: 11 }, (_, step) => step * 10).map((progress) => (
                    <option key={progress} value={progress}>
                      {progress} %
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-4 h-2 overflow-hidden bg-primary/10" aria-label="Progression">
              <div
                className="h-full bg-primary"
                style={{ width: `${Number(task.progress ?? 0)}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-muted">
              Responsable actuel :{" "}
              {task.responsible_id
                ? profileNames.get(String(task.responsible_id)) || "Personnel inconnu"
                : "Non attribué"}
            </p>
          </article>
        ))}
        {!visibleTasks.length && (
          <p className="border border-dashed border-primary/30 p-5 text-sm text-muted">
            Aucune tâche pour cet événement.
          </p>
        )}
      </div>
    </div>
  );
}
