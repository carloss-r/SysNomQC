"use client";

import { ArrowLeft, Ban, Check, CircleDollarSign, Lock, PackageCheck, Search, Truck, X } from "lucide-react";
import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import {
  fmt,
  HAZARDOUS_RATE,
  MATERIAL_BY_CODE,
  money,
  plateKey,
  QUALITY_PARAMS,
  scheduleFolio,
  SCHEME_HINTS,
  SCHEME_LABELS,
  ticketFolio,
  VALIDATION_LABELS,
  type CommercialScheme,
  type FuelProduct,
  type FuelReception,
  type FuelSchedule,
  type FuelSupplier,
} from "@/lib/fuels";
import { useAuth } from "@/features/auth/auth-provider";
import { Field } from "@/shared/ui/field";
import { useNotify } from "@/shared/ui/notice-provider";
import { BusyLabel } from "@/shared/ui/loading";
import { AGENDA_FILTERS, AgendaList, filterAgenda, InPlantCard, isOpenTicket, matchPlates, receivableAgenda, type AgendaFilter } from "./agenda-search";
import { formatDateTime, formatDay, parseNumber } from "./format";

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
// Recepción · Registrar llegada
// Paso 1: buscar la carga en la agenda. Paso 2: placas, chofer y vehículo.
// El manifiesto se revisa en físico; el peso se captura después en Báscula con el ticket.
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
  const [form, setForm] = useState({ plates: "", driver: "", vehicle: "", carrier: "", notes: "" });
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
  const plateInPlant = form.plates.trim() ? receptions.find((row) => isOpenTicket(row) && plateKey(row.plates) === plateKey(form.plates)) : undefined;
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
      setError(`La unidad ${plateInPlant.plates} ya está en planta (${ticketFolio(plateInPlant.id)}). Termina su ticket antes de registrar otra llegada.`);
      return;
    }
    if (form.plates.trim().length < 3 || form.driver.trim().length < 2) {
      setError("Captura placas y chofer.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { id } = await requestApi<{ id: number }>(session, "/api/fuels/receptions", {
        method: "POST",
        body: JSON.stringify({
          schedule_id: selected.id,
          plates: form.plates,
          driver: form.driver,
          vehicle: form.vehicle || undefined,
          carrier: form.carrier || undefined,
          notes: form.notes || undefined,
        }),
      });
      notify("success", `Llegada registrada · ${ticketFolio(id)}`, `${form.plates.toUpperCase()} · ${supplier?.business_name ?? ""}. Sigue en Descarga.`);
      await onSaved();
      onClose();
    } catch (err) {
      setError(describeError(err, "No se pudo registrar la llegada."));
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
            <h2 id="fuel-entry-title">{selected ? `Llegada · ${scheduleFolio(selected.id)}` : "Registrar llegada"}</h2>
            <p>{selected ? "Datos de la unidad que llegó. El manifiesto se revisa en físico." : "Busca la carga por folio, proveedor, material o notas."}</p>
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
                  placeholder="Folio PRG, proveedor, material o notas"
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
                {agenda.length === 0 ? "No hay recepciones programadas para hoy ni atrasadas. Prográmalas o reprográmalas en Programación." : "Ninguna carga coincide con la búsqueda."}
              </p>
            )}
          </div>
        ) : (
          <form className="employee-form" onSubmit={submit}>
            <div className="fuel-pick-summary">
              <span><small>Folio</small><strong className="sca-code">{scheduleFolio(selected.id)}</strong></span>
              <span><small>Proveedor</small><strong>{supplier?.business_name ?? "—"}</strong></span>
              <span><small>Material</small><strong>{product?.name ?? "—"}</strong></span>
              <span><small>Programada</small><strong>{selected.scheduled_on === today ? "Hoy" : formatDay(selected.scheduled_on)} · ≈ {fmt(selected.estimated_tons, 1)} t</strong></span>
              {agenda.length > 1 && <button type="button" className="button button-outline sca-push" onClick={back} disabled={busy}><ArrowLeft size={15} /> Cambiar carga</button>}
            </div>
            {selected.notes && <p className="fuel-note">Notas de la agenda: {selected.notes}</p>}

            <div className="form-grid">
              <Field label="Placas" required>
                <input className="sca-plate-input" value={form.plates} onChange={(e) => setForm({ ...form, plates: e.target.value.toUpperCase() })} maxLength={20} autoFocus required />
              </Field>
              <Field label="Chofer" required><input value={form.driver} onChange={set("driver")} maxLength={120} placeholder="Quien maneja hoy" required /></Field>
              <Field label="Vehículo"><input value={form.vehicle} onChange={set("vehicle")} maxLength={120} placeholder="Tractocamión con caja seca" /></Field>
              <Field label="Empresa transportista"><input value={form.carrier} onChange={set("carrier")} maxLength={120} placeholder="Opcional" /></Field>
              <div className="fuel-span-3"><Field label="Observaciones"><input value={form.notes} onChange={set("notes")} maxLength={300} placeholder="Opcional" /></Field></div>
            </div>
            {plateInPlant && <p className="fuel-warn">La unidad {plateInPlant.plates} ya está en planta ({ticketFolio(plateInPlant.id)}, llegó {formatDateTime(plateInPlant.gross_at)}). Termina su ticket antes de registrar otra llegada.</p>}

            {error && <p className="inline-error" role="alert">{error}</p>}
            <div className="modal-actions">
              <button type="button" className="button button-neutral" onClick={onClose} disabled={busy}>Cancelar</button>
              <button type="submit" className="button button-gold" disabled={busy || Boolean(plateInPlant)}><Truck size={17} /> {busy ? <BusyLabel>Registrando…</BusyLabel> : "Registrar llegada"}</button>
            </div>
          </form>
        )}
      </section>
    </Backdrop>
  );
}

