import type { FormEvent } from "react";
import { Arrow } from "../blockMain/Arrow";
import { services } from "../blockMain/Services";

type EstimateProps = {
  isSubmitting: boolean;
  status: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function Estimate({ isSubmitting, status, onSubmit }: EstimateProps) {
  return (
    <section
      aria-labelledby="estimate-heading"
      className="mt-8 border border-line bg-sand-light p-6 md:p-9 lg:p-12"
    >
      <p className="text-xs tracking-[0.12em]">02 / REQUEST AN ESTIMATE</p>
      <h2 id="estimate-heading" className="mt-4 text-3xl tracking-[-0.035em]">
        Tell us what you’re planning.
      </h2>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">
        Give us the essential details. The estimate is indicative until our team reviews your event
        with you.
      </p>

      <form onSubmit={onSubmit} className="mt-9">
        <input
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          className="hidden"
          aria-hidden="true"
        />
        <div className="grid gap-x-8 gap-y-7 lg:grid-cols-2">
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
              name: "phone",
              label: "Phone number",
              type: "tel",
              autoComplete: "tel",
              required: false,
            },
            {
              name: "company",
              label: "Company",
              type: "text",
              autoComplete: "organization",
              required: false,
            },
            {
              name: "eventTitle",
              label: "Event name",
              type: "text",
              autoComplete: "off",
              required: true,
            },
          ].map((field) => (
            <label key={field.name} htmlFor={`estimate-${field.name}`} className="min-w-0 text-sm">
              {field.label}
              {field.required ? " *" : " (optional)"}
              <input
                id={`estimate-${field.name}`}
                name={field.name}
                type={field.type}
                autoComplete={field.autoComplete}
                required={field.required}
                maxLength={200}
                className="contact-field"
              />
            </label>
          ))}

          <label htmlFor="estimate-eventType" className="text-sm">
            Event type *
            <select
              id="estimate-eventType"
              name="eventType"
              required
              defaultValue=""
              className="contact-field"
            >
              <option value="" disabled>
                Select an event type
              </option>
              <option>Corporate event</option>
              <option>Conference</option>
              <option>Product launch</option>
              <option>Private event</option>
              <option>Festival or public event</option>
              <option>Other</option>
            </select>
          </label>
          <label htmlFor="estimate-eventDate" className="text-sm">
            Preferred date *
            <input
              id="estimate-eventDate"
              name="eventDate"
              type="date"
              required
              className="contact-field"
            />
          </label>
          <label htmlFor="estimate-venue" className="text-sm">
            Venue or city (optional)
            <input
              id="estimate-venue"
              name="venue"
              type="text"
              maxLength={200}
              className="contact-field"
            />
          </label>
          <label htmlFor="estimate-participantCount" className="text-sm">
            Expected guests *
            <input
              id="estimate-participantCount"
              name="participantCount"
              type="number"
              min="1"
              max="1000000"
              step="1"
              required
              className="contact-field"
            />
          </label>
          <label htmlFor="estimate-budgetEuros" className="text-sm lg:col-span-2">
            Indicative budget in EUR *
            <input
              id="estimate-budgetEuros"
              name="budgetEuros"
              type="number"
              min="0"
              max="100000000"
              step="1"
              required
              className="contact-field"
            />
          </label>

          <fieldset className="lg:col-span-2">
            <legend className="text-sm">Services you are interested in (optional)</legend>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {services.map((service) => (
                <label
                  key={service.title}
                  className="flex min-h-11 items-center gap-3 border border-line px-4 py-3 text-sm"
                >
                  <input
                    type="checkbox"
                    name="services"
                    value={service.title}
                    className="h-5 w-5 accent-current"
                  />
                  {service.title}
                </label>
              ))}
            </div>
          </fieldset>

          <label htmlFor="estimate-message" className="text-sm lg:col-span-2">
            Tell us more about the event *
            <textarea
              id="estimate-message"
              name="message"
              required
              maxLength={5000}
              rows={5}
              className="contact-field resize-y"
            />
          </label>
        </div>

        <p className="mt-6 text-sm leading-6 text-muted">
          Your request will create a private event file for our team. No client account is required.
        </p>
        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-7 inline-flex min-h-12 items-center justify-between gap-8 bg-action px-6 py-4 text-sm text-action-ink transition hover:bg-action-hover focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-4 disabled:opacity-50"
        >
          {isSubmitting ? "Sending..." : "Request estimate"}
          <Arrow diagonal />
        </button>
        <p role="status" aria-live="polite" className="mt-5 text-sm leading-7">
          {status}
        </p>
      </form>
    </section>
  );
}
