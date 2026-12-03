// Tipos y módulos del historial del SCA (los comparten la API y la pantalla).

export const HISTORY_MODULES = {
  suppliers: { label: "Proveedores", prefix: "fuels.supplier." },
  validation: { label: "Validación", prefix: "fuels.validation." },
  standards: { label: "Estándares", prefix: "fuels.standard." },
  schedule: { label: "Programación", prefix: "fuels.schedule." },
  scale: { label: "Báscula", prefix: "fuels.scale." },
  commercial: { label: "Comercial", prefix: "fuels.product." },
  ecology: { label: "Ecología", prefix: "fuels.coke." },
} as const;

export type HistoryModule = keyof typeof HISTORY_MODULES;

export type HistoryEntry = {
  id: number;
  /** Fecha y hora (ISO). */
  at: string;
  /** Nombre de quien lo hizo (o su correo si la cuenta ya no tiene nombre). */
  actor: string;
  email: string | null;
  action: string;
  module: HistoryModule | "other";
  /** "Validó", "Registró la entrada en báscula de"… */
  verb: string;
  /** Sobre qué: proveedor, material, manifiesto… */
  subject: string;
  detail: string;
  /** Solo en validaciones: el dictamen. */
  level?: "verde" | "amarillo" | "rojo" | "pendiente";
};

export type HistoryPage = { rows: HistoryEntry[]; total: number; pageSize: number };
