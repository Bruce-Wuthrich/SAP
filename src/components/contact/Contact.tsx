import { useState, useEffect } from 'react';
import type { FormEvent } from 'react';
import { Arrow } from '../blockMain/Arrow';
import { Estimate } from './Estimate';
import { talkLinks } from '../header/Nav';
import { services } from '../blockMain/Services';

export function Contact({ estimate }: { estimate: boolean }) {
  const [status, setStatus] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const contactEmail = import.meta.env.VITE_CONTACT_EMAIL;

  async function submitEnquiry(event: FormEvent<HTMLFormElement>, endpoint: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const enquiry: Record<string, FormDataEntryValue | FormDataEntryValue[]> = Object.fromEntries(
      formData.entries(),
    );

    if (endpoint === "/api/estimates") {
      enquiry.services = formData.getAll("services");
    }

    try {
      setIsSubmitting(true);
      setStatus("Sending your enquiry...");
      const response = await fetch(`${import.meta.env.VITE_API_URL}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(enquiry),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error || "Unable to send your enquiry.");
      }

      const emailNotice =
        result.notificationSent === false
          ? " Your request is saved, but the confirmation email is delayed."
          : "";
      setStatus(`Your request has been received. Reference: ${result.reference}.${emailNotice}`);
      form.reset();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to send your enquiry.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main id="contact">
      <section
        className="px-6 pt-10 pb-16 md:px-12 md:pt-14 md:pb-24 lg:px-16"
        aria-labelledby="contact-heading"
      >
        <a
          href="/"
          className="inline-flex min-h-11 items-center gap-3 text-sm underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span aria-hidden="true">←</span> Back to the studio
        </a>
        <div className="mt-10 border-b border-primary/25 pb-12 md:mt-14">
          <p className="mb-6 flex items-center gap-3 text-xs tracking-[0.12em]">
            <span className="h-1.5 w-1.5 rounded-full bg-secondary" /> LET’S START A CONVERSATION
          </p>
          <h1
            id="contact-heading"
            tabIndex={-1}
            className="contact-heading max-w-4xl text-[clamp(44px,6.5vw,96px)] leading-[1.04] tracking-[-0.055em] outline-none"
          >
            Big ideas.
            <br />
            Small beginnings.
          </h1>
        </div>
        <nav
          aria-label="Enquiry type"
          className="mt-8 inline-grid max-w-full grid-cols-2 gap-1 rounded-full border border-line bg-sand-light p-1"
        >
          {talkLinks.map(({ label, href }) => {
            const active = href.includes("estimate") === estimate;
            return (
              <a
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ${active ? "bg-action text-switch-ink focus-visible:outline-switch-ink" : "hover:bg-sand-deep"}`}
              >
                {label}
              </a>
            );
          })}
        </nav>
        {estimate ? (
          <Estimate
            isSubmitting={isSubmitting}
            status={status}
            onSubmit={(event) => submitEnquiry(event, "/api/estimates")}
          />
        ) : (
          <div className="mt-8 grid gap-12 md:grid-cols-3 lg:gap-20">
            <aside className="min-w-0">
              <p className="text-xs tracking-[0.12em]">01 / TELL US WHAT YOU’RE THINKING</p>
              <h2 className="mt-6 text-3xl leading-tight tracking-[-0.04em]">
                Every experience starts
                <br />
                with a conversation.
              </h2>
              <p className="mt-6 max-w-75 text-sm leading-7 text-muted">
                A fully formed brief or the very first spark. Tell us a little about your plans, and
                let’s explore what’s possible.
              </p>
              {contactEmail ? (
                <a
                  href={`mailto:${contactEmail}`}
                  className="mt-7 inline-flex min-h-11 items-center gap-3 break-all border-b border-primary text-sm focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {contactEmail} <Arrow diagonal />
                </a>
              ) : (
                <p className="mt-7 text-sm text-muted">Use the secure form to contact our team.</p>
              )}
              <p className="mt-8 text-xs leading-6 tracking-[0.06em]">
                BASED IN EUROPE.
                <br />
                WORKING EVERYWHERE.
              </p>
            </aside>
            <form
              onSubmit={(event) => submitEnquiry(event, "/api/contact")}
              className="min-w-0 bg-sand-light p-6 md:col-span-2 md:p-9 lg:p-12"
            >
              <h2 className="text-2xl tracking-[-0.035em]">
                A little about you. A little about the idea.
              </h2>
              <p className="mt-3 text-sm leading-6 text-muted">
                Fields marked with * are required.
              </p>
              <input
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                className="hidden"
                aria-hidden="true"
              />
              <div className="mt-8 grid gap-x-8 gap-y-7 lg:grid-cols-2">
                {[
                  {
                    name: "firstName",
                    label: "First name",
                    type: "text",
                    autoComplete: "given-name",
                    required: true,
                  },
                  {
                    name: "lastName",
                    label: "Last name",
                    type: "text",
                    autoComplete: "family-name",
                    required: true,
                  },
                  {
                    name: "email",
                    label: "Email address",
                    type: "email",
                    autoComplete: "email",
                    required: true,
                  },
                  {
                    name: "company",
                    label: "Company",
                    type: "text",
                    autoComplete: "organization",
                    required: false,
                  },
                  {
                    name: "phone",
                    label: "Phone number",
                    type: "tel",
                    autoComplete: "tel",
                    required: false,
                  },
                ].map((field) => (
                  <label
                    key={field.name}
                    className="min-w-0 text-sm"
                    htmlFor={`contact-${field.name}`}
                  >
                    {field.label}
                    {field.required ? " *" : " (optional)"}
                    <input
                      id={`contact-${field.name}`}
                      name={field.name}
                      type={field.type}
                      autoComplete={field.autoComplete}
                      required={field.required}
                      maxLength={200}
                      className="contact-field"
                    />
                  </label>
                ))}
                <label htmlFor="contact-service" className="text-sm lg:col-span-2">
                  What can we help with?
                  <select
                    id="contact-service"
                    name="service"
                    defaultValue=""
                    className="contact-field"
                  >
                    <option value="">Select a service (optional)</option>
                    {services.map((service) => (
                      <option key={service.title} value={service.title}>
                        {service.title}
                      </option>
                    ))}
                    <option>Something else / Not sure yet</option>
                  </select>
                </label>
                <label htmlFor="contact-message" className="text-sm lg:col-span-2">
                  Tell us about your project *
                  <textarea
                    id="contact-message"
                    name="message"
                    required
                    maxLength={5000}
                    rows={4}
                    className="contact-field resize-y"
                  />
                </label>
              </div>
              <p className="mt-6 text-sm leading-6 text-muted">
                Your information will be sent securely to our team.
              </p>
              <button
                type="submit"
                disabled={isSubmitting}
                className="mt-7 inline-flex min-h-12 items-center justify-between gap-8 bg-action px-6 py-4 text-sm text-action-ink transition hover:bg-action-hover focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-4 disabled:opacity-50"
              >
                {isSubmitting ? "Sending..." : "Send enquiry"}
                <Arrow diagonal />
              </button>
              <p role="status" aria-live="polite" className="mt-5 text-sm leading-7">
                {status}
              </p>
            </form>
          </div>
        )}
      </section>
      <section className="bg-contact-surface px-6 py-12 text-secondary md:px-12 lg:px-16">
        <p className="text-xs tracking-[0.12em]">CONCEPT. CRAFT. CONNECTION.</p>
        <h2 className="mt-5 text-3xl tracking-[-0.04em] md:text-5xl">
          Something extraordinary starts here.
        </h2>
      </section>
    </main>
  );
}
