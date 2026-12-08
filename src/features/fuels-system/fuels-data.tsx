"use client";

import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import {
  chlorineState,
  fmt,
  netTons,
  permitState,
  plantDayOf,
  plantToday,
  supplierApproved,
  ticketFolio,
  type FuelCoke,
  type FuelProduct,
  type FuelReception,
  type FuelSchedule,
  type FuelStandard,
  type FuelSupplier,
  type FuelValidation,
} from "@/lib/fuels";
import { DATA_CHANGED_EVENT } from "@/lib/notifications";
import { useAuth } from "@/features/auth/auth-provider";
import { downloadCertificatePdf } from "@/features/fuels/certificate-pdf";
import { EntryModal, ExitModal, LoadValidationModal } from "@/features/fuels/scale-modals";
import { downloadScheduleFolioPdf } from "@/features/fuels/schedule-folio-pdf";
import { FolioDialog, RescheduleModal, ScheduleModal } from "@/features/fuels/schedule-modal";
import { SupplierModal } from "@/features/fuels/supplier-modal";
import { StandardsModal, ValidationModal } from "@/features/fuels/validation-tab";
import { addDays } from "@/features/fuels/format";
import { useNotify } from "@/shared/ui/notice-provider";

// Datos del sistema SCA (combustibles alternos): una sola carga compartida por todas las pantallas
// del menú lateral, con los mismos modales y reglas que el módulo original (src/features/fuels).

type Data = {
  today: string;
  suppliers: FuelSupplier[];
  schedule: FuelSchedule[];
  receptions: FuelReception[];
  coke: FuelCoke[];
  standards?: FuelStandard[];
  validations?: FuelValidation[];
};

export type FuelsDialog =
  | { type: "supplier"; supplier: FuelSupplier | null }
  | { type: "schedule" }
  /** Folio recién generado (o consultado) de una programación. */
  | { type: "folio"; scheduleId: number }
  | { type: "reschedule"; schedule: FuelSchedule }
  | { type: "validate"; reception: FuelReception }
  /** scheduleId: la recepción de la agenda ya elegida (si no, la ventana empieza buscándola). */
  | { type: "entry"; scheduleId?: number }
  /** reception null: la ventana empieza pidiendo la placa. */
  | { type: "exit"; reception: FuelReception | null }
  | { type: "closed"; reception: FuelReception }
  /** product null: la ventana empieza eligiendo proveedor y material. */
  | { type: "validation"; product: FuelProduct | null }
  | { type: "standards" }
  | null;

type FuelsContextValue = {
  loaded: boolean;
  error: string;
  reload: () => Promise<void>;
  today: string;
  suppliers: FuelSupplier[];
  schedule: FuelSchedule[];
  receptions: FuelReception[];
  coke: FuelCoke[];
  standards: FuelStandard[];
  validations: FuelValidation[];
  products: Map<number, FuelProduct>;
  stats: {
    approved: number;
    expiring: number;
    /** Unidades en planta: por validar + por descargar + esperando báscula. */
    inPlant: number;
    /** Llegaron y esperan la validación de la carga. */
    toValidate: number;
    /** Carga validada (con tipo de valor), esperan descargarse. */
    toDischarge: number;
    /** Descargadas, esperan el ticket de báscula. */
    toWeigh: number;
    todayTons: number;
    /** Programadas para hoy que siguen sin llegar. */
    agenda: number;
    /** Por recibir en Recepción: hoy más las atrasadas (hasta 7 días). */
    arrivals: number;
    /** Entradas registradas hoy. */
    entriesToday: number;
    unvalidated: number;
  };
  perms: { suppliers: boolean; validation: boolean; schedule: boolean; scale: boolean; commercial: boolean; ecology: boolean };
  open: (dialog: FuelsDialog) => void;
  printCertificate: (reception: FuelReception) => Promise<void>;
  /** PDF solo con el folio de una programación. */
  printFolio: (row: FuelSchedule) => Promise<void>;
};

const FuelsContext = createContext<FuelsContextValue | null>(null);

