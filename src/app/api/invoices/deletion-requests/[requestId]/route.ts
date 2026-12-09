import { NextResponse, type NextRequest } from "next/server";
import { recordAudit } from "@/lib/audit";
import { reportServerIncident } from "@/lib/incidents";
import { BadJsonError, getAuthenticatedClient, readJson } from "../../../employees/_server";
import { actorName, deletionDatabaseError, deletionDecisionSchema, firstIssue, parseId, removeInvoiceFiles } from "../../_shared";

type Context = { params: Promise<{ requestId: string }> };

/** El Super administrador aprueba (se elimina la factura y sus PDF) o rechaza (con nota) una solicitud. */
export async function PATCH(request: NextRequest, context: Context) {
  const auth = await getAuthenticatedClient(request, "invoices.manage");
  if ("response" in auth) return auth.response;
  if (!auth.access.is_super_admin) {
    return NextResponse.json({ error: "Solo el Super administrador puede resolver solicitudes de eliminación." }, { status: 403 });
  }
  const id = parseId((await context.params).requestId);
  if (!id) return NextResponse.json({ error: "Solicitud no válida." }, { status: 400 });
  try {
    const input = deletionDecisionSchema.safeParse(await readJson(request));
    if (!input.success) return NextResponse.json({ error: firstIssue(input.error, "Revisa la decisión.") }, { status: 400 });
    const approve = input.data.decision === "approve";
    const { data, error } = await auth.client.rpc("resolve_invoice_deletion", {
      p_request: id,
      p_approve: approve,
      p_note: input.data.note ?? null,
      p_actor: actorName(auth.access),
    });
    if (error) return deletionDatabaseError(error, approve ? "aprobar eliminación" : "rechazar eliminación");
    if (approve) await removeInvoiceFiles(auth.client, data);
    const invoiceId = (data as { invoice_id?: number } | null)?.invoice_id ?? null;
    await recordAudit(request, auth.access, approve ? "invoices.delete" : "invoices.deletion_reject", invoiceId ?? id, {
      request: id,
      folio: (data as { folio?: string } | null)?.folio,
      note: input.data.note,
    });
    return NextResponse.json({ ok: true, approved: approve });
  } catch (error) {
    if (error instanceof BadJsonError) return NextResponse.json({ error: error.message }, { status: 400 });
    reportServerIncident("api · facturas · resolver eliminación", error);
    return NextResponse.json({ error: "No se pudo resolver la solicitud de eliminación." }, { status: 500 });
  }
}
