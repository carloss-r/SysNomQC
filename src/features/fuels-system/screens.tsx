"use client";

import { ArrowRight, CalendarPlus, FlaskConical, Lock, PackageCheck, Plus, Truck } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { fmt, plantDayOf, productUsable, supplierApproved, type SemaphoreLevel } from "@/lib/fuels";
import { addDays } from "@/features/fuels/format";
import { HistoryTab } from "@/features/fuels/history-tab";
import { ReceptionTab } from "@/features/fuels/reception-tab";
import { ScaleTab } from "@/features/fuels/scale-tab";
import { ScheduleTab } from "@/features/fuels/schedule-tab";
import { UnitsPanel } from "@/features/fuels/units-panel";
import { SuppliersTab } from "@/features/fuels/suppliers-tab";
import { StandardsPanel, ValidationTab } from "@/features/fuels/validation-tab";
import { LoadingState } from "@/shared/ui/loading";
import { useFuels } from "./fuels-data";
import { findScaItem, SCA_BASE, SCA_FLOW_STEPS } from "./navigation";

// ---------------------------------------------------------------------------
// Marco común de cada pantalla del SCA: encabezado (paso, título, propósito, acción principal),
// franja de resumen y contenido. Así todas las pantallas se leen igual.
// ---------------------------------------------------------------------------
function Screen({ title, description, actions, stats, children }: { title: string; description: string; actions?: ReactNode; stats?: ReactNode; children: ReactNode }) {
  const { loaded, error, reload } = useFuels();
  const item = findScaItem(usePathname());
  return (
    <main className="sca-screen" aria-labelledby="sca-screen-title">
      <header className="sca-screen-head">
        <div>
          <p className="sca-kicker">{item?.step ? `Paso ${item.step} de ${SCA_FLOW_STEPS} · Flujo de recepción` : "Control"}</p>
          <h1 id="sca-screen-title">{title}</h1>
          <p>{description}</p>
        </div>
        {actions && <div className="sca-screen-actions">{actions}</div>}
      </header>
      {error && (
        <div className="error-banner" role="alert">
          {error}
          <button className="text-button" onClick={() => void reload()}>Reintentar</button>
        </div>
      )}
      {!loaded ? (
        <section className="sca-panel">{error ? <p className="epp-empty">No hay datos para mostrar.</p> : <LoadingState label="Cargando datos…" rows={6} />}</section>
      ) : (
        <>
          {stats}
          {children}
        </>
      )}
    </main>
  );
}

type Tone = SemaphoreLevel | "neutral";
type Stat = { label: string; value: ReactNode; detail?: ReactNode; tone?: Tone; href?: string };

/** Franja de indicadores: lo que hay que saber antes de ver la tabla. Un indicador con href lleva a donde se atiende. */
function Stats({ items }: { items: Stat[] }) {
  return (
    <dl className="sca-stats">
      {items.map((stat) => {
        const body = (
          <>
            <dt>{stat.label}</dt>
            <dd>
              <strong>{stat.value}</strong>
              {stat.detail && <span>{stat.detail}</span>}
            </dd>
            {stat.href && <ArrowRight className="sca-stat-go" size={15} aria-hidden="true" />}
          </>
        );
        const className = `sca-stat sca-stat-${stat.tone ?? "neutral"}`;
        return stat.href ? (
          <Link key={stat.label} href={stat.href} className={`${className} sca-stat-link`}>{body}</Link>
        ) : (
          <div key={stat.label} className={className}>{body}</div>
        );
      })}
    </dl>
  );
}