// ---------------------------------------------------------------------------
// Descarga: se revisa la carga y se marca el tipo de valor (se cobra, se paga o valor cero).
// Si los valores no son adecuados y requiere mano de obra, se ofrece valor cero; si el proveedor
// no acepta, se rechaza con motivo obligatorio.
// ---------------------------------------------------------------------------
const SCHEMES: CommercialScheme[] = ["cobro", "pago", "valor_cero"];

export function DischargeModal({
  reception,
  product,
  onClose,
  onSaved,
}: {
  reception: FuelReception;
  product: FuelProduct | undefined;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { session } = useAuth();
  const notify = useNotify();
  const material = product?.material_code ? MATERIAL_BY_CODE.get(product.material_code) : undefined;
  const hazardous = Boolean(material?.hazardous);
  const [mode, setMode] = useState<"accept" | "reject">("accept");
  const [scheme, setScheme] = useState<CommercialScheme | null>(hazardous ? "cobro" : null);
  const [rate, setRate] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rateValue = parseNumber(rate);
  const doubtful = product?.validation_level === "amarillo";

  async function send(body: object, title: string, detail: string) {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      await requestApi(session, `/api/fuels/receptions/${reception.id}`, { method: "PATCH", body: JSON.stringify(body) });
      notify("success", title, detail);
      await onSaved();
      onClose();
    } catch (err) {
      setError(describeError(err, "No se pudo guardar."));
    } finally {
      setBusy(false);
    }
  }

  function accept(event: FormEvent) {
    event.preventDefault();
    if (!scheme) {
      setError("Marca el tipo de valor: se cobra, se paga o valor cero.");
      return;
    }
    if (hazardous && (rateValue === null || rateValue < HAZARDOUS_RATE.min || rateValue > HAZARDOUS_RATE.max)) {
      setError(`Los residuos peligrosos se cobran entre ${money(HAZARDOUS_RATE.min)} y ${money(HAZARDOUS_RATE.max)} por tonelada.`);
      return;
    }
    if (rate.trim() && (rateValue === null || rateValue < 0)) {
      setError("La tarifa por tonelada no es válida.");
      return;
    }
    void send(
      { action: "discharge", scheme, rate_per_ton: scheme === "valor_cero" ? 0 : rateValue },
      `Descarga autorizada · ${reception.plates}`,
      `${SCHEME_LABELS[scheme]}${scheme !== "valor_cero" && rateValue ? ` · ${money(rateValue)}/t` : ""}. Al terminar, captura el ticket en Báscula.`,
    );
  }

  function reject(event: FormEvent) {
    event.preventDefault();
    if (reason.trim().length < 5) {
      setError("Escribe el motivo del rechazo (al menos 5 caracteres).");
      return;
    }
    void send({ action: "reject", reason: reason.trim() }, `Carga rechazada · ${reception.plates}`, "La unidad sale sin descargar. Quedó en la bitácora con su motivo.");
  }

  return (
    <Backdrop busy={busy} onClose={onClose}>
      <section className="modal modal-form sca-flow-modal" role="dialog" aria-modal="true" aria-labelledby="fuel-discharge-title">
        <div className="modal-header">
          <div className="modal-heading-icon">{mode === "accept" ? <PackageCheck size={19} /> : <Ban size={19} />}</div>
          <div>
            <h2 id="fuel-discharge-title">{mode === "accept" ? "Descarga" : "Rechazar carga"} · {reception.plates}</h2>
            <p>{reception.generator_name} · {reception.product_name} · {ticketFolio(reception.id)}</p>
          </div>
          <button className="icon-button close-modal" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={20} /></button>
        </div>

        {mode === "accept" ? (
          <form className="employee-form" onSubmit={accept}>
            {product && product.validation_level !== "pendiente" && (
              <div className="sca-quality">
                <span className={`fuel-level fuel-level-${product.validation_level}`}>Validación {VALIDATION_LABELS[product.validation_level].toLowerCase()}</span>
                {QUALITY_PARAMS.map((param) => (
                  <span key={param.key}><small>{param.short}</small><strong>{fmt(product[param.field], param.decimals)} {param.unit}</strong></span>
                ))}
              </div>
            )}
            <p className={doubtful ? "fuel-warn" : "fuel-note"}>
              Revisa la carga. Si los valores no son adecuados y se necesita mano de obra, ofrece pasarla a <strong>valor cero</strong>: si el proveedor acepta, se descarga; si no, recházala.
            </p>

            <fieldset className="sca-schemes">
              <legend>Tipo de valor <span className="required-mark">*</span></legend>
              {SCHEMES.map((key) => {
                const locked = hazardous && key !== "cobro";
                return (
                  <label key={key} className={`sca-scheme${scheme === key ? " checked" : ""}${locked ? " locked" : ""}`}>
                    <input type="radio" name="scheme" checked={scheme === key} disabled={locked} onChange={() => { setScheme(key); setError(""); }} />
                    <span className="sca-scheme-box" aria-hidden="true">{scheme === key && <Check size={14} />}</span>
                    <span>
                      <strong>{SCHEME_LABELS[key]}</strong>
                      <small>{locked ? "No aplica a residuos peligrosos" : SCHEME_HINTS[key]}</small>
                    </span>
                  </label>
                );
              })}
            </fieldset>

            {scheme && scheme !== "valor_cero" && (
              <div className="form-grid">
                <Field label={hazardous ? `Tarifa por tonelada (${money(HAZARDOUS_RATE.min)} a ${money(HAZARDOUS_RATE.max)})` : "Tarifa por tonelada (opcional)"} required={hazardous}>
                  <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder={hazardous ? "1200" : "0.00"} />
                </Field>
              </div>
            )}
            {hazardous && <p className="fuel-warn"><CircleDollarSign size={14} /> Residuo peligroso: siempre se cobra, entre {money(HAZARDOUS_RATE.min)} y {money(HAZARDOUS_RATE.max)} por tonelada.</p>}

            {error && <p className="inline-error" role="alert">{error}</p>}
            <div className="modal-actions">
              <button type="button" className="button button-danger-outline sca-push-left" onClick={() => { setMode("reject"); setError(""); }} disabled={busy}><Ban size={16} /> Rechazar</button>
              <button type="button" className="button button-neutral" onClick={onClose} disabled={busy}>Cancelar</button>
              <button type="submit" className="button button-gold" disabled={busy || !scheme}><PackageCheck size={17} /> {busy ? <BusyLabel>Guardando…</BusyLabel> : "Aceptar descarga"}</button>
            </div>
          </form>
        ) : (
          <form className="employee-form" onSubmit={reject}>
            <p className="fuel-warn">La unidad sale sin descargar. El rechazo queda en la bitácora y la carga programada queda como rechazada.</p>
            <label className="field">
              <span className="field-label">Motivo del rechazo<span className="required-mark"> *</span></span>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={4} placeholder="Valores fuera de estándar y el proveedor no aceptó valor cero, material contaminado, carga distinta a lo programado…" required autoFocus />
            </label>
            {error && <p className="inline-error" role="alert">{error}</p>}
            <div className="modal-actions">
              <button type="button" className="button button-neutral sca-push-left" onClick={() => { setMode("accept"); setError(""); }} disabled={busy}><ArrowLeft size={15} /> Volver</button>
              <button type="submit" className="button button-danger" disabled={busy || reason.trim().length < 5}><Ban size={16} /> {busy ? <BusyLabel>Rechazando…</BusyLabel> : "Rechazar carga"}</button>
            </div>
          </form>
        )}
      </section>
    </Backdrop>
  );
}

