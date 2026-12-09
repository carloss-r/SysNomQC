// Facturas: tipos, lectura de datos del texto del PDF, flujo de pago y resúmenes semanales y mensuales.
// Sin dependencias de servidor ni de navegador: lo usan la API y la pantalla.
//
// Flujo (migración 202611240002_facturas_flujo_pago.sql). Lo cargado del PDF ya no se modifica:
//   1. Enviada (al cargar el PDF; su folio es el número de la factura, p. ej. 5356: con él se busca)
//   2. Firmada / autorizada
//   3. Cargada al sistema
//   → Contrarecibo (PDF): debe traer el mismo número de factura y folio fiscal (UUID); si no, se rechaza.
//     De él se lee la fecha programada de pago (avisos el día del pago). Queda pendiente el complemento
//   → Complemento de pago (PDF): se verifica contra el UUID y la factura queda CERRADA.
// Las facturas son nuestras: nosotros las cobramos. Cada semana se cierran las facturas que se cargaron en ella.

/** Estatus heredado: "incidente" solo existe en facturas anteriores al flujo nuevo. */
export type InvoiceStatus = "pendiente" | "incidente";

/** Estado del documento (los tres cuadritos): solo avanza. */
export type InvoiceStage = "enviada" | "firmada" | "cargada";

export const INVOICE_STAGES: InvoiceStage[] = ["enviada", "firmada", "cargada"];

export const INVOICE_STAGE_LABELS: Record<InvoiceStage, string> = {
  enviada: "Enviada",
  firmada: "Firmada / autorizada",
  cargada: "Cargada al sistema",
};

/** Siguiente estado del documento (null si ya está cargada al sistema). */
export const nextInvoiceStage = (stage: InvoiceStage): InvoiceStage | null =>
  stage === "enviada" ? "firmada" : stage === "firmada" ? "cargada" : null;

export type Invoice = {
  id: number;
  /** Sede de la factura (Campeche, Lagunas, Cruz Azul o El Carmen). No cambia después de cargarla. */
  site: string;
  /** Folio = número de la factura que trae su PDF (p. ej. 5356). Único; con él se busca. FAC-00001 solo en facturas antiguas sin número. */
  folio: string;
  /** Número de factura tal como se leyó del PDF. */
  pdf_folio: string | null;
  file_path: string;
  file_name: string;
  file_size: number;
  invoice_date: string;
  due_date: string | null;
  uuid: string | null;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  /** Siempre MXN en las facturas nuevas. */
  currency: string;
  status: InvoiceStatus;
  incident_description: string | null;
  stage: InvoiceStage;
  signed_at: string | null;
  signed_by_name: string | null;
  loaded_at: string | null;
  loaded_by_name: string | null;
  receipt_path: string | null;
  receipt_name: string | null;
  /** Fecha programada de pago: se lee del contrarecibo ("programada a pago para el día 20/11/26"). Genera avisos. */
  payment_date: string | null;
  receipt_at: string | null;
  receipt_by_name: string | null;
  /** Número de factura y folio fiscal que trae el contrarecibo (null: cargado antes de verificarse). */
  receipt_folio: string | null;
  receipt_uuid: string | null;
  /** true: fecha leída del contrarecibo · false: capturada a mano · null: contrarecibo anterior. */
  payment_date_from_pdf: boolean | null;
  complement_path: string | null;
  complement_name: string | null;
  complement_at: string | null;
  complement_by_name: string | null;
  /** true: el complemento menciona el UUID de la factura · false: no · null: no se pudo revisar. */
  complement_verified: boolean | null;
  text_pages: number;
  has_text: boolean;
  /** Solo vienen al pedir una factura (no en la lista). */
  text_content?: string;
  events?: InvoiceEvent[];
  created_at: string;
  created_by_name: string | null;
  updated_at: string;
  updated_by_name: string | null;
};

export type InvoiceEventKind =
  | "enviada"
  | "firmada"
  | "cargada"
  | "contrarecibo"
  | "complemento"
  | "eliminada"
  | "eliminacion_solicitada"
  | "eliminacion_rechazada";

