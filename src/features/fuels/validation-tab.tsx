"use client";

import { ArrowLeft, Building2, ChevronRight, FlaskConical, Pencil, Save, Search, SearchX, SlidersHorizontal, X } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import {
  fmt,
  paramLevel,
  QUALITY_PARAMS,
  standardRanges,
  VALIDATION_LABELS,
  worstLevel,
  type FuelProduct,
  type FuelStandard,
  type FuelSupplier,
  type QualityParam,
  type ValidationLevel,
} from "@/lib/fuels";
import { useAuth } from "@/features/auth/auth-provider";
import { ExportButtons } from "@/shared/reports/export-buttons";
import type { Report } from "@/shared/reports/report-export";
import { Field } from "@/shared/ui/field";
import { BusyLabel } from "@/shared/ui/loading";
import { useNotify } from "@/shared/ui/notice-provider";
import { EmptyRow } from "./empty-state";
import { formatDay, parseNumber } from "./format";
import { FUELS_SUBTITLE } from "./suppliers-tab";

const standardOf = (standards: FuelStandard[], key: QualityParam) => standards.find((item) => item.parameter === key);

export function ValidationBadge({ level }: { level: ValidationLevel }) {
  return <span className={`fuel-level fuel-level-${level === "pendiente" ? "sin_datos" : level}`}>{VALIDATION_LABELS[level]}</span>;
}

