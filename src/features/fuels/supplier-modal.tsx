"use client";

import { Building2, FileUp, Flame, Plus, Save, ShieldCheck, Trash2, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import { RFC_PATTERN, VALIDATION_LABELS, type FuelSupplier, type ValidationLevel } from "@/lib/fuels";
import { useAuth } from "@/features/auth/auth-provider";
import { Field } from "@/shared/ui/field";
import { useNotify } from "@/shared/ui/notice-provider";
import { permitFileProblem, removePermit, uploadPermit } from "./permits";
import { BusyLabel } from "@/shared/ui/loading";

type ProductDraft = { key: string; id: number | null; name: string; description: string; level: ValidationLevel | null };

let counter = 0;
const draftKey = () => `p${(counter += 1)}`;
const emptyProduct = (): ProductDraft => ({ key: draftKey(), id: null, name: "", description: "", level: null });

export function SupplierModal({ supplier, onClose, onSaved }: { supplier: FuelSupplier | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { session } = useAuth();
  const notify = useNotify();
  const [tab, setTab] = useState<"corporate" | "products">("corporate");
  const [form, setForm] = useState({
    business_name: supplier?.business_name ?? "",
    rfc: supplier?.rfc ?? "",
    address: supplier?.address ?? "",
    contact_name: supplier?.contact_name ?? "",
    phone: supplier?.phone ?? "",
    email: supplier?.email ?? "",
    permit_number: supplier?.permit_number ?? "",
    permit_valid_until: supplier?.permit_valid_until ?? "",
    status: supplier?.status ?? ("aprobado" as const),
    status_note: supplier?.status_note ?? "",
  });
  const [products, setProducts] = useState<ProductDraft[]>(() =>
    supplier?.products.filter((item) => item.active).length
      ? supplier.products
          .filter((item) => item.active)
          .map((item) => ({ key: draftKey(), id: item.id, name: item.name, description: item.description ?? "", level: item.validation_level }))
      : [emptyProduct()],
  );
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const setProduct = (key: string, field: "name" | "description", value: string) =>
    setProducts((current) => current.map((row) => (row.key === key ? { ...row, [field]: value } : row)));

  function pickFile(next: File | null) {
    if (!next) return;
    const problem = permitFileProblem(next);
    if (problem) {
      notify("error", "Archivo no válido", problem);
      return;
    }
    setFile(next);
  }

  /** Guarda datos corporativos y residuos. El análisis de cada residuo se captura después en Validación. */
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!session) return;
    setError("");
    const rfc = form.rfc.trim().toUpperCase();
    if (form.business_name.trim().length < 3 || !RFC_PATTERN.test(rfc) || !form.permit_valid_until) {
      setTab("corporate");
      setError(!RFC_PATTERN.test(rfc) ? "El RFC no es válido (p. ej. PAA010101AB1)." : "Completa razón social, RFC y vigencia del permiso SEMARNAT.");
      return;
    }
    if (!supplier?.permit_path && !file) {
      setTab("corporate");
      setError("Adjunta el PDF del permiso SEMARNAT.");
      return;
    }
    const names = products.map((row) => row.name.trim().toUpperCase());
    if (names.some((name) => name.length < 2)) {
      setTab("products");
      setError("Escribe el nombre de cada residuo o producto (mínimo 2 letras).");
      return;
    }
    if (new Set(names).size !== names.length) {
      setTab("products");
      setError("Hay residuos repetidos en la lista.");
      return;
    }

    setBusy(true);
    let uploaded: string | null = null;
    try {
      if (file) uploaded = await uploadPermit(file);
      await requestApi(session, supplier ? `/api/fuels/suppliers/${supplier.id}` : "/api/fuels/suppliers", {
        method: supplier ? "PATCH" : "POST",
        body: JSON.stringify({
          ...form,
          rfc,
          permit_path: uploaded ?? supplier?.permit_path ?? null,
          products: products.map((row) => ({ id: row.id, name: row.name.trim(), description: row.description.trim() || null })),
        }),
      });
      if (uploaded && supplier?.permit_path) void removePermit(supplier.permit_path);
      const fresh = products.filter((row) => row.level === null || row.level === "pendiente").length;
      notify(
        "success",
        supplier ? "Proveedor actualizado" : "Proveedor registrado",
        fresh ? `${form.business_name.trim()} quedó guardado. ${fresh === 1 ? "Falta validar 1 residuo" : `Faltan validar ${fresh} residuos`} en Validación.` : `${form.business_name.trim()} quedó guardado.`,
      );
      await onSaved();
      onClose();
    } catch (err) {
      if (uploaded) void removePermit(uploaded);
      setError(describeError(err, "No se pudo guardar el proveedor."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="modal modal-form fuel-modal-wide" role="dialog" aria-modal="true" aria-labelledby="fuel-supplier-title">
        <div className="modal-header">
          <div className="modal-heading-icon"><ShieldCheck size={19} /></div>
          <div>
            <h2 id="fuel-supplier-title">{supplier ? "Editar proveedor" : "Alta de proveedor"}</h2>
            <p>Registra los residuos o productos para quema; su análisis se captura y dictamina en Validación.</p>
          </div>
          <button className="icon-button close-modal" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={20} /></button>
        </div>
        <form className="employee-form" onSubmit={submit} noValidate>
          <div className="site-tabs fuel-form-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "corporate"} className={`site-tab${tab === "corporate" ? " active" : ""}`} onClick={() => setTab("corporate")}>
              <Building2 size={14} /> Datos corporativos
            </button>
            <button type="button" role="tab" aria-selected={tab === "products"} className={`site-tab${tab === "products" ? " active" : ""}`} onClick={() => setTab("products")}>
              <Flame size={14} /> Residuos para quema ({products.length})
            </button>
          </div>

          {tab === "corporate" ? (
            <div className="form-grid">
              <Field label="Razón social" required><input value={form.business_name} onChange={(e) => set("business_name")(e.target.value)} maxLength={160} /></Field>
              <Field label="RFC" required><input value={form.rfc} onChange={(e) => set("rfc")(e.target.value.toUpperCase())} maxLength={13} placeholder="PAA010101AB1" /></Field>
              <Field label="Contacto"><input value={form.contact_name} onChange={(e) => set("contact_name")(e.target.value)} maxLength={120} /></Field>
              <div className="fuel-span-3"><Field label="Dirección"><input value={form.address} onChange={(e) => set("address")(e.target.value)} maxLength={300} /></Field></div>
              <Field label="Teléfono"><input value={form.phone} onChange={(e) => set("phone")(e.target.value)} maxLength={30} inputMode="tel" /></Field>
              <Field label="Correo"><input type="email" value={form.email} onChange={(e) => set("email")(e.target.value)} maxLength={160} /></Field>
              <Field label="No. de permiso SEMARNAT"><input value={form.permit_number} onChange={(e) => set("permit_number")(e.target.value)} maxLength={80} /></Field>
              <Field label="Vigencia del permiso" required><input type="date" value={form.permit_valid_until} onChange={(e) => set("permit_valid_until")(e.target.value)} /></Field>
              <Field label="Permiso SEMARNAT (PDF)" required>
                <div className="photo-input-area">
                  <label className="button button-outline file-button">
                    <FileUp size={15} /> Adjuntar permiso
                    <input type="file" accept="application/pdf,.pdf" onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
                  </label>
                  <span className="field-hint">{file ? file.name : supplier?.permit_path ? "PDF ya adjunto" : "Sin archivo"}</span>
                </div>
              </Field>
              <Field label="Estatus técnico">
                <select value={form.status} onChange={(e) => set("status")(e.target.value)}>
                  <option value="aprobado">Aprobado</option>
                  <option value="rechazado">Rechazado / suspendido</option>
                </select>
              </Field>
              {form.status === "rechazado" && (
                <div className="fuel-span-3"><Field label="Motivo del rechazo"><input value={form.status_note} onChange={(e) => set("status_note")(e.target.value)} maxLength={300} /></Field></div>
              )}
            </div>
          ) : (
            <div className="fuel-quality">
              <p className="field-hint">Agrega cada residuo o producto que este proveedor entregará para quema. Después, en Validación, se capturan azufre, cloro, poder calorífico y humedad de cada uno.</p>
              {products.map((row) => (
                <div key={row.key} className="fuel-product fuel-product-simple">
                  <Field label="Residuo / producto" required>
                    <input value={row.name} onChange={(e) => setProduct(row.key, "name", e.target.value)} maxLength={120} placeholder="Llantas trituradas, plástico no reciclable…" />
                  </Field>
                  <Field label="Descripción">
                    <input value={row.description} onChange={(e) => setProduct(row.key, "description", e.target.value)} maxLength={300} placeholder="Origen, presentación, tamaño de partícula…" />
                  </Field>
                  <span className="fuel-product-validation">
                    <span className={`fuel-level fuel-level-${row.level && row.level !== "pendiente" ? row.level : "sin_datos"}`}>{VALIDATION_LABELS[row.level ?? "pendiente"]}</span>
                  </span>
                  <button type="button" className="icon-button fuel-product-remove" onClick={() => setProducts((current) => current.filter((item) => item.key !== row.key))} disabled={products.length === 1} aria-label={`Quitar ${row.name || "residuo"}`}>
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              <button type="button" className="button button-outline" onClick={() => setProducts((current) => [...current, emptyProduct()])} disabled={products.length >= 30}>
                <Plus size={16} /> Agregar residuo
              </button>
            </div>
          )}

          {error && <p className="inline-error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="button button-neutral" onClick={onClose} disabled={busy}>Cancelar</button>
            <button type="submit" className="button button-gold" disabled={busy}><Save size={17} /> {busy ? <BusyLabel>Guardando…</BusyLabel> : "Guardar"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
