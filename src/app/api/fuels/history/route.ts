import { NextResponse, type NextRequest } from "next/server";
import { fmt, QUALITY_PARAMS, SCHEME_LABELS, scheduleFolio, ticketFolio, VALIDATION_LABELS, type CommercialScheme, type ValidationLevel } from "@/lib/fuels";
import { reportServerIncident } from "@/lib/incidents";
import { createServiceClient } from "@/lib/supabase-admin";
import { getAuthenticatedClient } from "../../employees/_server";
import { HISTORY_MODULES, type HistoryEntry, type HistoryModule, type HistoryPage } from "@/lib/fuels-history";

const PAGE_SIZE = 50;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

type AuditRow = { id: number; created_at: string; user_id: string | null; email: string | null; action: string; target: string | null; meta: Record<string, unknown> | null };

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const ids = (rows: AuditRow[], prefixes: string[]) =>
  [...new Set(rows.filter((row) => prefixes.some((prefix) => row.action.startsWith(prefix))).map((row) => Number(row.target)).filter((id) => Number.isInteger(id) && id > 0))];

// Historial del SCA: la bitácora (audit_log) de todo lo que se registra en el sistema, en lenguaje de operación.
// La bitácora solo la lee el servidor; aquí se muestra a quien tiene acceso al SCA.
export async function GET(request: NextRequest) {
  const auth = await getAuthenticatedClient(request, "fuels.view");
  if ("response" in auth) return auth.response;
  const admin = createServiceClient();
  if (!admin) return NextResponse.json({ error: "El servidor no tiene acceso a la bitácora (falta SUPABASE_SERVICE_ROLE_KEY)." }, { status: 500 });

  try {
    const params = request.nextUrl.searchParams;
    const page = Math.max(0, Math.min(1000, Number(params.get("page")) || 0));
    const moduleKey = params.get("module") as HistoryModule | null;
    const from = params.get("from");
    const to = params.get("to");

    let query = admin
      .from("audit_log")
      .select("id,created_at,user_id,email,action,target,meta", { count: "exact" })
      .like("action", moduleKey && HISTORY_MODULES[moduleKey] ? `${HISTORY_MODULES[moduleKey].prefix}%` : "fuels.%")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    // Las fechas se toman en horario de la planta (México, UTC-6).
    if (from && DAY.test(from)) query = query.gte("created_at", `${from}T00:00:00-06:00`);
    if (to && DAY.test(to)) query = query.lte("created_at", `${to}T23:59:59.999-06:00`);
    const { data, count, error } = await query;
    if (error) throw error;
    const rows = (data ?? []) as AuditRow[];

    // Nombres de quién lo hizo y de qué se trató (proveedor, material, ticket, agenda).
    const userIds = [...new Set(rows.map((row) => row.user_id).filter(Boolean))] as string[];
    const productIds = ids(rows, ["fuels.validation.", "fuels.product."]);
    const scheduleIds = ids(rows, ["fuels.schedule."]);
    const receptionIds = ids(rows, ["fuels.scale."]);
    const [users, products, schedule, receptions] = await Promise.all([
      userIds.length ? admin.from("authorized_users").select("user_id,full_name").in("user_id", userIds) : null,
      productIds.length ? admin.from("fuel_products").select("id,name,supplier_id").in("id", productIds) : null,
      scheduleIds.length ? admin.from("fuel_schedule").select("id,scheduled_on,supplier_id,product_id").in("id", scheduleIds) : null,
      receptionIds.length ? admin.from("fuel_receptions").select("id,supplier_id,product_name,plates").in("id", receptionIds) : null,
    ]);
    const productMap = new Map(((products?.data ?? []) as { id: number; name: string; supplier_id: number }[]).map((row) => [row.id, row]));
    const scheduleMap = new Map(((schedule?.data ?? []) as { id: number; scheduled_on: string; supplier_id: number; product_id: number }[]).map((row) => [row.id, row]));
    const receptionMap = new Map(((receptions?.data ?? []) as { id: number; supplier_id: number; product_name: string; plates: string }[]).map((row) => [row.id, row]));

    // Productos de la agenda que no venían ya en la lista.
    const extraProducts = [...scheduleMap.values()].map((row) => row.product_id).filter((id) => !productMap.has(id));
    if (extraProducts.length) {
      const { data: more } = await admin.from("fuel_products").select("id,name,supplier_id").in("id", extraProducts);
      for (const row of (more ?? []) as { id: number; name: string; supplier_id: number }[]) productMap.set(row.id, row);
    }
    const supplierIds = new Set<number>(ids(rows, ["fuels.supplier."]));
    for (const row of productMap.values()) supplierIds.add(row.supplier_id);
    for (const row of scheduleMap.values()) supplierIds.add(row.supplier_id);
    for (const row of receptionMap.values()) supplierIds.add(row.supplier_id);
    const { data: suppliers } = supplierIds.size
      ? await admin.from("fuel_suppliers").select("id,business_name").in("id", [...supplierIds])
      : { data: [] };
    const supplierName = new Map(((suppliers ?? []) as { id: number; business_name: string }[]).map((row) => [row.id, row.business_name]));
    const userName = new Map(((users?.data ?? []) as { user_id: string; full_name: string | null }[]).map((row) => [row.user_id, row.full_name]));

    const productLabel = (id: number) => {
      const product = productMap.get(id);
      return product ? `${product.name} · ${supplierName.get(product.supplier_id) ?? "proveedor"}` : `Material #${id}`;
    };

    const entries: HistoryEntry[] = rows.map((row) => {
      const meta = row.meta ?? {};
      const id = Number(row.target);
      const base = {
        id: row.id,
        at: row.created_at,
        actor: (row.user_id && userName.get(row.user_id)) || row.email || "Cuenta eliminada",
        email: row.email,
        action: row.action,
      };
      switch (row.action) {
        case "fuels.supplier.create":
        case "fuels.supplier.update": {
          const name = supplierName.get(id) ?? (typeof meta.name === "string" ? meta.name : `Proveedor #${row.target}`);
          const products = num(meta.products);
          return { ...base, module: "suppliers", verb: row.action.endsWith("create") ? "Dio de alta al proveedor" : "Editó al proveedor", subject: name, detail: products === null ? "" : `${products} ${products === 1 ? "residuo" : "residuos"}` };
        }
        case "fuels.validation.create": {
          const level = (typeof meta.level === "string" ? meta.level : "pendiente") as ValidationLevel;
          const values = QUALITY_PARAMS.map((param) => {
            const value = num(meta[param.field]);
            return value === null ? null : `${param.label} ${fmt(value, param.decimals)}${param.unit === "%" ? " %" : ` ${param.unit}`}`;
          }).filter(Boolean);
          const folio = typeof meta.lab_folio === "string" && meta.lab_folio ? `Folio ${meta.lab_folio} · ` : "";
          return { ...base, module: "validation", verb: "Validó", subject: productLabel(id), detail: `${folio}${values.join(" · ")}`, level: VALIDATION_LABELS[level] ? level : undefined };
        }
        case "fuels.standard.update": {
          const param = QUALITY_PARAMS.find((item) => item.key === row.target);
          return { ...base, module: "standards", verb: "Ajustó el estándar de", subject: param?.label ?? String(row.target), detail: `Verde ${num(meta.green_limit) ?? "—"} · Rojo ${num(meta.red_limit) ?? "—"} ${param?.unit ?? ""}`.trim() };
        }
        case "fuels.schedule.create":
        case "fuels.schedule.reschedule":
        case "fuels.schedule.cancel": {
          const item = scheduleMap.get(id);
          const tons = num(meta.tons);
          const date = typeof meta.date === "string" ? meta.date : item?.scheduled_on;
          const verbs: Record<string, string> = {
            "fuels.schedule.create": "Programó una recepción de",
            "fuels.schedule.reschedule": "Reprogramó la recepción de",
            "fuels.schedule.cancel": "Canceló la recepción programada de",
          };
          const reason = typeof meta.reason === "string" ? meta.reason : "";
          return {
            ...base,
            module: "schedule",
            verb: verbs[row.action],
            subject: `${scheduleFolio(id)}${item ? ` · ${productLabel(item.product_id)}` : ""}`,
            detail: [date ? `${row.action.endsWith("reschedule") ? "Nueva fecha" : "Para el"} ${date.split("-").reverse().join("/")}` : "", tons === null ? "" : `${fmt(tons, 1)} t estimadas`, reason].filter(Boolean).join(" · "),
          };
        }
        case "fuels.scale.entry":
        case "fuels.scale.validate":
        case "fuels.scale.discharge":
        case "fuels.scale.reject":
        case "fuels.scale.exit":
        case "fuels.scale.cancel":
        case "fuels.scale.chlorine": {
          const item = receptionMap.get(id);
          const subject = `${ticketFolio(id)}${item ? ` · ${item.product_name} · ${supplierName.get(item.supplier_id) ?? "proveedor"}` : ""}`;
          const verbs: Record<string, string> = {
            "fuels.scale.entry": "Registró la llegada a recepción de",
            "fuels.scale.validate": "Validó la carga de",
            "fuels.scale.discharge": "Confirmó la descarga de",
            "fuels.scale.reject": "Rechazó la carga de",
            "fuels.scale.exit": "Capturó el ticket de báscula y cerró",
            "fuels.scale.cancel": "Canceló el ticket de",
            "fuels.scale.chlorine": "Capturó el cloro de laboratorio de",
          };
          const gross = num(meta.gross_kg);
          const net = num(meta.net_kg);
          const chlorine = num(meta.chlorine_pct);
          const tare = num(meta.tare_kg);
          const rate = num(meta.rate_per_ton);
          const scheme = typeof meta.scheme === "string" ? SCHEME_LABELS[meta.scheme as CommercialScheme] : "";
          const sulfur = num(meta.sulfur_pct);
          const calorific = num(meta.calorific);
          const water = num(meta.water_pct);
          const level = typeof meta.level === "string" ? meta.level : "";
          const detail = [
            item?.plates ? `Placas ${item.plates}` : "",
            level ? `Carga en ${level}` : "",
            sulfur !== null ? `S ${fmt(sulfur, 2)} %` : "",
            calorific !== null ? `PC ${fmt(calorific, 0)} cal/g` : "",
            water !== null ? `H2O ${fmt(water, 2)} %` : "",
            scheme ? `${scheme}${rate ? ` · $${fmt(rate, 2)}/t` : ""}` : "",
            gross !== null ? `Total ${fmt(gross, 0)} kg` : "",
            tare !== null ? `Tara ${fmt(tare, 0)} kg` : "",
            net !== null ? `Neto ${fmt(net, 0)} kg` : "",
            chlorine !== null ? `Cloro ${fmt(chlorine, 2)} %` : "",
            typeof meta.reason === "string" ? `Motivo: ${meta.reason}` : "",
          ].filter(Boolean).join(" · ");
          return { ...base, module: "scale", verb: verbs[row.action], subject, detail };
        }
        case "fuels.product.commercial": {
          const scheme = SCHEME_LABELS[meta.scheme as CommercialScheme];
          const rate = num(meta.rate_per_ton);
          return { ...base, module: "commercial", verb: "Cambió esquema y tarifa de", subject: productLabel(id), detail: [scheme, rate === null ? "" : `$${fmt(rate, 2)} por tonelada`].filter(Boolean).join(" · ") };
        }
        case "fuels.coke.set": {
          const tons = num(meta.coke_tons);
          return { ...base, module: "ecology", verb: "Capturó el consumo de coque de", subject: String(row.target ?? ""), detail: tons === null ? "" : `${fmt(tons, 2)} t de coque` };
        }
        default:
          return { ...base, module: "other", verb: row.action, subject: row.target ?? "", detail: "" };
      }
    });

    const result: HistoryPage = { rows: entries, total: count ?? entries.length, pageSize: PAGE_SIZE };
    return NextResponse.json(result);
  } catch (error) {
    console.error("No se pudo leer el historial del SCA:", error);
    reportServerIncident("api · historial SCA", error);
    return NextResponse.json({ error: "No se pudo cargar el historial." }, { status: 500 });
  }
}
