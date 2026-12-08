// Combustibles alternos y sustitución térmica (especificación en Archivos/ModuloCoque.txt).
// Estas fórmulas y límites son los mismos que aplica la base de datos
// (supabase/migrations/202611100001_combustibles_alternos.sql); la base es la que bloquea.

/**
 * Estándares reales de la planta (los mismos que carga 202612080001 en fuel_quality_standards).
 * El de cloro rige también el análisis por embarque capturado en la bitácora de báscula;
 * la validación de residuos usa los estándares editables de la base.
 */
export const QUALITY_LIMITS = {
  minCalorific: 7500, // cal/g
  maxChlorine: 0.8, // %
  maxWater: 3.0, // %
  maxSulfur: 5.0, // %
} as const;

/** Línea base del coque de petróleo (cal/g). */
export const COKE_CALORIFIC = 7500;
/** Límite autorizado por SEMARNAT para el horno (% de sustitución térmica). */
export const SEMARNAT_LIMIT = 30;
/** Hasta este % el semáforo está en verde. */
export const GREEN_UNTIL = 25;
/** Días antes del vencimiento del permiso SEMARNAT en que se avisa. */
export const PERMIT_WARNING_DAYS = 30;
/** Plazo para corregir un embarque con cloro fuera de especificación. */
export const COMPENSATION_DAYS = 2;

export type SemaphoreLevel = "verde" | "amarillo" | "rojo" | "sin_datos";
export type CommercialScheme = "cobro" | "pago" | "valor_cero";
export type ScheduleStatus = "programado" | "en_planta" | "recibido" | "rechazado" | "cancelado";
/**
 * en_planta: llegó (Recepción) y espera la validación de la carga.
 * validado: carga analizada y con tipo de valor; espera la descarga.
 * descargado: ya se descargó; espera el ticket de báscula.
 * cerrado: báscula capturó total y tara (fin). rechazado: no se descargó (motivo obligatorio).
 */
export type ReceptionStatus = "en_planta" | "validado" | "descargado" | "cerrado" | "rechazado" | "cancelado";

export const SCHEME_LABELS: Record<CommercialScheme, string> = { cobro: "Se cobra", pago: "Se paga", valor_cero: "Valor cero" };
export const SCHEME_HINTS: Record<CommercialScheme, string> = {
  cobro: "El proveedor nos paga por recibir el residuo.",
  pago: "Pagamos al proveedor por el material.",
  valor_cero: "Sin cobro ni pago (p. ej. valores no adecuados que requieren mano de obra).",
};
export const SCHEDULE_STATUS_LABELS: Record<ScheduleStatus, string> = {
  programado: "Programado",
  en_planta: "En planta",
  recibido: "Recibido",
  rechazado: "Rechazado",
  cancelado: "Cancelado",
};
export const RECEPTION_STATUS_LABELS: Record<ReceptionStatus, string> = {
  en_planta: "Por validar",
  validado: "Por descargar",
  descargado: "Espera báscula",
  cerrado: "Cerrado",
  rechazado: "Rechazado",
  cancelado: "Cancelado",
};

// ---------------------------------------------------------------------------
// Catálogo estándar de materiales (el mismo que fuel_materials en la base, 202612080002).
// Cada proveedor elige de aquí los materiales que entrega; algunos se dividen en tipos.
// ---------------------------------------------------------------------------
export type FuelMaterial = { code: string; category: string; name: string; hazardous?: boolean };
export const FUEL_MATERIALS: FuelMaterial[] = [
  { code: "carton", category: "Cartón", name: "Cartón" },
  { code: "pet", category: "PET", name: "PET" },
  { code: "caucho_llanta", category: "Cauchos", name: "Llanta" },
  { code: "caucho_manguera", category: "Cauchos", name: "Manguera" },
  { code: "caucho_hule", category: "Cauchos", name: "Hule" },
  { code: "polietileno_alta", category: "Polietilenos", name: "Alta densidad" },
  { code: "polietileno_baja", category: "Polietilenos", name: "Baja densidad" },
  { code: "textiles", category: "Textiles", name: "Textiles" },
  { code: "alfombras", category: "Alfombras", name: "Alfombras" },
  { code: "madera", category: "Madera", name: "Madera" },
  { code: "plasticos_ingenieria", category: "Plásticos de ingeniería", name: "Plásticos de ingeniería" },
  { code: "residuos_peligrosos", category: "Residuos peligrosos", name: "Residuos peligrosos", hazardous: true },
];
export const MATERIAL_BY_CODE = new Map(FUEL_MATERIALS.map((item) => [item.code, item]));
/** "Cauchos · Llanta", "Cartón" (cuando la categoría no se divide). Es el nombre que lleva el producto. */
export const materialLabel = (item: FuelMaterial) => (item.category === item.name ? item.name : `${item.category} · ${item.name}`);
/** Categorías en orden, con sus tipos. */
export const MATERIAL_CATEGORIES = FUEL_MATERIALS.reduce<{ category: string; items: FuelMaterial[] }[]>((groups, item) => {
  const group = groups.find((row) => row.category === item.category);
  if (group) group.items.push(item);
  else groups.push({ category: item.category, items: [item] });
  return groups;
}, []);
/** Residuos peligrosos: siempre se cobran, entre $1,000 y $1,500 por tonelada. */
export const HAZARDOUS_RATE = { min: 1000, max: 1500 } as const;

