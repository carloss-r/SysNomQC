"use client";

import { CalendarClock, ChevronRight, History, Truck } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { fmt, plantDayOf, plateKey, scheduleFolio, SCHEME_LABELS,
  VALIDATION_LABELS, ticketFolio, type FuelProduct, type FuelReception, type FuelSchedule, type FuelSupplier } from "@/lib/fuels";
import { addDays, formatDay, formatTime } from "./format";

// ---------------------------------------------------------------------------
// Búsqueda de recepciones de la agenda (Recepción) y de unidades en planta (Báscula · salida).
// Un proveedor puede tener muchas cargas iguales (mismo residuo): se agrupan por proveedor y residuo,
// y cada carga se distingue por su número de agenda, fecha, toneladas estimadas y notas.
// ---------------------------------------------------------------------------

/** Texto comparable: minúsculas y sin acentos. */
export const searchKey = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Cada palabra de la búsqueda debe aparecer en el texto ("cemex llantas 12" encuentra la carga #12 de llantas de Cemex). */
export function matchesAll(haystack: string, query: string) {
  const words = searchKey(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = searchKey(haystack);
  return words.every((word) => text.includes(word));
}

export type AgendaFilter = "todas" | "hoy" | "atrasadas";

/** Agenda que puede recibir báscula: programada hoy o con hasta 7 días de atraso (misma regla que la base). */
export function receivableAgenda(schedule: FuelSchedule[], today: string) {
  const oldest = addDays(today, -7);
  return schedule.filter((row) => row.status === "programado" && row.scheduled_on <= today && row.scheduled_on >= oldest);
}

export function filterAgenda(
  rows: FuelSchedule[],
  { query, filter, today, suppliers, products }: { query: string; filter: AgendaFilter; today: string; suppliers: Map<number, FuelSupplier>; products: Map<number, FuelProduct> },
) {
  return rows
    .filter((row) => (filter === "hoy" ? row.scheduled_on === today : filter === "atrasadas" ? row.scheduled_on < today : true))
    .filter((row) => {
      const supplier = suppliers.get(row.supplier_id);
      const product = products.get(row.product_id);
      return matchesAll(
        [scheduleFolio(row.id), row.id, supplier?.business_name, supplier?.rfc, product?.name, formatDay(row.scheduled_on), fmt(row.estimated_tons, 1), row.notes, row.created_by_name].join(" "),
        query,
      );
    })
    .sort((a, b) => {
      const sa = suppliers.get(a.supplier_id)?.business_name ?? "";
      const sb = suppliers.get(b.supplier_id)?.business_name ?? "";
      const pa = products.get(a.product_id)?.name ?? "";
      const pb = products.get(b.product_id)?.name ?? "";
      return sa.localeCompare(sb, "es-MX") || pa.localeCompare(pb, "es-MX") || a.scheduled_on.localeCompare(b.scheduled_on) || a.id - b.id;
    });
}

/** Lista de la agenda agrupada por proveedor y residuo. action: botón de cada carga (en la pantalla) o flecha (en la ventana). */
export function AgendaList({
  rows,
  today,
  suppliers,
  products,
  selectedId,
  activeId,
  onPick,
  action,
}: {
  rows: FuelSchedule[];
  today: string;
  suppliers: Map<number, FuelSupplier>;
  products: Map<number, FuelProduct>;
  selectedId?: number | null;
  activeId?: number | null;
  onPick: (row: FuelSchedule) => void;
  action?: (row: FuelSchedule) => ReactNode;
}) {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(`${row.supplier_id}-${row.product_id}`, (counts.get(`${row.supplier_id}-${row.product_id}`) ?? 0) + 1);
  const groupOf = (row: FuelSchedule) => `${row.supplier_id}-${row.product_id}`;
  return (
    <ul className="sca-agenda-list" role="listbox" aria-label="Recepciones de la agenda">
      {rows.map((row, index) => {
        const group = groupOf(row);
        // Encabezado al empezar cada grupo proveedor + residuo (la lista ya viene ordenada así).
        const header = index === 0 || groupOf(rows[index - 1]!) !== group;
        const supplier = suppliers.get(row.supplier_id);
        const product = products.get(row.product_id);
        const late = row.scheduled_on < today;
        return (
          <Fragment key={row.id}>
            {header && (
              <li className="sca-agenda-group" role="presentation">
                <strong>{supplier?.business_name ?? "Proveedor"}</strong>
                <span>{product?.name ?? "Residuo"}</span>
                <em>{counts.get(group)} {counts.get(group) === 1 ? "carga" : "cargas"}</em>
              </li>
            )}
            <li
              role="option"
              aria-selected={selectedId === row.id}
              className={`sca-agenda-item${selectedId === row.id ? " selected" : ""}${activeId === row.id ? " active" : ""}`}
              onClick={() => onPick(row)}
              data-agenda-id={row.id}
            >
              <span className="sca-agenda-no" title="Folio de programación">{scheduleFolio(row.id)}</span>
              <span className="sca-agenda-text">
                <span className="sca-agenda-meta">
                  <span className={`sca-agenda-day${late ? " late" : ""}`}><CalendarClock size={13} /> {late ? `Atrasada · ${formatDay(row.scheduled_on)}` : "Hoy"}</span>
                  <span>≈ {fmt(row.estimated_tons, 1)} t</span>
                  {row.original_date && (
                    <span className="sca-agenda-moved" title={row.reschedule_note ?? undefined}>
                      <History size={12} /> Reprogramada (original {formatDay(row.original_date)})
                    </span>
                  )}
                  {row.created_by_name && <span className="hide-phone">Programó {row.created_by_name}</span>}
                </span>
                {row.notes && <small>{row.notes}</small>}
              </span>
              {action ? action(row) : <ChevronRight size={16} aria-hidden="true" />}
            </li>
          </Fragment>
        );
      })}
    </ul>
  );
}

export const AGENDA_FILTERS: { key: AgendaFilter; label: string }[] = [
  { key: "todas", label: "Todas" },
  { key: "hoy", label: "Hoy" },
  { key: "atrasadas", label: "Atrasadas" },
];

/** Ticket abierto: la unidad sigue en planta (por descargar o esperando báscula). */
export const isOpenTicket = (row: Pick<FuelReception, "status">) => row.status === "en_planta" || row.status === "validado" || row.status === "descargado";

/** Unidades en planta cuya placa coincide (sin importar espacios ni guiones). Con la placa vacía, todas. */
export function matchPlates(inPlant: FuelReception[], plate: string) {
  const key = plateKey(plate);
  const rows = key ? inPlant.filter((row) => plateKey(row.plates).includes(key)) : inPlant;
  // Primero las que empiezan con lo escrito; luego por placa.
  return [...rows].sort((a, b) => Number(plateKey(b.plates).startsWith(key)) - Number(plateKey(a.plates).startsWith(key)) || a.plates.localeCompare(b.plates));
}

/** Tarjeta de una unidad en planta: placa grande y los datos de su carga. */
export function InPlantCard({ row, today, active, onPick, action }: { row: FuelReception; today: string; active?: boolean; onPick?: () => void; action?: ReactNode }) {
  const day = plantDayOf(row.gross_at);
  return (
    <div className={`sca-unit${active ? " active" : ""}${onPick ? " pickable" : ""}`} onClick={onPick}>
      <span className="sca-plate" aria-label={`Placas ${row.plates}`}><Truck size={15} aria-hidden="true" /> {row.plates}</span>
      <span className="sca-unit-text">
        <strong>{row.generator_name}</strong>
        <small>{row.product_name} · {ticketFolio(row.id)}{row.schedule_id ? ` · ${scheduleFolio(row.schedule_id)}` : ""}</small>
        <small>
          {row.driver}{row.vehicle ? ` · ${row.vehicle}` : ""} · llegó {formatTime(row.gross_at)}
          {day !== today ? ` del ${formatDay(day)}` : ""}
        </small>
        {row.load_level && (
          <small>
            <span className={`fuel-level fuel-level-${row.load_level}`}>Carga {VALIDATION_LABELS[row.load_level].toLowerCase()}</span>{" "}
            {row.scheme ? `${SCHEME_LABELS[row.scheme]}${row.rate_per_ton ? ` · $${fmt(row.rate_per_ton, 0)}/t` : ""}` : ""}
          </small>
        )}
      </span>
      {action}
    </div>
  );
}