export function useFuels(): FuelsContextValue {
  const value = useContext(FuelsContext);
  if (!value) throw new Error("useFuels debe usarse dentro de <FuelsDataProvider>.");
  return value;
}

export function FuelsDataProvider({ children }: { children: ReactNode }) {
  const { session, can, access } = useAuth();
  const notify = useNotify();
  const sessionRef = useRef(session);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<FuelsDialog>(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const reload = useCallback(async () => {
    const active = sessionRef.current;
    if (!active) return;
    try {
      setData(await requestApi<Data>(active, "/api/fuels/data"));
      setError("");
      window.dispatchEvent(new Event(DATA_CHANGED_EVENT));
    } catch (err) {
      setError(describeError(err, "No se pudo cargar el sistema de combustibles alternos."));
    }
  }, []);

  useEffect(() => {
    if (!session || !can("fuels.view")) return;
    const timer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(timer);
  }, [reload, session, can]);

  const today = data?.today ?? plantToday();
  const suppliers = useMemo(() => data?.suppliers ?? [], [data]);
  const schedule = useMemo(() => data?.schedule ?? [], [data]);
  const receptions = useMemo(() => data?.receptions ?? [], [data]);
  const coke = useMemo(() => data?.coke ?? [], [data]);
  const standards = useMemo(() => data?.standards ?? [], [data]);
  const validations = useMemo(() => data?.validations ?? [], [data]);
  const products = useMemo(() => new Map<number, FuelProduct>(suppliers.flatMap((item) => item.products.map((product) => [product.id, product] as const))), [suppliers]);
  const stats = useMemo(
    () => ({
      approved: suppliers.filter((item) => supplierApproved(item, today)).length,
      expiring: suppliers.filter((item) => item.status === "aprobado" && permitState(item.permit_valid_until, today).state !== "vigente").length,
      inPlant: receptions.filter((row) => row.status === "en_planta" || row.status === "validado" || row.status === "descargado").length,
      toValidate: receptions.filter((row) => row.status === "en_planta").length,
      toDischarge: receptions.filter((row) => row.status === "validado").length,
      toWeigh: receptions.filter((row) => row.status === "descargado").length,
      todayTons: receptions.filter((row) => row.status === "cerrado" && row.received_on === today).reduce((sum, row) => sum + netTons(row), 0),
      agenda: schedule.filter((row) => row.scheduled_on === today && row.status === "programado").length,
      arrivals: schedule.filter((row) => row.status === "programado" && row.scheduled_on <= today && row.scheduled_on >= addDays(today, -7)).length,
      entriesToday: receptions.filter((row) => row.status !== "cancelado" && plantDayOf(row.gross_at) === today).length,
      unvalidated: suppliers.reduce((sum, item) => sum + item.products.filter((product) => product.active && product.validation_level === "pendiente").length, 0),
    }),
    [suppliers, receptions, schedule, today],
  );
  const perms = useMemo(
    () => ({
      suppliers: can("fuels.suppliers"),
      validation: can("fuels.validation"),
      schedule: can("fuels.schedule"),
      scale: can("fuels.scale"),
      commercial: can("fuels.commercial"),
      ecology: can("fuels.ecology"),
    }),
    [can],
  );

  const printCertificate = useCallback(
    async (reception: FuelReception) => {
      try {
        await downloadCertificatePdf(reception, chlorineState(reception, receptions, today), access?.full_name || access?.email || "SysNomQC");
      } catch (err) {
        console.error("No se pudo generar el certificado:", err);
        notify("error", "No se pudo generar el certificado", "Inténtalo de nuevo.");
      }
    },
    [receptions, today, access, notify],
  );

  const supplierName = useCallback((id: number) => suppliers.find((item) => item.id === id)?.business_name ?? "Proveedor", [suppliers]);
  const productName = useCallback((id: number) => products.get(id)?.name ?? "Material", [products]);
  const printFolio = useCallback(
    async (row: FuelSchedule) => {
      try {
        await downloadScheduleFolioPdf(row, supplierName(row.supplier_id), productName(row.product_id), access?.full_name || access?.email || "SysNomQC");
      } catch (err) {
        console.error("No se pudo generar el folio:", err);
        notify("error", "No se pudo generar el PDF del folio", "Inténtalo de nuevo.");
      }
    },
    [supplierName, productName, access, notify],
  );

  const value = useMemo<FuelsContextValue>(
    () => ({ loaded: data !== null, error, reload, today, suppliers, schedule, receptions, coke, standards, validations, products, stats, perms, open: setDialog, printCertificate, printFolio }),
    [data, error, reload, today, suppliers, schedule, receptions, coke, standards, validations, products, stats, perms, printCertificate, printFolio],
  );
  const folioRow = dialog?.type === "folio" ? schedule.find((row) => row.id === dialog.scheduleId) : undefined;

  const close = () => setDialog(null);

  return (
    <FuelsContext.Provider value={value}>
      {children}
      {dialog?.type === "supplier" && <SupplierModal supplier={dialog.supplier} onClose={close} onSaved={reload} />}
      {dialog?.type === "schedule" && (
        <ScheduleModal
          today={today}
          suppliers={suppliers}
          onClose={close}
          onScheduled={async (id) => {
            await reload();
            setDialog({ type: "folio", scheduleId: id });
          }}
        />
      )}
      {dialog?.type === "folio" && folioRow && (
        <FolioDialog
          row={folioRow}
          supplierName={supplierName(folioRow.supplier_id)}
          productName={productName(folioRow.product_id)}
          onDownload={() => void printFolio(folioRow)}
          onClose={close}
        />
      )}
      {dialog?.type === "reschedule" && (
        <RescheduleModal
          row={dialog.schedule}
          today={today}
          supplierName={supplierName(dialog.schedule.supplier_id)}
          productName={productName(dialog.schedule.product_id)}
          onClose={close}
          onSaved={reload}
        />
      )}
      {dialog?.type === "validate" && (
        <LoadValidationModal reception={dialog.reception} product={products.get(dialog.reception.product_id)} standards={standards} onClose={close} onSaved={reload} />
      )}
      {dialog?.type === "entry" && (
        <EntryModal
          today={today}
          schedule={schedule}
          receptions={receptions}
          suppliers={suppliers}
          products={products}
          initialScheduleId={dialog.scheduleId}
          onClose={close}
          onSaved={reload}
        />
      )}
      {dialog?.type === "exit" && (
        <ExitModal
          reception={dialog.reception}
          receptions={receptions}
          today={today}
          onClose={close}
          onClosed={async (closed) => {
            setDialog({ type: "closed", reception: closed });
            await reload();
          }}
        />
      )}
      {dialog?.type === "closed" && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
          <section className="modal fuel-modal-small fuel-closed" role="dialog" aria-modal="true" aria-labelledby="sca-closed-title">
            <h2 id="sca-closed-title">{ticketFolio(dialog.reception.id)} cerrado</h2>
            <p>
              {dialog.reception.plates} · {dialog.reception.generator_name} · {dialog.reception.product_name}<br />
              Neto <strong>{fmt(dialog.reception.net_kg, 0)} kg</strong> ({fmt(netTons(dialog.reception), 3)} t)
            </p>
            <div className="modal-actions">
              <button className="button button-neutral" onClick={close}>Cerrar</button>
              <button className="button button-gold" onClick={() => void printCertificate(receptions.find((row) => row.id === dialog.reception.id && row.status === "cerrado") ?? dialog.reception)}>
                Imprimir certificado PDF
              </button>
            </div>
          </section>
        </div>
      )}
      {dialog?.type === "validation" && (
        <ValidationModal
          initialProduct={dialog.product}
          suppliers={suppliers}
          standards={standards}
          today={today}
          onClose={close}
          onSaved={reload}
        />
      )}
      {dialog?.type === "standards" && <StandardsModal standards={standards} onClose={close} onSaved={reload} />}
    </FuelsContext.Provider>
  );
}
