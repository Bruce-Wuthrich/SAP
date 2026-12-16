import { Arrow } from "../blockMain/Arrow";

export function Footer() {
  const contactEmail = import.meta.env.VITE_CONTACT_EMAIL;

  return (
    <footer className="flex flex-col justify-between gap-8 bg-sand-deep px-6 py-9 md:flex-row md:items-center md:px-12 lg:px-16">
      <a
        href="/"
        className="site-link text-3xl font-semibold tracking-[-2px]"
        aria-label="SAP back to top"
      >
        SAP®
      </a>
      <p className="text-xs text-muted">
        © {new Date().getFullYear()} SAP Studio. Thoughtfully made.
      </p>
      <a
        href={contactEmail ? `mailto:${contactEmail}` : "/formulaire"}
        className="site-link text-sm"
      >
        {contactEmail || "Contact us"} <Arrow diagonal />
      </a>
    </footer>
  );
}
