"use client";

import { ArrowLeft, Lock, Scale, Search, Truck, X } from "lucide-react";
import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import { fmt, plateKey, type FuelProduct, type FuelReception, type FuelSchedule, type FuelSupplier } from "@/lib/fuels";
import { useAuth } from "@/features/auth/auth-provider";
import { Field } from "@/shared/ui/field";
import { useNotify } from "@/shared/ui/notice-provider";
import { BusyLabel } from "@/shared/ui/loading";
import { AGENDA_FILTERS, AgendaList, filterAgenda, InPlantCard, matchPlates, receivableAgenda, type AgendaFilter } from "./agenda-search";
import { formatDateTime, formatDay, parseNumber } from "./format";

const DEFAULT_DESTINATION = "Horno de clínker (coprocesamiento)";

function Backdrop({ busy, onClose, children }: { busy: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      {children}
    </div>
  );
}

/** Mueve la selección con flechas dentro de una lista y la mantiene a la vista. */
function useListKeys<T extends { id: number }>(rows: T[], onPick: (row: T) => void) {
  const [activeId, setActiveId] = useState<number | null>(null);
  const active = rows.find((row) => row.id === activeId) ?? rows[0] ?? null;
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!rows.length) return;
    const index = active ? rows.indexOf(active) : -1;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = rows[Math.min(Math.max(index + (event.key === "ArrowDown" ? 1 : -1), 0), rows.length - 1)]!;
      setActiveId(next.id);
      document.querySelector(`[data-agenda-id="${next.id}"], [data-unit-id="${next.id}"]`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (active) onPick(active);
    }
  }
  return { activeId: active?.id ?? null, onKeyDown, reset: () => setActiveId(null) };
}

