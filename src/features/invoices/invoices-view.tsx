"use client";

import { BadgeCheck, CalendarClock, CheckCircle2, Clock, FileCheck2, FileText, FileUp, FileX2, Lock, MapPin, PenLine, Receipt, Search, ShieldAlert, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import { SITES } from "@/lib/employees";
import { plantToday } from "@/lib/fuels";
import {
  canDeleteInvoice,
  daysUntil,
  DELETION_REASON_MAX,
  deletionReasonProblem,
  formatMoney,
  groupSummaries,
  INVOICE_STAGE_LABELS,
  invoiceStep,
  isPeriodClosed,
  PAYMENT_STATE_LABELS,
  paymentState,
  summarize,
  uploadedOn,
  weekStart,
  type Invoice,
  type InvoiceDeletionRequest,
  type InvoiceStep,
} from "@/lib/invoices";
import { DATA_CHANGED_EVENT } from "@/lib/notifications";
import { describeQuery, matchesInvoiceQuery, parseInvoiceQuery } from "@/lib/invoice-search";
import { useAuth } from "@/features/auth/auth-provider";
import { addDays, formatDateTime, formatDay } from "@/features/fuels/format";
import { RequirePermission } from "@/shared/layout/require-permission";
import { ExportButtons } from "@/shared/reports/export-buttons";
import type { Report } from "@/shared/reports/report-export";
import { StatCard } from "@/shared/ui/badges";
import { useNotify } from "@/shared/ui/notice-provider";
import { useDialog } from "@/shared/ui/dialog-provider";
import { PageHeader } from "@/shared/ui/page-header";
import { LoadingState, RowBusy, Spinner } from "@/shared/ui/loading";
import { openInvoiceFile } from "./files";
import { InvoiceModal } from "./invoice-modal";
import { PaymentBadge, StageSquares } from "./stage-badge";
import { StepModal, type StepKind } from "./step-modal";
import { UploadModal, type Detected } from "./upload-modal";
import { activeFilterCount, EMPTY_FILTERS, filtersToQuery, FiltersDropdown, type InvoiceFilters } from "./filters-dropdown";

const SUBTITLE = "Finanzas · Facturas";

type Data = { today: string; invoices: Invoice[]; deletion_requests?: InvoiceDeletionRequest[] };
type Dialog =
  | { type: "upload" }
  | { type: "detail"; invoice: Invoice; detected?: Detected }
  | { type: "step"; kind: StepKind; invoice: Invoice }
  | null;

const STEP_TEXT: Record<InvoiceStep, string> = {
  firmar: "Por firmar",
  cargar: "Por cargar al sistema",
  contrarecibo: "Falta contrarecibo",
  complemento: "Falta complemento de pago",
  cerrada: "Cerrada",
};

export function InvoicesView() {
  return (
    <RequirePermission permission="invoices.view">
      <InvoicesScreen />
    </RequirePermission>
  );
}

const weekLabel = (monday: string) => `${formatDay(monday)} al ${formatDay(addDays(monday, 6))}`;

function InvoicesScreen() {
  const { session, can, access } = useAuth();
  const notify = useNotify();
  const systemDialog = useDialog();
  const sessionRef = useRef(session);
  const canManage = can("invoices.manage");
  const isSuperAdmin = access?.is_super_admin === true;

  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  // Los avisos de pago enlazan aquí con ?buscar=<folio>.
  const [query, setQuery] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("buscar") ?? ""));
  const [filters, setFilters] = useState<InvoiceFilters>(EMPTY_FILTERS);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  // Sede: una cuenta con sede asignada solo trabaja la suya; las demás eligen la pestaña.
  const fixedSite = isSuperAdmin ? null : (access?.site ?? null);
  const [pickedSite, setPickedSite] = useState<string>(SITES[0]);
  const site = fixedSite ?? pickedSite;

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const load = useCallback(async () => {
    const active = sessionRef.current;
    if (!active) return;
    try {
      setData(await requestApi<Data>(active, "/api/invoices"));
      setError("");
    } catch (err) {
      setError(describeError(err, "No se pudieron cargar las facturas."));
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const today = data?.today ?? plantToday();
  const currentWeek = weekStart(today);
  const allInvoices = useMemo(() => data?.invoices ?? [], [data]);
  const invoices = useMemo(() => allInvoices.filter((row) => row.site === site), [allInvoices, site]);
  // Solicitudes de eliminación pendientes (todas las sedes) y, por factura, la que está pendiente.
  const deletionRequests = useMemo(() => data?.deletion_requests ?? [], [data]);
  const pendingDeletion = useMemo(() => new Map(deletionRequests.map((item) => [item.invoice_id, item])), [deletionRequests]);
  // Facturas en proceso por sede (el numerito de cada pestaña).
  const openBySite = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const row of allInvoices) if (invoiceStep(row) !== "cerrada") counts[row.site] = (counts[row.site] ?? 0) + 1;
    return counts;
  }, [allInvoices]);

  // Los avisos de pago enlazan con ?buscar=<folio>: se abre la sede de esa factura.
  const jumpedRef = useRef(false);
  useEffect(() => {
    if (jumpedRef.current || fixedSite || !data || !query.trim()) return;
    jumpedRef.current = true;
    const wanted = query.trim().toUpperCase();
    const target = data.invoices.find((row) => row.folio.toUpperCase() === wanted || row.pdf_folio?.toUpperCase() === wanted);
    if (target && target.site !== pickedSite) {
      const timer = window.setTimeout(() => setPickedSite(target.site), 0);
      return () => window.clearTimeout(timer);
    }
  }, [data, query, fixedSite, pickedSite]);

  const stats = useMemo(() => {
    const open = invoices.filter((row) => invoiceStep(row) !== "cerrada");
    return {
      open: open.length,
      missingReceipt: open.filter((row) => invoiceStep(row) === "contrarecibo").length,
      missingComplement: open.filter((row) => invoiceStep(row) === "complemento").length,
      thisWeek: summarize(currentWeek, invoices.filter((row) => weekStart(uploadedOn(row)) === currentWeek)),
    };
  }, [invoices, currentWeek]);

  // Lo escrito en el buscador y lo elegido en el menú de filtros: la factura debe cumplir ambos.
  const parsed = useMemo(() => parseInvoiceQuery(query, today), [query, today]);
  const fromMenu = useMemo(() => filtersToQuery(filters), [filters]);
  const understood = useMemo(() => [...describeQuery(fromMenu), ...describeQuery(parsed)], [fromMenu, parsed]);
  const rows = useMemo(
    () => invoices.filter((row) => matchesInvoiceQuery(row, fromMenu) && matchesInvoiceQuery(row, parsed)),
    [invoices, fromMenu, parsed],
  );
  const result = useMemo(() => summarize("resultado", rows), [rows]);
  // Con un periodo de carga (menú o buscador): cómo va el cierre de ese periodo (todas sus facturas).
  const closingPeriod = fromMenu.period && fromMenu.dateField !== "invoice" ? fromMenu.period : parsed.period;
  const periodSummary = useMemo(() => {
    if (!closingPeriod) return null;
    const { from, to } = closingPeriod;
    return summarize("periodo", invoices.filter((row) => uploadedOn(row) >= from && uploadedOn(row) <= to));
  }, [invoices, closingPeriod]);
  const filtering = query.trim() !== "" || activeFilterCount(filters) > 0;

  // Cuadritos 2 y 3: firmada / autorizada y cargada al sistema. No se pueden deshacer.
  async function advanceStage(invoice: Invoice) {
    if (!session) return;
    const stage = invoice.stage === "enviada" ? "firmada" : "cargada";
    const ok = await systemDialog.confirm({
      title: stage === "firmada" ? "Marcar factura como firmada / autorizada" : "Marcar factura como cargada al sistema",
      message: (
        <>
          Factura <strong>{invoice.folio}</strong> · {formatDay(invoice.invoice_date)} · {formatMoney(invoice.total)}
          <br />
          {stage === "firmada"
            ? "Se pone en verde el cuadro 2."
            : "Se pone en verde el cuadro 3. Después se pedirá el contrarecibo y luego el complemento de pago para cerrarla."}
          <br />El paso queda registrado a tu nombre y no se puede deshacer.
        </>
      ),
      confirmLabel: stage === "firmada" ? "Marcar firmada" : "Marcar cargada al sistema",
    });
    if (!ok) return;
    setBusyId(invoice.id);
    try {
      await requestApi(session, `/api/invoices/${invoice.id}`, { method: "PATCH", body: JSON.stringify({ action: "stage", stage }) });
      notify("success", stage === "firmada" ? "Factura firmada / autorizada" : "Factura cargada al sistema", stage === "cargada" ? "Ahora carga su contrarecibo." : undefined);
      await load();
    } catch (err) {
      notify("error", "No se pudo registrar el paso", describeError(err, "Inténtalo de nuevo."));
    } finally {
      setBusyId(null);
    }
  }

  const reasonPrompt = {
    label: "Motivo",
    required: true,
    multiline: true,
    maxLength: DELETION_REASON_MAX,
    placeholder: "Ej. Se cargó el PDF de otra factura / factura duplicada / el proveedor la canceló…",
    validate: deletionReasonProblem,
  };

  const deletionChanged = async () => {
    window.dispatchEvent(new Event(DATA_CHANGED_EVENT));
    await load();
  };

  /** Solo el Super administrador: elimina la factura con motivo obligatorio. Devuelve true si se eliminó. */
  async function remove(invoice: Invoice): Promise<boolean> {
    if (!session || !canDeleteInvoice(isSuperAdmin)) return false;
    const reason = await systemDialog.prompt({
      ...reasonPrompt,
      title: `Eliminar factura ${invoice.folio}`,
      message: `Se borran la factura ${invoice.folio} (${invoice.file_name}) y sus PDF; no se puede deshacer. En el historial queda registrado que se eliminó, por quién y el motivo.`,
      confirmLabel: "Eliminar",
      tone: "danger",
    });
    if (reason === null) return false;
    setBusyId(invoice.id);
    try {
      await requestApi(session, `/api/invoices/${invoice.id}`, { method: "DELETE", body: JSON.stringify({ reason }) });
      notify("success", `Factura ${invoice.folio} eliminada`);
      await deletionChanged();
      return true;
    } catch (err) {
      notify("error", "No se pudo eliminar la factura", describeError(err, "Inténtalo de nuevo."));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  /** Quien lleva facturas (no Super administrador): solicita la eliminación con motivo obligatorio. */
  async function requestDeletion(invoice: Invoice): Promise<boolean> {
    if (!session) return false;
    const reason = await systemDialog.prompt({
      ...reasonPrompt,
      title: `Solicitar eliminación · factura ${invoice.folio}`,
      message: "Solo el Super administrador puede eliminar facturas. Se le enviará tu solicitud con el motivo para que la revise y decida si se elimina.",
      confirmLabel: "Enviar solicitud",
    });
    if (reason === null) return false;
    setBusyId(invoice.id);
    try {
      await requestApi(session, `/api/invoices/${invoice.id}/deletion-request`, { method: "POST", body: JSON.stringify({ reason }) });
      notify("success", "Solicitud de eliminación enviada", `El Super administrador revisará la factura ${invoice.folio}.`);
      await deletionChanged();
      return true;
    } catch (err) {
      notify("error", "No se pudo enviar la solicitud", describeError(err, "Inténtalo de nuevo."));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  /** Super administrador: aprueba (elimina la factura) o rechaza una solicitud. */
  async function resolveDeletion(item: InvoiceDeletionRequest, approve: boolean) {
    if (!session) return;
    let note: string | null = null;
    if (approve) {
      const ok = await systemDialog.confirm({
        title: `Eliminar factura ${item.folio}`,
        message: (
          <>
            Solicitó <strong>{item.requested_by_name ?? "—"}</strong> ({item.site}) el {formatDateTime(item.requested_at)}.
            <br />Motivo: <em>{item.reason}</em>
            <br />Se borran la factura y sus PDF; no se puede deshacer.
          </>
        ),
        confirmLabel: "Aprobar y eliminar",
        tone: "danger",
      });
      if (!ok) return;
    } else {
      note = await systemDialog.prompt({
        title: `Rechazar solicitud · factura ${item.folio}`,
        message: <>Motivo de la solicitud: <em>{item.reason}</em></>,
        label: "¿Por qué se rechaza?",
        required: true,
        multiline: true,
        maxLength: DELETION_REASON_MAX,
        confirmLabel: "Rechazar solicitud",
      });
      if (note === null) return;
    }
    setBusyId(item.invoice_id);
    try {
      await requestApi(session, `/api/invoices/deletion-requests/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify(approve ? { decision: "approve" } : { decision: "reject", note }),
      });
      notify("success", approve ? `Factura ${item.folio} eliminada` : `Solicitud de la factura ${item.folio} rechazada`);
      await deletionChanged();
    } catch (err) {
      notify("error", "No se pudo resolver la solicitud", describeError(err, "Inténtalo de nuevo."));
    } finally {
      setBusyId(null);
    }
  }

  async function viewPdf(invoice: Invoice) {
    if (!(await openInvoiceFile(invoice.file_path))) notify("error", "No se pudo abrir el PDF", "Revisa tu conexión o que el archivo siga en el almacenamiento.");
  }

  function stepButton(row: Invoice): ReactNode {
    const step = invoiceStep(row);
    const busy = busyId === row.id;
    if (step === "firmar") return <button className="button button-outline" onClick={() => void advanceStage(row)} disabled={busy}><PenLine size={14} /> Firmada</button>;
    if (step === "cargar") return <button className="button button-outline" onClick={() => void advanceStage(row)} disabled={busy}><FileCheck2 size={14} /> Cargada al sistema</button>;
    if (step === "contrarecibo") return <button className="button button-outline" onClick={() => setDialog({ type: "step", kind: "receipt", invoice: row })} disabled={busy}><CalendarClock size={14} /> Contrarecibo</button>;
    if (step === "complemento") return <button className="button button-outline" onClick={() => setDialog({ type: "step", kind: "complement", invoice: row })} disabled={busy}><BadgeCheck size={14} /> Complemento</button>;
    return null;
  }

  function listReport(generatedBy: string): Report {
    const weeks = groupSummaries(rows, weekStart);
    return {
      subtitle: SUBTITLE,
      title: `Relación de facturas · ${site}`,
      info: [["Sede", site], ["Búsqueda", understood.length ? understood.join(" · ") : "Todas"], ["Moneda", "MXN · moneda nacional"]],
      summary: [["Facturas", result.count], ["Total", formatMoney(result.total)], ["Falta complemento", result.missingComplement], ["Cerradas", result.closed]],
      sections: [
        {
          title: "Facturas",
          columns: [
            { header: "Folio", width: 12 }, { header: "Cargada", width: 12 }, { header: "Fecha factura", width: 12 }, { header: "UUID", width: 38 },
            { header: "Total", width: 16, align: "right" }, { header: "Estado", width: 20 }, { header: "Cierre", width: 18 },
          ],
          rows: rows.map((row) => [
            row.folio, formatDay(uploadedOn(row)), formatDay(row.invoice_date), row.uuid ?? "—", formatMoney(row.total), INVOICE_STAGE_LABELS[row.stage],
            PAYMENT_STATE_LABELS[paymentState(row)],
          ]),
          empty: "Sin facturas.",
        },
        {
          title: "Cierre por semana (de lunes a domingo, por día de carga)",
          columns: [
            { header: "Semana", width: 26 }, { header: "Cargadas", width: 10, align: "right" }, { header: "Total", width: 18, align: "right" },
            { header: "Falta complemento", width: 12, align: "right" }, { header: "Cerradas", width: 10, align: "right" }, { header: "Cierre", width: 14 },
          ],
          rows: weeks.map((item) => [
            weekLabel(item.key), item.count, formatMoney(item.total), item.missingComplement, item.closed,
            isPeriodClosed(item) ? "Cerrada" : `Faltan ${item.count - item.closed - item.incidents}`,
          ]),
          empty: "Sin facturas.",
        },
      ],
      generatedBy,
      fileName: `Facturas ${site}`,
    };
  }

  const pending = (summary: { count: number; closed: number; incidents: number }) => summary.count - summary.closed - summary.incidents;

  return (
    <main className="main-content">
      <PageHeader
        eyebrow="Finanzas"
        title="Facturas"
        description="Carga la factura en PDF y síguela paso a paso: firmada, cargada al sistema, contrarecibo y complemento de pago, con el que se cierra. Lo cargado no se modifica y cada paso queda en el historial."
        actions={canManage ? <button className="button button-gold" onClick={() => setDialog({ type: "upload" })}><FileUp size={17} /> Cargar factura · {site}</button> : undefined}
      >
        <div className="epp-site-bar">
          <MapPin size={16} />
          {fixedSite ? (
            <span>Facturas de <strong>{fixedSite}</strong></span>
          ) : (
            <div className="site-tabs" role="group" aria-label="Sede de las facturas">
              {SITES.map((item) => (
                <button key={item} type="button" aria-pressed={site === item} className={`site-tab${site === item ? " active" : ""}`} onClick={() => setPickedSite(item)}>
                  {item}
                  {(openBySite[item] ?? 0) > 0 && (
                    <span className="site-count" title={`${openBySite[item]} factura(s) en proceso`}>{openBySite[item]}</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="stats-grid">
          <StatCard label="En proceso" count={stats.open} tone="gold" icon={<Clock size={16} />} />
          <StatCard label="Falta contrarecibo" count={stats.missingReceipt} tone={stats.missingReceipt ? "gold" : "green"} icon={<CalendarClock size={16} />} />
          <StatCard label="Falta complemento" count={stats.missingComplement} tone={stats.missingComplement ? "gold" : "green"} icon={<BadgeCheck size={16} />} />
          <StatCard
            label={isPeriodClosed(stats.thisWeek) ? "Semana actual cerrada" : "Cerradas esta semana"}
            count={stats.thisWeek.closed}
            tone={isPeriodClosed(stats.thisWeek) ? "green" : "blue"}
            icon={<CheckCircle2 size={16} />}
          />
        </div>
      </PageHeader>

      {error && (
        <div className="error-banner" role="alert">
          {error}
          <button className="text-button" onClick={() => void load()}>Reintentar</button>
        </div>
      )}

      {isSuperAdmin && deletionRequests.length > 0 && (
        <section className="directory-card invoice-deletions" aria-labelledby="invoice-deletions-title">
          <h2 id="invoice-deletions-title"><ShieldAlert size={18} /> Solicitudes de eliminación pendientes ({deletionRequests.length})</h2>
          <ul>
            {deletionRequests.map((item) => {
              const invoice = allInvoices.find((row) => row.id === item.invoice_id);
              const busy = busyId === item.invoice_id;
              return (
                <li key={item.id}>
                  <div>
                    <strong>Factura {item.folio}</strong> · {item.site}
                    {invoice && <> · {formatMoney(invoice.total)} · {INVOICE_STAGE_LABELS[invoice.stage]}</>}
                    <br />
                    <small className="epp-muted">Solicitó {item.requested_by_name ?? "—"} · {formatDateTime(item.requested_at)}</small>
                    <p className="invoice-deletion-reason">Motivo: {item.reason}</p>
                  </div>
                  <div className="invoice-deletion-actions">
                    {busy && <RowBusy />}
                    {invoice && (
                      <button className="icon-button" onClick={() => setDialog({ type: "detail", invoice })} aria-label="Revisar factura" title="Revisar la factura, sus PDF e historial"><Receipt size={16} /></button>
                    )}
                    <button className="button button-neutral" onClick={() => void resolveDeletion(item, false)} disabled={busy}>Rechazar</button>
                    <button className="button button-danger" onClick={() => void resolveDeletion(item, true)} disabled={busy}><Trash2 size={14} /> Aprobar y eliminar</button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="directory-card">
        <div className="invoice-search">
          <div className="invoice-search-row">
            <label className="search-box invoice-search-box">
              <Search size={17} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar folio de factura (5356), folio fiscal, archivo… (también: falta complemento, semana pasada, noviembre, >5000)"
                aria-label="Buscar facturas"
                autoComplete="off"
              />
              {query && <button type="button" onClick={() => setQuery("")} aria-label="Limpiar búsqueda"><X size={15} /></button>}
            </label>
            <FiltersDropdown filters={filters} today={today} onChange={setFilters} />
            <ExportButtons build={listReport} disabled={rows.length === 0} />
          </div>
          {data && (
            <p className="invoice-understood">
              {understood.length ? <>{site} · Mostrando: <strong>{understood.join(" · ")}</strong> — </> : `Todas las facturas de ${site} — `}
              {result.count} factura(s) · {formatMoney(result.total)} · {result.closed} cerrada(s){pending(result) ? ` · ${pending(result)} sin cerrar` : ""}
              {filtering && <> · <button type="button" className="text-button" onClick={() => { setQuery(""); setFilters(EMPTY_FILTERS); }}>Quitar todo</button></>}
            </p>
          )}
          {periodSummary && closingPeriod && (
            <div className={`invoice-period ${isPeriodClosed(periodSummary) ? "invoice-period-closed" : ""}`}>
              {isPeriodClosed(periodSummary) ? <Lock size={15} /> : <CalendarClock size={15} />}
              <span>
                <strong>Cargadas {closingPeriod.label}</strong>: {periodSummary.count} cargada(s) ·{" "}
                {periodSummary.closed} cerrada(s){periodSummary.missingComplement ? ` · ${periodSummary.missingComplement} falta complemento` : ""}
                {" · "}
                {periodSummary.count === 0 ? "sin facturas" : isPeriodClosed(periodSummary) ? <strong>periodo cerrado</strong> : <>faltan <strong>{pending(periodSummary)}</strong> por cerrar</>}
              </span>
            </div>
          )}
        </div>

        {!data ? (
          error ? <p className="epp-empty">No hay datos para mostrar.</p> : <LoadingState label={`Cargando facturas de ${site}…`} rows={6} />
        ) : (
          <div className="table-scroll">
            <table className="employee-table">
              <thead>
                <tr><th>Folio de factura</th><th className="hide-tablet">Fecha factura</th><th className="hide-phone">Total</th><th title="Cuadritos: 1 enviada · 2 firmada · 3 cargada al sistema. Verde = hecho, rojo = pendiente.">Estado <small className="epp-muted">(1 enviada · 2 firmada · 3 al sistema)</small></th><th>Cierre</th><th>Acciones</th></tr>
              </thead>
              <tbody>
                  {rows.map((row) => {
                    const step = invoiceStep(row);
                    return (
                      <tr key={row.id}>
                        <td>
                          <strong>{row.folio}</strong><br />
                          <small className="epp-muted">Cargada {formatDay(uploadedOn(row))}{row.has_text ? "" : " · PDF sin texto"}</small>
                          <small className="epp-muted show-phone">{formatMoney(row.total)}</small>
                        </td>
                        <td className="hide-tablet">{formatDay(row.invoice_date)}</td>
                        <td className="hide-phone"><strong>{formatMoney(row.total)}</strong></td>
                        <td><StageSquares invoice={row} /></td>
                        <td>
                          <div className="invoice-badges">
                            <PaymentBadge invoice={row} />
                            {step !== "cerrada" && <small className="epp-muted">{STEP_TEXT[step]}</small>}
                            {step === "complemento" && row.payment_date && <PaymentDue day={row.payment_date} today={today} />}
                            {pendingDeletion.has(row.id) && (
                              <small className="inline-error" title={`Motivo: ${pendingDeletion.get(row.id)?.reason ?? ""}`}>Eliminación solicitada</small>
                            )}
                          </div>
                        </td>
                        <td className="row-actions invoice-row-actions">
                          <div className="invoice-actions">
                            {canManage && step !== "cerrada" && <div className="invoice-actions-main">{stepButton(row)}</div>}
                            <div className="invoice-actions-tools">
                              {busyId === row.id && <RowBusy />}
                              {step === "cerrada" && <span className="epp-muted invoice-lock" title="Cerrada (con complemento de pago)"><Lock size={14} /></span>}
                              <button className="icon-button" onClick={() => setDialog({ type: "detail", invoice: row })} aria-label="Ver factura" title="Ver factura, contrarecibo, complemento e historial"><Receipt size={16} /></button>
                              <button className="icon-button" onClick={() => void viewPdf(row)} aria-label="Abrir PDF" title="Abrir PDF de la factura"><FileText size={16} /></button>
                              {canManage && canDeleteInvoice(isSuperAdmin) && (
                                <button className="icon-button row-edit" onClick={() => void remove(row)} disabled={busyId === row.id} aria-label="Eliminar factura" title="Eliminar factura (con motivo)">
                                  {busyId === row.id ? <Spinner /> : <Trash2 size={16} />}
                                </button>
                              )}
                              {canManage && !canDeleteInvoice(isSuperAdmin) && (
                                <button
                                  className="icon-button row-edit"
                                  onClick={() => void requestDeletion(row)}
                                  disabled={busyId === row.id || pendingDeletion.has(row.id)}
                                  aria-label="Solicitar eliminación"
                                  title={pendingDeletion.has(row.id) ? "Eliminación ya solicitada: la revisa el Super administrador" : "Solicitar eliminación al Super administrador (con motivo)"}
                                >
                                  {busyId === row.id ? <Spinner /> : <FileX2 size={16} />}
                                </button>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="epp-empty">
                        {invoices.length
                          ? <>Ninguna factura de {site} coincide con la búsqueda. <button type="button" className="text-button" onClick={() => { setQuery(""); setFilters(EMPTY_FILTERS); }}>Ver todas</button></>
                          : canManage ? `Aún no hay facturas de ${site}. Carga la primera con «Cargar factura».` : `Aún no hay facturas de ${site}.`}
                      </td>
                    </tr>
                  )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {dialog?.type === "upload" && (
        <UploadModal
          site={site}
          onClose={() => setDialog(null)}
          onUploaded={(invoice, detected) => {
            // Ya quedó registrada; en la revisión se confirma con «Guardar factura» o se descarta.
            setDialog({ type: "detail", invoice, detected });
            void load();
          }}
        />
      )}
      {dialog?.type === "detail" && (
        <InvoiceModal
          invoice={dialog.invoice}
          detected={dialog.detected}
          onClose={() => setDialog(null)}
          onSave={dialog.detected ? () => {
            notify("success", `Factura ${dialog.invoice.folio} guardada`, "Quedó como enviada (cuadro 1 en verde). El siguiente paso es marcarla firmada.");
            setDialog(null);
          } : undefined}
          onDiscard={dialog.detected && canManage ? () => {
            if (canDeleteInvoice(isSuperAdmin)) {
              void remove(dialog.invoice).then((removed) => {
                if (removed) setDialog({ type: "upload" });
              });
            } else {
              void requestDeletion(dialog.invoice).then((sent) => {
                if (sent) setDialog(null);
              });
            }
          } : undefined}
          discardLabel={canDeleteInvoice(isSuperAdmin) ? undefined : "Solicitar eliminación"}
        />
      )}
      {dialog?.type === "step" && (
        <StepModal
          kind={dialog.kind}
          invoice={dialog.invoice}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            setDialog(null);
            if (dialog.kind === "receipt") {
              notify("success", "Contrarecibo guardado", `Factura ${saved.folio}: coincide con la factura. Pago programado ${saved.payment_date ? formatDay(saved.payment_date) : "—"}; después carga su complemento de pago para cerrarla.`);
            } else if (saved.complement_verified === false) {
              notify("error", `Factura ${saved.folio} cerrada`, "Ojo: el complemento no menciona el UUID de la factura. Revísalo.");
            } else {
              notify("success", `Factura ${saved.folio} cerrada`, saved.complement_verified ? "El complemento coincide con el UUID de la factura." : "No se pudo verificar el UUID (la factura o el complemento no lo traen).");
            }
            void load();
          }}
        />
      )}
    </main>
  );
}

/** Fecha programada de pago (del contrarecibo): resalta si es hoy o ya pasó sin complemento. */
function PaymentDue({ day, today }: { day: string; today: string }) {
  const days = daysUntil(today, day);
  const text = days < 0 ? `Pago programado ${formatDay(day)} · vencido` : days === 0 ? "Pago programado HOY" : `Pago ${formatDay(day)}${days <= 3 ? ` · en ${days} día${days === 1 ? "" : "s"}` : ""}`;
  return days <= 0 ? <small className="inline-error">{text}</small> : <small className="epp-muted">{text}</small>;
}
