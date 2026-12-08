import type { LucideIcon } from "lucide-react";
import { Building2, CalendarDays, ClipboardCheck, FlaskConical, History, PackageCheck, Scale, Truck } from "lucide-react";
import type { Permission } from "@/lib/permissions";

/** Ruta base del sistema de combustibles alternos (SCA). No aparece en el menú del sistema principal. */
export const SCA_BASE = "/sca";
/** Pantalla con la que abre el SCA (la ruta base redirige aquí). */
export const SCA_HOME = `${SCA_BASE}/proveedores`;

export type ScaNavItem = {
  href: string;
  label: string;
  /** Qué se hace en la pantalla, en lenguaje de operación (sin claves internas). */
  hint: string;
  icon: LucideIcon;
  permission: Permission;
  /** Paso dentro del flujo de recepción (1 a 7). Las pantallas de control no llevan paso. */
  step?: number;
  exact?: boolean;
};
export type ScaNavSection = { title: string; items: ScaNavItem[] };

// El menú sigue el orden real del trabajo: un residuo entra por Proveedores, se valida y se programa;
// la unidad llega a Recepción, en Validación de carga se analiza el embarque y se decide el tipo de valor
// (o se rechaza), en Descarga se confirma que se descargó y en Báscula se captura el ticket (total y tara)
// buscando por placa, en cualquier orden. Ahí termina el flujo.
// Comercial y Ecología quedan fuera por ahora (sus rutas regresan al inicio del SCA).
export const SCA_NAVIGATION: ScaNavSection[] = [
  {
    title: "Flujo de recepción",
    items: [
      { href: SCA_HOME, label: "Proveedores", hint: "Alta y residuos", icon: Building2, permission: "fuels.view", step: 1 },
      { href: `${SCA_BASE}/validacion`, label: "Validación", hint: "Semáforo de calidad", icon: FlaskConical, permission: "fuels.view", step: 2 },
      { href: `${SCA_BASE}/programacion`, label: "Programación", hint: "Agenda de recepciones", icon: CalendarDays, permission: "fuels.view", step: 3 },
      { href: `${SCA_BASE}/recepcion`, label: "Recepción", hint: "Llegada y reprogramación", icon: Truck, permission: "fuels.view", step: 4 },
      { href: `${SCA_BASE}/validacion-carga`, label: "Validación de carga", hint: "Análisis y tipo de valor", icon: ClipboardCheck, permission: "fuels.view", step: 5 },
      { href: `${SCA_BASE}/descarga`, label: "Descarga", hint: "Confirmar que se descargó", icon: PackageCheck, permission: "fuels.view", step: 6 },
      { href: `${SCA_BASE}/bascula`, label: "Báscula", hint: "Total, tara y neto · fin", icon: Scale, permission: "fuels.view", step: 7 },
    ],
  },
  {
    title: "Control",
    items: [
      { href: `${SCA_BASE}/historial`, label: "Historial", hint: "Quién hizo qué y cuándo", icon: History, permission: "fuels.view" },
    ],
  },
];

export const SCA_FLOW_STEPS = SCA_NAVIGATION[0]!.items.length;

export function findScaItem(pathname: string): ScaNavItem | undefined {
  const items = SCA_NAVIGATION.flatMap((section) => section.items);
  return items.find((item) => (item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`)));
}
