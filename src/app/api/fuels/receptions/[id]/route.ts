import { NextResponse, type NextRequest } from "next/server";
import { recordAudit } from "@/lib/audit";
import { reportServerIncident } from "@/lib/incidents";
import { BadJsonError, getAuthenticatedClient, readJson } from "../../../employees/_server";
import { fuelDatabaseError, parseId, receptionActionSchema } from "../../_shared";

// Ticket: validación de carga (análisis y tipo de valor), rechazo (motivo obligatorio), descarga,
// báscula (total y tara, cierre irreversible),
// cancelación con la unidad en planta y cloro de laboratorio.
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await getAuthenticatedClient(request, "fuels.view");
  if ("response" in auth) return auth.response;
  const id = parseId((await context.params).id);
  if (!id) return NextResponse.json({ error: "El ticket no es válido." }, { status: 400 });
  try {
    const input = receptionActionSchema.safeParse(await readJson(request));
    if (!input.success) {
      const reject = input.error.issues.some((issue) => issue.path[0] === "reason");
      return NextResponse.json({ error: reject ? "Escribe el motivo (al menos 5 caracteres)." : "Revisa los datos capturados." }, { status: 400 });
    }
    const action = input.data;
    const can = (key: string) => auth.access.permissions.includes(key as never);
    const allowed =
      action.action === "chlorine" ? can("fuels.scale") || can("fuels.suppliers")
      : action.action === "validate" || action.action === "reject" ? can("fuels.scale") || can("fuels.validation")
      : can("fuels.scale");
    if (!allowed) return NextResponse.json({ error: "Tu rol no tiene permiso para operar recepción y báscula." }, { status: 403 });

    switch (action.action) {
      case "validate": {
        const { data, error } = await auth.client.rpc("fuel_reception_validate", {
          p_id: id,
          p_sulfur: action.sulfur_pct,
          p_chlorine: action.chlorine_pct,
          p_calorific: action.calorific,
          p_water: action.water_pct,
          p_scheme: action.scheme,
          p_rate: action.rate_per_ton ?? null,
          p_lab_folio: action.lab_folio ?? null,
          p_notes: action.notes ?? null,
        });
        if (error) return fuelDatabaseError(error, "validación de carga");
        const result = data as { level: string };
        await recordAudit(request, auth.access, "fuels.scale.validate", id, {
          sulfur_pct: action.sulfur_pct,
          chlorine_pct: action.chlorine_pct,
          calorific: action.calorific,
          water_pct: action.water_pct,
          level: result.level,
          scheme: action.scheme,
          rate_per_ton: action.rate_per_ton ?? null,
        });
        return NextResponse.json(result);
      }
      case "discharge": {
        const { error } = await auth.client.rpc("fuel_reception_discharge", { p_id: id });
        if (error) return fuelDatabaseError(error, "descarga");
        await recordAudit(request, auth.access, "fuels.scale.discharge", id);
        return NextResponse.json({ ok: true });
      }
      case "reject": {
        const { error } = await auth.client.rpc("fuel_reception_reject", { p_id: id, p_reason: action.reason });
        if (error) return fuelDatabaseError(error, "rechazo");
        await recordAudit(request, auth.access, "fuels.scale.reject", id, { reason: action.reason });
        return NextResponse.json({ ok: true });
      }
      case "exit": {
        const { data, error } = await auth.client.rpc("fuel_scale_exit", { p_id: id, p_gross_kg: action.gross_kg, p_tare_kg: action.tare_kg });
        if (error) return fuelDatabaseError(error, "báscula");
        const result = data as { id: number; net_kg: number; subtotal: number | null };
        await recordAudit(request, auth.access, "fuels.scale.exit", id, { gross_kg: action.gross_kg, tare_kg: action.tare_kg, net_kg: Number(result.net_kg) });
        return NextResponse.json({ ...result, net_kg: Number(result.net_kg) });
      }
      case "cancel": {
        const { error } = await auth.client.rpc("fuel_scale_cancel", { p_id: id, p_reason: action.reason });
        if (error) return fuelDatabaseError(error, "cancelar ticket");
        await recordAudit(request, auth.access, "fuels.scale.cancel", id);
        return NextResponse.json({ ok: true });
      }
      case "chlorine": {
        const { error } = await auth.client.rpc("fuel_set_chlorine", { p_id: id, p_chlorine: action.chlorine_pct });
        if (error) return fuelDatabaseError(error, "cloro de laboratorio");
        await recordAudit(request, auth.access, "fuels.scale.chlorine", id, { chlorine_pct: action.chlorine_pct });
        return NextResponse.json({ ok: true });
      }
    }
  } catch (error) {
    if (error instanceof BadJsonError) return NextResponse.json({ error: error.message }, { status: 400 });
    reportServerIncident("api · combustibles · ticket", error);
    return NextResponse.json({ error: "No se pudo actualizar el ticket." }, { status: 500 });
  }
}