/** Valores del análisis de una carga en el mismo orden que QUALITY_PARAMS. */
export const loadValues = (row: Pick<FuelReception, "load_sulfur_pct" | "chlorine_pct" | "load_calorific" | "load_water_pct">): Record<QualityParam, number | null> => ({
  sulfur: row.load_sulfur_pct,
  chlorine: row.chlorine_pct,
  calorific: row.load_calorific,
  water: row.load_water_pct,
});

// ---------------------------------------------------------------------------
// Folios en texto (con prefijo para no confundir agenda y ticket)
// ---------------------------------------------------------------------------
/** Folio de programación: PRG-000079. */
export const scheduleFolio = (id: number) => `PRG-${String(id).padStart(6, "0")}`;
/** Folio del ticket de báscula: TKT-000012. */
export const ticketFolio = (id: number) => `TKT-${String(id).padStart(6, "0")}`;
export const LEVEL_LABELS: Record<SemaphoreLevel, string> = { verde: "Verde", amarillo: "Amarillo", rojo: "Rojo", sin_datos: "Sin datos" };

export type FuelProduct = {
  id: number;
  supplier_id: number;
  name: string;
  description: string | null;
  /** Valores de la última validación (null mientras no se valida). */
  calorific_value: number | null;
  chlorine_pct: number | null;
  water_pct: number | null;
  sulfur_pct: number | null;
  validation_level: ValidationLevel;
  validated_on: string | null;
  validated_by_name: string | null;
  scheme: CommercialScheme;
  rate_per_ton: number;
  /** Material del catálogo estándar (null en productos anteriores al catálogo). */
  material_code: string | null;
  active: boolean;
  updated_at: string;
  updated_by_name: string | null;
};

export type FuelSupplier = {
  id: number;
  business_name: string;
  rfc: string;
  address: string | null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  permit_number: string | null;
  permit_valid_until: string;
  permit_path: string | null;
  status: "aprobado" | "rechazado";
  status_note: string | null;
  created_at: string;
  updated_at: string;
  updated_by_name: string | null;
  products: FuelProduct[];
};

export type FuelSchedule = {
  id: number;
  scheduled_on: string;
  supplier_id: number;
  product_id: number;
  /** Ya no se captura al programar (quién maneja se registra en Recepción). Queda en registros anteriores. */
  carrier: string | null;
  estimated_tons: number;
  notes: string | null;
  status: ScheduleStatus;
  status_note: string | null;
  /** Reprogramación: fecha original, veces reprogramada y motivo de la última. */
  original_date: string | null;
  reschedule_count: number;
  reschedule_note: string | null;
  created_at: string;
  created_by_name: string | null;
};