// ---------------------------------------------------------------------------
// Pantallas
// ---------------------------------------------------------------------------
export function SuppliersScreen() {
  const { today, suppliers, perms, open, stats } = useFuels();
  const residues = suppliers.reduce((sum, item) => sum + item.products.filter((product) => product.active).length, 0);
  return (
    <Screen
      title="Proveedores"
      description="Alta del proveedor con su permiso SEMARNAT y los residuos que entregará para quema. Cada residuo se valida en el siguiente paso."
      actions={perms.suppliers && <button className="button button-gold" onClick={() => open({ type: "supplier", supplier: null })}><Plus size={17} /> Nuevo proveedor</button>}
      stats={
        <Stats
          items={[
            { label: "Aprobados", value: stats.approved, detail: `de ${suppliers.length} proveedores` },
            { label: "Residuos registrados", value: residues, detail: "para quema" },
            { label: "Permisos por vencer", value: stats.expiring, detail: stats.expiring ? "o vencidos · revisa" : "todo vigente", tone: stats.expiring ? "amarillo" : "neutral" },
            {
              label: "Sin validar",
              value: stats.unvalidated,
              detail: stats.unvalidated ? "Ir a Validación" : "todos validados",
              tone: stats.unvalidated ? "amarillo" : "verde",
              href: stats.unvalidated ? `${SCA_BASE}/validacion` : undefined,
            },
          ]}
        />
      }
    >
      <section className="sca-panel">
        <SuppliersTab
          suppliers={suppliers}
          today={today}
          canEdit={perms.suppliers}
          onEdit={(supplier) => open({ type: "supplier", supplier })}
          onCreate={perms.suppliers ? () => open({ type: "supplier", supplier: null }) : undefined}
        />
      </section>
    </Screen>
  );
}

export function ValidationScreen() {
  const { suppliers, standards, perms, open } = useFuels();
  return (
    <Screen
      title="Validación"
      description="Azufre, cloro, poder calorífico y humedad de cada residuo contra nuestros estándares. Solo verde y amarillo pasan a Programación."
      actions={perms.validation && <button className="button button-gold" onClick={() => open({ type: "validation", product: null })}><FlaskConical size={17} /> Nueva validación</button>}
    >
      <section className="sca-panel">
        <ValidationTab suppliers={suppliers} standards={standards} canEdit={perms.validation} onValidate={(product) => open({ type: "validation", product })} />
      </section>
      <StandardsPanel standards={standards} canEdit={perms.validation} onEdit={() => open({ type: "standards" })} />
    </Screen>
  );
}

export function ScheduleScreen() {
  const { today, schedule, suppliers, products, perms, open, reload, stats, printFolio } = useFuels();
  const upcoming = schedule.filter((row) => row.status === "programado" && row.scheduled_on > today);
  const late = schedule.filter((row) => row.status === "programado" && row.scheduled_on < today && row.scheduled_on >= addDays(today, -7)).length;
  const ready = suppliers.filter((item) => supplierApproved(item, today) && item.products.some(productUsable)).length;
  return (
    <Screen
      title="Programación"
      description="Agenda con proveedores aprobados y materiales validados. Cada carga lleva un folio PRG que se puede descargar en PDF; si cambia la fecha, se reprograma con su motivo."
      actions={perms.schedule && <button className="button button-gold" onClick={() => open({ type: "schedule" })}><CalendarPlus size={17} /> Programar recepción</button>}
      stats={
        <Stats
          items={[
            { label: "Hoy", value: stats.agenda, detail: stats.agenda === 1 ? "unidad por llegar" : "unidades por llegar", href: stats.arrivals ? `${SCA_BASE}/recepcion` : undefined },
            { label: "Atrasadas", value: late, detail: late ? "aún se pueden recibir" : "sin atrasos", tone: late ? "amarillo" : "neutral" },
            { label: "Próximas", value: upcoming.length, detail: `${fmt(upcoming.reduce((sum, row) => sum + row.estimated_tons, 0), 1)} t estimadas` },
            { label: "Listos para programar", value: ready, detail: ready === 1 ? "proveedor con residuo validado" : "proveedores con residuo validado" },
          ]}
        />
      }
    >
      <section className="sca-panel">
        <ScheduleTab
          today={today}
          schedule={schedule}
          suppliers={suppliers}
          products={products}
          canEdit={perms.schedule}
          onChanged={reload}
          onReschedule={(row) => open({ type: "reschedule", schedule: row })}
          onFolio={(row) => void printFolio(row)}
        />
      </section>
    </Screen>
  );
}

