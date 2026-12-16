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
    .select("role, is_active")
    .eq("id", userData.user.id)
    .single();
  if (profileError) throw profileError;
  if (!profile?.is_active) {
    throw new StaffAuthorizationError(403, "Staff account is inactive.");
  }

  if (profile.role !== "super_admin" && requiredPermission) {
    const { data: permission, error: permissionError } = await client
      .from("profile_permissions")
      .select("permission_code")
      .eq("profile_id", userData.user.id)
      .eq("permission_code", requiredPermission)
      .maybeSingle();
    if (permissionError) throw permissionError;
    if (!permission) {
      throw new StaffAuthorizationError(403, "Permission denied.");
    }
  }

  return { id: userData.user.id, role: profile.role };
}
