"use client";

import { BadgeCheck, CalendarClock, CheckCircle2, ExternalLink, FileUp, RefreshCw, X, XCircle } from "lucide-react";
import { useState, type DragEvent, type FormEvent } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import {
  checkComplement,
  checkReceipt,
  formatMoney,
  RECEIPT_DATE_MISSING,
  receiptProblems,
  type ComplementCheck,
  type Invoice,
  type ReceiptCheck,
} from "@/lib/invoices";
import { useAuth } from "@/features/auth/auth-provider";
import { formatDay } from "@/features/fuels/format";
import { Field } from "@/shared/ui/field";
import { BusyLabel, Spinner } from "@/shared/ui/loading";
import { useNotify } from "@/shared/ui/notice-provider";
import { CompareTable, complementCompareRows, receiptCompareRows } from "./checks";
import { invoiceFileProblem, openInvoiceFile, readPdfText, uploadInvoiceFile } from "./files";
import { PdfPages } from "./pdf-pages";

export type StepKind = "receipt" | "complement";

const COPY: Record<StepKind, { title: string; doc: string; intro: string; button: string; busy: string }> = {
  receipt: {
    title: "Cargar contrarecibo",
    doc: "Contrarecibo",
    intro: "Elige el PDF: se muestra aquí y se compara con la factura. Si el folio de factura o el folio fiscal no coinciden, no se puede guardar. La fecha de pago se lee del PDF y ese día llega un aviso.",
    button: "Guardar contrarecibo",
    busy: "Guardando contrarecibo…",
  },
  complement: {
    title: "Cargar complemento de pago",
    doc: "Complemento",
    intro: "Elige el PDF: se muestra aquí y se compara con la factura. Debe mencionar el folio fiscal de la factura; al guardarlo la factura queda cerrada.",
    button: "Guardar complemento y cerrar factura",
    busy: "Verificando complemento…",
  },
};

type View = "new" | "invoice" | "receipt";

/** Problemas que impiden guardar el complemento (mismo criterio que la API). */
const complementProblems = (check: ComplementCheck) =>
  check.uuid.ok === false ? ["El complemento no menciona el folio fiscal de la factura."] : [];

/**
 * Contrarecibo (falta el complemento) o complemento de pago (cierra la factura), con vista previa del PDF
 * elegido y ventana de comparación contra la factura antes de guardarlo.
 */
