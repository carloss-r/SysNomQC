import { NextResponse, type NextRequest } from "next/server";
import { recordAudit } from "@/lib/audit";
import { reportServerIncident } from "@/lib/incidents";
import { BadJsonError, getAuthenticatedClient, readJson } from "../../../employees/_server";
import { actorName, DELETION_COLUMNS, deletionDatabaseError, deletionReasonSchema, firstIssue, invoiceDatabaseError, parseId } from "../../_shared";

type Context = { params: Promise<{ id: string }> };

/**
 * Solicita la eliminación de una factura con un motivo obligatorio. Le llega al Super administrador
 * (aviso en la campana y en la pantalla de facturas), que la aprueba (se elimina) o la rechaza.
 */
export async function POST(request: NextRequest, context: Context) {
  const auth = await getAuthenticatedClient(request, "invoices.manage");
  if ("response" in auth) return auth.response;
  const id = parseId((await context.params).id);
  if (!id) return NextResponse.json({ error: "Factura no válida." }, { status: 400 });
  try {
    const input = deletionReasonSchema.safeParse(await readJson(request));
    if (!input.success) return NextResponse.json({ error: firstIssue(input.error, "Escribe el motivo de la eliminación.") }, { status: 400 });

    const invoice = await auth.client.from("invoices").select("id,folio,site").eq("id", id).maybeSingle();
    if (invoice.error) return invoiceDatabaseError(invoice.error, "leer antes de solicitar la eliminación");
    if (!invoice.data) return NextResponse.json({ error: "La factura no existe." }, { status: 404 });

    const { data, error } = await auth.client
      .from("invoice_deletion_requests")
      .insert({ invoice_id: id, folio: invoice.data.folio, site: invoice.data.site, reason: input.data.reason, requested_by_name: actorName(auth.access) })
      .select(DELETION_COLUMNS)
      .single();
    if (error) return deletionDatabaseError(error, "solicitar eliminación");
    await recordAudit(request, auth.access, "invoices.deletion_request", id, { folio: invoice.data.folio, reason: input.data.reason });
    return NextResponse.json(data, { status: 201 });
  } catch (error) {
    if (error instanceof BadJsonError) return NextResponse.json({ error: error.message }, { status: 400 });
    reportServerIncident("api · facturas · solicitar eliminación", error);
    return NextResponse.json({ error: "No se pudo enviar la solicitud de eliminación." }, { status: 500 });
  }
}
