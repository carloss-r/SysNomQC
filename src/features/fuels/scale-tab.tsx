"use client";

import { Ban, FlaskConical, Lock, Printer, Scale, Search, Truck, X } from "lucide-react";
import { useMemo, useState } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import {
  CHLORINE_LABELS,
  chlorineState,
  fmt,
  netTons,
  RECEPTION_STATUS_LABELS,
  type FuelReception,
} from "@/lib/fuels";
import { useAuth } from "@/features/auth/auth-provider";
import { ExportButtons } from "@/shared/reports/export-buttons";
import type { Report } from "@/shared/reports/report-export";
import { useNotify } from "@/shared/ui/notice-provider";
import { useDialog } from "@/shared/ui/dialog-provider";
import { InPlantCard, matchPlates } from "./agenda-search";
import { downloadCertificatePdf } from "./certificate-pdf";
import { EmptyRow } from "./empty-state";
import { formatDay, formatTime, parseNumber } from "./format";
import { FUELS_SUBTITLE } from "./suppliers-tab";
import { RowBusy } from "@/shared/ui/loading";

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
  const [plate, setPlate] = useState("");

  const inPlant = useMemo(() => receptions.filter((row) => row.status === "en_planta"), [receptions]);
  const units = useMemo(() => matchPlates(inPlant, plate), [inPlant, plate]);
  // Bitácora del día: tickets cerrados ese día, cancelados ese día y (hoy) los que siguen en planta.
  const log = useMemo(() => {
    const term = query.trim().toLowerCase();
    return receptions
      .filter((row) =>
        row.status === "cerrado" ? row.received_on === day : row.status === "cancelado" ? (row.tare_at ?? row.gross_at).slice(0, 10) === day : day === today,
      )
      .filter((row) => !term || [row.id, row.manifest_folio, row.generator_name, row.product_name, row.plates, row.driver, row.carrier].join(" ").toLowerCase().includes(term))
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

  async function patch(row: FuelReception, body: object, success: string) {
    if (!session) return;
    setBusy(row.id);
    try {
      await requestApi(session, `/api/fuels/receptions/${row.id}`, { method: "PATCH", body: JSON.stringify(body) });
      notify("success", success, `Ticket ${row.id} · ${row.manifest_folio}.`);
      await onChanged();
    } catch (err) {
      notify("error", "No se pudo actualizar el ticket", describeError(err, "Inténtalo de nuevo."));
    } finally {
      setBusy(null);
    }
  }

  async function cancel(row: FuelReception) {
    const reason = await systemDialog.prompt({
      title: `Cancelar ticket ${row.id}`,
      message: "La unidad sale sin descargar.",
      label: "Motivo de la cancelación",
      required: true,
      multiline: true,
      maxLength: 300,
      validate: (value) => (value.length < 3 ? "Escribe al menos 3 caracteres." : null),
      confirmLabel: "Cancelar ticket",
      cancelLabel: "Volver",
      tone: "danger",
    });
    if (reason) void patch(row, { action: "cancel", reason }, "Ticket cancelado");
  }

  async function lab(row: FuelReception) {
    const value = await systemDialog.prompt({
      title: `Cloro del ticket ${row.id}`,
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
    void patch(row, { action: "chlorine", chlorine_pct: parseNumber(value)! }, "Análisis de cloro capturado");
  }

  function buildReport(generatedBy: string): Report {
    return {
      subtitle: FUELS_SUBTITLE,
      title: "Bitácora de báscula",
      info: [["Día", formatDay(day)]],
      summary: [["Tickets cerrados", closed.length], ["Toneladas recibidas", fmt(tons, 3)], ["En planta", log.filter((row) => row.status === "en_planta").length]],
      sections: [
        {
          title: "Bitácora",
          columns: [
            { header: "Ticket", width: 9 },
            { header: "Folio manifiesto", width: 14 },
            { header: "Empresa generadora", width: 30 },
            { header: "Producto", width: 24 },
            { header: "Placas", width: 11 },
            { header: "Peso neto (t)", width: 12, align: "right" },
            { header: "Cloro (%)", width: 9, align: "right" },
            { header: "Hora cierre", width: 10 },
            { header: "Estatus", width: 11 },
          ],
          rows: log.map((row) => [
            row.id, row.manifest_folio, row.generator_name, row.product_name, row.plates, row.net_kg ? fmt(netTons(row), 3) : "—",
            row.chlorine_pct === null ? "—" : fmt(row.chlorine_pct, 2), row.status === "cerrado" ? formatTime(row.tare_at) : "—", RECEPTION_STATUS_LABELS[row.status],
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
      <div className="fuel-inplant sca-exit-panel">
        <div className="sca-exit-head">
          <h2 className="sca-section-title">Unidades en planta <span>{inPlant.length}</span></h2>
          {inPlant.length > 0 && (
            <label className="search-box sca-search-big sca-plate-search">
              <Truck size={17} />
              <input
                value={plate}
                onChange={(e) => setPlate(e.target.value.toUpperCase())}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && units.length === 1 && canOperate) {
                    event.preventDefault();
                    onExit(units[0]!);
                  }
                }}
                placeholder="Buscar por placa"
                aria-label="Buscar unidad por placa"
                autoComplete="off"
              />
              {plate && <button type="button" onClick={() => setPlate("")} aria-label="Limpiar placa"><X size={14} /></button>}
            </label>
          )}
        </div>
        {inPlant.length === 0 ? (
          <p className="sca-exit-empty">No hay unidades en planta. Las entradas se registran en Recepción.</p>
        ) : units.length === 0 ? (
          <p className="sca-exit-empty">Ninguna unidad en planta tiene la placa «{plate}».</p>
        ) : (
          <ul>
            {units.map((row) => (
              <li key={row.id}>
                <InPlantCard
                  row={row}
                  today={today}
                  action={
                    canOperate ? (
                      <div className="epp-actions">
                        {busy === row.id && <RowBusy />}
                        <button className="button button-gold" onClick={() => onExit(row)} disabled={busy === row.id}><Lock size={14} /> Capturar salida</button>
                        <button className="button button-danger-outline" onClick={() => void cancel(row)} disabled={busy === row.id} title="La unidad sale sin descargar"><Ban size={14} /> Cancelar</button>
                      </div>
                    ) : undefined
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="directory-toolbar">
        <h2 className="sca-section-title">Bitácora del día</h2>
        <input type="date" className="epp-select" value={day} max={today} onChange={(e) => setDay(e.target.value || today)} aria-label="Día de la bitácora" />
        <label className="search-box">
          <Search size={15} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ticket, placas, manifiesto, proveedor o chofer" aria-label="Buscar en la bitácora" />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Limpiar búsqueda"><X size={14} /></button>}
        </label>
        <span className="sca-toolbar-meta">{closed.length} {closed.length === 1 ? "cerrado" : "cerrados"} · {fmt(tons, 3)} t</span>
        <ExportButtons className="epp-push" build={buildReport} disabled={log.length === 0} />
      </div>
      <div className="table-scroll">
        <table className="employee-table">
          <thead>
            <tr><th>Ticket</th><th className="hide-phone">Folio manifiesto</th><th>Empresa generadora</th><th className="hide-tablet">Residuo</th><th className="sca-num">Neto (t)</th><th className="hide-phone">Hora cierre</th><th>Estatus</th><th><span className="sr-only">Acciones</span></th></tr>
          </thead>
          <tbody>
            {log.map((row) => {
              const cl = row.status === "cerrado" ? chlorineState(row, receptions, today) : null;
              return (
                <tr key={row.id} className={row.status === "cancelado" ? "epp-inactive" : ""}>
                  <td>
                    <strong>{row.id}</strong>
                    <br /><small className="epp-muted show-phone">{row.manifest_folio}</small>
                  </td>
                  <td className="hide-phone">{row.manifest_folio}</td>
                  <td data-label="Generador"><strong>{row.generator_name}</strong><br /><small className="epp-muted"><span className="sca-mono">{row.plates}</span> · {row.driver}</small></td>
                  <td className="hide-tablet">
                    {row.product_name}
                    {cl && cl !== "ok" && <><br /><span className={`fuel-cl fuel-cl-${cl}`}>{cl === "sin_analisis" ? CHLORINE_LABELS[cl] : `Cl ${fmt(row.chlorine_pct, 2)} % · ${CHLORINE_LABELS[cl]}`}</span></>}
                  </td>
                  <td className="sca-num" data-label="Neto (t)">{row.net_kg ? <strong>{fmt(netTons(row), 3)}</strong> : <span className="epp-muted">Bruto {fmt(row.gross_kg / 1000, 3)}</span>}</td>
                  <td className="hide-phone">{row.status === "cerrado" ? formatTime(row.tare_at) : "—"}</td>
                  <td data-label="Estatus">
                    <span className={`fuel-sched fuel-sched-${row.status === "cerrado" ? "recibido" : row.status}`}>{RECEPTION_STATUS_LABELS[row.status]}</span>
                    {row.cancel_reason && <><br /><small className="epp-muted">{row.cancel_reason}</small></>}
                  </td>
                  <td className="row-actions">
                    <div className="epp-actions">
                      {busy === row.id && <RowBusy />}
                      {row.status === "en_planta" && canOperate && <button className="button button-gold" onClick={() => onExit(row)}><Lock size={14} /> Tara</button>}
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
