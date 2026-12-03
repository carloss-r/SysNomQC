import { NextResponse, type NextRequest } from "next/server";
import { recordAudit } from "@/lib/audit";
import { reportServerIncident } from "@/lib/incidents";
import { BadJsonError, getAuthenticatedClient, readJson } from "../../employees/_server";
import { fuelDatabaseError, validationSchema } from "../_shared";

// Validación: azufre, cloro, poder calorífico y humedad de un residuo. La base dictamina verde / amarillo / rojo
// con los estándares vigentes y deja el resultado como la validación actual del residuo.
export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedClient(request, "fuels.validation");
  if ("response" in auth) return auth.response;
  try {
    const input = validationSchema.safeParse(await readJson(request));
    if (!input.success) return NextResponse.json({ error: "Revisa los valores del análisis." }, { status: 400 });
    const v = input.data;
    const { data, error } = await auth.client.rpc("fuel_validate_product", {
      p_product: v.product_id,
      p_sampled_on: v.sampled_on,
      p_sulfur: v.sulfur_pct,
      p_chlorine: v.chlorine_pct,
      p_calorific: v.calorific_value,
      p_water: v.water_pct,
      p_lab_folio: v.lab_folio ?? null,
      p_notes: v.notes ?? null,
    });
    if (error) return fuelDatabaseError(error, "validación");
    const result = data as { id: number; level: string };
    await recordAudit(request, auth.access, "fuels.validation.create", v.product_id, {
      validation: result.id,
      level: result.level,
      sampled_on: v.sampled_on,
      lab_folio: v.lab_folio ?? null,
      sulfur_pct: v.sulfur_pct,
      chlorine_pct: v.chlorine_pct,
      calorific_value: v.calorific_value,
      water_pct: v.water_pct,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof BadJsonError) return NextResponse.json({ error: error.message }, { status: 400 });
    reportServerIncident("api · combustibles · validación", error);
    return NextResponse.json({ error: "No se pudo guardar la validación." }, { status: 500 });
  }
}
