import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import PDFDocument from "pdfkit";

const money = new Intl.NumberFormat("fr-BE", {
  style: "currency",
  currency: "EUR",
});

function euro(cents) {
  return money.format(cents / 100);
}

async function removePartialFile(path) {
  try {
    await unlink(path);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
}

export function createQuotePdfGenerator() {
  return {
    async create(quote) {
      const path = join(tmpdir(), `sap-quote-${randomUUID()}.pdf`);
      const document = new PDFDocument({
        size: "A4",
        margin: 50,
        info: {
          Title: `Devis ${quote.reference}`,
          Author: "SAP Studio",
          Subject: quote.event.reference,
        },
      });
      const output = createWriteStream(path, { flags: "wx" });
      document.pipe(output);

      document.fontSize(22).text("SAP Studio", { align: "right" });
      document.moveDown(0.5).fontSize(18).text("DEVIS", { align: "right" });
      document.moveDown(1.5).fontSize(10).fillColor("#555555");
      document.text(`Référence : ${quote.reference}`);
      document.text(`Dossier : ${quote.event.reference}`);
      document.text(
        `Client : ${quote.event.client_first_name ?? ""} ${quote.event.client_last_name ?? ""}`.trim(),
      );
      document.text(`Destinataire : ${quote.recipientEmail}`);
      if (quote.event.event_title) document.text(`Événement : ${quote.event.event_title}`);
      document.moveDown(1.5).fillColor("#111111").fontSize(11).text(quote.introduction);
      document.moveDown(1.5);

      quote.lineItems.forEach((item) => {
        const lineTotal = item.quantity * item.unitPriceCents;
        document
          .fontSize(10)
          .text(`${item.description} — ${item.quantity} × ${euro(item.unitPriceCents)}`, {
            continued: true,
          })
          .text(euro(lineTotal), { align: "right" });
        document.moveDown(0.5);
      });

      document
        .moveDown(1)
        .fontSize(10)
        .text(`Sous-total : ${euro(quote.subtotalCents)}`, {
          align: "right",
        });
      document.text(`TVA (${quote.taxRatePercent} %) : ${euro(quote.taxCents)}`, {
        align: "right",
      });
      document.fontSize(12).text(`Total : ${euro(quote.totalCents)}`, {
        align: "right",
      });
      if (quote.notes) {
        document.moveDown(2).fontSize(9).fillColor("#555555").text(quote.notes);
      }
      document.end();

      try {
        await new Promise((resolve, reject) => {
          output.once("finish", resolve);
          output.once("error", reject);
          document.once("error", reject);
        });
        return path;
      } catch (error) {
        await removePartialFile(path);
        throw error;
      }
    },
  };
}
