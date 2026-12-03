import type { NextRequest } from "next/server";
import { clearAccessCache } from "@/lib/access-cache";
import { reportServerIncident } from "@/lib/incidents";
import type { Access } from "@/lib/permissions";
import { clientIp } from "@/lib/rate-limit";
import { createServiceClient } from "@/lib/supabase-admin";

/**
 * Bitácora de auditoría (tabla public.audit_log, solo accesible con la llave de servidor).
 * Registra quién hizo qué y desde dónde; nunca guarda datos personales de los expedientes,
 * solo identificadores y los nombres de los campos modificados. Es "mejor esfuerzo": un fallo
 * al escribir la bitácora se registra en el log del servidor pero no interrumpe la operación.
 */
export async function recordAudit(
  request: NextRequest,
  access: Access,
  action: string,
  target: string | number | null,
  meta?: Record<string, unknown>,
): Promise<void> {
  // Cambió una cuenta o un rol: los permisos guardados en caché ya no son confiables.
  if (action.startsWith("user.") || action.startsWith("role.")) clearAccessCache();
  try {
    const admin = createServiceClient();
    if (!admin) {
      console.warn(`[auditoría] sin llave de servidor, no se guardó: ${action}`);
      return;
    }

    const { error } = await admin.from("audit_log").insert({
      user_id: access.user_id,
      email: access.email,
      action,
      target: target === null ? null : String(target),
      ip: clientIp(request.headers),
      user_agent: request.headers.get("user-agent")?.slice(0, 200) ?? null,
      meta: meta ?? {},
    });
    if (error) {
      console.error("[auditoría] no se pudo guardar:", error.message);
      // Un movimiento sin registro en la bitácora es justo lo que el historial debe evitar: se avisa.
      reportServerIncident("bitácora · no se guardó un movimiento", error, { action, target, user: access.email });
    }
  } catch (error) {
    console.error("[auditoría] error inesperado:", error);
    reportServerIncident("bitácora · error inesperado", error, { action, target, user: access.email });
  }
}
