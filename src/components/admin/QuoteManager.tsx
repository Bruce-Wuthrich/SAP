import { FormEvent, useMemo, useState } from "react";

type QuotePreview = {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  event?: { reference?: string; event_title?: string };
};

type DeliveryResult = {
  id: string;
  reference: string;
  recipientEmail: string;
  sendStatus: string;
  deliveryDate: string;
};

const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:3000";
const money = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" });

export function QuoteManager() {
  const [token, setToken] = useState("");
  const [eventId, setEventId] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [subject, setSubject] = useState("Votre devis SAP Studio");
  const [introduction, setIntroduction] = useState(
    "Veuillez trouver notre proposition en pièce jointe.",
  );
  const [description, setDescription] = useState("Production événementielle");
  const [quantity, setQuantity] = useState("1");
  const [unitPriceEuros, setUnitPriceEuros] = useState("0");
  const [taxRatePercent, setTaxRatePercent] = useState("21");
  const [notes, setNotes] = useState("Offre valable 30 jours.");
  const [approved, setApproved] = useState(false);
  const [retryQuoteId, setRetryQuoteId] = useState("");
  const [preview, setPreview] = useState<QuotePreview | null>(null);
  const [delivery, setDelivery] = useState<DeliveryResult | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const draft = useMemo(
    () => ({
      eventId: eventId.trim(),
      recipientEmail: recipientEmail.trim(),
      subject,
      introduction,
      lineItems: [
        {
          description,
          quantity: Number(quantity),
          unitPriceCents: Math.round(Number(unitPriceEuros) * 100),
        },
      ],
      taxRatePercent: Number(taxRatePercent),
      notes,
    }),
    [
      eventId,
      recipientEmail,
      subject,
      introduction,
      description,
      quantity,
      unitPriceEuros,
      taxRatePercent,
      notes,
    ],
  );

  async function request<T>(path: string, body: object): Promise<T> {
    const response = await fetch(`${apiUrl}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const details = Array.isArray(payload.fields) ? ` (${payload.fields.join(", ")})` : "";
      throw new Error(`${payload.error || "Le devis ne peut pas être traité."}${details}`);
    }
    return payload as T;
  }

  async function prepare(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    setDelivery(null);
    try {
      setPreview(await request<QuotePreview>("/api/admin/quotes/prepare", draft));
    } catch (reason) {
      setPreview(null);
      setError(reason instanceof Error ? reason.message : "La préparation a échoué.");
    } finally {
      setPending(false);
    }
  }

  async function send() {
    if (!approved) {
      setError("Vous devez valider explicitement le devis avant son envoi.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const result = await request<DeliveryResult>(
        `/api/admin/quotes/${encodeURIComponent(eventId.trim())}/send`,
        { ...draft, approved: true },
      );
      setDelivery(result);
      setRetryQuoteId(result.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "L'envoi a échoué.");
    } finally {
      setPending(false);
    }
  }

  async function retry() {
    if (!approved || !retryQuoteId.trim()) {
      setError("Validez le devis et renseignez l'identifiant de l'envoi à relancer.");
      return;
    }
    setPending(true);
    setError("");
    try {
      setDelivery(
        await request<DeliveryResult>(
          `/api/admin/quotes/${encodeURIComponent(retryQuoteId.trim())}/retry`,
          { ...draft, approved: true },
        ),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "La nouvelle tentative a échoué.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="quote-manager-title"
      className="mx-auto max-w-5xl px-6 py-12 md:px-12 lg:px-16"
    >
      <div className="border border-primary/20 p-6 md:p-10">
        <p className="text-sm uppercase tracking-[0.2em] text-muted">Administration</p>
        <h1 id="quote-manager-title" className="mt-3 text-4xl md:text-5xl">
          Préparer un devis
        </h1>
        <p className="mt-4 max-w-3xl text-muted">
          Le contenu reste uniquement dans ce formulaire. Le PDF est généré au moment de l’envoi,
          joint à l’e-mail puis supprimé du serveur. Aucun PDF, contenu, URL ou chemin Storage n’est
          archivé.
        </p>

        <form className="mt-10 grid gap-6 md:grid-cols-2" onSubmit={prepare}>
          <label className="md:col-span-2">
            Jeton Admin Supabase
            <input
              className="contact-field"
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              required
            />
          </label>
          <label>
            Identifiant UUID du dossier
            <input
              className="contact-field"
              value={eventId}
              onChange={(event) => setEventId(event.target.value)}
              required
            />
          </label>
          <label>
            E-mail du destinataire
            <input
              className="contact-field"
              type="email"
              value={recipientEmail}
              onChange={(event) => setRecipientEmail(event.target.value)}
              required
            />
          </label>
          <label className="md:col-span-2">
            Objet
            <input
              className="contact-field"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              required
            />
          </label>
          <label className="md:col-span-2">
            Introduction
            <textarea
              className="contact-field min-h-28"
              value={introduction}
              onChange={(event) => setIntroduction(event.target.value)}
              required
            />
          </label>
          <label>
            Description de la ligne
            <input
              className="contact-field"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              required
            />
          </label>
          <label>
            Quantité
            <input
              className="contact-field"
              type="number"
              min="1"
              step="1"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              required
            />
          </label>
          <label>
            Prix unitaire hors TVA (€)
            <input
              className="contact-field"
              type="number"
              min="0"
              step="0.01"
              value={unitPriceEuros}
              onChange={(event) => setUnitPriceEuros(event.target.value)}
              required
            />
          </label>
          <label>
            TVA (%)
            <input
              className="contact-field"
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={taxRatePercent}
              onChange={(event) => setTaxRatePercent(event.target.value)}
              required
            />
          </label>
          <label className="md:col-span-2">
            Notes
            <textarea
              className="contact-field min-h-24"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
          <button
            className="site-link justify-center border border-primary px-6 py-3 disabled:opacity-50"
            type="submit"
            disabled={pending}
          >
            {pending ? "Traitement…" : "Préparer et vérifier"}
          </button>
        </form>

        {preview && (
          <div className="mt-10 border-l-4 border-primary pl-6" aria-label="Aperçu du devis">
            <h2 className="text-2xl">Validation avant envoi</h2>
            <p className="mt-3">Dossier : {preview.event?.reference || eventId}</p>
            <p>Sous-total : {money.format(preview.subtotalCents / 100)}</p>
            <p>TVA : {money.format(preview.taxCents / 100)}</p>
            <p className="font-semibold">Total : {money.format(preview.totalCents / 100)}</p>
            <label className="mt-5 flex items-start gap-3">
              <input
                type="checkbox"
                checked={approved}
                onChange={(event) => setApproved(event.target.checked)}
              />
              <span>
                Je valide le contenu et autorise la génération temporaire puis l’envoi du PDF.
              </span>
            </label>
            <button
              className="site-link mt-5 border border-primary px-6 py-3 disabled:opacity-50"
              type="button"
              disabled={pending || !approved}
              onClick={send}
            >
              Valider et envoyer
            </button>
          </div>
        )}

        <div className="mt-10 border-t border-primary/20 pt-8">
          <h2 className="text-2xl">Régénérer et réessayer</h2>
          <p className="mt-2 text-muted">
            Le contenu actuel du formulaire sert à régénérer un nouveau fichier temporaire.
          </p>
          <label className="mt-5 block">
            Identifiant de l’envoi en échec
            <input
              className="contact-field"
              value={retryQuoteId}
              onChange={(event) => setRetryQuoteId(event.target.value)}
            />
          </label>
          <button
            className="site-link mt-5 border border-primary px-6 py-3 disabled:opacity-50"
            type="button"
            disabled={pending || !approved}
            onClick={retry}
          >
            Régénérer et réessayer
          </button>
        </div>

        <div className="mt-8" aria-live="polite">
          {error && (
            <p className="text-red-700" role="alert">
              {error}
            </p>
          )}
          {delivery && (
            <p className="text-green-700">
              Devis {delivery.reference} envoyé à {delivery.recipientEmail}. Statut :{" "}
              {delivery.sendStatus}.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
