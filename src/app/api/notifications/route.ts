import { NextResponse, type NextRequest } from "next/server";
import { reportServerIncident } from "@/lib/incidents";
import {
  countNotifications,
  employeeNotifications,
  eppNotifications,
  fuelNotifications,
  INVOICE_PAYMENT_WARNING_DAYS,
  invoiceDeletionNotifications,
  invoicePaymentNotifications,
  purchaseNotifications,
  shortageNotifications,
  sortNotifications,
  type AppNotification,
  type EmployeeCheckRow,
  type EppStockRow,
  type FuelPermitRow,
  type InvoiceDeletionRow,
  type InvoicePaymentRow,
  type NotificationSourceStatus,
  type NotificationsResponse,
} from "@/lib/notifications";
import { daysBetween, PERMIT_WARNING_DAYS, plantToday } from "@/lib/fuels";
import { eppArticleLabel } from "@/lib/permissions";
import { getAuthenticatedClient } from "../employees/_server";
import { readPurchaseRequests } from "../epp/requests/_read";

const BATCH_SIZE = 1000;

// Respuesta reciente por usuario: varias pestañas abiertas, el foco de la ventana o volver a la
// pantalla no repiten las ~6 consultas a Supabase. "?fresh=1" la ignora (botón Actualizar, cambios de EPP).
const CACHE_TTL_MS = 60_000;
const MAX_CACHED_USERS = 500;
const recent = new Map<string, { body: NotificationsResponse; expires: number }>();
const MAX_ROWS = 20_000;
// La tabla aún no existe en este entorno (p. ej. falta ejecutar una migración).
const MISSING_TABLE_CODES = new Set(["42P01", "PGRST205", "42703", "PGRST202", "42883"]);

type PageResult<T> = { data: T[] | null; error: { code?: string; message: string } | null };

async function readAll<T>(readPage: (from: number, to: number) => PromiseLike<PageResult<T>>) {
  const rows: T[] = [];
  while (rows.length < MAX_ROWS) {
    const { data, error } = await readPage(rows.length, rows.length + BATCH_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data ?? []).length < BATCH_SIZE) break;
  }
  return rows;
}

type SourceResult = { status: NotificationSourceStatus; items: AppNotification[] };

function failedSource(area: string, error: unknown): SourceResult {
  const code = (error as { code?: string } | null)?.code;
  if (!code || !MISSING_TABLE_CODES.has(code)) {
    console.error(`No se pudo revisar ${area}:`, error);
    reportServerIncident(`api · notificaciones (${area})`, error);
  }
  return { status: "unavailable", items: [] };
}

type ArticleRef = { name: string; size: string | null; unit: string; active: boolean };
type StockJoin = { article_id: number; site: string; stock: number; min_stock: number; article: ArticleRef | ArticleRef[] | null };
const articleOf = (row: StockJoin) => (Array.isArray(row.article) ? (row.article[0] ?? null) : row.article);