export type FuelReception = {
  id: number;
  /** El manifiesto se revisa en físico; ya no se captura (queda en tickets anteriores). */
  manifest_folio: string | null;
  schedule_id: number | null;
  supplier_id: number;
  generator_name: string;
  generator_rfc: string;
  product_id: number;
  product_name: string;
  calorific_value: number;
  /** Empresa transportista (opcional). */
  carrier: string | null;
  driver: string;
  plates: string;
  vehicle: string | null;
  destination: string;
  /** Total del ticket de báscula (camión cargado). Se captura en Báscula · salida. */
  gross_kg: number | null;
  /** Hora de llegada (Recepción). */
  gross_at: string;
  discharged_at: string | null;
  discharged_by_name: string | null;
  reject_reason: string | null;
  /** Validación de la carga (el cloro del embarque va en chlorine_pct). */
  load_sulfur_pct: number | null;
  load_calorific: number | null;
  load_water_pct: number | null;
  load_level: "verde" | "amarillo" | "rojo" | null;
  load_lab_folio: string | null;
  load_notes: string | null;
  load_validated_at: string | null;
  load_validated_by_name: string | null;
  tare_kg: number | null;
  tare_at: string | null;
  net_kg: number | null;
  received_on: string | null;
  chlorine_pct: number | null;
  compensates_id: number | null;
  scheme: CommercialScheme | null;
  rate_per_ton: number | null;
  subtotal: number | null;
  month_pct_after: number | null;
  status: ReceptionStatus;
  notes: string | null;
  cancel_reason: string | null;
  created_by_name: string | null;
  closed_by_name: string | null;
};

export type FuelCoke = { month: string; coke_tons: number; notes: string | null; updated_at: string; updated_by_name: string | null };

/** Resumen de un mes (mismo cálculo que fuel_month_summary en la base). */
export type FuelMonthSummary = {
  month: string; // YYYY-MM
  alt_tons: number;
  alt_gcal: number;
  pending_tons: number;
  pending_gcal: number;
  coke_tons: number | null;
  coke_gcal: number | null;
  /** El coque del mes no se ha capturado; se proyecta con el de coke_month. */
  coke_estimated: boolean;
  coke_month: string | null;
  pct: number | null;
  level: SemaphoreLevel;
  projected_pct: number | null;
  projected_level: SemaphoreLevel;
};

// ---------------------------------------------------------------------------
// Memoria de cálculo
// ---------------------------------------------------------------------------

/** Energía (Gcal) = toneladas × poder calorífico (cal/g) / 1000. */
export const energyGcal = (tons: number, calPerGram: number) => (tons * calPerGram) / 1000;
export const cokeGcal = (tons: number) => energyGcal(tons, COKE_CALORIFIC);

/** % sustitución = alternos / (alternos + coque) × 100. null si aún no hay coque. */
export function substitutionPct(altGcal: number, coke: number | null): number | null {
  if (coke === null || altGcal + coke <= 0) return null;
  return (altGcal / (altGcal + coke)) * 100;
}

export function semaphoreLevel(pct: number | null): SemaphoreLevel {
  if (pct === null || Number.isNaN(pct)) return "sin_datos";
  const rounded = Math.round(pct * 10) / 10;
  if (rounded <= GREEN_UNTIL) return "verde";
  if (rounded < SEMARNAT_LIMIT) return "amarillo";
  return "rojo";
}

export const netTons = (reception: Pick<FuelReception, "net_kg">) => (reception.net_kg ?? 0) / 1000;
export const receptionGcal = (reception: Pick<FuelReception, "net_kg" | "calorific_value">) =>
  energyGcal(netTons(reception), reception.calorific_value);

export const monthOf = (day: string) => day.slice(0, 7);

/** Mismo cálculo que la base: recibido (cerrado) + programado pendiente, con el coque del mes o el último capturado. */
export function computeMonth(
  month: string,
  receptions: FuelReception[],
  schedule: FuelSchedule[],
  products: Map<number, FuelProduct>,
  coke: FuelCoke[],
  extraGcal = 0,
): FuelMonthSummary {
  const closed = receptions.filter((row) => row.status === "cerrado" && row.received_on && monthOf(row.received_on) === month);
  const altTons = closed.reduce((sum, row) => sum + netTons(row), 0);
  const altGcal = closed.reduce((sum, row) => sum + receptionGcal(row), 0);
  const pending = schedule.filter((row) => (row.status === "programado" || row.status === "en_planta") && monthOf(row.scheduled_on) === month);
  const pendingTons = pending.reduce((sum, row) => sum + row.estimated_tons, 0);
  const pendingGcal = pending.reduce((sum, row) => sum + energyGcal(row.estimated_tons, products.get(row.product_id)?.calorific_value ?? 0), 0);

  const sorted = [...coke].sort((a, b) => b.month.localeCompare(a.month));
  const own = sorted.find((row) => monthOf(row.month) === month);
  const base = own ?? sorted.find((row) => monthOf(row.month) < month);
  const cokeTons = base ? base.coke_tons : null;
  const coke_gcal = cokeTons === null ? null : cokeGcal(cokeTons);
  const pct = substitutionPct(altGcal, coke_gcal);
  const projected = substitutionPct(altGcal + pendingGcal + extraGcal, coke_gcal);

  return {
    month,
    alt_tons: altTons,
    alt_gcal: altGcal,
    pending_tons: pendingTons,
    pending_gcal: pendingGcal,
    coke_tons: cokeTons,
    coke_gcal,
    coke_estimated: !own && Boolean(base),
    coke_month: base ? monthOf(base.month) : null,
    pct,
    level: semaphoreLevel(pct),
    projected_pct: projected,
    projected_level: semaphoreLevel(projected),
  };
}

