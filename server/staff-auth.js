class StaffAuthorizationError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

export async function authorizeStaff(client, token, requiredPermission) {
  if (!token) {
    throw new StaffAuthorizationError(401, "Authentication required.");
  }

  const { data: userData, error: userError } = await client.auth.getUser(token);
  if (userError || !userData.user) {
    throw new StaffAuthorizationError(401, "Invalid or expired session.");
  }

  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("role, display_name, is_active")
    .eq("id", userData.user.id)
    .single();
  if (profileError) throw profileError;
  if (!profile?.is_active) {
    throw new StaffAuthorizationError(403, "Staff account is inactive.");
  }

  if (profile.role === "super_admin") {
    return {
      id: userData.user.id,
      role: profile.role,
      displayName: profile.display_name,
      permissions: [],
    };
  }

  const { data: permissionRows, error: permissionsError } = await client
    .from("profile_permissions")
    .select("permission_code")
    .eq("profile_id", userData.user.id);
  if (permissionsError) throw permissionsError;
  const permissions = (permissionRows ?? []).map((row) => row.permission_code);

  if (requiredPermission && !permissions.includes(requiredPermission)) {
    throw new StaffAuthorizationError(403, "Permission denied.");
  }

  return {
    id: userData.user.id,
    role: profile.role,
    displayName: profile.display_name,
    permissions,
  };
}