// ---------------------------------------------------------------------------
// Báscula · ticket de báscula
// Las unidades salen en cualquier orden: se busca por placa y se capturan TOTAL (camión cargado)
// y TARA (camión vacío) del ticket. NETO = TOTAL − TARA: lo que ingresó a planta.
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
  const ready = useMemo(() => receptions.filter((row) => row.status === "descargado"), [receptions]);
  const [ticketId, setTicketId] = useState<number | null>(reception?.id ?? (ready.length === 1 ? ready[0]!.id : null));
  const [plate, setPlate] = useState("");
  const [gross, setGross] = useState("");
  const [tare, setTare] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const plateRef = useRef<HTMLInputElement>(null);

  const current = ready.find((row) => row.id === ticketId) ?? (reception && reception.id === ticketId ? reception : null);
  const matches = useMemo(() => matchPlates(ready, plate), [ready, plate]);
  const keys = useListKeys(matches, (row) => choose(row));
  const grossKg = parseNumber(gross);
  const tareKg = parseNumber(tare);
  const net = grossKg !== null && tareKg !== null ? grossKg - tareKg : null;

  function choose(row: FuelReception) {
    setTicketId(row.id);
    setGross("");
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
    if (!grossKg || grossKg <= 0 || grossKg > 80_000) {
      setError("Captura el TOTAL del ticket (camión cargado), máximo 80,000 kg.");
      return;
    }
    if (!tareKg || tareKg <= 0 || net === null || net <= 0) {
      setError("La TARA debe ser mayor que cero y menor que el total.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await requestApi<{ id: number; net_kg: number; subtotal: number | null }>(session, `/api/fuels/receptions/${current.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "exit", gross_kg: grossKg, tare_kg: tareKg }),
      });
      const closed: FuelReception = {
        ...current,
        status: "cerrado",
        gross_kg: grossKg,
        tare_kg: tareKg,
        net_kg: result.net_kg,
        subtotal: result.subtotal,
        tare_at: new Date().toISOString(),
        received_on: today,
      };
      notify("success", `${ticketFolio(current.id)} cerrado · ${current.plates}`, `Neto ${fmt(result.net_kg, 0)} kg (${fmt(result.net_kg / 1000, 3)} t). Ya puedes imprimir el certificado.`);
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
            <h2 id="fuel-exit-title">{current ? `Báscula · ${current.plates}` : "Capturar ticket de báscula"}</h2>
            <p>{current ? `${ticketFolio(current.id)} · ${current.generator_name}` : "Escribe la placa de la unidad descargada."}</p>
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
              {ready.length === 0 ? "No hay unidades descargadas esperando báscula." : `${matches.length} de ${ready.length} ${ready.length === 1 ? "unidad descargada" : "unidades descargadas"} · Enter para elegir`}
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
              ready.length > 0 && <p className="epp-empty">Ninguna unidad descargada tiene la placa «{plate}». Revisa que su descarga se haya autorizado.</p>
            )}
          </div>
        ) : (
          <form className="employee-form" onSubmit={submit}>
            <dl className="sca-load">
              <div><dt>Placas</dt><dd className="sca-code">{current.plates}</dd></div>
              <div><dt>Proveedor</dt><dd>{current.generator_name}</dd></div>
              <div><dt>Material</dt><dd>{current.product_name}</dd></div>
              <div><dt>Tipo de valor</dt><dd>{current.scheme ? SCHEME_LABELS[current.scheme] : "—"}{current.rate_per_ton ? ` · ${money(current.rate_per_ton)}/t` : ""}</dd></div>
              <div><dt>Chofer</dt><dd>{current.driver}</dd></div>
              <div><dt>Vehículo</dt><dd>{current.vehicle ?? "—"}{current.carrier ? ` · ${current.carrier}` : ""}</dd></div>
              <div><dt>Llegada</dt><dd>{formatDateTime(current.gross_at)}</dd></div>
              <div><dt>Ticket</dt><dd className="sca-code">{ticketFolio(current.id)}</dd></div>
            </dl>
            <div className="form-grid fuel-grid-2">
              <Field label="TOTAL · camión cargado (kg)" required>
                <input className="fuel-weight-input" inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} placeholder="0" autoFocus required />
              </Field>
              <Field label="TARA · camión vacío (kg)" required>
                <input className="fuel-weight-input" inputMode="decimal" value={tare} onChange={(e) => setTare(e.target.value)} placeholder="0" required />
              </Field>
            </div>
            <div className="fuel-scale-display sca-net-display">
              <div><span>Total</span><strong>{grossKg ? `${fmt(grossKg, 0)} kg` : "—"}</strong><small>camión cargado</small></div>
              <div><span>Tara</span><strong>{tareKg ? `${fmt(tareKg, 0)} kg` : "—"}</strong><small>camión vacío</small></div>
              <div className={net !== null && net <= 0 ? "bad" : "net"}>
                <span>Neto = total − tara</span>
                <strong>{net !== null ? `${fmt(net, 0)} kg` : "—"}</strong>
                <small>{net !== null && net > 0 ? `${fmt(net / 1000, 3)} t ingresaron a planta` : "se calcula solo"}</small>
              </div>
            </div>
            <label className="checkbox-option fuel-confirm">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              Los pesos coinciden con el ticket de báscula. Al cerrar ya no se podrán modificar.
            </label>
            {error && <p className="inline-error" role="alert">{error}</p>}
            <div className="modal-actions">
              {!reception && ready.length > 1 && <button type="button" className="button button-neutral sca-push-left" onClick={back} disabled={busy}><ArrowLeft size={15} /> Otra placa</button>}
              <button type="button" className="button button-neutral" onClick={onClose} disabled={busy}>Cancelar</button>
              <button type="submit" className="button button-gold" disabled={busy || !confirmed || !net || net <= 0}><Lock size={17} /> {busy ? <BusyLabel>Cerrando…</BusyLabel> : "Cerrar ticket"}</button>
            </div>
          </form>
        )}
      </section>
    </Backdrop>
  );
}