// ---------------------------------------------------------------------------
// Validación de residuos (semáforo contra nuestros estándares)
// Misma regla que fuel_param_level / fuel_worst_level en la base.
// ---------------------------------------------------------------------------
export type ValidationLevel = "pendiente" | "verde" | "amarillo" | "rojo";
export type QualityParam = "sulfur" | "chlorine" | "calorific" | "water";
export const VALIDATION_LABELS: Record<ValidationLevel, string> = { pendiente: "Sin validar", verde: "Verde", amarillo: "Amarillo", rojo: "Rojo" };

export type FuelStandard = {
  parameter: QualityParam;
  label: string;
  unit: string;
  /** max: entre menos, mejor (azufre, cloro, humedad). min: entre más, mejor (poder calorífico). */
  direction: "max" | "min";
  green_limit: number;
  red_limit: number;
  sort_order: number;
  updated_at: string;
  updated_by_name: string | null;
};

export type FuelValidation = {
  id: number;
  product_id: number;
  supplier_id: number;
  sampled_on: string;
  lab_folio: string | null;
  sulfur_pct: number;
  chlorine_pct: number;
  calorific_value: number;
  water_pct: number;
  sulfur_level: ValidationLevel;
  chlorine_level: ValidationLevel;
  calorific_level: ValidationLevel;
  water_level: ValidationLevel;
  level: ValidationLevel;
  notes: string | null;
  created_at: string;
  created_by_name: string | null;
};

/** Parámetros en el orden en que se capturan, con su campo en producto / validación. */
export const QUALITY_PARAMS: { key: QualityParam; field: "sulfur_pct" | "chlorine_pct" | "calorific_value" | "water_pct"; label: string; short: string; unit: string; decimals: number }[] = [
  { key: "sulfur", field: "sulfur_pct", label: "Azufre", short: "Azufre", unit: "%", decimals: 2 },
  { key: "chlorine", field: "chlorine_pct", label: "Cloro", short: "Cloro", unit: "%", decimals: 2 },
  { key: "calorific", field: "calorific_value", label: "Poder calorífico", short: "P. calorífico", unit: "cal/g", decimals: 0 },
  { key: "water", field: "water_pct", label: "Humedad", short: "Humedad", unit: "%", decimals: 1 },
];

export function paramLevel(standard: Pick<FuelStandard, "direction" | "green_limit" | "red_limit"> | undefined, value: number | null): ValidationLevel {
  if (!standard || value === null || Number.isNaN(value)) return "pendiente";
  if (standard.direction === "max") return value <= standard.green_limit ? "verde" : value <= standard.red_limit ? "amarillo" : "rojo";
  return value >= standard.green_limit ? "verde" : value >= standard.red_limit ? "amarillo" : "rojo";
}

export function worstLevel(levels: ValidationLevel[]): ValidationLevel {
  if (levels.includes("rojo")) return "rojo";
  if (levels.includes("amarillo")) return "amarillo";
  if (levels.includes("pendiente")) return "pendiente";
  return "verde";
}

/** Rangos legibles de un estándar: { verde: "≤ 0.80 %", amarillo: "0.81 – 1.00 %", rojo: "> 1.00 %" }. */
export function standardRanges(standard: FuelStandard, decimals: number) {
  const n = (value: number) => fmt(value, decimals);
  const unit = standard.unit === "%" ? " %" : ` ${standard.unit}`;
  return standard.direction === "max"
    ? { verde: `≤ ${n(standard.green_limit)}${unit}`, amarillo: `> ${n(standard.green_limit)} y ≤ ${n(standard.red_limit)}${unit}`, rojo: `> ${n(standard.red_limit)}${unit}` }
    : { verde: `≥ ${n(standard.green_limit)}${unit}`, amarillo: `≥ ${n(standard.red_limit)} y < ${n(standard.green_limit)}${unit}`, rojo: `< ${n(standard.red_limit)}${unit}` };
}