export function ReceptionScreen() {
  const { today, schedule, receptions, suppliers, products, perms, open, stats } = useFuels();
  return (
    <Screen
      title="Recepción"
      description="Llega la unidad: búscala por folio, proveedor o material y registra placas y chofer. El manifiesto se revisa en físico. Si no llega, reprográmala."
      actions={perms.scale && <button className="button button-gold" onClick={() => open({ type: "entry" })}><Truck size={17} /> Registrar llegada</button>}
      stats={
        <Stats
          items={[
            { label: "Por recibir", value: stats.arrivals, detail: stats.arrivals === 1 ? "carga de hoy o atrasada" : "cargas de hoy o atrasadas", tone: stats.arrivals ? "amarillo" : "neutral" },
            { label: "Llegadas hoy", value: stats.entriesToday, detail: stats.entriesToday === 1 ? "unidad" : "unidades" },
            {
              label: "Por descargar",
              value: stats.toDischarge,
              detail: stats.toDischarge ? "Ir a Descarga" : "sin pendientes",
              tone: stats.toDischarge ? "amarillo" : "neutral",
              href: stats.toDischarge ? `${SCA_BASE}/descarga` : undefined,
            },
          ]}
        />
      }
    >
      <section className="sca-panel">
        <ReceptionTab
          today={today}
          schedule={schedule}
          receptions={receptions}
          suppliers={suppliers}
          products={products}
          canOperate={perms.scale}
          canSchedule={perms.schedule}
          onReceive={(row) => open({ type: "entry", scheduleId: row.id })}
          onReschedule={(row) => open({ type: "reschedule", schedule: row })}
        />
      </section>
    </Screen>
  );
}

export function DischargeScreen() {
  const { today, receptions, perms, open, reload, stats } = useFuels();
  const waiting = receptions.filter((row) => row.status === "en_planta");
  const rejectedToday = receptions.filter((row) => row.status === "rechazado" && row.tare_at && plantDayOf(row.tare_at) === today).length;
  return (
    <Screen
      title="Descarga"
      description="Revisa la carga y marca el tipo de valor: se cobra, se paga o valor cero. Si los valores no son adecuados y requiere mano de obra, ofrece valor cero; si el proveedor no acepta, recházala con su motivo."
      stats={
        <Stats
          items={[
            { label: "Por descargar", value: stats.toDischarge, detail: stats.toDischarge === 1 ? "unidad en planta" : "unidades en planta", tone: stats.toDischarge ? "amarillo" : "neutral" },
            {
              label: "Esperan báscula",
              value: stats.toWeigh,
              detail: stats.toWeigh ? "Ir a Báscula" : "sin pendientes",
              href: stats.toWeigh ? `${SCA_BASE}/bascula` : undefined,
            },
            { label: "Rechazadas hoy", value: rejectedToday, detail: rejectedToday === 1 ? "carga" : "cargas", tone: rejectedToday ? "rojo" : "neutral" },
          ]}
        />
      }
    >
      <section className="sca-panel">
        <UnitsPanel
          title="Por descargar"
          units={waiting}
          today={today}
          canOperate={perms.scale}
          empty="No hay unidades por descargar. Las llegadas se registran en Recepción."
          actionLabel="Revisar descarga"
          actionIcon={PackageCheck}
          onAction={(reception) => open({ type: "discharge", reception })}
          onChanged={reload}
        />
      </section>
    </Screen>
  );
}

export function ScaleScreen() {
  const { today, receptions, perms, open, reload, stats } = useFuels();
  const closedToday = receptions.filter((row) => row.status === "cerrado" && row.received_on === today).length;
  return (
    <Screen
      title="Báscula"
      description="Con el ticket de báscula: busca la unidad por placa y captura TOTAL (camión cargado) y TARA (camión vacío). El NETO = total − tara es lo que ingresó a planta."
      actions={perms.scale && <button className="button button-gold" onClick={() => open({ type: "exit", reception: null })} disabled={!stats.toWeigh}><Lock size={17} /> Capturar ticket</button>}
      stats={
        <Stats
          items={[
            { label: "Esperan báscula", value: stats.toWeigh, detail: stats.toWeigh ? "descargadas" : "sin unidades", tone: stats.toWeigh ? "amarillo" : "neutral" },
            { label: "Cerrados hoy", value: closedToday, detail: closedToday === 1 ? "ticket" : "tickets" },
            { label: "Recibido hoy", value: `${fmt(stats.todayTons, 2)} t`, detail: "peso neto" },
          ]}
        />
      }
    >
      <section className="sca-panel">
        <ScaleTab today={today} receptions={receptions} canOperate={perms.scale} canLab={perms.scale || perms.suppliers} onExit={(reception) => open({ type: "exit", reception })} onChanged={reload} />
      </section>
    </Screen>
  );
}

export function HistoryScreen() {
  const { today } = useFuels();
  return (
    <Screen title="Historial" description="Quién dio de alta, validó, programó, pesó o cambió algo en el SCA, y cuándo. Sirve para aclarar cualquier incidencia.">
      <section className="sca-panel">
        <HistoryTab today={today} />
      </section>
    </Screen>
  );
}
