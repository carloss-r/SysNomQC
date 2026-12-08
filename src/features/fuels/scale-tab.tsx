"use client";

import { FlaskConical, Lock, Printer, Scale, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import {
  CHLORINE_LABELS,
  chlorineState,
  fmt,
  money,
  netTons,
  plantDayOf,
  RECEPTION_STATUS_LABELS,
  scheduleFolio,
  SCHEME_LABELS,
  ticketFolio,
  type FuelReception,
} from "@/lib/fuels";
import { useAuth } from "@/features/auth/auth-provider";
import { ExportButtons } from "@/shared/reports/export-buttons";
import type { Report } from "@/shared/reports/report-export";
import { useNotify } from "@/shared/ui/notice-provider";
import { useDialog } from "@/shared/ui/dialog-provider";
import { RowBusy } from "@/shared/ui/loading";
import { searchKey } from "./agenda-search";
import { downloadCertificatePdf } from "./certificate-pdf";
import { EmptyRow } from "./empty-state";
import { formatDay, formatTime, parseNumber } from "./format";
import { FUELS_SUBTITLE } from "./suppliers-tab";
import { UnitsPanel } from "./units-panel";

/** Día de la bitácora en que cuenta cada ticket. */
const logDay = (row: FuelReception) => (row.status === "cerrado" && row.received_on ? row.received_on : plantDayOf(row.tare_at ?? row.gross_at));

export function ScaleTab({
  today,
  receptions,
  canOperate,
  canLab,
  onExit,
  onChanged,
}: {
  today: string;
  receptions: FuelReception[];
  canOperate: boolean;
  canLab: boolean;
  onExit: (reception: FuelReception) => void;
  onChanged: () => Promise<void>;
}) {
  const { session, access } = useAuth();
  const notify = useNotify();
  const systemDialog = useDialog();
  const [day, setDay] = useState(today);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<number | null>(null);

  const ready = useMemo(() => receptions.filter((row) => row.status === "descargado"), [receptions]);
  // Bitácora del día: lo que se cerró, rechazó o canceló ese día y (hoy) lo que sigue en planta.
  const log = useMemo(() => {
    return receptions
      .filter((row) => (row.status === "en_planta" || row.status === "descargado" ? day === today : logDay(row) === day))
      .filter((row) => {
        if (!query.trim()) return true;
        const text = searchKey([ticketFolio(row.id), row.schedule_id ? scheduleFolio(row.schedule_id) : "", row.generator_name, row.product_name, row.plates, row.driver, row.carrier].join(" "));
        return searchKey(query).split(/\s+/).every((word) => text.includes(word));
      })
      .sort((a, b) => b.id - a.id);
  }, [receptions, day, today, query]);
  const closed = log.filter((row) => row.status === "cerrado");
  const tons = closed.reduce((sum, row) => sum + netTons(row), 0);

  async function certificate(row: FuelReception) {
    try {
      await downloadCertificatePdf(row, chlorineState(row, receptions, today), access?.full_name || access?.email || "SysNomQC");
    } catch (err) {
      console.error("No se pudo generar el certificado:", err);
      notify("error", "No se pudo generar el certificado", "Inténtalo de nuevo.");
    }
  }

  async function lab(row: FuelReception) {
    if (!session) return;
    const value = await systemDialog.prompt({
      title: `Cloro del ${ticketFolio(row.id)}`,
      message: "Porcentaje de cloro del embarque según laboratorio. Solo se captura una vez.",
      label: "Cloro (%)",
      placeholder: "0.57",
      inputMode: "decimal",
      required: true,
      maxLength: 10,
      validate: (text) => {
        const pct = parseNumber(text);
        return pct === null || pct < 0 || pct > 100 ? "Escribe el porcentaje de cloro, por ejemplo 0.57." : null;
      },
      confirmLabel: "Guardar análisis",
    });
    if (value === null) return;
    setBusy(row.id);
    try {
      await requestApi(session, `/api/fuels/receptions/${row.id}`, { method: "PATCH", body: JSON.stringify({ action: "chlorine", chlorine_pct: parseNumber(value)! }) });
      notify("success", "Análisis de cloro capturado", `${ticketFolio(row.id)} · ${row.plates}.`);
      await onChanged();
    } catch (err) {
      notify("error", "No se pudo guardar el análisis", describeError(err, "Inténtalo de nuevo."));
    } finally {
      setBusy(null);
    }
  }

  function buildReport(generatedBy: string): Report {
    return {
      subtitle: FUELS_SUBTITLE,
      title: "Bitácora de báscula",
      info: [["Día", formatDay(day)]],
      summary: [
        ["Tickets cerrados", closed.length],
        ["Toneladas recibidas", fmt(tons, 3)],
        ["Rechazadas", log.filter((row) => row.status === "rechazado").length],
      ],
      sections: [
        {
          title: "Bitácora",
          columns: [
            { header: "Ticket", width: 12 },
            { header: "Programación", width: 12 },
            { header: "Proveedor", width: 28 },
            { header: "Material", width: 22 },
            { header: "Placas", width: 11 },
            { header: "Tipo de valor", width: 12 },
            { header: "Total (kg)", width: 11, align: "right" },
            { header: "Tara (kg)", width: 11, align: "right" },
            { header: "Neto (t)", width: 10, align: "right" },
            { header: "Estatus", width: 12 },
          ],
          rows: log.map((row) => [
            ticketFolio(row.id),
            row.schedule_id ? scheduleFolio(row.schedule_id) : "—",
            row.generator_name,
            row.product_name,
            row.plates,
            row.scheme ? SCHEME_LABELS[row.scheme] : "—",
            row.gross_kg === null ? "—" : fmt(row.gross_kg, 0),
            row.tare_kg === null ? "—" : fmt(row.tare_kg, 0),
            row.net_kg ? fmt(netTons(row), 3) : "—",
            row.status === "rechazado" ? `Rechazado: ${row.reject_reason ?? ""}` : RECEPTION_STATUS_LABELS[row.status],
          ]),
          empty: "Sin movimientos ese día.",
        },
      ],
      generatedBy,
      fileName: `Bitacora_bascula_${day}`,
    };
  }

  return (
    <>
      <UnitsPanel
        title="Descargadas · esperan báscula"
        units={ready}
        today={today}
        canOperate={canOperate}
        empty="No hay unidades descargadas esperando báscula. La descarga se autoriza en Descarga."
        actionLabel="Capturar ticket"
        actionIcon={Lock}
        onAction={onExit}
        onChanged={onChanged}
      />

      <div className="directory-toolbar">
        <h2 className="sca-section-title">Bitácora del día</h2>
        <input type="date" className="epp-select" value={day} max={today} onChange={(e) => setDay(e.target.value || today)} aria-label="Día de la bitácora" />
        <label className="search-box">
          <Search size={15} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Folio, placas, proveedor o chofer" aria-label="Buscar en la bitácora" />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Limpiar búsqueda"><X size={14} /></button>}
        </label>
        <span className="sca-toolbar-meta">{closed.length} {closed.length === 1 ? "cerrado" : "cerrados"} · {fmt(tons, 3)} t</span>
        <ExportButtons className="epp-push" build={buildReport} disabled={log.length === 0} />
      </div>
      <div className="table-scroll">
        <table className="employee-table">
          <thead>
            <tr>
              <th>Ticket</th>
              <th>Proveedor</th>
              <th className="hide-tablet">Material</th>
              <th className="hide-phone">Tipo de valor</th>
              <th className="sca-num hide-phone">Total / tara (kg)</th>
              <th className="sca-num">Neto (t)</th>
              <th>Estatus</th>
              <th><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {log.map((row) => {
              const cl = row.status === "cerrado" ? chlorineState(row, receptions, today) : null;
              const muted = row.status === "cancelado" || row.status === "rechazado";
              return (
                <tr key={row.id} className={muted ? "epp-inactive" : ""}>
                  <td>
                    <strong className="sca-code">{ticketFolio(row.id)}</strong>
                    {row.schedule_id && <><br /><small className="epp-muted sca-mono">{scheduleFolio(row.schedule_id)}</small></>}
                  </td>
                  <td data-label="Proveedor"><strong>{row.generator_name}</strong><br /><small className="epp-muted"><span className="sca-mono">{row.plates}</span> · {row.driver}</small></td>
                  <td className="hide-tablet">
                    {row.product_name}
                    {cl && cl !== "ok" && <><br /><span className={`fuel-cl fuel-cl-${cl}`}>{cl === "sin_analisis" ? CHLORINE_LABELS[cl] : `Cl ${fmt(row.chlorine_pct, 2)} % · ${CHLORINE_LABELS[cl]}`}</span></>}
                  </td>
                  <td className="hide-phone">
                    {row.scheme ? <span className={`fuel-scheme fuel-scheme-${row.scheme}`}>{SCHEME_LABELS[row.scheme]}</span> : "—"}
                    {row.rate_per_ton ? <><br /><small className="epp-muted">{money(row.rate_per_ton)}/t{row.subtotal ? ` · ${money(row.subtotal)}` : ""}</small></> : null}
                  </td>
                  <td className="sca-num hide-phone">{row.gross_kg === null ? "—" : `${fmt(row.gross_kg, 0)} / ${fmt(row.tare_kg, 0)}`}</td>
                  <td className="sca-num" data-label="Neto (t)">{row.net_kg ? <strong>{fmt(netTons(row), 3)}</strong> : "—"}</td>
                  <td data-label="Estatus">
                    <span className={`fuel-sched fuel-sched-${row.status === "cerrado" ? "recibido" : row.status}`}>{RECEPTION_STATUS_LABELS[row.status]}</span>
                    {row.status === "cerrado" && <><br /><small className="epp-muted">{formatTime(row.tare_at)}</small></>}
                    {(row.reject_reason || row.cancel_reason) && <><br /><small className="epp-muted">{row.reject_reason ?? row.cancel_reason}</small></>}
                  </td>
                  <td className="row-actions">
                    <div className="epp-actions">
                      {busy === row.id && <RowBusy />}
                      {row.status === "descargado" && canOperate && <button className="button button-gold" onClick={() => onExit(row)}><Lock size={14} /> Báscula</button>}
                      {cl === "sin_analisis" && canLab && <button className="button button-outline" onClick={() => void lab(row)} disabled={busy === row.id} title="Capturar cloro de laboratorio"><FlaskConical size={14} /> Cloro</button>}
                      {row.status === "cerrado" && (
                        <button className="button button-outline" onClick={() => void certificate(row)} title="Imprimir certificado de recepción">
                          <Printer size={14} /> Certificado
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {log.length === 0 && (
              <EmptyRow colSpan={8} icon={Scale} title={query ? "Sin coincidencias" : "Sin movimientos"}>
                {query ? "Ningún ticket coincide con la búsqueda." : `No hay movimientos de báscula el ${formatDay(day)}.`}
              </EmptyRow>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
