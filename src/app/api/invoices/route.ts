import { NextResponse, type NextRequest } from "next/server";
import { recordAudit } from "@/lib/audit";
import { plantToday } from "@/lib/fuels";
import { reportServerIncident } from "@/lib/incidents";
import { parseInvoiceText } from "@/lib/invoices";
import { BadJsonError, getAuthenticatedClient, readJson } from "../employees/_server";
import { readAll } from "../fuels/_shared";
import { actorName, DELETION_COLUMNS, invoiceDatabaseError, LIST_COLUMNS, readUploadedPdf, removeFile, toInvoice, uploadSchema } from "./_shared";

export const runtime = "nodejs";

/** Lista de facturas (sin los textos). ?from=YYYY-MM-DD acota por fecha de carga; las que no están cerradas van siempre. */
export async function GET(request: NextRequest) {
  const auth = await getAuthenticatedClient(request, "invoices.view");
  if ("response" in auth) return auth.response;
  const today = plantToday();
  const requested = request.nextUrl.searchParams.get("from");
  const from = requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : `${Number(today.slice(0, 4)) - 1}-01-01`;
  try {
    const result = await readAll<Record<string, unknown>>((a, b) =>
      auth.client
        .from("invoices")
        .select(LIST_COLUMNS)
        // Las que siguen en proceso (sin complemento de pago) se incluyen siempre, aunque sean anteriores a "from".
        .or(`created_at.gte.${from},complement_path.is.null`)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(a, b)
        // Con tantas columnas el analizador de tipos de supabase-js se rinde: se declara la fila.
        .overrideTypes<Record<string, unknown>[], { merge: false }>(),
    );
    if (result.error) return invoiceDatabaseError(result.error, "leer");
    // Solicitudes de eliminación pendientes: el Super administrador las revisa; los demás ven que ya se pidió.
    // Si falta su migración, la lista de facturas sigue funcionando.
    const pending = await auth.client
      .from("invoice_deletion_requests")
      .select(DELETION_COLUMNS)
      .eq("status", "pendiente")
      .order("requested_at")
      .limit(500);
    if (pending.error) console.error("No se pudieron leer las solicitudes de eliminación de facturas:", pending.error);
    return NextResponse.json({ today, from, invoices: result.rows.map(toInvoice), deletion_requests: pending.data ?? [] });
  } catch (error) {
    reportServerIncident("api · facturas · leer", error);
    return NextResponse.json({ error: "No se pudieron cargar las facturas." }, { status: 500 });
  }
}

/**
 * Registra una factura cuyo PDF ya subió el navegador al bucket privado: lo digitaliza (texto), detecta fecha,
 * folio del PDF, UUID y montos, y la guarda como enviada. Su folio es el número de la factura (p. ej. 5356) y la
 * moneda es la nacional. Lo detectado ya no se modifica.
 */
export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedClient(request, "invoices.manage");
  if ("response" in auth) return auth.response;
  const { client, access } = auth;
  let input;
  try {
    input = uploadSchema.safeParse(await readJson(request));
  } catch (error) {
    if (error instanceof BadJsonError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
  if (!input.success) return NextResponse.json({ error: "Archivo o sede no válidos." }, { status: 400 });
  const { file_path, file_name, site } = input.data;

  try {
    const pdf = await readUploadedPdf(client, file_path);
    if ("response" in pdf) return pdf.response;

    const fields = parseInvoiceText(pdf.plain);
    // El número de factura y el folio fiscal (UUID) son los que se comparan con el contrarecibo: sin ellos se rechaza.
    const missing = [!fields.folio && "el número de factura", !fields.uuid && "el folio fiscal (UUID)"].filter(Boolean);
    if (!pdf.plain.trim() || missing.length > 0) {
      await removeFile(client, file_path);
      return NextResponse.json(
        {
          error: !pdf.plain.trim()
            ? "El PDF no trae texto (parece escaneado): no se puede leer el número de factura ni el folio fiscal. Sube el PDF original de la factura."
            : `No se encontró ${missing.join(" ni ")} en el PDF. Revisa que sea la factura (CFDI) y no otro documento.`,
        },
        { status: 422 },
      );
    }
    // Una factura solo se registra una vez: su número (folio) y su folio fiscal son únicos.
    const folio = fields.folio!.trim().toUpperCase();
    const duplicate = await client
      .from("invoices")
      .select("folio,uuid")
      .or(`uuid.eq.${fields.uuid},folio.eq.${folio}`)
      .limit(1)
      .maybeSingle();
    if (duplicate.error) {
      await removeFile(client, file_path);
      return invoiceDatabaseError(duplicate.error, "revisar duplicado");
    }
    if (duplicate.data) {
      await removeFile(client, file_path);
      const sameUuid = duplicate.data.uuid === fields.uuid;
      return NextResponse.json(
        { error: sameUuid ? `Esa factura ya está registrada (folio ${duplicate.data.folio}, mismo folio fiscal ${fields.uuid}).` : `Ya existe una factura con el número ${folio}.` },
        { status: 409 },
      );
    }
    const actor = actorName(access);
    const { data, error } = await client
      .from("invoices")
      .insert({
        site,
        file_path,
        file_name,
        file_size: pdf.bytes,
        invoice_date: fields.invoice_date ?? plantToday(),
        due_date: fields.due_date,
        pdf_folio: fields.folio,
        uuid: fields.uuid,
        subtotal: fields.subtotal,
        tax: fields.tax,
        total: fields.total,
        currency: "MXN",
        status: "pendiente",
        stage: "enviada",
        text_content: pdf.text,
        text_pages: pdf.pages,
        created_by_name: actor,
        updated_by_name: actor,
      })
      .select(LIST_COLUMNS)
      .single();
    if (error) {
      await removeFile(client, file_path);
      return invoiceDatabaseError(error, "registrar");
    }
    const invoice = toInvoice(data as unknown as Record<string, unknown>);
    await recordAudit(request, access, "invoices.create", invoice.id, { folio: invoice.folio, site: invoice.site, pages: pdf.pages, has_text: invoice.has_text });
    return NextResponse.json(
      {
        invoice,
        // Qué datos se encontraron en el PDF (lo que falte queda vacío: ya no se captura a mano).
        detected: { invoice_date: fields.invoice_date !== null, total: fields.total !== null, uuid: fields.uuid !== null, folio: fields.folio !== null },
      },
      { status: 201 },
    );
  } catch (error) {
    await removeFile(client, file_path);
    reportServerIncident("api · facturas · registrar", error);
    return NextResponse.json({ error: "No se pudo registrar la factura." }, { status: 500 });
  }
}