/** Valor con su color según el estándar (verde, amarillo o rojo). */
function ValueChip({ value, level, decimals, unit }: { value: number | null; level: ValidationLevel; decimals: number; unit: string }) {
  if (value === null) return <span className="epp-muted">—</span>;
  return (
    <span className={`fuel-value fuel-value-${level}`} title={VALIDATION_LABELS[level]}>
      {fmt(value, decimals)}{unit === "%" ? " %" : ""}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Tarjetas con los estándares vigentes
// ---------------------------------------------------------------------------
export function StandardsPanel({ standards, canEdit, onEdit }: { standards: FuelStandard[]; canEdit: boolean; onEdit: () => void }) {
  return (
    <section className="sca-panel">
      <div className="fuel-standards-head">
        <div>
          <h2>Nuestros estándares</h2>
          <p>Entre el límite verde y el rojo, el valor queda en amarillo.</p>
        </div>
        {canEdit && <button className="button button-outline" onClick={onEdit}><SlidersHorizontal size={15} /> Ajustar estándares</button>}
      </div>
      <div className="fuel-standards">
        {QUALITY_PARAMS.map((param) => {
          const standard = standardOf(standards, param.key);
          if (!standard) return null;
          const ranges = standardRanges(standard, param.key === "calorific" ? 0 : 2);
          return (
            <div key={param.key} className="fuel-standard">
              <h3>{param.label} <small>({param.unit})</small></h3>
              <ul>
                <li className="verde">Verde {ranges.verde}</li>
                <li className="amarillo">Amarillo {ranges.amarillo}</li>
                <li className="rojo">Rojo {ranges.rojo}</li>
              </ul>
            </div>
          );
        })}
      </div>
      {standards.length === 0 && <p className="epp-empty">Faltan los estándares: ejecuta la migración 202612030001_combustibles_validacion.sql.</p>}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Tabla de residuos con su última validación
// ---------------------------------------------------------------------------
type Row = { supplier: FuelSupplier; product: FuelProduct; levels: Record<QualityParam, ValidationLevel> };

function validationReport(rows: Row[], standards: FuelStandard[], generatedBy: string): Report {
  const count = (level: ValidationLevel) => rows.filter((row) => row.product.validation_level === level).length;
  return {
    subtitle: FUELS_SUBTITLE,
    title: "Validación de residuos",
    info: [["Residuos", String(rows.length)]],
    summary: [["Verde", count("verde")], ["Amarillo", count("amarillo")], ["Rojo", count("rojo")], ["Sin validar", count("pendiente")]],
    sections: [
      {
        title: "Estándares",
        columns: [{ header: "Parámetro", width: 22 }, { header: "Verde", width: 22 }, { header: "Amarillo", width: 26 }, { header: "Rojo", width: 22 }],
        rows: QUALITY_PARAMS.flatMap((param) => {
          const standard = standardOf(standards, param.key);
          if (!standard) return [];
          const r = standardRanges(standard, param.key === "calorific" ? 0 : 2);
          return [[`${param.label} (${param.unit})`, r.verde, r.amarillo, r.rojo]];
        }),
      },
      {
        title: "Residuos",
        columns: [
          { header: "Proveedor", width: 28 },
          { header: "Residuo", width: 26 },
          ...QUALITY_PARAMS.map((param) => ({ header: `${param.label} (${param.unit})`, width: 13, align: "right" as const })),
          { header: "Dictamen", width: 12 },
          { header: "Muestreo", width: 12 },
        ],
        rows: rows.map(({ supplier, product }) => [
          supplier.business_name,
          product.name,
          ...QUALITY_PARAMS.map((param) => fmt(product[param.field], param.decimals)),
          VALIDATION_LABELS[product.validation_level],
          formatDay(product.validated_on),
        ]),
        empty: "Sin residuos registrados.",
      },
    ],
    generatedBy,
    fileName: "Validacion_residuos",
  };
}

export function ValidationTab({
  suppliers,
  standards,
  canEdit,
  onValidate,
}: {
  suppliers: FuelSupplier[];
  standards: FuelStandard[];
  canEdit: boolean;
  onValidate: (product: FuelProduct) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | ValidationLevel>("all");

  const all = useMemo<Row[]>(
    () =>
      suppliers.flatMap((supplier) =>
        supplier.products
          .filter((product) => product.active)
          .map((product) => ({
            supplier,
            product,
            levels: Object.fromEntries(QUALITY_PARAMS.map((param) => [param.key, paramLevel(standardOf(standards, param.key), product[param.field])])) as Record<QualityParam, ValidationLevel>,
          })),
      ),
    [suppliers, standards],
  );
  const rows = useMemo(() => {
    const term = query.trim().toLowerCase();
    return all.filter(({ supplier, product }) => {
      if (filter !== "all" && product.validation_level !== filter) return false;
      return !term || `${supplier.business_name} ${supplier.rfc} ${product.name}`.toLowerCase().includes(term);
    });
  }, [all, query, filter]);
  const counts = (level: ValidationLevel) => all.filter((row) => row.product.validation_level === level).length;

  return (
    <>
      {/* Los contadores son el filtro: un clic muestra solo ese color. */}
      <div className="sca-filter-cards" role="group" aria-label="Filtrar por dictamen">
        {([["all", "Todos", all.length], ["pendiente", "Sin validar", counts("pendiente")], ["verde", "Verde", counts("verde")], ["amarillo", "Amarillo", counts("amarillo")], ["rojo", "Rojo", counts("rojo")]] as const).map(([key, label, count]) => (
          <button key={key} type="button" aria-pressed={filter === key} className={`sca-filter-card sca-filter-${key}${filter === key ? " active" : ""}`} onClick={() => setFilter(filter === key ? "all" : key)}>
            <span>{label}</span>
            <strong>{count}</strong>
          </button>
        ))}
      </div>
      <div className="directory-toolbar">
        <label className="search-box">
          <Search size={15} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar proveedor o residuo" aria-label="Buscar residuo" />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Limpiar búsqueda"><X size={14} /></button>}
        </label>
        <ExportButtons build={(by) => validationReport(rows, standards, by)} />
      </div>
      <div className="table-scroll">
        <table className="employee-table sca-table-compact">
          <thead>
            <tr>
              <th>Residuo</th>
              {QUALITY_PARAMS.map((param) => <th key={param.key} className="sca-num">{param.short} <small>{param.unit}</small></th>)}
              <th>Dictamen</th>
              {canEdit && <th><span className="sr-only">Acciones</span></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ supplier, product, levels }) => (
              <tr key={product.id}>
                <td><strong>{product.name}</strong><small className="sca-sub">{supplier.business_name}</small></td>
                {QUALITY_PARAMS.map((param) => (
                  <td key={param.key} className="sca-num" data-label={`${param.short} (${param.unit})`}>
                    <ValueChip value={product[param.field]} level={product.validation_level === "pendiente" ? "pendiente" : levels[param.key]} decimals={param.decimals} unit={param.unit} />
                  </td>
                ))}
                <td data-label="Dictamen">
                  <ValidationBadge level={product.validation_level} />
                  {product.validated_on && <small className="sca-sub" title={product.validated_by_name ?? undefined}>{formatDay(product.validated_on)}</small>}
                </td>
                {canEdit && (
                  <td className="row-actions">
                    <button
                      className={`icon-button sca-ghost${product.validation_level === "pendiente" ? " sca-ghost-accent" : ""}`}
                      onClick={() => onValidate(product)}
                      aria-label={`${product.validation_level === "pendiente" ? "Validar" : "Nueva validación de"} ${product.name}`}
                      title={product.validation_level === "pendiente" ? "Validar" : "Nueva validación"}
                    >
                      <FlaskConical size={16} />
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {rows.length === 0 &&
              (all.length ? (
                <EmptyRow colSpan={canEdit ? 7 : 6} icon={SearchX} title={filter === "pendiente" && !query ? "Todo validado" : "Sin coincidencias"}>
                  {filter === "pendiente" && !query ? "No hay residuos esperando análisis." : "Ningún residuo coincide con la búsqueda o el filtro."}
                </EmptyRow>
              ) : (
                <EmptyRow colSpan={canEdit ? 7 : 6} icon={FlaskConical} title="Aún no hay residuos">
                  Los residuos se registran en Proveedores; después aparecen aquí para validarlos.
                </EmptyRow>
              ))}
          </tbody>
        </table>
      </div>
      <p className="sca-footnote">
        El color de cada valor se calcula con los estándares vigentes; el dictamen es el que se dio al capturar la validación.
        Solo los residuos en verde o amarillo se pueden programar y recibir en báscula.
      </p>
    </>
  );
}

// ---------------------------------------------------------------------------
// Captura de una validación en tres pasos: proveedor → material → valores.
// Si se abre desde un renglón de la tabla, empieza directo en el paso 3.
// ---------------------------------------------------------------------------
type Step = 1 | 2 | 3;
const STEPS: { step: Step; label: string }[] = [
  { step: 1, label: "Proveedor" },
  { step: 2, label: "Material" },
  { step: 3, label: "Validación" },
];

function Stepper({ step, onGo }: { step: Step; onGo: (step: Step) => void }) {
  return (
    <ol className="fuel-steps" aria-label="Pasos">
      {STEPS.map((item) => {
        const state = item.step < step ? "done" : item.step === step ? "current" : "todo";
        return (
          <li key={item.step} className={`fuel-step ${state}`} aria-current={state === "current" ? "step" : undefined}>
            {state === "done" ? (
              <button type="button" onClick={() => onGo(item.step)}><span>{item.step}</span>{item.label}</button>
            ) : (
              <span className="fuel-step-label"><span>{item.step}</span>{item.label}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function ValidationModal({
  initialProduct,
  suppliers,
  standards,
  today,
  onClose,
  onSaved,
}: {
  initialProduct: FuelProduct | null;
  suppliers: FuelSupplier[];
  standards: FuelStandard[];
  today: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { session } = useAuth();
  const notify = useNotify();
  const [step, setStep] = useState<Step>(initialProduct ? 3 : 1);
  const [supplierId, setSupplierId] = useState<number | null>(initialProduct?.supplier_id ?? null);
  const [productId, setProductId] = useState<number | null>(initialProduct?.id ?? null);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<Record<QualityParam, string> & { sampled_on: string; lab_folio: string; notes: string }>({
    sampled_on: today,
    lab_folio: "",
    notes: "",
    sulfur: "",
    chlorine: "",
    calorific: "",
    water: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const candidates = useMemo(() => {
    const term = query.trim().toLowerCase();
    return suppliers
      .map((supplier) => ({ supplier, products: supplier.products.filter((product) => product.active) }))
      .filter(({ supplier, products }) => products.length > 0 && (!term || `${supplier.business_name} ${supplier.rfc}`.toLowerCase().includes(term)));
  }, [suppliers, query]);
  const supplier = suppliers.find((item) => item.id === supplierId);
  const materials = supplier?.products.filter((item) => item.active) ?? [];
  const product = materials.find((item) => item.id === productId);

  const values = Object.fromEntries(QUALITY_PARAMS.map((param) => [param.key, parseNumber(form[param.key])])) as Record<QualityParam, number | null>;
  const levels = Object.fromEntries(QUALITY_PARAMS.map((param) => [param.key, paramLevel(standardOf(standards, param.key), values[param.key])])) as Record<QualityParam, ValidationLevel>;
  const complete = QUALITY_PARAMS.every((param) => values[param.key] !== null);
  const overall = complete ? worstLevel(Object.values(levels)) : "pendiente";

  function go(next: Step) {
    setError("");
    setStep(next);
  }
  function pickSupplier(id: number) {
    if (id !== supplierId) setProductId(null);
    setSupplierId(id);
    const only = suppliers.find((item) => item.id === id)?.products.filter((item) => item.active) ?? [];
    // Con un solo material no hay nada que elegir: pasa directo a capturar.
    if (only.length === 1) {
      setProductId(only[0].id);
      go(3);
    } else go(2);
  }
  function pickProduct(id: number) {
    setProductId(id);
    go(3);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!session || !product) return;
    if (!complete) {
      setError("Captura azufre, cloro, poder calorífico y humedad.");
      return;
    }
    if (!form.sampled_on || form.sampled_on > today) {
      setError("La fecha de muestreo no puede ser futura.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await requestApi<{ id: number; level: ValidationLevel }>(session, "/api/fuels/validations", {
        method: "POST",
        body: JSON.stringify({
          product_id: product.id,
          sampled_on: form.sampled_on,
          lab_folio: form.lab_folio || null,
          sulfur_pct: values.sulfur,
          chlorine_pct: values.chlorine,
          calorific_value: values.calorific,
          water_pct: values.water,
          notes: form.notes || null,
        }),
      });
      notify(
        result.level === "verde" ? "success" : result.level === "amarillo" ? "warning" : "error",
        `Validación en ${VALIDATION_LABELS[result.level].toLowerCase()}`,
        result.level === "rojo"
          ? `${product.name} no cumple los estándares: no se podrá programar ni recibir hasta una nueva validación.`
          : `${product.name} quedó ${result.level === "verde" ? "dentro de los estándares" : "en zona de precaución"} y ya se puede programar.`,
      );
      await onSaved();
      onClose();
    } catch (err) {
      setError(describeError(err, "No se pudo guardar la validación."));
    } finally {
      setBusy(false);
    }
  }

  const subtitle =
    step === 1 ? "Elige el proveedor que entregó la muestra." : step === 2 ? `${supplier?.business_name ?? ""} · elige el material a validar.` : "Cada valor se compara con nuestros estándares.";

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="modal modal-form fuel-validation-modal" role="dialog" aria-modal="true" aria-labelledby="fuel-validation-title">
        <div className="modal-header">
          <div className="modal-heading-icon"><FlaskConical size={19} /></div>
          <div>
            <h2 id="fuel-validation-title">{step === 3 && product ? `Validar ${product.name}` : "Nueva validación"}</h2>
            <p>{subtitle}</p>
          </div>
          <button className="icon-button close-modal" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={20} /></button>
        </div>
        <Stepper step={step} onGo={go} />

        {step === 1 && (
          <div className="fuel-pick-body">
            <label className="search-box">
              <Search size={15} />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar proveedor" aria-label="Buscar proveedor" autoFocus />
              {query && <button type="button" onClick={() => setQuery("")} aria-label="Limpiar búsqueda"><X size={14} /></button>}
            </label>
            <ul className="fuel-pick-list">
              {candidates.map(({ supplier: item, products }) => {
                const pending = products.filter((product) => product.validation_level === "pendiente").length;
                return (
                  <li key={item.id}>
                    <button type="button" className={`fuel-pick${item.id === supplierId ? " selected" : ""}`} onClick={() => pickSupplier(item.id)}>
                      <span className="fuel-pick-icon"><Building2 size={16} /></span>
                      <span className="fuel-pick-text">
                        <strong>{item.business_name}</strong>
                        <small>{products.length} {products.length === 1 ? "material" : "materiales"}{pending ? ` · ${pending} sin validar` : ""}</small>
                      </span>
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
            {candidates.length === 0 && (
              <p className="epp-empty">{query ? "Ningún proveedor coincide con la búsqueda." : "No hay proveedores con materiales registrados. Agrégalos en Proveedores."}</p>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="fuel-pick-body">
            <ul className="fuel-pick-list">
              {materials.map((item) => (
                <li key={item.id}>
                  <button type="button" className={`fuel-pick${item.id === productId ? " selected" : ""}`} onClick={() => pickProduct(item.id)}>
                    <span className="fuel-pick-icon"><FlaskConical size={16} /></span>
                    <span className="fuel-pick-text">
                      <strong>{item.name}</strong>
                      <small>{item.validated_on ? `Último muestreo ${formatDay(item.validated_on)}` : item.description || "Sin validar"}</small>
                    </span>
                    <ValidationBadge level={item.validation_level} />
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="modal-actions">
              <button type="button" className="button button-neutral" onClick={() => go(1)}><ArrowLeft size={16} /> Atrás</button>
            </div>
          </div>
        )}

        {step === 3 && product && (
          <form className="employee-form" onSubmit={submit} noValidate>
            <div className="fuel-pick-summary">
              <span><small>Proveedor</small><strong>{supplier?.business_name ?? "—"}</strong></span>
              <span><small>Material</small><strong>{product.name}</strong></span>
              <ValidationBadge level={product.validation_level} />
            </div>
            <div className="form-grid fuel-grid-2">
              <Field label="Fecha de muestreo" required><input type="date" value={form.sampled_on} max={today} onChange={(e) => setForm({ ...form, sampled_on: e.target.value })} /></Field>
              <Field label="Folio de laboratorio"><input value={form.lab_folio} onChange={(e) => setForm({ ...form, lab_folio: e.target.value })} maxLength={60} /></Field>
              {QUALITY_PARAMS.map((param) => {
                const level = levels[param.key];
                const standard = standardOf(standards, param.key);
                const ranges = standard ? standardRanges(standard, param.key === "calorific" ? 0 : 2) : null;
                return (
                  <Field key={param.key} label={`${param.label} (${param.unit})`} required>
                    <input
                      inputMode="decimal"
                      className={level === "pendiente" ? "" : `fuel-input-${level}`}
                      value={form[param.key]}
                      onChange={(e) => setForm({ ...form, [param.key]: e.target.value })}
                      placeholder={ranges ? `Verde ${ranges.verde}` : ""}
                    />
                    {level !== "pendiente" && <span className={`fuel-input-level ${level}`}>{VALIDATION_LABELS[level]}{ranges ? ` · verde ${ranges.verde}` : ""}</span>}
                  </Field>
                );
              })}
              <div className="fuel-span-3"><Field label="Observaciones"><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} maxLength={300} /></Field></div>
            </div>

            {complete && (
              <div className={`fuel-projection fuel-projection-${overall}`}>
                <strong>Dictamen: </strong><ValidationBadge level={overall} />
                <p>
                  {overall === "verde" && "Todos los parámetros dentro de los estándares."}
                  {overall === "amarillo" && "Al menos un parámetro está en zona de precaución. Se podrá programar con seguimiento."}
                  {overall === "rojo" && "Al menos un parámetro está fuera de estándar. Se guardará como rojo y el residuo no se podrá programar ni recibir."}
                </p>
              </div>
            )}

            {error && <p className="inline-error" role="alert">{error}</p>}
            <div className="modal-actions">
              <button type="button" className="button button-neutral" onClick={() => go(materials.length > 1 ? 2 : 1)} disabled={busy}><ArrowLeft size={16} /> Atrás</button>
              <button type="submit" className="button button-gold" disabled={busy}><Save size={17} /> {busy ? <BusyLabel>Guardando…</BusyLabel> : "Guardar validación"}</button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ajustar estándares (límite verde y límite rojo de cada parámetro)
// ---------------------------------------------------------------------------
export function StandardsModal({ standards, onClose, onSaved }: { standards: FuelStandard[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const { session } = useAuth();
  const notify = useNotify();
  const [draft, setDraft] = useState(() =>
    Object.fromEntries(standards.map((item) => [item.parameter, { green: String(item.green_limit), red: String(item.red_limit) }])) as Record<QualityParam, { green: string; red: string }>,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!session) return;
    const changes: { parameter: QualityParam; green_limit: number; red_limit: number }[] = [];
    for (const standard of standards) {
      const green = parseNumber(draft[standard.parameter]?.green ?? "");
      const red = parseNumber(draft[standard.parameter]?.red ?? "");
      if (green === null || red === null || green < 0 || red < 0) {
        setError(`Revisa los límites de ${standard.label}.`);
        return;
      }
      if (standard.direction === "max" ? green > red : green < red) {
        setError(`En ${standard.label} el límite verde debe ser ${standard.direction === "max" ? "menor o igual" : "mayor o igual"} que el rojo.`);
        return;
      }
      if (green !== standard.green_limit || red !== standard.red_limit) changes.push({ parameter: standard.parameter, green_limit: green, red_limit: red });
    }
    if (changes.length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    setError("");
    try {
      for (const change of changes) {
        await requestApi(session, "/api/fuels/standards", { method: "PUT", body: JSON.stringify(change) });
      }
      notify("success", "Estándares actualizados", "Aplican a las validaciones que se capturen desde ahora.");
      await onSaved();
      onClose();
    } catch (err) {
      setError(describeError(err, "No se pudieron guardar los estándares."));
      await onSaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="modal modal-form" role="dialog" aria-modal="true" aria-labelledby="fuel-standards-title">
        <div className="modal-header">
          <div className="modal-heading-icon"><Pencil size={19} /></div>
          <div>
            <h2 id="fuel-standards-title">Ajustar estándares</h2>
            <p>Entre el límite verde y el rojo, el valor queda en amarillo. Las validaciones ya capturadas conservan su dictamen.</p>
          </div>
          <button className="icon-button close-modal" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={20} /></button>
        </div>
        <form className="employee-form" onSubmit={submit} noValidate>
          <div className="form-grid fuel-grid-2">
            {QUALITY_PARAMS.map((param) => {
              const standard = standardOf(standards, param.key);
              if (!standard) return null;
              const word = standard.direction === "max" ? "máximo" : "mínimo";
              return [
                <Field key={`${param.key}-g`} label={`${param.label}: verde ${word} (${param.unit})`} required>
                  <input inputMode="decimal" value={draft[param.key]?.green ?? ""} onChange={(e) => setDraft({ ...draft, [param.key]: { ...draft[param.key], green: e.target.value } })} />
                </Field>,
                <Field key={`${param.key}-r`} label={`${param.label}: amarillo ${word} (${param.unit})`} required>
                  <input inputMode="decimal" value={draft[param.key]?.red ?? ""} onChange={(e) => setDraft({ ...draft, [param.key]: { ...draft[param.key], red: e.target.value } })} />
                </Field>,
              ];
            })}
          </div>
          <p className="field-hint">
            Azufre, cloro y humedad: entre menos, mejor (por encima del límite amarillo, rojo). Poder calorífico: entre más, mejor (por debajo del límite amarillo, rojo).
          </p>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="button button-neutral" onClick={onClose} disabled={busy}>Cancelar</button>
            <button type="submit" className="button button-gold" disabled={busy}><Save size={17} /> {busy ? <BusyLabel>Guardando…</BusyLabel> : "Guardar estándares"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