/** Paso del historial: lo escribe la base y nadie lo modifica. */
export type InvoiceEvent = {
  id: number;
  event: InvoiceEventKind;
  detail: Record<string, string | number | boolean | null>;
  at: string;
  by_name: string | null;
};

export const INVOICE_EVENT_LABELS: Record<InvoiceEventKind, string> = {
  enviada: "Factura cargada (enviada)",
  firmada: "Firmada / autorizada",
  cargada: "Cargada al sistema",
  contrarecibo: "Contrarecibo cargado",
  complemento: "Complemento de pago · factura cerrada",
  eliminada: "Factura eliminada",
  eliminacion_solicitada: "Eliminación solicitada",
  eliminacion_rechazada: "Solicitud de eliminación rechazada",
};

/** Solicitud de eliminación: la hace quien lleva facturas, con motivo; solo el Super administrador la resuelve. */
export type InvoiceDeletionRequest = {
  id: number;
  invoice_id: number;
  folio: string;
  site: string;
  reason: string;
  status: "pendiente" | "aprobada" | "rechazada";
  requested_by_name: string | null;
  requested_at: string;
  resolved_by_name: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
};

/** Mínimo y máximo del motivo de eliminación (la base lo vuelve a revisar). */
export const DELETION_REASON_MIN = 10;
export const DELETION_REASON_MAX = 1000;

export function deletionReasonProblem(reason: string): string | null {
  const value = reason.trim();
  if (value.length < DELETION_REASON_MIN) return `Explica el motivo (al menos ${DELETION_REASON_MIN} caracteres).`;
  if (value.length > DELETION_REASON_MAX) return `El motivo no puede pasar de ${DELETION_REASON_MAX} caracteres.`;
  return null;
}

/** Cerrada: ya tiene complemento de pago. */
export const isInvoicePaid = (invoice: Pick<Invoice, "complement_path">) => invoice.complement_path !== null;

/** Cerrada: con complemento de pago o con incidente (heredado). Ya no admite ningún paso. */
export const isInvoiceClosed = (invoice: Pick<Invoice, "complement_path" | "status">) =>
  isInvoicePaid(invoice) || invoice.status === "incidente";

/** Lo que sigue en el flujo de la factura. */
export type InvoiceStep = "firmar" | "cargar" | "contrarecibo" | "complemento" | "cerrada";

export function invoiceStep(invoice: Pick<Invoice, "stage" | "receipt_path" | "complement_path" | "status">): InvoiceStep {
  if (isInvoiceClosed(invoice)) return "cerrada";
  if (invoice.stage === "enviada") return "firmar";
  if (invoice.stage === "firmada") return "cargar";
  return invoice.receipt_path === null ? "contrarecibo" : "complemento";
}

/** Cierre: sin contrarecibo aún, falta el complemento (ya con contrarecibo) o cerrada (con complemento). */
export type PaymentState = "sin_contrarecibo" | "falta_complemento" | "cerrada";

export const PAYMENT_STATE_LABELS: Record<PaymentState, string> = {
  sin_contrarecibo: "Sin contrarecibo",
  falta_complemento: "Falta complemento",
  cerrada: "Cerrada",
};

export function paymentState(invoice: Pick<Invoice, "receipt_path" | "complement_path">): PaymentState {
  if (invoice.complement_path !== null) return "cerrada";
  return invoice.receipt_path === null ? "sin_contrarecibo" : "falta_complemento";
}

/** Solo el Super administrador elimina facturas (en cualquier estado); los demás solicitan la eliminación. */
export const canDeleteInvoice = (isSuperAdmin: boolean) => isSuperAdmin;

/** Día (YYYY-MM-DD, hora de la planta) en que se cargó la factura al sistema. */
export function uploadedOn(invoice: Pick<Invoice, "created_at">): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(invoice.created_at),
  );
}

/** ¿El complemento menciona el UUID de la factura? null si la factura no tiene UUID o el PDF no trae texto. */
export function complementMatches(uuid: string | null, complementText: string): boolean | null {
  if (!uuid || !complementText.trim()) return null;
  const clean = (value: string) => value.toUpperCase().replace(/[^0-9A-F]/g, "");
  return clean(complementText).includes(clean(uuid));
}

