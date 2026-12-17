import { FormEvent, useCallback, useEffect, useState } from "react";

type Permission = {
  code: string;
  label: string;
  description?: string | null;
};

type StaffUser = {
  id: string;
  email: string;
  displayName: string;
  role: "admin" | "super_admin";
  isActive: boolean;
  permissions: string[];
  createdAt?: string;
  lastSignInAt?: string | null;
};

type StaffManagement = {
  users: StaffUser[];
  permissions: Permission[];
};

const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:3000";

export function SuperAdminManager({
  token,
  currentStaffId,
}: {
  token: string;
  currentStaffId: string;
}) {
  const [management, setManagement] = useState<StaffManagement>({ users: [], permissions: [] });
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState<StaffUser["role"]>("admin");
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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
      if (!response.ok) throw new Error(payload.error || "L’opération Super Admin a échoué.");
      return payload as T;
    },
    [token],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setManagement(await request<StaffManagement>("/api/super-admin/users"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Les comptes sont indisponibles.");
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  function togglePermission(code: string) {
    setPermissions((current) =>
      current.includes(code)
        ? current.filter((permission) => permission !== code)
        : [...current, code],
    );
  }

  async function invite(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    setNotice("");
    try {
      await request("/api/super-admin/users", {
        method: "POST",
        body: JSON.stringify({
          email,
          displayName,
          role,
          isActive: true,
          permissions: role === "admin" ? permissions : [],
        }),
      });
      setEmail("");
      setDisplayName("");
      setRole("admin");
      setPermissions([]);
      setNotice("L’invitation a été envoyée et le compte a été créé.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "L’invitation a échoué.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-10">
      <form className="border border-primary/20 p-5 md:p-7" onSubmit={invite}>
        <div className="mb-6">
          <h3 className="text-2xl">Inviter un administrateur</h3>
          <p className="mt-2 text-sm leading-6 text-muted">
            La personne recevra un e-mail Supabase pour définir son accès. Aucun mot de passe n’est
            affiché ni conservé ici.
          </p>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <label>
            Nom affiché
            <input
              className="contact-field"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              minLength={2}
              maxLength={120}
              required
            />
          </label>
          <label>
            Adresse e-mail
            <input
              className="contact-field"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label>
            Rôle
            <select
              className="contact-field"
              value={role}
              onChange={(event) => setRole(event.target.value as StaffUser["role"])}
            >
              <option value="admin">Admin</option>
              <option value="super_admin">Super Admin</option>
            </select>
          </label>
          <div className="md:col-span-2">
            <p className="mb-3">Permissions</p>
            {role === "super_admin" ? (
              <p className="text-sm text-muted">
                Un Super Admin possède automatiquement tous les droits.
              </p>
            ) : (
              <PermissionGrid
                definitions={management.permissions}
                selected={permissions}
                onToggle={togglePermission}
              />
            )}
          </div>
        </div>
        <button
          className="site-link mt-6 border border-primary px-5 py-3 disabled:opacity-50"
          disabled={pending}
          type="submit"
        >
          {pending ? "Invitation…" : "Inviter l’administrateur"}
        </button>
      </form>

      <div aria-live="polite" className="min-h-6">
        {error && (
          <p className="border-l-4 border-red-700 pl-4 text-red-700" role="alert">
            {error}
          </p>
        )}
        {notice && <p className="border-l-4 border-green-700 pl-4 text-green-700">{notice}</p>}
      </div>

      <section aria-labelledby="staff-list-title">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 id="staff-list-title" className="text-2xl">
              Comptes administrateurs
            </h3>
            <p className="mt-2 text-sm text-muted">
              {management.users.length} compte(s) enregistré(s).
            </p>
          </div>
          <button
            className="site-link border border-primary px-4 py-2"
            onClick={load}
            type="button"
          >
            Actualiser la liste
          </button>
        </div>
        {loading ? (
          <p>Chargement des comptes…</p>
        ) : management.users.length ? (
          <div className="space-y-4">
            {management.users.map((staff) => (
              <StaffEditor
                currentStaffId={currentStaffId}
                definitions={management.permissions}
                key={staff.id}
                onError={setError}
                onSaved={async () => {
                  setNotice(`Le compte de ${staff.displayName} a été mis à jour.`);
                  await load();
                }}
                request={request}
                staff={staff}
              />
            ))}
          </div>
        ) : (
          <p className="border border-dashed border-primary/30 p-5 text-sm text-muted">
            Aucun compte administrateur.
          </p>
        )}
      </section>
    </div>
  );
}

function StaffEditor({
  staff,
  definitions,
  currentStaffId,
  request,
  onSaved,
  onError,
}: {
  staff: StaffUser;
  definitions: Permission[];
  currentStaffId: string;
  request: <T>(path: string, options?: RequestInit) => Promise<T>;
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [displayName, setDisplayName] = useState(staff.displayName);
  const [role, setRole] = useState(staff.role);
  const [isActive, setIsActive] = useState(staff.isActive);
  const [permissions, setPermissions] = useState(staff.permissions);
  const [pending, setPending] = useState(false);
  const isCurrentAccount = staff.id === currentStaffId;

  function togglePermission(code: string) {
    setPermissions((current) =>
      current.includes(code)
        ? current.filter((permission) => permission !== code)
        : [...current, code],
    );
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    onError("");
    try {
      await request(`/api/super-admin/users/${encodeURIComponent(staff.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          displayName,
          role,
          isActive,
          permissions: role === "admin" ? permissions : [],
        }),
      });
      await onSaved();
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "La modification du compte a échoué.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="border border-primary/20 p-5" onSubmit={save}>
      <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <p className="break-all text-sm">{staff.email || "E-mail non disponible"}</p>
            <span className="border border-primary/30 px-2 py-1 text-xs uppercase tracking-wider">
              {staff.isActive ? "Actif" : "Inactif"}
            </span>
            {isCurrentAccount && <span className="text-xs text-muted">Votre compte</span>}
          </div>
          <p className="mt-2 text-xs text-muted">
            Dernière connexion :{" "}
            {staff.lastSignInAt ? new Date(staff.lastSignInAt).toLocaleString("fr-BE") : "Jamais"}
          </p>
        </div>
        <button
          className="site-link border border-primary px-4 py-2 disabled:opacity-50"
          disabled={pending}
          type="submit"
        >
          {pending ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <label>
          Nom affiché
          <input
            className="contact-field"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            minLength={2}
            maxLength={120}
            required
          />
        </label>
        <label>
          Rôle
          <select
            className="contact-field"
            value={role}
            onChange={(event) => setRole(event.target.value as StaffUser["role"])}
            disabled={isCurrentAccount}
          >
            <option value="admin">Admin</option>
            <option value="super_admin">Super Admin</option>
          </select>
        </label>
        <label className="flex items-center gap-3 md:col-span-2">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
            disabled={isCurrentAccount}
          />
          <span>Compte actif</span>
        </label>
        <div className="md:col-span-2">
          <p className="mb-3">Permissions</p>
          {role === "super_admin" ? (
            <p className="text-sm text-muted">Tous les droits sont accordés automatiquement.</p>
          ) : (
            <PermissionGrid
              definitions={definitions}
              selected={permissions}
              onToggle={togglePermission}
            />
          )}
        </div>
      </div>
    </form>
  );
}

function PermissionGrid({
  definitions,
  selected,
  onToggle,
}: {
  definitions: Permission[];
  selected: string[];
  onToggle: (code: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {definitions.map((permission) => (
        <label
          className="flex items-start gap-3 border border-primary/15 p-3"
          key={permission.code}
        >
          <input
            className="mt-1"
            type="checkbox"
            checked={selected.includes(permission.code)}
            onChange={() => onToggle(permission.code)}
          />
          <span>
            <span className="block text-sm">{permission.label}</span>
            {permission.description && (
              <span className="mt-1 block text-xs leading-5 text-muted">
                {permission.description}
              </span>
            )}
          </span>
        </label>
      ))}
    </div>
  );
}
