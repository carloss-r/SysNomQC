import { NextResponse, type NextRequest } from "next/server";
import { recordAudit } from "@/lib/audit";
import { reportServerIncident } from "@/lib/incidents";
import { BadJsonError, getAuthenticatedClient, readJson } from "../../employees/_server";
import { arrivalSchema, fuelDatabaseError } from "../_shared";

// Recepción · llega la unidad: abre el ticket (por descargar). El manifiesto se revisa en físico.
export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedClient(request, "fuels.scale");
  if ("response" in auth) return auth.response;
  try {
    const input = arrivalSchema.safeParse(await readJson(request));
    if (!input.success) return NextResponse.json({ error: "Revisa placas y chofer." }, { status: 400 });
    const row = input.data;
    const { data, error } = await auth.client.rpc("fuel_reception_arrive", {
      p_schedule: row.schedule_id,
      p_plates: row.plates,
      p_driver: row.driver,
      p_vehicle: row.vehicle || null,
      p_carrier: row.carrier || null,
      p_notes: row.notes || null,
    });
    if (error) return fuelDatabaseError(error, "llegada a recepción");
    await recordAudit(request, auth.access, "fuels.scale.entry", data as number, { plates: row.plates.toUpperCase(), schedule_id: row.schedule_id });
    return NextResponse.json({ id: data }, { status: 201 });
  } catch (error) {
    if (error instanceof BadJsonError) return NextResponse.json({ error: error.message }, { status: 400 });
    reportServerIncident("api · combustibles · llegada", error);
    return NextResponse.json({ error: "No se pudo registrar la llegada." }, { status: 500 });
  }
}