/** Un residuo se puede programar y recibir solo con su última validación en verde o amarillo. */
export const productUsable = (product: Pick<FuelProduct, "active" | "validation_level" | "calorific_value">) =>
  product.active && (product.validation_level === "verde" || product.validation_level === "amarillo") && product.calorific_value !== null;

/** Placa comparable: mayúsculas, sin espacios ni guiones ("ab-12 34" → "AB1234"). */
export const plateKey = (value: string) => value.toUpperCase().replace(/[^A-Z0-9Ñ]/g, "");

export const RFC_PATTERN = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;

/** Días entre dos fechas YYYY-MM-DD (b - a), sin pasar por zona horaria. */
export function daysBetween(a: string, b: string): number {
  const toUtc = (value: string) => {
    const [y, m, d] = value.slice(0, 10).split("-").map(Number);
    return Date.UTC(y!, (m ?? 1) - 1, d ?? 1);
  };
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

export type PermitState = { state: "vigente" | "por_vencer" | "vencido"; days: number };
export function permitState(validUntil: string, today: string): PermitState {
  const days = daysBetween(today, validUntil);
  if (days < 0) return { state: "vencido", days };
  if (days <= PERMIT_WARNING_DAYS) return { state: "por_vencer", days };
  return { state: "vigente", days };
}

/** Estatus técnico efectivo: un permiso vencido deja al proveedor como rechazado. */
export function supplierApproved(supplier: Pick<FuelSupplier, "status" | "permit_valid_until">, onDay: string): boolean {
  return supplier.status === "aprobado" && supplier.permit_valid_until >= onDay;
}

// ---------------------------------------------------------------------------
// Cloro por embarque y corrección cruzada (caso de referencia, sección 5)
// ---------------------------------------------------------------------------
export type ChlorineState = "sin_analisis" | "ok" | "en_plazo" | "corregido" | "penalizado";
export const CHLORINE_LABELS: Record<ChlorineState, string> = {
  sin_analisis: "Sin análisis",
  ok: "En especificación",
  en_plazo: "Fuera de especificación · en plazo de corrección",
  corregido: "Corregido (sin penalización)",
  penalizado: "Fuera de especificación · penalizado",
};

export function chlorineState(reception: FuelReception, all: FuelReception[], today: string): ChlorineState {
  if (reception.chlorine_pct === null) return "sin_analisis";
  if (reception.chlorine_pct <= QUALITY_LIMITS.maxChlorine) return "ok";
  if (all.some((row) => row.compensates_id === reception.id && row.status === "cerrado")) return "corregido";
  if (reception.received_on && daysBetween(reception.received_on, today) <= COMPENSATION_DAYS) return "en_plazo";
  return "penalizado";
}

/** Cloro promedio ponderado por peso de un embarque y su compensación. */
export function weightedChlorine(rows: Pick<FuelReception, "net_kg" | "chlorine_pct">[]): number | null {
  const valid = rows.filter((row) => row.chlorine_pct !== null && row.net_kg);
  const weight = valid.reduce((sum, row) => sum + row.net_kg!, 0);
  if (!weight) return null;
  return valid.reduce((sum, row) => sum + row.net_kg! * row.chlorine_pct!, 0) / weight;
}

/** Tickets que una carga del proveedor todavía puede compensar (y si ya usó su corrección del mes). */
export function compensationCandidates(supplierId: number, receptions: FuelReception[], today: string) {
  const month = monthOf(today);
  const used = receptions.some(
    (row) => row.supplier_id === supplierId && row.status === "cerrado" && row.compensates_id !== null && row.received_on && monthOf(row.received_on) === month,
  );
  const candidates = receptions.filter((row) => row.supplier_id === supplierId && chlorineState(row, receptions, today) === "en_plazo");
  return { used, candidates };
}

// ---------------------------------------------------------------------------
// Formato
// ---------------------------------------------------------------------------
export function fmt(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toLocaleString("es-MX", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}
export const money = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : value.toLocaleString("es-MX", { style: "currency", currency: "MXN" });

const PLANT_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" });

/** Día de la planta (YYYY-MM-DD) de una fecha y hora ISO. */
export function plantDayOf(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value.slice(0, 10) : PLANT_DAY.format(date);
}

/** Hoy en la planta (hora del centro de México), como YYYY-MM-DD. */
export function plantToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