/** Datos que se detectan del texto de la factura. */
export type InvoiceFields = {
  invoice_date: string | null;
  due_date: string | null;
  folio: string | null;
  uuid: string | null;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
};

// ---------------------------------------------------------------------------
// Lectura del texto (facturas CFDI del SAT y formatos comerciales comunes)
// ---------------------------------------------------------------------------

const MONTHS: Record<string, number> = {
  ene: 1, enero: 1, jan: 1, feb: 2, febrero: 2, mar: 3, marzo: 3, abr: 4, abril: 4, apr: 4, may: 5, mayo: 5,
  jun: 6, junio: 6, jul: 7, julio: 7, ago: 8, agosto: 8, aug: 8, sep: 9, sept: 9, septiembre: 9, set: 9,
  oct: 10, octubre: 10, nov: 11, noviembre: 11, dic: 12, diciembre: 12, dec: 12,
};

const pad = (value: number) => String(value).padStart(2, "0");

function validDate(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Primera fecha que aparece en el texto: 2026-11-10, 10/11/2026 o 10/11/26 (día primero), 10 de noviembre de 2026, 10-nov-2026. */
export function findDate(text: string): string | null {
  const patterns: [RegExp, (m: RegExpMatchArray) => string | null][] = [
    [/(\d{4})-(\d{2})-(\d{2})/, (m) => validDate(+m[1]!, +m[2]!, +m[3]!)],
    [/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/, (m) => validDate(+m[3]!, +m[2]!, +m[1]!)],
    // Año de dos dígitos (11/12/26), como lo traen los contrarecibos: siempre 20xx.
    [/(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](\d{2})(?!\d)/, (m) => validDate(2000 + +m[3]!, +m[2]!, +m[1]!)],
    [
      /(\d{1,2})(?:\s+de)?[\s/.-]+([a-záéíóú]{3,10})\.?(?:\s+de(?:l)?)?[\s/.-]+(\d{4})/i,
      (m) => {
        const month = MONTHS[m[2]!.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")];
        return month ? validDate(+m[3]!, month, +m[1]!) : null;
      },
    ],
  ];
  let best: { index: number; value: string } | null = null;
  for (const [pattern, build] of patterns) {
    const global = new RegExp(pattern.source, `${pattern.flags}g`);
    for (const match of text.matchAll(global)) {
      const value = build(match);
      if (value && (!best || (match.index ?? 0) < best.index)) best = { index: match.index ?? 0, value };
      if (value) break;
    }
  }
  return best?.value ?? null;
}

/** "$38,570.00" → 38570; "1.978,35 €" → 1978.35. */
export function parseAmount(raw: string): number | null {
  const clean = raw.replace(/[^\d.,-]/g, "");
  if (!/\d/.test(clean)) return null;
  const lastDot = clean.lastIndexOf(".");
  const lastComma = clean.lastIndexOf(",");
  let normalized = clean;
  if (lastComma > lastDot && clean.length - lastComma - 1 === 2) {
    normalized = clean.replace(/\./g, "").replace(",", ".");
  } else {
    normalized = clean.replace(/,/g, "");
  }
  const value = Number(normalized);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : null;
}

const AMOUNT = String.raw`((?:[$€]|MXN|USD|EUR)?\s*-?\d{1,3}(?:[.,\s]\d{3})*(?:[.,]\d{2})?\s*(?:[$€]|MXN|USD|EUR|M\.N\.)?)`;

type AmountHit = { value: number; raw: string; index: number };

function amountsAfter(text: string, label: RegExp): AmountHit[] {
  const pattern = new RegExp(`${label.source}\\s*(?:\\([^)]{0,20}\\))?\\s*[:=]?\\s*${AMOUNT}`, "gi");
  const hits: AmountHit[] = [];
  for (const match of text.matchAll(pattern)) {
    const raw = match[match.length - 1] ?? "";
    const value = parseAmount(raw);
    if (value !== null) hits.push({ value, raw, index: match.index ?? 0 });
  }
  return hits;
}

const currencyOf = (raw: string): string | null =>
  /USD|US\$|D[oó]lar/i.test(raw) ? "USD" : /EUR|€/.test(raw) ? "EUR" : /MXN|M\.N\.|\$/.test(raw) ? "MXN" : null;

/** Si hay varios montos, se prefiere el que está en pesos y, después, el último del documento. */
function pick(hits: AmountHit[], currency: string | null): AmountHit | null {
  if (hits.length === 0) return null;
  const same = currency ? hits.filter((hit) => currencyOf(hit.raw) === currency) : [];
  const list = same.length ? same : hits;
  return list[list.length - 1] ?? null;
}

function labeled(text: string, label: RegExp, value: RegExp): string | null {
  const match = text.match(new RegExp(`${label.source}\\s*[:#.]?\\s*${value.source}`, "i"));
  return match?.[1]?.trim() ?? null;
}

const UUID_PATTERN = /([0-9A-F]{8})\s*-\s*([0-9A-F]{4})\s*-\s*([0-9A-F]{4})\s*-\s*([0-9A-F]{4})\s*-\s*([0-9A-F]{12})(?![0-9A-F])/gi;

/** Folios fiscales (UUID del SAT) del texto, sin repetir. Tolera saltos de línea dentro del UUID. */
export function findUuids(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(UUID_PATTERN)) found.add(match.slice(1, 6).join("-").toUpperCase());
  return Array.from(found);
}

const findUuid = (text: string) => findUuids(text)[0] ?? null;

/** Compara folios sin importar mayúsculas, espacios, guiones ni ceros a la izquierda ("A-0057" = "a57"). */
export function sameFolio(a: string | null, b: string | null): boolean {
  const clean = (value: string) => value.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^([A-Z]*)0+(?=\d)/, "$1");
  return a !== null && b !== null && clean(a) !== "" && clean(a) === clean(b);
}

