"use client";

import { ArrowRight, CalendarPlus, FlaskConical, Fuel, Plus, Truck } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { fmt, LEVEL_LABELS, productUsable, supplierApproved, type SemaphoreLevel } from "@/lib/fuels";
import { CommercialTab } from "@/features/fuels/commercial-tab";
import { EcologyTab } from "@/features/fuels/ecology-tab";
import { HistoryTab } from "@/features/fuels/history-tab";
import { ScaleTab } from "@/features/fuels/scale-tab";
import { ScheduleTab } from "@/features/fuels/schedule-tab";
import { SemaphoreCard } from "@/features/fuels/semaphore";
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

function Denied() {
  return <div className="error-banner" role="alert">Tu rol no tiene permiso para ver esta pantalla.</div>;
}

const pctText = (pct: number | null) => (pct === null ? "—" : `${fmt(pct, 1)} %`);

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
  const { today, schedule, suppliers, products, perms, open, reload, stats, summary } = useFuels();
  const upcoming = schedule.filter((row) => row.status === "programado" && row.scheduled_on >= today);
  const ready = suppliers.filter((item) => supplierApproved(item, today) && item.products.some(productUsable)).length;
  return (
    <Screen
      title="Programación"
      description="Agenda de recepciones con proveedores aprobados y residuos validados. La agenda bloquea cualquier carga que lleve el mes al 30 %."
      actions={perms.schedule && <button className="button button-gold" onClick={() => open({ type: "schedule" })}><CalendarPlus size={17} /> Programar recepción</button>}
      stats={
        <Stats
          items={[
            { label: "Hoy", value: stats.agenda, detail: stats.agenda === 1 ? "unidad por llegar" : "unidades por llegar" },
            { label: "Próximas", value: upcoming.length, detail: `${fmt(upcoming.reduce((sum, row) => sum + row.estimated_tons, 0), 1)} t estimadas` },
            { label: "Proyección del mes", value: pctText(summary.projected_pct), detail: LEVEL_LABELS[summary.projected_level], tone: summary.projected_level },
            { label: "Listos para programar", value: ready, detail: ready === 1 ? "proveedor con residuo validado" : "proveedores con residuo validado" },
          ]}
        />
      }
    >
      <section className="sca-panel">
        <ScheduleTab today={today} schedule={schedule} suppliers={suppliers} products={products} canEdit={perms.schedule} onChanged={reload} />
      </section>
    </Screen>
  );
}

export function ScaleScreen() {
  const { today, receptions, perms, open, reload, stats, summary } = useFuels();
  const closedToday = receptions.filter((row) => row.status === "cerrado" && row.received_on === today).length;
  return (
    <Screen
      title="Báscula"
      description="Entrada con peso bruto, salida con tara y cierre irreversible del ticket. El neto alimenta el semáforo del mes."
      actions={perms.scale && <button className="button button-gold" onClick={() => open({ type: "entry" })}><Truck size={17} /> Capturar entrada</button>}
      stats={
        <Stats
          items={[
            { label: "En planta", value: stats.inPlant, detail: stats.inPlant ? "esperan tara" : "sin unidades", tone: stats.inPlant ? "amarillo" : "neutral" },
            { label: "Cerrados hoy", value: closedToday, detail: closedToday === 1 ? "ticket" : "tickets" },
            { label: "Recibido hoy", value: `${fmt(stats.todayTons, 2)} t`, detail: "peso neto" },
            { label: "Sustitución del mes", value: pctText(summary.pct), detail: LEVEL_LABELS[summary.level], tone: summary.level },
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

export function CommercialScreen() {
  const { today, suppliers, receptions, perms, reload } = useFuels();
  return (
    <Screen title="Comercial" description="Esquema (cobro, pago o valor 0) y tarifa por residuo. El subtotal se congela al cerrar cada ticket.">
      {perms.commercial ? (
        <section className="sca-panel">
          <CommercialTab today={today} suppliers={suppliers} receptions={receptions} onChanged={reload} />
        </section>
      ) : (
        <Denied />
      )}
    </Screen>
  );
}

export function EcologyScreen() {
  const { today, receptions, schedule, products, coke, summary, perms, open } = useFuels();
  return (
    <Screen
      title="Ecología"
      description="Memoria de cálculo de la sustitución térmica del horno frente al coque de petróleo y reportes para SEMARNAT."
      actions={perms.ecology && <button className="button button-gold" onClick={() => open({ type: "coke" })}><Fuel size={17} /> Consumo de coque</button>}
    >
      <SemaphoreCard summary={summary} onCaptureCoke={perms.ecology ? () => open({ type: "coke", month: today.slice(0, 7) }) : undefined} />
      <section className="sca-panel">
        <EcologyTab today={today} receptions={receptions} schedule={schedule} products={products} coke={coke} canEdit={perms.ecology} onCoke={(month) => open({ type: "coke", month })} />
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
