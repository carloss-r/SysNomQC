"use client";

import { CalendarClock, CalendarX2, Search, Truck, X } from "lucide-react";
import { useMemo, useState } from "react";
import { fmt, plantDayOf, RECEPTION_STATUS_LABELS, type FuelProduct, type FuelReception, type FuelSchedule, type FuelSupplier } from "@/lib/fuels";
import { AGENDA_FILTERS, AgendaList, filterAgenda, InPlantCard, receivableAgenda, type AgendaFilter } from "./agenda-search";
import { formatTime } from "./format";

/**
 * Recepción: cargas de la agenda que pueden llegar hoy (incluidas las atrasadas hasta 7 días),
 * con buscador por proveedor, residuo, número de agenda o notas, y las entradas registradas hoy.
 */
export function ReceptionTab({
  today,
  schedule,
  receptions,
  suppliers,
  products,
  canOperate,
  canSchedule,
  onReceive,
  onReschedule,
}: {
  today: string;
  schedule: FuelSchedule[];
  receptions: FuelReception[];
  suppliers: FuelSupplier[];
  products: Map<number, FuelProduct>;
  canOperate: boolean;
  canSchedule: boolean;
  onReceive: (row: FuelSchedule) => void;
  onReschedule: (row: FuelSchedule) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<AgendaFilter>("todas");
  const supplierById = useMemo(() => new Map(suppliers.map((item) => [item.id, item])), [suppliers]);
  const agenda = useMemo(() => receivableAgenda(schedule, today), [schedule, today]);
  const rows = useMemo(() => filterAgenda(agenda, { query, filter, today, suppliers: supplierById, products }), [agenda, query, filter, today, supplierById, products]);
  const lateCount = agenda.filter((row) => row.scheduled_on < today).length;
  const entries = useMemo(
    () => receptions.filter((row) => row.status !== "cancelado" && plantDayOf(row.gross_at) === today).sort((a, b) => b.id - a.id),
    [receptions, today],
  );

  return (
    <>
      <div className="directory-toolbar">
        <h2 className="sca-section-title">Por recibir <span>{agenda.length}</span></h2>
        <label className="search-box sca-search-grow">
          <Search size={15} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Folio PRG, proveedor, material, toneladas o notas" aria-label="Buscar en la agenda" />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Limpiar búsqueda"><X size={14} /></button>}
        </label>
        <div className="site-tabs" role="tablist" aria-label="Fecha programada">
          {AGENDA_FILTERS.map((item) => (
            <button key={item.key} type="button" role="tab" aria-selected={filter === item.key} className={`site-tab${filter === item.key ? " active" : ""}`} onClick={() => setFilter(item.key)}>
              {item.label}
              {item.key === "atrasadas" && lateCount > 0 && <span className="site-tab-count">{lateCount}</span>}
            </button>
          ))}
        </div>
      </div>
      <div className="sca-agenda-wrap">
        {rows.length > 0 ? (
          <AgendaList
            rows={rows}
            today={today}
            suppliers={supplierById}
            products={products}
            onPick={(row) => canOperate && onReceive(row)}
            action={(row) =>
              canOperate || canSchedule ? (
                <div className="epp-actions" onClick={(event) => event.stopPropagation()}>
                  {canSchedule && (
                    <button type="button" className="button button-outline" onClick={() => onReschedule(row)} title="Nueva fecha y motivo">
                      <CalendarClock size={14} /> Reprogramar
                    </button>
                  )}
                  {canOperate && (
                    <button type="button" className="button button-gold" onClick={() => onReceive(row)}>
                      <Truck size={14} /> Recibir
                    </button>
                  )}
                </div>
              ) : null
            }
          />
        ) : (
          <div className="sca-empty-block">
            <CalendarX2 size={22} aria-hidden="true" />
            <strong>{agenda.length === 0 ? "Sin cargas por recibir" : "Sin coincidencias"}</strong>
            <span>{agenda.length === 0 ? "No hay recepciones programadas para hoy ni atrasadas." : "Ninguna carga coincide con la búsqueda."}</span>
          </div>
        )}
      </div>

      {entries.length > 0 && (
        <div className="fuel-inplant">
          <h2 className="sca-section-title">Llegadas de hoy <span>{entries.length}</span></h2>
          <ul>
            {entries.map((row) => (
              <li key={row.id}>
                <InPlantCard
                  row={row}
                  today={today}
                  action={
                    <span className={`fuel-sched fuel-sched-${row.status === "cerrado" ? "recibido" : row.status}`} title={row.reject_reason ?? undefined}>
                      {row.status === "cerrado" ? `Cerrado ${formatTime(row.tare_at)} · ${fmt((row.net_kg ?? 0) / 1000, 2)} t` : RECEPTION_STATUS_LABELS[row.status]}
                    </span>
                  }
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
