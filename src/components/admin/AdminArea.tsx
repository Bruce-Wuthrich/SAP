import { AdminAuthProvider, useAdminAuth } from "./AdminAuth";
import { AdminDashboard } from "./AdminDashboard";
import { AdminLogin } from "./AdminLogin";

function ProtectedAdminArea() {
  const { loading, profile } = useAdminAuth();
  if (loading) {
    return <main className="min-h-[60vh] px-6 py-16">Restauration de la session…</main>;
  }
  return profile ? <AdminDashboard /> : <AdminLogin />;
}

export function AdminArea() {
  return (
    <AdminAuthProvider>
      <ProtectedAdminArea />
    </AdminAuthProvider>
  );
}
