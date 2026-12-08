"use client";

import { CalendarClock, CalendarPlus, FileDown, X } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import { fmt, productUsable, scheduleFolio, supplierApproved, VALIDATION_LABELS, type FuelSchedule, type FuelSupplier } from "@/lib/fuels";
import { useAuth } from "@/features/auth/auth-provider";
import { Field } from "@/shared/ui/field";
import { useNotify } from "@/shared/ui/notice-provider";
import { addDays, formatDay, parseNumber } from "./format";
import { BusyLabel } from "@/shared/ui/loading";

/**
 * Programar una recepción: fecha, proveedor, residuo validado y peso estimado.
 * No lleva transportista ni chofer: quién llega se registra en Recepción, el día de la entrada.
 */
export function ScheduleModal({
  today,
  suppliers,
  onClose,
  onScheduled,
}: {
  today: string;
  suppliers: FuelSupplier[];
  onClose: () => void;
  /** Recibe el id de la programación (para mostrar su folio). */
  onScheduled: (id: number) => Promise<void>;
}) {
  const { session } = useAuth();
  const notify = useNotify();
  const [form, setForm] = useState({ scheduled_on: today, supplier_id: "", product_id: "", tons: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Solo proveedores aprobados con permiso vigente en la fecha y con residuos validados en verde o amarillo.
  const eligible = useMemo(
    () => suppliers.filter((item) => supplierApproved(item, form.scheduled_on || today) && item.products.some(productUsable)),
    [suppliers, form.scheduled_on, today],
  );
  const supplier = eligible.find((item) => String(item.id) === form.supplier_id) ?? null;
  const usable = supplier?.products.filter(productUsable) ?? [];
  const product = usable.find((item) => String(item.id) === form.product_id) ?? null;
  const tons = parseNumber(form.tons);

  function pickSupplier(id: string) {
    const next = eligible.find((item) => String(item.id) === id);
    const only = next?.products.filter(productUsable);
    // Si el proveedor solo tiene un residuo validado, se elige solo.
    setForm({ ...form, supplier_id: id, product_id: only?.length === 1 ? String(only[0]!.id) : "" });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!session || !product) {
      setError("Elige proveedor y residuo.");
      return;
    }
    if (!tons || tons <= 0 || tons > 80) {
      setError("El peso estimado debe estar entre 0 y 80 t.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { id } = await requestApi<{ id: number }>(session, "/api/fuels/schedule", {
        method: "POST",
        body: JSON.stringify({ scheduled_on: form.scheduled_on, product_id: product.id, estimated_tons: tons, notes: form.notes || undefined }),
      });
      notify("success", `Recepción programada · ${scheduleFolio(id)}`, `${supplier?.business_name} · ${product.name} · ${formatDay(form.scheduled_on)} · ${fmt(tons, 2)} t.`);
      await onScheduled(id);
    } catch (err) {
      setError(describeError(err, "No se pudo programar la recepción."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="modal modal-form" role="dialog" aria-modal="true" aria-labelledby="fuel-schedule-title">
        <div className="modal-header">
          <div className="modal-heading-icon"><CalendarPlus size={19} /></div>
          <div>
            <h2 id="fuel-schedule-title">Programar recepción</h2>
            <p>Proveedores aprobados con permiso SEMARNAT vigente y residuos validados en verde o amarillo.</p>
          </div>
          <button className="icon-button close-modal" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={20} /></button>
        </div>
        <form className="employee-form" onSubmit={submit}>
          <div className="form-grid">
            <Field label="Fecha" required>
              <input type="date" value={form.scheduled_on} min={today} max={addDays(today, 120)} onChange={(e) => setForm({ ...form, scheduled_on: e.target.value })} required />
            </Field>
            <Field label="Peso estimado (t)" required>
              <input inputMode="decimal" value={form.tons} onChange={(e) => setForm({ ...form, tons: e.target.value })} placeholder="20" required />
            </Field>
            <Field label="Proveedor (generador)" required>
              <select value={form.supplier_id} onChange={(e) => pickSupplier(e.target.value)} required>
                <option value="">{eligible.length ? "Elige…" : "No hay proveedores aprobados con residuos validados"}</option>
                {eligible.map((item) => <option key={item.id} value={item.id}>{item.business_name}</option>)}
              </select>
            </Field>
            <Field label="Residuo validado" required>
              <select value={form.product_id} onChange={(e) => setForm({ ...form, product_id: e.target.value })} disabled={!supplier} required>
                <option value="">{supplier ? "Elige…" : "Primero elige el proveedor"}</option>
                {usable.map((item) => (
                  <option key={item.id} value={item.id}>{item.name} · {fmt(item.calorific_value, 0)} cal/g · {VALIDATION_LABELS[item.validation_level].toLowerCase()}</option>
                ))}
              </select>
            </Field>
            <Field label="Notas">
              <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} maxLength={300} placeholder="Opcional: turno, referencia del proveedor, número de viaje…" />
            </Field>
          </div>
          <p className="fuel-note">El chofer, las placas y el peso bruto se capturan en <strong>Recepción</strong> cuando la unidad llega a planta.</p>

          {error && <p className="inline-error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="button button-neutral" onClick={onClose} disabled={busy}>Cancelar</button>
            <button type="submit" className="button button-gold" disabled={busy}><CalendarPlus size={17} /> {busy ? <BusyLabel>Programando…</BusyLabel> : "Programar"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

/** Folio generado al programar: se muestra en texto y se puede descargar en PDF. */
export function FolioDialog({ row, supplierName, productName, onDownload, onClose }: { row: FuelSchedule; supplierName: string; productName: string; onDownload: () => void; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal fuel-modal-small fuel-closed sca-folio-dialog" role="dialog" aria-modal="true" aria-labelledby="sca-folio-title">
        <p className="sca-folio-kicker">Folio de programación</p>
        <h2 id="sca-folio-title" className="sca-folio-code">{scheduleFolio(row.id)}</h2>
        <p>
          {supplierName} · {productName}<br />
          {formatDay(row.scheduled_on)} · ≈ {fmt(row.estimated_tons, 1)} t
        </p>
        <div className="modal-actions">
          <button className="button button-neutral" onClick={onClose}>Cerrar</button>
          <button className="button button-gold" onClick={onDownload}><FileDown size={16} /> Descargar folio PDF</button>
        </div>
      </section>
    </div>
  );
}

/** Reprogramar: nueva fecha y motivo obligatorio. Se conserva la fecha original. */
export function RescheduleModal({
  row,
  today,
  supplierName,
  productName,
  onClose,
  onSaved,
}: {
  row: FuelSchedule;
  today: string;
  supplierName: string;
  productName: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { session } = useAuth();
  const notify = useNotify();
  const [date, setDate] = useState(row.scheduled_on < today ? today : addDays(row.scheduled_on, 1));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!session) return;
    if (!date || date === row.scheduled_on) {
      setError("Elige una fecha distinta a la programada.");
      return;
    }
    if (reason.trim().length < 3) {
      setError("Escribe el motivo de la reprogramación.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await requestApi(session, `/api/fuels/schedule/${row.id}`, { method: "PATCH", body: JSON.stringify({ action: "reschedule", scheduled_on: date, reason: reason.trim() }) });
      notify("success", `${scheduleFolio(row.id)} reprogramado`, `${supplierName} · de ${formatDay(row.scheduled_on)} a ${formatDay(date)}.`);
      await onSaved();
      onClose();
    } catch (err) {
      setError(describeError(err, "No se pudo reprogramar."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="modal modal-form fuel-modal-small" role="dialog" aria-modal="true" aria-labelledby="fuel-reschedule-title">
        <div className="modal-header">
          <div className="modal-heading-icon"><CalendarClock size={19} /></div>
          <div>
            <h2 id="fuel-reschedule-title">Reprogramar {scheduleFolio(row.id)}</h2>
            <p>{supplierName} · {productName} · programada el {formatDay(row.scheduled_on)}</p>
          </div>
          <button className="icon-button close-modal" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={20} /></button>
        </div>
        <form className="employee-form" onSubmit={submit}>
          {row.original_date && <p className="fuel-note">Ya se reprogramó {row.reschedule_count} {row.reschedule_count === 1 ? "vez" : "veces"} · fecha original {formatDay(row.original_date)}.</p>}
          <div className="form-grid fuel-grid-2">
            <Field label="Nueva fecha" required>
              <input type="date" value={date} min={today} max={addDays(today, 120)} onChange={(e) => setDate(e.target.value)} required autoFocus />
            </Field>
            <Field label="Peso estimado">
              <input value={`${fmt(row.estimated_tons, 2)} t`} disabled />
            </Field>
          </div>
          <label className="field">
            <span className="field-label">Motivo de la reprogramación<span className="required-mark"> *</span></span>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={3} placeholder="Unidad descompuesta, el proveedor pidió otra fecha, planta sin capacidad…" required />
          </label>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="button button-neutral" onClick={onClose} disabled={busy}>Cancelar</button>
            <button type="submit" className="button button-gold" disabled={busy}><CalendarClock size={17} /> {busy ? <BusyLabel>Guardando…</BusyLabel> : "Reprogramar"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
