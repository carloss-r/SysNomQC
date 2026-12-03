import { NextResponse, type NextRequest } from "next/server";
import { recordAudit } from "@/lib/audit";
import { reportServerIncident } from "@/lib/incidents";
import { BadJsonError, getAuthenticatedClient, readJson } from "../../employees/_server";
import { fuelDatabaseError, standardSchema } from "../_shared";

// Estándares de calidad: límite verde y límite rojo de cada parámetro (entre ambos, amarillo).
export async function PUT(request: NextRequest) {
  const auth = await getAuthenticatedClient(request, "fuels.validation");
  if ("response" in auth) return auth.response;
  try {
    const input = standardSchema.safeParse(await readJson(request));
    if (!input.success) return NextResponse.json({ error: "Revisa los límites del estándar." }, { status: 400 });
    const { error } = await auth.client.rpc("fuel_set_standard", {
      p_param: input.data.parameter,
      p_green: input.data.green_limit,
      p_red: input.data.red_limit,
    });
    if (error) return fuelDatabaseError(error, "estándar");
    await recordAudit(request, auth.access, "fuels.standard.update", input.data.parameter, input.data);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof BadJsonError) return NextResponse.json({ error: error.message }, { status: 400 });
    reportServerIncident("api · combustibles · estándar", error);
    return NextResponse.json({ error: "No se pudo guardar el estándar." }, { status: 500 });
  }
}