// ---------------------------------------------------------------------------
// Recepción · Capturar entrada (peso bruto)
// Paso 1: buscar la carga en la agenda. Paso 2: unidad (placas, chofer) y peso bruto.
// ---------------------------------------------------------------------------
export function EntryModal({
  today,
  schedule,
  receptions,
  suppliers,
  products,
  initialScheduleId,
  onClose,
  onSaved,
}: {
  today: string;
  schedule: FuelSchedule[];
  receptions: FuelReception[];
  suppliers: FuelSupplier[];
  products: Map<number, FuelProduct>;
  initialScheduleId?: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { session } = useAuth();
  const notify = useNotify();
  const supplierById = useMemo(() => new Map(suppliers.map((item) => [item.id, item])), [suppliers]);
  const agenda = useMemo(() => receivableAgenda(schedule, today), [schedule, today]);
  const [scheduleId, setScheduleId] = useState<number | null>(() =>
    initialScheduleId && agenda.some((row) => row.id === initialScheduleId) ? initialScheduleId : agenda.length === 1 ? agenda[0]!.id : null,
  );
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<AgendaFilter>("todas");
  const [form, setForm] = useState({ manifest_folio: "", plates: "", driver: "", vehicle: "", carrier: "", destination: DEFAULT_DESTINATION, gross_kg: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = agenda.find((row) => row.id === scheduleId) ?? null;
  const supplier = selected ? supplierById.get(selected.supplier_id) : undefined;
  const product = selected ? products.get(selected.product_id) : undefined;
  const rows = useMemo(() => filterAgenda(agenda, { query, filter, today, suppliers: supplierById, products }), [agenda, query, filter, today, supplierById, products]);
  const pick = (row: FuelSchedule) => {
    setScheduleId(row.id);
    setError("");
  };
  const keys = useListKeys(rows, pick);
  const gross = parseNumber(form.gross_kg);
  const plateInPlant = form.plates.trim()
    ? receptions.find((row) => row.status === "en_planta" && plateKey(row.plates) === plateKey(form.plates))
    : undefined;
  const lateCount = agenda.filter((row) => row.scheduled_on < today).length;

  function back() {
    setScheduleId(null);
    window.setTimeout(() => searchRef.current?.focus(), 0);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!session || !selected) {
      setError("Elige la carga de la agenda.");
      return;
    }
    if (plateInPlant) {
      setError(`La unidad ${plateInPlant.plates} ya está en planta (ticket ${plateInPlant.id}). Captura su salida en Báscula antes de registrar otra entrada.`);
      return;
    }
    if (!gross || gross <= 0 || gross > 80_000) {
      setError("Captura el peso bruto en kg (máximo 80,000).");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { id } = await requestApi<{ id: number }>(session, "/api/fuels/receptions", {
        method: "POST",
        body: JSON.stringify({
          schedule_id: selected.id,
          manifest_folio: form.manifest_folio,
          driver: form.driver,
          plates: form.plates,
          vehicle: form.vehicle || undefined,
          carrier: form.carrier || undefined,
          destination: form.destination || undefined,
          gross_kg: gross,
          notes: form.notes || undefined,
        }),
      });
      notify("success", `Entrada registrada · ticket ${id}`, `${form.plates.toUpperCase()} · ${supplier?.business_name ?? ""} · ${fmt(gross, 0)} kg brutos. A la salida, búscala por placa en Báscula.`);
      await onSaved();
      onClose();
    } catch (err) {
      setError(describeError(err, "No se pudo registrar la entrada."));
    } finally {
      setBusy(false);
    }
  }

  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });

  return (
    <Backdrop busy={busy} onClose={onClose}>
      <section className="modal modal-form fuel-modal-wide sca-flow-modal" role="dialog" aria-modal="true" aria-labelledby="fuel-entry-title">
        <div className="modal-header">
          <div className="modal-heading-icon"><Truck size={19} /></div>
          <div>
            <h2 id="fuel-entry-title">{selected ? `Entrada · agenda #${selected.id}` : "Capturar entrada"}</h2>
            <p>{selected ? "Datos de la unidad que llegó y su peso bruto." : "Busca la carga por proveedor, residuo, número de agenda o notas."}</p>
          </div>
          <button className="icon-button close-modal" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={20} /></button>
        </div>

        {!selected ? (
          <div className="fuel-pick-body">
            <div className="sca-search-row">
              <label className="search-box sca-search-big">
                <Search size={16} />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(e) => { setQuery(e.target.value); keys.reset(); }}
                  onKeyDown={keys.onKeyDown}
                  placeholder="Proveedor, residuo, #agenda o notas"
                  aria-label="Buscar en la agenda"
                  autoFocus
                />
                {query && <button type="button" onClick={() => { setQuery(""); searchRef.current?.focus(); }} aria-label="Limpiar búsqueda"><X size={14} /></button>}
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
            <p className="sca-search-meta">{rows.length} de {agenda.length} {agenda.length === 1 ? "carga por recibir" : "cargas por recibir"} · ↑ ↓ para moverte, Enter para elegir</p>
            {rows.length > 0 ? (
              <AgendaList rows={rows} today={today} suppliers={supplierById} products={products} activeId={keys.activeId} onPick={pick} />
            ) : (
              <p className="epp-empty">
                {agenda.length === 0
                  ? "No hay recepciones programadas para hoy ni atrasadas. Prográmalas en Programación."
                  : "Ninguna carga coincide con la búsqueda."}
              </p>
            )}
          </div>
        ) : (
          <form className="employee-form" onSubmit={submit}>
            <div className="fuel-pick-summary">
              <span><small>Agenda</small><strong className="sca-code">#{selected.id}</strong></span>
              <span><small>Proveedor</small><strong>{supplier?.business_name ?? "—"}</strong></span>
              <span><small>Residuo</small><strong>{product?.name ?? "—"}{product?.calorific_value ? ` · ${fmt(product.calorific_value, 0)} cal/g` : ""}</strong></span>
              <span><small>Programada</small><strong>{selected.scheduled_on === today ? "Hoy" : formatDay(selected.scheduled_on)} · ≈ {fmt(selected.estimated_tons, 1)} t</strong></span>
              {agenda.length > 1 && <button type="button" className="button button-outline sca-push" onClick={back} disabled={busy}><ArrowLeft size={15} /> Cambiar carga</button>}
            </div>
            {selected.notes && <p className="fuel-note">Notas de la agenda: {selected.notes}</p>}

            <fieldset className="fuel-block sca-entry-block">
              <legend>Unidad</legend>
              <div className="form-grid">
                <Field label="Placas" required>
                  <input className="sca-plate-input" value={form.plates} onChange={(e) => setForm({ ...form, plates: e.target.value.toUpperCase() })} maxLength={20} minLength={3} autoFocus required />
                </Field>
                <Field label="Chofer" required><input value={form.driver} onChange={set("driver")} maxLength={120} minLength={2} placeholder="Quien maneja hoy" required /></Field>
                <Field label="Vehículo"><input value={form.vehicle} onChange={set("vehicle")} maxLength={120} placeholder="Tractocamión con caja seca" /></Field>
                <Field label="Empresa transportista"><input value={form.carrier} onChange={set("carrier")} maxLength={120} placeholder="Opcional" /></Field>
              </div>
              {plateInPlant && <p className="fuel-warn">La unidad {plateInPlant.plates} ya está en planta (ticket {plateInPlant.id}, entró {formatDateTime(plateInPlant.gross_at)}). Captura su salida antes de registrar otra entrada.</p>}
            </fieldset>

            <div className="fuel-weights">
              <Field label="Folio del manifiesto" required><input value={form.manifest_folio} onChange={(e) => setForm({ ...form, manifest_folio: e.target.value.toUpperCase() })} maxLength={40} placeholder="04/2026" required /></Field>
              <Field label="Peso bruto (kg)" required><input className="fuel-weight-input" inputMode="decimal" value={form.gross_kg} onChange={set("gross_kg")} placeholder="0" required /></Field>
              <Field label="Destino"><input value={form.destination} onChange={set("destination")} maxLength={120} /></Field>
              <Field label="Observaciones"><input value={form.notes} onChange={set("notes")} maxLength={300} /></Field>
            </div>

            {error && <p className="inline-error" role="alert">{error}</p>}
            <div className="modal-actions">
              <button type="button" className="button button-neutral" onClick={onClose} disabled={busy}>Cancelar</button>
              <button type="submit" className="button button-gold" disabled={busy || Boolean(plateInPlant)}><Scale size={17} /> {busy ? <BusyLabel>Registrando…</BusyLabel> : "Registrar entrada"}</button>
            </div>
          </form>
        )}
      </section>
    </Backdrop>
  );
}

