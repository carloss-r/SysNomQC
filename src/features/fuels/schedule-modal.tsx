"use client";

import { CalendarPlus, X } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import { fmt, productUsable, supplierApproved, VALIDATION_LABELS, type FuelSupplier } from "@/lib/fuels";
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
  onSaved,
}: {
  today: string;
  suppliers: FuelSupplier[];
  onClose: () => void;
  onSaved: () => Promise<void>;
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
      await requestApi<{ id: number }>(session, "/api/fuels/schedule", {
        method: "POST",
        body: JSON.stringify({ scheduled_on: form.scheduled_on, product_id: product.id, estimated_tons: tons, notes: form.notes || undefined }),
      });
      notify("success", "Recepción programada", `${supplier?.business_name} · ${product.name} · ${formatDay(form.scheduled_on)} · ${fmt(tons, 2)} t.`);
      await onSaved();
      onClose();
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