// Cada fuente se revisa por separado: si una falla, las alertas de las otras siguen llegando.
export async function GET(request: NextRequest) {
  const auth = await getAuthenticatedClient(request);
  if ("response" in auth) return auth.response;
  const { client, access } = auth;

  const cacheKey = `${access.user_id}:${access.permissions.join(",")}:${access.site ?? ""}`;
  if (request.nextUrl.searchParams.get("fresh") !== "1") {
    const hit = recent.get(cacheKey);
    if (hit && hit.expires > Date.now()) return NextResponse.json(hit.body);
  }
  // Cada aviso va al rol que lo atiende. El Super administrador tiene todos los permisos, por eso
  // se excluye explícitamente de las alertas operativas y solo recibe las de expedientes.
  const has = (key: string) => access.permissions.includes(key as never);
  const operator = (key: string) => !access.is_super_admin && has(key);

  const readEmployees = async (): Promise<SourceResult> => {
    // Avisos de expedientes incompletos: solo para el Super administrador.
    if (!access.is_super_admin || !has("employees.view")) return { status: "no_permission", items: [] };
    try {
      const rows = await readAll<EmployeeCheckRow>((from, to) =>
        client
          // Vista employee_gaps: solo empleados activos con algún dato faltante, y solo verdadero/falso
          // (antes se descargaban NSS, CURP, RFC y cuenta de todos los activos en cada actualización).
          .from("employee_gaps")
          .select("id,employee_code,full_name,has_nss,has_curp,has_rfc,has_bank_account,has_salary,has_email,has_phone")
          .order("id")
          .range(from, to),
      );
      return { status: "ok", items: employeeNotifications(rows) };
    } catch (error) {
      return failedSource("expedientes", error);
    }
  };

  // Faltantes por sede: solo para quien administra el inventario de EPP (no para compras, que recibe solicitudes).
  // Las políticas RLS ya devuelven únicamente las sedes a las que la cuenta tiene acceso.
  const readInventory = async (): Promise<SourceResult> => {
    if (!operator("epp.view") || !operator("epp.manage")) return { status: "no_permission", items: [] };
    try {
      const [stock, open] = await Promise.all([
        readAll<StockJoin>((from, to) =>
          client
            .from("epp_stock")
            .select("article_id,site,stock,min_stock,article:epp_articles(name,size,unit,active)")
            .order("site")
            .order("article_id")
            .range(from, to),
        ),
        readPurchaseRequests(client, { open: true, limit: 1000 }),
      ]);
      if (open.error) throw open.error;
      const requested = new Map<string, number>();
      for (const req of open.requests) for (const item of req.items) requested.set(`${req.site}:${item.article_id}`, req.id);

      const rows: EppStockRow[] = stock
        .filter((row) => articleOf(row)?.active)
        .map((row) => ({
          article_id: row.article_id,
          site: row.site,
          name: eppArticleLabel(articleOf(row)?.name, articleOf(row)?.size),
          unit: articleOf(row)?.unit ?? "PIEZAS",
          stock: row.stock,
          min_stock: row.min_stock,
          open_request: requested.get(`${row.site}:${row.article_id}`) ?? null,
        }));
      // Compras registradas que falta contar en almacén (open ya trae solo las de sus sedes).
      return { status: "ok", items: [...countNotifications(open.requests), ...eppNotifications(rows)] };
    } catch (error) {
      return failedSource("inventario", error);
    }
  };

  // Aviso especial: solo el rol que atiende compras (SuperAdmin las consulta en la pantalla de EPP).
  const readPurchases = async (): Promise<SourceResult> => {
    if (!operator("epp.purchase")) return { status: "no_permission", items: [] };
    try {
      // Con sede asignada, solo las solicitudes de esa sede.
      const [open, received] = await Promise.all([
        readPurchaseRequests(client, { open: true, limit: 500, site: access.site }),
        // Recibidas cuyo conteo quedó por debajo de lo comprado y aún no se marcan como enteradas.
        readPurchaseRequests(client, { status: ["recibida", "en_compra"], limit: 500, site: access.site, withPurchased: true, unacknowledged: true }),
      ]);
      if (open.error) throw open.error;
      if (received.error) throw received.error;
      return {
        status: "ok",
        items: [
          ...purchaseNotifications(open.requests.filter((row) => row.status === "pendiente")),
          ...shortageNotifications(received.requests),
        ],
      };
    } catch (error) {
      return failedSource("solicitudes de compra", error);
    }
  };

  // Combustibles alternos: permisos SEMARNAT por vencer para quien homologa proveedores o programa.
  // El semáforo de sustitución térmica (Ecología) queda fuera por ahora.
  const readFuels = async (): Promise<SourceResult> => {
    const watchesPermits = operator("fuels.suppliers") || operator("fuels.schedule");
    if (!operator("fuels.view") || !watchesPermits) return { status: "no_permission", items: [] };
    try {
      const today = plantToday();
      const limit = new Date(Date.parse(`${today}T00:00:00Z`) + PERMIT_WARNING_DAYS * 86_400_000).toISOString().slice(0, 10);
      const { data, error } = await client
        .from("fuel_suppliers")
        .select("id,business_name,permit_valid_until")
        .eq("status", "aprobado")
        .lte("permit_valid_until", limit)
        .limit(500);
      if (error) throw error;
      const permits: FuelPermitRow[] = (data as Omit<FuelPermitRow, "days">[]).map((row) => ({ ...row, days: daysBetween(today, row.permit_valid_until) }));
      return { status: "ok", items: fuelNotifications(null, permits) };
    } catch (error) {
      return failedSource("combustibles alternos", error);
    }
  };

  // Facturas: fecha programada de pago del contrarecibo, para quien lleva el flujo de facturas.
  const readInvoices = async (): Promise<SourceResult> => {
    // El Super administrador recibe las solicitudes de eliminación (es el único que elimina facturas).
    if (access.is_super_admin && has("invoices.view")) {
      try {
        const { data, error } = await client
          .from("invoice_deletion_requests")
          .select("id,folio,site,reason,requested_by_name,requested_at")
          .eq("status", "pendiente")
          .order("requested_at")
          .limit(500);
        if (error) throw error;
        return { status: "ok", items: invoiceDeletionNotifications(data as InvoiceDeletionRow[]) };
      } catch (error) {
        return failedSource("solicitudes de eliminación de facturas", error);
      }
    }
    if (!operator("invoices.view")) return { status: "no_permission", items: [] };
    try {
      const today = plantToday();
      const limit = new Date(Date.parse(`${today}T00:00:00Z`) + INVOICE_PAYMENT_WARNING_DAYS * 86_400_000).toISOString().slice(0, 10);
      const { data, error } = await client
        .from("invoices")
        .select("id,folio,pdf_folio,total,payment_date")
        .is("complement_path", null)
        .eq("status", "pendiente")
        .not("payment_date", "is", null)
        .lte("payment_date", limit)
        .order("payment_date")
        .limit(500);
      if (error) throw error;
      const rows = (data as Omit<InvoicePaymentRow, "days">[]).map((row) => ({
        ...row,
        total: row.total === null ? null : Number(row.total),
        days: daysBetween(today, row.payment_date),
      }));
      return { status: "ok", items: invoicePaymentNotifications(rows) };
    } catch (error) {
      return failedSource("facturas", error);
    }
  };

  const [employees, inventory, purchases, fuels, invoices] = await Promise.all([
    readEmployees(),
    readInventory(),
    readPurchases(),
    readFuels(),
    readInvoices(),
  ]);

  const body: NotificationsResponse = {
    items: sortNotifications([...purchases.items, ...invoices.items, ...fuels.items, ...inventory.items, ...employees.items]),
    sources: { employees: employees.status, inventory: inventory.status, purchases: purchases.status, fuels: fuels.status, invoices: invoices.status },
    checked_at: new Date().toISOString(),
  };
  // Si alguna fuente falló no se guarda: la siguiente consulta lo vuelve a intentar.
  if (Object.values(body.sources).every((status) => status !== "unavailable")) {
    if (recent.size >= MAX_CACHED_USERS) recent.clear();
    recent.set(cacheKey, { body, expires: Date.now() + CACHE_TTL_MS });
  }
  return NextResponse.json(body);
}
