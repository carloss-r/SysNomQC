"use client";

import { Ban, Truck, X, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import { ticketFolio, type FuelReception } from "@/lib/fuels";
import { useAuth } from "@/features/auth/auth-provider";
import { useDialog } from "@/shared/ui/dialog-provider";
import { RowBusy } from "@/shared/ui/loading";
import { useNotify } from "@/shared/ui/notice-provider";
import { InPlantCard, matchPlates } from "./agenda-search";

/**
 * Unidades en planta de una etapa (por descargar o esperando báscula), con búsqueda por placa.
 * Salen en cualquier orden: con una sola coincidencia, Enter abre su acción.
 */
export function UnitsPanel({
  title,
  units,
  today,
  canOperate,
  empty,
  actionLabel,
  actionIcon: Icon,
  onAction,
  onChanged,
}: {
  title: string;
  units: FuelReception[];
  today: string;
  canOperate: boolean;
  empty: string;
  actionLabel: string;
  actionIcon: LucideIcon;
  onAction: (row: FuelReception) => void;
  onChanged: () => Promise<void>;
}) {
  const { session } = useAuth();
  const notify = useNotify();
  const systemDialog = useDialog();
  const [plate, setPlate] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const rows = useMemo(() => matchPlates(units, plate), [units, plate]);

  async function cancel(row: FuelReception) {
    if (!session) return;
    const reason = await systemDialog.prompt({
      title: `Cancelar ${ticketFolio(row.id)} · ${row.plates}`,
      message: "La unidad se va sin cerrar el ticket (por ejemplo, se registró por error). La carga vuelve a quedar programada.",
      label: "Motivo de la cancelación",
      required: true,
      multiline: true,
      maxLength: 300,
      validate: (value) => (value.length < 3 ? "Escribe al menos 3 caracteres." : null),
      confirmLabel: "Cancelar ticket",
      cancelLabel: "Volver",
      tone: "danger",
    });
    if (!reason) return;
    setBusy(row.id);
    try {
      await requestApi(session, `/api/fuels/receptions/${row.id}`, { method: "PATCH", body: JSON.stringify({ action: "cancel", reason }) });
      notify("success", "Ticket cancelado", `${ticketFolio(row.id)} · ${row.plates}.`);
      await onChanged();
    } catch (err) {
      notify("error", "No se pudo cancelar", describeError(err, "Inténtalo de nuevo."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fuel-inplant sca-exit-panel">
      <div className="sca-exit-head">
        <h2 className="sca-section-title">{title} <span>{units.length}</span></h2>
        {units.length > 0 && (
          <label className="search-box sca-search-big sca-plate-search">
            <Truck size={17} />
            <input
              value={plate}
              onChange={(e) => setPlate(e.target.value.toUpperCase())}
              onKeyDown={(event) => {
                if (event.key === "Enter" && rows.length === 1 && canOperate) {
                  event.preventDefault();
                  onAction(rows[0]!);
                }
              }}
              placeholder="Buscar por placa"
              aria-label="Buscar unidad por placa"
              autoComplete="off"
            />
            {plate && <button type="button" onClick={() => setPlate("")} aria-label="Limpiar placa"><X size={14} /></button>}
          </label>
        )}
      </div>
      {units.length === 0 ? (
        <p className="sca-exit-empty">{empty}</p>
      ) : rows.length === 0 ? (
        <p className="sca-exit-empty">Ninguna unidad tiene la placa «{plate}».</p>
      ) : (
        <ul>
          {rows.map((row) => (
            <li key={row.id}>
              <InPlantCard
                row={row}
                today={today}
                action={
                  canOperate ? (
                    <div className="epp-actions">
                      {busy === row.id && <RowBusy />}
                      <button className="button button-gold" onClick={() => onAction(row)} disabled={busy === row.id}><Icon size={14} /> {actionLabel}</button>
                      <button className="button button-danger-outline" onClick={() => void cancel(row)} disabled={busy === row.id} title="Registrada por error o la unidad se fue"><Ban size={14} /> Cancelar</button>
                    </div>
                  ) : undefined
                }
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