// ---------------------------------------------------------------------------
// Báscula · Capturar salida (tara)
// Las unidades salen en cualquier orden: se busca por placa, se revisan los datos de la carga y se captura la tara.
// ---------------------------------------------------------------------------
export function ExitModal({
  reception,
  receptions,
  today,
  onClose,
  onClosed,
}: {
  reception: FuelReception | null;
  receptions: FuelReception[];
  today: string;
  onClose: () => void;
  onClosed: (closed: FuelReception) => Promise<void>;
}) {
  const { session } = useAuth();
  const notify = useNotify();
  const inPlant = useMemo(() => receptions.filter((row) => row.status === "en_planta"), [receptions]);
  const [ticketId, setTicketId] = useState<number | null>(reception?.id ?? (inPlant.length === 1 ? inPlant[0]!.id : null));
  const [plate, setPlate] = useState("");
  const [tare, setTare] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const plateRef = useRef<HTMLInputElement>(null);

  const current = inPlant.find((row) => row.id === ticketId) ?? (reception && reception.id === ticketId ? reception : null);
  const matches = useMemo(() => matchPlates(inPlant, plate), [inPlant, plate]);
  const keys = useListKeys(matches, (row) => choose(row));
  const tareKg = parseNumber(tare);
  const net = current && tareKg !== null ? current.gross_kg - tareKg : null;

  function choose(row: FuelReception) {
    setTicketId(row.id);
    setTare("");
    setConfirmed(false);
    setError("");
  }

  function back() {
    setTicketId(null);
    window.setTimeout(() => plateRef.current?.focus(), 0);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!session || !current) return;
    if (!tareKg || tareKg <= 0 || net === null || net <= 0) {
      setError("La tara debe ser mayor que cero y menor que el peso bruto.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await requestApi<{ id: number; net_kg: number }>(session, `/api/fuels/receptions/${current.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "exit", tare_kg: tareKg }),
      });
      const closed: FuelReception = { ...current, status: "cerrado", tare_kg: tareKg, net_kg: result.net_kg, tare_at: new Date().toISOString(), received_on: today };
      notify("success", `Salida de ${current.plates} · ticket ${current.id} cerrado`, `Neto ${fmt(result.net_kg, 0)} kg (${fmt(result.net_kg / 1000, 3)} t). Ya puedes imprimir el certificado.`);
      await onClosed(closed);
    } catch (err) {
      setError(describeError(err, "No se pudo cerrar el ticket."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Backdrop busy={busy} onClose={onClose}>
      <section className="modal modal-form sca-flow-modal" role="dialog" aria-modal="true" aria-labelledby="fuel-exit-title">
        <div className="modal-header">
          <div className="modal-heading-icon"><Lock size={19} /></div>
          <div>
            <h2 id="fuel-exit-title">{current ? `Salida · ${current.plates}` : "Capturar salida"}</h2>
            <p>{current ? `Ticket ${current.id} · manifiesto ${current.manifest_folio}` : "Escribe la placa de la unidad que va a salir."}</p>
          </div>
          <button className="icon-button close-modal" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={20} /></button>
        </div>

        {!current ? (
          <div className="fuel-pick-body">
            <label className="search-box sca-search-big sca-plate-search">
              <Truck size={18} />
              <input
                ref={plateRef}
                value={plate}
                onChange={(e) => { setPlate(e.target.value.toUpperCase()); keys.reset(); }}
                onKeyDown={keys.onKeyDown}
                placeholder="Placa"
                aria-label="Placa de la unidad"
                autoComplete="off"
                autoFocus
              />
              {plate && <button type="button" onClick={() => { setPlate(""); plateRef.current?.focus(); }} aria-label="Limpiar placa"><X size={14} /></button>}
            </label>
            <p className="sca-search-meta">
              {inPlant.length === 0
                ? "No hay unidades en planta."
                : `${matches.length} de ${inPlant.length} ${inPlant.length === 1 ? "unidad en planta" : "unidades en planta"} · Enter para elegir`}
            </p>
            {matches.length > 0 ? (
              <ul className="sca-unit-list">
                {matches.map((row) => (
                  <li key={row.id} data-unit-id={row.id}>
                    <InPlantCard row={row} today={today} active={keys.activeId === row.id} onPick={() => choose(row)} action={<span className="button button-gold sca-unit-go">Elegir</span>} />
                  </li>
                ))}
              </ul>
            ) : (
              inPlant.length > 0 && <p className="epp-empty">Ninguna unidad en planta tiene la placa «{plate}». Revisa que haya registrado su entrada en Recepción.</p>
            )}
          </div>
        ) : (
          <form className="employee-form" onSubmit={submit}>
            <dl className="sca-load">
              <div><dt>Placas</dt><dd className="sca-code">{current.plates}</dd></div>
              <div><dt>Proveedor</dt><dd>{current.generator_name}</dd></div>
              <div><dt>Residuo</dt><dd>{current.product_name}</dd></div>
              <div><dt>Manifiesto</dt><dd>{current.manifest_folio}</dd></div>
              <div><dt>Chofer</dt><dd>{current.driver}</dd></div>
              <div><dt>Vehículo</dt><dd>{current.vehicle ?? "—"}{current.carrier ? ` · ${current.carrier}` : ""}</dd></div>
              <div><dt>Entrada</dt><dd>{formatDateTime(current.gross_at)}</dd></div>
              <div><dt>Ticket</dt><dd className="sca-code">{current.id}</dd></div>
            </dl>
            <div className="fuel-scale-display">
              <div><span>Bruto</span><strong>{fmt(current.gross_kg, 0)} kg</strong><small>entrada</small></div>
              <div><span>Tara</span><strong>{tareKg ? `${fmt(tareKg, 0)} kg` : "—"}</strong><small>ahora</small></div>
              <div className={net !== null && net <= 0 ? "bad" : "net"}><span>Neto</span><strong>{net !== null ? `${fmt(net, 0)} kg` : "—"}</strong><small>{net !== null && net > 0 ? `${fmt(net / 1000, 3)} t` : ""}</small></div>
            </div>
            <div className="form-grid">
              <Field label="Peso tara (kg)" required>
                <input className="fuel-weight-input" inputMode="decimal" value={tare} onChange={(e) => setTare(e.target.value)} placeholder="0" autoFocus required />
              </Field>
            </div>
            <label className="checkbox-option fuel-confirm">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              Cerrar el ticket: después ya no se podrá modificar.
            </label>
            {error && <p className="inline-error" role="alert">{error}</p>}
            <div className="modal-actions">
              {!reception && inPlant.length > 1 && <button type="button" className="button button-neutral sca-push-left" onClick={back} disabled={busy}><ArrowLeft size={15} /> Otra placa</button>}
              <button type="button" className="button button-neutral" onClick={onClose} disabled={busy}>Cancelar</button>
              <button type="submit" className="button button-gold" disabled={busy || !confirmed || !net || net <= 0}><Lock size={17} /> {busy ? <BusyLabel>Cerrando…</BusyLabel> : "Capturar salida (tara)"}</button>
            </div>
          </form>
        )}
      </section>
    </Backdrop>
  );
}
