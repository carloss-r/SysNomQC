import { CheckCircle2, CircleAlert, CircleHelp, XCircle } from "lucide-react";
import type { ReactNode } from "react";
import type { ComplementCheck, Invoice, ReceiptCheck } from "@/lib/invoices";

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

/** Fila de la ventana de comparación: el dato en la factura, en el documento nuevo y si coincide. */
export type CompareRow = { key: string; label: string; invoice: ReactNode; document: ReactNode; tone: CheckTone; note?: string };

const TONE_TEXT: Record<CheckTone, string> = { ok: "Coincide", bad: "No coincide", warn: "Revisar", unknown: "Sin comparar" };

/** Ventana de comparación lado a lado (factura contra contrarecibo o complemento). */
export function CompareTable({ rows, documentLabel }: { rows: CompareRow[]; documentLabel: string }) {
  return (
    <div className="invoice-compare" role="table" aria-label={`Comparación factura contra ${documentLabel.toLowerCase()}`}>
      <div className="invoice-compare-row invoice-compare-head" role="row">
        <span role="columnheader">Dato</span>
        <span role="columnheader">Factura</span>
        <span role="columnheader">{documentLabel}</span>
        <span role="columnheader" className="invoice-compare-state">Estado</span>
      </div>
      {rows.map((row) => {
        const Icon = ICONS[row.tone];
        return (
          <div key={row.key} className={`invoice-compare-row invoice-compare-${row.tone}`} role="row">
            <span role="rowheader" className="invoice-compare-label">{row.label}{row.note && <small>{row.note}</small>}</span>
            <span role="cell" data-label="Factura">{row.invoice ?? "—"}</span>
            <span role="cell" data-label={documentLabel}>{row.document ?? "—"}</span>
            <span role="cell" className="invoice-compare-state"><Icon size={16} aria-hidden="true" /> {TONE_TEXT[row.tone]}</span>
          </div>
        );
      })}
    </div>
  );
}

const money = (value: number | null) =>
  value === null ? "—" : new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(value);
const tone = (ok: boolean | null): CheckTone => (ok === null ? "unknown" : ok ? "ok" : "bad");

/** Contrarecibo contra factura: folio de factura, folio fiscal y fecha de pago. */
export function receiptCompareRows(invoice: Invoice, check: ReceiptCheck): CompareRow[] {
  return [
    { key: "folio", label: "Folio de factura", invoice: check.folio.expected, document: check.folio.found ?? "No lo trae", tone: tone(check.folio.ok) },
    { key: "uuid", label: "Folio fiscal", invoice: check.uuid.expected, document: check.uuid.found ?? "No lo trae", tone: tone(check.uuid.ok) },
    {
      key: "date",
      label: "Fecha de pago",
      note: check.payment_date ? "Ese día llega el aviso de pago" : "Captúrala abajo",
      invoice: `Factura del ${dayText(invoice.invoice_date)}`,
      document: check.payment_date ? <strong>{dayText(check.payment_date)}</strong> : "No se encontró",
      tone: check.payment_date ? (check.payment_date >= invoice.invoice_date ? "ok" : "bad") : "warn",
    },
    { key: "total", label: "Total", note: "El contrarecibo no trae el monto", invoice: money(invoice.total), document: "—", tone: "unknown" },
  ];
}

/** Complemento de pago contra factura (y la fecha programada del contrarecibo). */
export function complementCompareRows(invoice: Invoice, check: ComplementCheck): CompareRow[] {
  return [
    { key: "uuid", label: "Folio fiscal", note: "Obligatorio: debe mencionarlo", invoice: check.uuid.expected, document: check.uuid.found ?? "No lo menciona", tone: tone(check.uuid.ok) },
    {
      key: "folio",
      label: "Folio de factura",
      invoice: check.folio.expected,
      document: check.folio.ok ? check.folio.expected : "No lo menciona",
      tone: check.folio.ok === false ? "warn" : tone(check.folio.ok),
    },
    {
      key: "total",
      label: "Total pagado",
      invoice: money(invoice.total),
      document: check.amount.ok ? money(invoice.total) : "No aparece ese importe",
      tone: check.amount.ok === false ? "warn" : tone(check.amount.ok),
    },
    {
      key: "date",
      label: "Fecha de pago",
      note: "Contrarecibo contra complemento",
      invoice: invoice.payment_date ? `Programada ${dayText(invoice.payment_date)}` : "—",
      document: check.paid_on ? `Pagada ${dayText(check.paid_on)}` : "No se encontró",
      tone: !check.paid_on || !invoice.payment_date ? "unknown" : check.paid_on <= invoice.payment_date ? "ok" : "warn",
    },
  ];
}

/** Resumen del contrarecibo ya guardado (detalle de la factura). */
export function savedReceiptRows(invoice: Invoice): CompareRow[] {
  const legacy = invoice.receipt_folio === null && invoice.receipt_uuid === null;
  return [
    { key: "folio", label: "Folio de factura", invoice: invoice.folio, document: invoice.receipt_folio ?? "—", tone: legacy ? "unknown" : invoice.receipt_folio ? "ok" : "unknown" },
    { key: "uuid", label: "Folio fiscal", invoice: invoice.uuid, document: invoice.receipt_uuid ?? "—", tone: legacy ? "unknown" : invoice.receipt_uuid ? "ok" : "unknown" },
    {
      key: "date",
      label: "Fecha de pago",
      note: invoice.payment_date_from_pdf === false ? "Capturada a mano" : undefined,
      invoice: `Factura del ${dayText(invoice.invoice_date)}`,
      document: invoice.payment_date ? dayText(invoice.payment_date) : "—",
      tone: !invoice.payment_date ? "unknown" : invoice.payment_date_from_pdf === false ? "warn" : "ok",
    },
  ];
}