/** Detecta los datos principales de la factura a partir de su texto (moneda nacional). Lo no encontrado queda en null. */
export function parseInvoiceText(source: string): InvoiceFields {
  const text = source.replace(/\s+/g, " ").trim();

  const uuid = findUuid(text);

  const dateLabel = /(?:fecha\s+(?:y\s+hora\s+)?(?:de\s+)?(?:emisi[oó]n|expedici[oó]n|factura(?:ci[oó]n)?)|fecha)/;
  const dateText = labeled(text, dateLabel, /(.{0,40})/);
  const invoice_date = (dateText && findDate(dateText)) ?? findDate(text);
  const dueText = labeled(text, /(?:fecha\s+(?:de\s+)?)?(?:vencimiento|vence|fecha\s+l[ií]mite(?:\s+de\s+pago)?)/, /(.{0,40})/);
  const due_date = dueText ? findDate(dueText) : null;

  // Folio de la factura: el número de la esquina superior ("FACTURA 5356", "Folio: A-123", "No. de factura 88").
  const folio =
    labeled(text, /(?:n[º°o.]?\s*(?:de\s+)?factura|folio(?!\s+fiscal)|factura\s+n[º°o.]?|\bfactura(?!\s+ser))/, /([A-Z]{0,5}-?\d[\d-]{0,30})\b/) ?? null;

  const totals = amountsAfter(text, /(?<!sub)total(?:\s+a\s+pagar|\s+factura|\s+neto|\s+general)?/);
  // Moneda nacional: si hay montos en varias monedas, se toman los que están en pesos.
  const total = pick(totals, "MXN");
  const subtotal = pick(amountsAfter(text, /sub\s*-?\s*total/), "MXN");
  const tax = pick(amountsAfter(text, /(?:I\.?V\.?A\.?|impuestos?\s+trasladados?)(?:\s+trasladado)?(?:\s+\d{1,2}(?:[.,]\d+)?\s*%)?/), "MXN");

  return {
    invoice_date,
    due_date,
    folio,
    uuid,
    subtotal: subtotal?.value ?? null,
    tax: tax?.value ?? null,
    total: total?.value ?? null,
  };
}

// ---------------------------------------------------------------------------
// Contrarecibo: trae el número de factura, su folio fiscal y la fecha programada de pago
// ---------------------------------------------------------------------------