export function StepModal({
  kind,
  invoice,
  onClose,
  onSaved,
}: {
  kind: StepKind;
  invoice: Invoice;
  onClose: () => void;
  onSaved: (invoice: Invoice) => void;
}) {
  const { session } = useAuth();
  const notify = useNotify();
  const copy = COPY[kind];
  const [file, setFile] = useState<File | null>(null);
  const [view, setView] = useState<View>("new");
  const [dragging, setDragging] = useState(false);
  const [paymentDate, setPaymentDate] = useState("");
  // Solo si el contrarecibo no trae la fecha de pago legible se pide a mano.
  const [askDate, setAskDate] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Se lee y se compara con la factura en cuanto se elige (la API lo vuelve a revisar al guardar).
  const [receipt, setReceipt] = useState<ReceiptCheck | null>(null);
  const [complement, setComplement] = useState<ComplementCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const problems = receipt ? receiptProblems(receipt) : complement ? complementProblems(complement) : [];
  const checked = receipt !== null || complement !== null;
  const rejected = problems.length > 0;

  async function pick(next: File | null) {
    setError("");
    setReceipt(null);
    setComplement(null);
    setAskDate(false);
    setPaymentDate("");
    setView("new");
    const problem = next ? invoiceFileProblem(next) : null;
    if (problem) setError(problem);
    setFile(problem ? null : next);
    if (!next || problem) return;
    setChecking(true);
    try {
      const text = await readPdfText(next);
      if (kind === "receipt") {
        const result = checkReceipt(invoice, text);
        setReceipt(result);
        setAskDate(result.payment_date === null && receiptProblems(result).length === 0);
      } else {
        setComplement(checkComplement(invoice, text));
      }
    } catch {
      setError("No se pudo leer el PDF (dañado o protegido con contraseña).");
      setFile(null);
    } finally {
      setChecking(false);
    }
  }

  function drop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    if (!busy) void pick(event.dataTransfer.files?.[0] ?? null);
  }

  async function openSaved(path: string | null) {
    if (path && !(await openInvoiceFile(path))) notify("error", "No se pudo abrir el PDF");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || busy) return;
    if (!file) return setError(`Selecciona el PDF del ${kind === "receipt" ? "contrarecibo" : "complemento de pago"}.`);
    if (rejected) return setError(`El ${copy.doc.toLowerCase()} no corresponde a esta factura: revisa los datos en rojo.`);
    if (askDate && !paymentDate) return setError("Captura la fecha de pago tal como viene en el contrarecibo.");
    if (askDate && paymentDate < invoice.invoice_date) return setError("La fecha de pago no puede ser anterior a la fecha de la factura.");
    setBusy(true);
    setError("");
    try {
      const path = await uploadInvoiceFile(file, kind);
      const saved = await requestApi<Invoice>(session, `/api/invoices/${invoice.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          action: kind,
          file_path: path,
          file_name: file.name.slice(0, 200),
          ...(kind === "receipt" && askDate ? { payment_date: paymentDate } : {}),
        }),
      });
      onSaved(saved);
    } catch (err) {
      const message = describeError(err, "No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.");
      if (kind === "receipt" && message === RECEIPT_DATE_MISSING) setAskDate(true);
      setError(message);
      setBusy(false);
    }
  }

  const tabs: { key: View; label: string; available: boolean }[] = [
    { key: "new", label: file ? `${copy.doc} (nuevo)` : copy.doc, available: true },
    { key: "invoice", label: `Factura ${invoice.folio}`, available: true },
    ...(kind === "complement" ? [{ key: "receipt" as const, label: "Contrarecibo", available: invoice.receipt_path !== null }] : []),
  ];
  const savedPath = view === "invoice" ? invoice.file_path : view === "receipt" ? invoice.receipt_path : null;

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="modal modal-form invoice-review-modal" role="dialog" aria-modal="true" aria-labelledby="invoice-step-title">
        <div className="modal-header">
          <div className="modal-heading-icon">{kind === "receipt" ? <CalendarClock size={19} /> : <BadgeCheck size={19} />}</div>
          <div>
            <h2 id="invoice-step-title">{copy.title} · factura {invoice.folio}</h2>
            <p>
              {formatDay(invoice.invoice_date)} · {formatMoney(invoice.total)}
              {kind === "complement" && invoice.payment_date && <> · pago programado {formatDay(invoice.payment_date)}</>}
              <br />{copy.intro}
            </p>
          </div>
          <button className="icon-button close-modal" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={20} /></button>
        </div>

        <div className="invoice-review">
          {/* Vista previa: el documento nuevo y, para comparar, la factura (y el contrarecibo). */}
          <div className="invoice-review-pdf" onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}>
            <div className="invoice-review-pdf-bar">
              <div className="site-tabs" role="tablist" aria-label="Documento">
                {tabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={view === tab.key}
                    className={`site-tab${view === tab.key ? " active" : ""}`}
                    onClick={() => setView(tab.key)}
                    disabled={!tab.available}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              {savedPath && (
                <button type="button" className="text-button" onClick={() => void openSaved(savedPath)}><ExternalLink size={13} /> Abrir en otra pestaña</button>
              )}
            </div>
            {view === "new" ? (
              file ? (
                <PdfPages key={`${file.name}-${file.size}-${file.lastModified}`} file={file} title={`${copy.doc} de la factura ${invoice.folio}`} />
              ) : (
                <label className={`invoice-step-drop${dragging ? " dragging" : ""}`}>
                  <FileUp size={30} />
                  <strong>Arrastra aquí el PDF del {copy.doc.toLowerCase()}</strong>
                  <span>o</span>
                  <span className="button button-outline file-button">
                    <FileUp size={15} /> Seleccionar PDF
                    <input type="file" accept="application/pdf,.pdf" onChange={(event) => void pick(event.target.files?.[0] ?? null)} disabled={busy} />
                  </span>
                  <small>PDF de hasta 10 MB. Se ve aquí antes de guardarlo.</small>
                </label>
              )
            ) : savedPath ? (
              <PdfPages key={savedPath} path={savedPath} title={`${view === "invoice" ? "Factura" : "Contrarecibo"} ${invoice.folio}`} />
            ) : (
              <p className="epp-empty">Aún no se carga este documento.</p>
            )}
          </div>

          {/* Ventana de comparación con los datos importantes. */}
          <form className="employee-form invoice-step-side" onSubmit={submit} noValidate>
            {file && (
              <div className="invoice-step-file">
                <span><strong>{file.name}</strong> · {(file.size / 1024 / 1024).toFixed(2)} MB</span>
                <label className="text-button file-button">
                  <RefreshCw size={13} /> Cambiar PDF
                  <input type="file" accept="application/pdf,.pdf" onChange={(event) => void pick(event.target.files?.[0] ?? null)} disabled={busy || checking} />
                </label>
              </div>
            )}

            {!file && !checking && <p className="field-hint">Elige el PDF para ver la comparación con la factura <strong>{invoice.folio}</strong>.</p>}
            {checking && <p className="field-hint"><Spinner /> Comparando con la factura…</p>}

            {checked && (
              <div className={`invoice-compare-verdict ${rejected ? "bad" : "ok"}`} role="status">
                {rejected ? <XCircle size={18} /> : <CheckCircle2 size={18} />}
                {rejected ? `No corresponde a esta factura: ${problems.join(" ")}` : `Todo coincide con la factura ${invoice.folio}. Puedes guardarlo.`}
              </div>
            )}
            {receipt && !receipt.noText && !receipt.isInvoice && <CompareTable documentLabel="Contrarecibo" rows={receiptCompareRows(invoice, receipt)} />}
            {complement && !complement.noText && <CompareTable documentLabel="Complemento" rows={complementCompareRows(invoice, complement)} />}
            {complement?.noText && (
              <p className="field-hint">El complemento no trae texto (parece escaneado): se guardará sin poder verificarse contra la factura. Revísalo en la vista previa.</p>
            )}

            {kind === "receipt" && askDate && (
              <Field label="Fecha de pago (como viene en el contrarecibo)" required>
                <input type="date" value={paymentDate} min={invoice.invoice_date} onChange={(event) => setPaymentDate(event.target.value)} disabled={busy} required />
              </Field>
            )}
            {error && <p className="inline-error" role="alert">{error}</p>}
            <div className="modal-actions">
              <button type="button" className="button button-neutral" onClick={onClose} disabled={busy}>Cancelar</button>
              <button type="submit" className={`button ${kind === "complement" ? "button-gold" : "button-primary"}`} disabled={busy || checking || !file || rejected}>
                {busy ? <BusyLabel>{copy.busy}</BusyLabel> : copy.button}
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
