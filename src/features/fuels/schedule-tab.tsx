"use client";

import { Ban, CalendarClock, CalendarX2, FileDown } from "lucide-react";
import { useMemo, useState } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import { fmt, SCHEDULE_STATUS_LABELS, scheduleFolio, type FuelProduct, type FuelSchedule, type FuelSupplier } from "@/lib/fuels";
import { useAuth } from "@/features/auth/auth-provider";
import { ExportButtons } from "@/shared/reports/export-buttons";
import type { Report } from "@/shared/reports/report-export";
import { useNotify } from "@/shared/ui/notice-provider";
import { useDialog } from "@/shared/ui/dialog-provider";
import { EmptyRow } from "./empty-state";
import { formatDay } from "./format";
import { FUELS_SUBTITLE } from "./suppliers-tab";
import { BusyLabel } from "@/shared/ui/loading";

export function ScheduleTab({
  today,
  schedule,
  suppliers,
  products,
  canEdit,
  onChanged,
  onReschedule,
  onFolio,
}: {
  today: string;
  schedule: FuelSchedule[];
  suppliers: FuelSupplier[];
  products: Map<number, FuelProduct>;
  canEdit: boolean;
  onChanged: () => Promise<void>;
  onReschedule: (row: FuelSchedule) => void;
  onFolio: (row: FuelSchedule) => void;
}) {
  const { session } = useAuth();
  const notify = useNotify();
  const systemDialog = useDialog();
  const [day, setDay] = useState(today);
  const [upcoming, setUpcoming] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const supplierName = useMemo(() => new Map(suppliers.map((item) => [item.id, item.business_name])), [suppliers]);

  const rows = useMemo(
    () =>
      schedule
        .filter((row) => (upcoming ? row.scheduled_on >= today && row.status !== "cancelado" : row.scheduled_on === day))
        .sort((a, b) => a.scheduled_on.localeCompare(b.scheduled_on) || a.id - b.id),
    [schedule, upcoming, day, today],
  );
  const totalTons = rows.filter((row) => row.status !== "cancelado").reduce((sum, row) => sum + row.estimated_tons, 0);

  async function cancel(row: FuelSchedule) {
    if (!session) return;
    const reason = await systemDialog.prompt({
      title: "Cancelar recepción",
      message: `${scheduleFolio(row.id)} · ${supplierName.get(row.supplier_id) ?? "Proveedor"} · ${formatDay(row.scheduled_on)}`,
      label: "Motivo de la cancelación",
      required: true,
      multiline: true,
      maxLength: 300,
      validate: (value) => (value.length < 3 ? "Escribe al menos 3 caracteres." : null),
      confirmLabel: "Cancelar recepción",
      cancelLabel: "Volver",
      tone: "danger",
    });
    if (!reason) return;
    setBusy(row.id);
    try {
      await requestApi(session, `/api/fuels/schedule/${row.id}`, { method: "PATCH", body: JSON.stringify({ action: "cancel", reason }) });
      notify("success", "Recepción cancelada", `${supplierName.get(row.supplier_id)} · ${formatDay(row.scheduled_on)}.`);
      await onChanged();
    } catch (err) {
      notify("error", "No se pudo cancelar", describeError(err, "Inténtalo de nuevo."));
    } finally {
      setBusy(null);
    }
  }

  /** Agenda de recepción diaria para báscula. */
  function buildReport(generatedBy: string): Report {
    const period = upcoming ? `Desde ${formatDay(today)}` : formatDay(day);
    return {
      subtitle: FUELS_SUBTITLE,
      title: "Agenda de recepción para báscula",
      info: [["Fecha", period]],
      summary: [["Unidades", rows.filter((row) => row.status !== "cancelado").length], ["Toneladas estimadas", fmt(totalTons, 2)]],
      sections: [
        {
          title: "Agenda",
          columns: [
            { header: "Folio", width: 13 },
            { header: "Fecha", width: 12 },
            { header: "Proveedor (generador)", width: 34 },
            { header: "Producto", width: 28 },
            { header: "Estimado (t)", width: 12, align: "right" },
            { header: "Estatus", width: 12 },
            { header: "Notas", width: 24 },
          ],
          rows: rows.map((row) => [
            scheduleFolio(row.id), `${formatDay(row.scheduled_on)}${row.original_date ? ` (orig. ${formatDay(row.original_date)})` : ""}`, supplierName.get(row.supplier_id) ?? "—", products.get(row.product_id)?.name ?? "—",
            fmt(row.estimated_tons, 2), SCHEDULE_STATUS_LABELS[row.status], [row.status_note, row.reschedule_note ? `Reprogramada: ${row.reschedule_note}` : "", row.notes].filter(Boolean).join(" · "),
          ]),
          empty: "Sin recepciones programadas.",
        },
      ],
      generatedBy,
      fileName: `Agenda_bascula_${upcoming ? "proximas" : day}`,
    };
  }

  return (
    <>
      <div className="directory-toolbar">
        <div className="site-tabs" role="tablist">
          <button role="tab" aria-selected={!upcoming} className={`site-tab${!upcoming ? " active" : ""}`} onClick={() => setUpcoming(false)}>Agenda del día</button>
          <button role="tab" aria-selected={upcoming} className={`site-tab${upcoming ? " active" : ""}`} onClick={() => setUpcoming(true)}>Próximas</button>
        </div>
        {!upcoming && <input type="date" className="epp-select" value={day} onChange={(e) => setDay(e.target.value || today)} aria-label="Día de la agenda" />}
        <span className="sca-toolbar-meta">{rows.length} {rows.length === 1 ? "recepción" : "recepciones"} · {fmt(totalTons, 2)} t estimadas</span>
        <ExportButtons className="epp-push" build={buildReport} disabled={rows.length === 0} />
      </div>
      <div className="table-scroll">
        <table className="employee-table">
          <thead>
            <tr><th>Folio · fecha</th><th>Proveedor</th><th className="hide-phone">Residuo</th><th className="hide-tablet">Notas</th><th className="sca-num">Estimado</th><th>Estatus</th><th><span className="sr-only">Acciones</span></th></tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className={row.status === "cancelado" ? "epp-inactive" : ""}>
                <td>
                  <strong className="sca-code">{scheduleFolio(row.id)}</strong><br />
                  <small className="epp-muted">{formatDay(row.scheduled_on)}</small>
                  {row.original_date && <><br /><small className="sca-moved" title={row.reschedule_note ?? undefined}>Reprogramada · orig. {formatDay(row.original_date)}</small></>}
                </td>
                <td data-label="Proveedor"><strong>{supplierName.get(row.supplier_id) ?? "—"}</strong><br /><small className="epp-muted"><span className="show-phone-inline">{products.get(row.product_id)?.name ?? "—"} · </span>{row.created_by_name ?? ""}</small></td>
                <td className="hide-phone">{products.get(row.product_id)?.name ?? "—"}</td>
                <td className="hide-tablet"><small>{row.notes ?? "—"}</small></td>
                <td className="sca-num" data-label="Estimado">{fmt(row.estimated_tons, 2)} t</td>
                <td data-label="Estatus">
                  <span className={`fuel-sched fuel-sched-${row.status}`}>{SCHEDULE_STATUS_LABELS[row.status]}</span>
                  {row.status_note && <><br /><small className="epp-muted">{row.status_note}</small></>}
                </td>
                <td className="row-actions">
                  <div className="epp-actions">
                    <button className="button button-outline" onClick={() => onFolio(row)} title="Descargar el folio en PDF"><FileDown size={14} /> Folio</button>
                    {canEdit && row.status === "programado" && (
                      <>
                        <button className="button button-outline" onClick={() => onReschedule(row)} disabled={busy === row.id}><CalendarClock size={14} /> Reprogramar</button>
                        <button className="button button-danger-outline" onClick={() => void cancel(row)} disabled={busy === row.id}>{busy === row.id ? <BusyLabel>Cancelando…</BusyLabel> : <><Ban size={14} /> Cancelar</>}</button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <EmptyRow colSpan={7} icon={CalendarX2} title={upcoming ? "Sin recepciones próximas" : "Agenda libre"}>
                {upcoming ? "No hay recepciones programadas a partir de hoy." : `No hay recepciones programadas el ${formatDay(day)}.`}
              </EmptyRow>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