export type ReceiptFields = {
  /** Folios fiscales (UUID) que menciona el contrarecibo. */
  uuids: string[];
  /** Número de factura que menciona (el que va junto al folio fiscal). */
  folio: string | null;
  /** "Su factura será programada a pago para el día 20/11/26". */
  payment_date: string | null;
};

const DATE_TOKEN = String.raw`\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}`;

/** Lee el contrarecibo. Su texto viene desordenado (formato con rayas), así que se busca por cercanía. */
export function parseReceiptText(source: string): ReceiptFields {
  const text = source.replace(/\s+/g, " ").trim();
  const uuids = findUuids(text);

  // El número de factura va justo antes (o después) de su folio fiscal: "Estimado Proveedor 5356 A82150F2-…".
  let folio: string | null = null;
  const firstUuid = text.search(new RegExp(UUID_PATTERN.source, "i"));
  if (firstUuid > 0) {
    folio = text.slice(Math.max(0, firstUuid - 40), firstUuid).match(/([A-Z]{0,5}-?\d{1,15})\s*$/i)?.[1] ?? null;
  }
  folio ??= labeled(text, /(?:n[º°o.]?\s*(?:de\s+)?factura|folio(?!\s+fiscal)|factura\s+n[º°o.]?)/, /([A-Z]{0,5}-?\d[\d-]{0,30})\b/);

  // Fecha de pago: la que acompaña a "programada a pago para el día". Primero después de la frase
  // y, si el PDF la puso antes (como en el formato de Cruz Azul), la fecha inmediatamente anterior.
  let payment_date: string | null = null;
  const phrase = /(?:programad[ao]\s+(?:a|para)\s+(?:su\s+)?pago|fecha\s+(?:programada\s+)?de\s+pago|pago\s+para\s+el\s+d[ií]a)/i;
  const at = text.search(phrase);
  if (at >= 0) {
    const after = text.slice(at).match(new RegExp(String.raw`^.{0,60}?d[ií]a\s*[_\s]*(${DATE_TOKEN})`, "i"))?.[1];
    const before = Array.from(text.slice(Math.max(0, at - 60), at).matchAll(new RegExp(DATE_TOKEN, "g"))).at(-1)?.[0];
    payment_date = (after && findDate(after)) || (before && findDate(before)) || null;
  }
  // Último recurso: la fecha más lejana del contrarecibo (la de pago siempre es posterior a la de factura y de recepción).
  if (!payment_date) {
    const dates = Array.from(text.matchAll(new RegExp(DATE_TOKEN, "g")), (match) => findDate(match[0])).filter((day): day is string => day !== null);
    payment_date = dates.sort().at(-1) ?? null;
  }

  return { uuids, folio, payment_date };
}

/** ¿El PDF es una factura (CFDI timbrado) y no un contrarecibo? Evita "comparar" la factura consigo misma. */
export const looksLikeCfdi = (text: string) =>
  /representaci[oó]n\s+impresa\s+de\s+un\s+cfdi|sello\s+digital\s+del\s+(?:sat|cfdi)|cadena\s+original\s+del\s+complemento/i.test(text);

/** Mensaje de la API cuando el contrarecibo no trae la fecha de pago: la pantalla entonces la pide a mano. */
export const RECEIPT_DATE_MISSING = "No se encontró la fecha de pago en el contrarecibo. Captúrala tal como viene en el PDF.";

/** Resultado de comparar el contrarecibo con su factura: cada dato con su estado (para los indicadores verde/rojo). */
export type ReceiptCheck = {
  folio: { ok: boolean | null; expected: string | null; found: string | null };
  uuid: { ok: boolean | null; expected: string | null; found: string | null };
  payment_date: string | null;
  /** El PDF es la propia factura (CFDI), no un contrarecibo. */
  isInvoice: boolean;
  /** El PDF no trae texto (escaneado). */
  noText: boolean;
};

