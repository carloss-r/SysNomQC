import { CheckCircle2, CircleAlert, CircleHelp, XCircle } from "lucide-react";
import type { ReactNode } from "react";
import type { Invoice, ReceiptCheck } from "@/lib/invoices";

/** ok: coincide (verde) · bad: no coincide (rojo) · warn: dato capturado a mano (ámbar) · unknown: no se pudo revisar. */
export type CheckTone = "ok" | "bad" | "warn" | "unknown";

export type CheckItem = { key: string; tone: CheckTone; label: string; detail?: ReactNode };

const ICONS = { ok: CheckCircle2, bad: XCircle, warn: CircleAlert, unknown: CircleHelp } as const;

/** Lista de indicadores verde/rojo (verificación del contrarecibo, datos leídos de la factura). */
export function CheckList({ items, title }: { items: CheckItem[]; title?: string }) {
  if (items.length === 0) return null;
  return (
    <div className="invoice-checks" role="status">
      {title && <p className="invoice-checks-title">{title}</p>}
      <ul>
        {items.map((item) => {
          const Icon = ICONS[item.tone];
          return (
            <li key={item.key} className={`invoice-check invoice-check-${item.tone}`}>
              <Icon size={17} aria-hidden="true" />
              <span>
                <strong>{item.label}</strong>
                {item.detail && <small>{item.detail}</small>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const dayText = (day: string) => day.split("-").reverse().join("/");

/** Indicadores del contrarecibo recién elegido (antes de guardarlo). */
export function receiptCheckItems(check: ReceiptCheck): CheckItem[] {
  if (check.noText) {
    return [{ key: "text", tone: "bad", label: "El PDF no trae texto", detail: "Parece escaneado: no se puede comparar con la factura. Sube el PDF original del contrarecibo." }];
  }
  if (check.isInvoice) {
    return [{ key: "cfdi", tone: "bad", label: "Ese PDF es una factura, no un contrarecibo", detail: "Sube el contrarecibo que entrega el cliente." }];
  }
  return [
    fieldItem("folio", "Folio de factura", check.folio),
    fieldItem("uuid", "Folio fiscal", check.uuid),
    check.payment_date
      ? { key: "date", tone: "ok", label: `Fecha de pago: ${dayText(check.payment_date)}`, detail: "Leída del contrarecibo. Ese día llega el aviso de pago." }
      : { key: "date", tone: "warn", label: "No se encontró la fecha de pago", detail: "Captúrala abajo tal como viene en el contrarecibo." },
  ];
}

function fieldItem(key: string, name: string, field: ReceiptCheck["folio"]): CheckItem {
  if (field.ok === null) return { key, tone: "unknown", label: `${name}: no se puede comparar`, detail: "La factura no lo trae." };
  return field.ok
    ? { key, tone: "ok", label: `${name} coincide`, detail: field.found }
    : { key, tone: "bad", label: `${name} no coincide`, detail: <>Factura: {field.expected} · Contrarecibo: {field.found ?? "no lo trae"}</> };
}

/** Indicadores del contrarecibo ya guardado (en el detalle de la factura). */
export function savedReceiptItems(invoice: Invoice): CheckItem[] {
  if (!invoice.receipt_path) return [];
  const date: CheckItem = invoice.payment_date
    ? {
        key: "date",
        tone: invoice.payment_date_from_pdf === false ? "warn" : "ok",
        label: `Fecha de pago: ${dayText(invoice.payment_date)}`,
        detail: invoice.payment_date_from_pdf === false ? "Capturada a mano (el PDF no la dejaba leer)." : "Leída del contrarecibo.",
      }
    : { key: "date", tone: "unknown", label: "Sin fecha de pago" };
  // Contrarecibos cargados antes de la verificación automática.
  if (invoice.receipt_folio === null && invoice.receipt_uuid === null) {
    return [{ key: "legacy", tone: "unknown", label: "Contrarecibo sin verificar", detail: "Se cargó antes de la verificación automática." }, date];
  }
  return [
    invoice.receipt_folio
      ? { key: "folio", tone: "ok", label: "Folio de factura coincide", detail: invoice.receipt_folio }
      : { key: "folio", tone: "unknown", label: "Folio de factura: no se comparó" },
    invoice.receipt_uuid
      ? { key: "uuid", tone: "ok", label: "Folio fiscal coincide", detail: invoice.receipt_uuid }
      : { key: "uuid", tone: "unknown", label: "Folio fiscal: no se comparó" },
    date,
  ];
}

/** Indicadores de lo leído de la factura (folio y folio fiscal: lo que después se compara con el contrarecibo). */
export function invoiceDataItems(invoice: Invoice): CheckItem[] {
  return [
    invoice.pdf_folio
      ? { key: "folio", tone: "ok", label: `Folio de factura: ${invoice.folio}`, detail: "Leído del PDF. Con este número se busca la factura." }
      : { key: "folio", tone: "bad", label: "Sin número de factura", detail: `Se guardó como ${invoice.folio}.` },
    invoice.uuid
      ? { key: "uuid", tone: "ok", label: "Folio fiscal leído", detail: invoice.uuid }
      : { key: "uuid", tone: "bad", label: "Sin folio fiscal (UUID)" },
  ];
}
