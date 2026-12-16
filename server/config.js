const REQUIRED = [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "RESEND_API_KEY",
  "RESEND_FROM_EMAIL",
  "CONTACT_EMAIL",
  "FRONTEND_URL",
];

export function loadConfig(environment = process.env) {
  const missing = REQUIRED.filter((name) => !environment[name]?.trim());
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }

  const port = Number(environment.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  return {
    port,
    allowedOrigins: environment.FRONTEND_URL.split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    supabaseUrl: environment.SUPABASE_URL,
    supabaseServiceRoleKey: environment.SUPABASE_SERVICE_ROLE_KEY,
    resendApiKey: environment.RESEND_API_KEY,
    resendFromEmail: environment.RESEND_FROM_EMAIL,
    contactEmail: environment.CONTACT_EMAIL,
  };
}