export function checkReceipt(invoice: Pick<Invoice, "uuid" | "pdf_folio" | "folio">, receiptText: string): ReceiptCheck {
  const expectedFolio = invoice.pdf_folio ?? (invoice.folio.startsWith("FAC-") ? null : invoice.folio);
  const noText = !receiptText.trim();
  const receipt = parseReceiptText(receiptText);
  let foundFolio: string | null = receipt.folio;
  if (expectedFolio && !sameFolio(foundFolio, expectedFolio)) {
    // El número puede venir pegado a otros textos: cuenta si aparece como número suelto en el contrarecibo.
    const tokens = receiptText.toUpperCase().match(/[A-Z]{0,5}-?\d+/g) ?? [];
    const token = tokens.find((value) => sameFolio(value, expectedFolio));
    if (token) foundFolio = token;
  }
  const expectedUuid = invoice.uuid?.toUpperCase() ?? null;
  const foundUuid = expectedUuid && receipt.uuids.includes(expectedUuid) ? expectedUuid : (receipt.uuids[0] ?? null);
  return {
    folio: { ok: noText || !expectedFolio ? null : sameFolio(foundFolio, expectedFolio), expected: expectedFolio, found: foundFolio },
    uuid: { ok: noText || !expectedUuid ? null : foundUuid === expectedUuid, expected: expectedUuid, found: foundUuid },
    payment_date: receipt.payment_date,
    isInvoice: looksLikeCfdi(receiptText),
    noText,
  };
}

