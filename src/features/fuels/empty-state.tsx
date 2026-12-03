import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * Estado vacío del SCA: explica qué falta y, si aplica, cuál es el siguiente paso.
 * Dentro de una tabla se usa con <EmptyRow>, que ocupa todas las columnas.
 */
export function EmptyState({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="sca-empty" role="status">
      <span className="sca-empty-icon" aria-hidden="true"><Icon size={20} /></span>
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action && <div className="sca-empty-action">{action}</div>}
    </div>
  );
}

export function EmptyRow({ colSpan, ...props }: { colSpan: number } & Parameters<typeof EmptyState>[0]) {
  return (
    <tr className="sca-empty-row">
      <td colSpan={colSpan}><EmptyState {...props} /></td>
    </tr>
  );
}
