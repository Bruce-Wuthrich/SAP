import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { createApp } from "./server/app.js";
import { createAdminService } from "./server/admin-service.js";
import { loadConfig } from "./server/config.js";
import { createEnquiryService } from "./server/enquiry-service.js";
import { createMailer } from "./server/mailer.js";
import { createQuotePdfGenerator } from "./server/quote-pdf.js";
import { createQuoteService } from "./server/quote-service.js";
import { authorizeStaff } from "./server/staff-auth.js";
import { createSupabaseRepository } from "./server/supabase-repository.js";

dotenv.config();

const config = loadConfig();
const supabase = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const repository = createSupabaseRepository(supabase);
const adminService = createAdminService(repository);
const mailer = createMailer(new Resend(config.resendApiKey), {
  from: config.resendFromEmail,
  contactEmail: config.contactEmail,
});
const enquiryService = createEnquiryService({ repository, mailer });
const quoteService = createQuoteService({
  repository,
  quoteMailer: mailer,
  pdfGenerator: createQuotePdfGenerator(),
});
const app = createApp({
  enquiryService,
  adminService,
  quoteService,
  authorizeStaff: (token, permission) => authorizeStaff(supabase, token, permission),
  allowedOrigins: config.allowedOrigins,
});

app.listen(config.port, () => {
  console.log(`SAP API listening on port ${config.port}`);
});