/** Por qué se rechaza el contrarecibo (vacío = es de esta factura). Mismo criterio en la pantalla y en la API. */
export function receiptProblems(check: ReceiptCheck): string[] {
  if (check.noText) return ["El contrarecibo no trae texto (parece escaneado): no se puede comparar con la factura. Sube el PDF original."];
  if (check.isInvoice) return ["Ese PDF es una factura (CFDI), no un contrarecibo. Sube el contrarecibo que entrega el cliente."];
  if (!check.folio.expected && !check.uuid.expected) return ["La factura no tiene número de factura ni folio fiscal para comparar con el contrarecibo."];
  const problems: string[] = [];
  if (check.folio.ok === false) {
    problems.push(check.folio.found
      ? `El número de factura del contrarecibo (${check.folio.found}) no es el de la factura (${check.folio.expected}).`
      : `El contrarecibo no menciona el número de factura ${check.folio.expected}.`);
  }
  if (check.uuid.ok === false) {
    problems.push(check.uuid.found
      ? `El folio fiscal del contrarecibo (${check.uuid.found}) no es el de la factura (${check.uuid.expected}).`
      : "El contrarecibo no trae el folio fiscal (UUID).");
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Complemento de pago (CFDI de pago): debe mencionar el folio fiscal de la factura que paga
// ---------------------------------------------------------------------------

export type ComplementCheck = {
  /** Folio fiscal de la factura dentro del complemento (IdDocumento). */
  uuid: { ok: boolean | null; expected: string | null; found: string | null };
  /** Número de la factura (si el complemento lo trae). Solo informativo. */
  folio: { ok: boolean | null; expected: string | null };
  /** Total de la factura entre los importes del complemento. Solo informativo. */
  amount: { ok: boolean | null; expected: number | null };
  /** Fecha de pago que declara el complemento. */
  paid_on: string | null;
  noText: boolean;
};

const amountVariants = (value: number) => {
  const fixed = value.toFixed(2);
  const [int, dec] = fixed.split(".");
  return [fixed, `${int!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${dec}`];
};

export function checkComplement(invoice: Pick<Invoice, "uuid" | "pdf_folio" | "folio" | "total">, source: string): ComplementCheck {
  const text = source.replace(/\s+/g, " ").trim();
  const noText = text === "";
  const expectedUuid = invoice.uuid?.toUpperCase() ?? null;
  const uuids = findUuids(text);
  const expectedFolio = invoice.pdf_folio ?? (invoice.folio.startsWith("FAC-") ? null : invoice.folio);
  const tokens = text.toUpperCase().match(/[A-Z]{0,5}-?\d+/g) ?? [];
  const paidText = labeled(text, /fecha\s+(?:y\s+hora\s+)?(?:de\s+)?pago/, /(.{0,40})/);
  return {
    uuid: {
      ok: noText || !expectedUuid ? null : complementMatches(expectedUuid, text),
      expected: expectedUuid,
      found: expectedUuid && uuids.includes(expectedUuid) ? expectedUuid : null,
    },
    folio: { ok: noText || !expectedFolio ? null : tokens.some((token) => sameFolio(token, expectedFolio)), expected: expectedFolio },
    amount: {
      ok: noText || invoice.total === null ? null : amountVariants(invoice.total).some((variant) => text.includes(variant)),
      expected: invoice.total,
    },
    paid_on: paidText ? findDate(paidText) : null,
    noText,
  };
}

/** Días entre hoy y la fecha programada de pago (negativo = ya pasó). */
export function daysUntil(today: string, day: string): number {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

// ---------------------------------------------------------------------------
// Resúmenes
// ---------------------------------------------------------------------------

/** Lunes de la semana de una fecha YYYY-MM-DD. */
export function weekStart(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  const value = new Date(Date.UTC(year!, month! - 1, date!));
  const offset = (value.getUTCDay() + 6) % 7;
  value.setUTCDate(value.getUTCDate() - offset);
  return value.toISOString().slice(0, 10);
}

/** Lo de un periodo (semana o mes): las facturas que se cargaron en él y cuántas ya se cerraron. */
export type InvoiceSummary = {
  key: string;
  /** Facturas cargadas al sistema en el periodo (por fecha de carga). */
  count: number;
  total: number;
  /** De esas: cuántas ya se firmaron, se cargaron al sistema y tienen contrarecibo. */
  signed: number;
  loaded: number;
  receipts: number;
  /** Con contrarecibo y sin complemento todavía. */
  missingComplement: number;
  /** Cerradas (con complemento de pago) y su monto. */
  closed: number;
  closedAmount: number;
  /** Con incidente (heredado): ya no se cierran por el flujo. */
  incidents: number;
};

const round = (value: number) => Math.round(value * 100) / 100;

const emptySummary = (key: string): InvoiceSummary => ({
  key, count: 0, total: 0, signed: 0, loaded: 0, receipts: 0, missingComplement: 0, closed: 0, closedAmount: 0, incidents: 0,
});

/** Periodo cerrado: todas sus facturas tienen complemento (o están cerradas por incidente). */
export const isPeriodClosed = (summary: InvoiceSummary) => summary.count > 0 && summary.closed + summary.incidents === summary.count;

/** Agrupa por el periodo en que se cargó cada factura. Devuelve los periodos del más reciente al más antiguo. */
export function groupSummaries(invoices: Invoice[], period: (day: string) => string): InvoiceSummary[] {
  const groups = new Map<string, InvoiceSummary>();
  for (const invoice of invoices) {
    const key = period(uploadedOn(invoice));
    const item = groups.get(key) ?? groups.set(key, emptySummary(key)).get(key)!;
    const amount = invoice.total ?? 0;
    item.count += 1;
    item.total = round(item.total + amount);
    if (invoice.stage !== "enviada") item.signed += 1;
    if (invoice.stage === "cargada") item.loaded += 1;
    if (invoice.receipt_path) item.receipts += 1;
    const state = paymentState(invoice);
    if (state === "cerrada") {
      item.closed += 1;
      item.closedAmount = round(item.closedAmount + amount);
    } else if (invoice.status === "incidente") {
      item.incidents += 1;
    } else if (state === "falta_complemento") {
      item.missingComplement += 1;
    }
  }
  return Array.from(groups.values()).sort((a, b) => b.key.localeCompare(a.key));
}

/** Mismo resumen para una lista completa (una sola llave). */
export const summarize = (key: string, invoices: Invoice[]) => groupSummaries(invoices, () => key)[0] ?? emptySummary(key);

/** Pesos mexicanos ("$1,234.50"). */
export function formatMoney(value: number | null | undefined, currency = "MXN"): string {
  if (value === null || value === undefined) return "—";
  try {
    return new Intl.NumberFormat("es-MX", { style: "currency", currency, minimumFractionDigits: 2 }).format(value);
  } catch {
    return `${value.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  }
}
