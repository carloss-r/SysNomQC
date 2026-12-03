"use client";

import { Building2, FileText, Pencil, Plus, Search, SearchX, X } from "lucide-react";
import { useMemo, useState } from "react";
import { permitState, supplierApproved, type FuelSupplier } from "@/lib/fuels";
import { useNotify } from "@/shared/ui/notice-provider";
import { EmptyRow } from "./empty-state";
import { formatDay } from "./format";
import { openPermit } from "./permits";

export const FUELS_SUBTITLE = "Ecología · Combustibles alternos";

export function PermitBadge({ validUntil, today }: { validUntil: string; today: string }) {
  const { state, days } = permitState(validUntil, today);
  const label = state === "vencido" ? `Vencido hace ${Math.abs(days)} d` : state === "por_vencer" ? `Vence en ${days} d` : "Vigente";
  return <span className={`fuel-permit fuel-permit-${state}`}>{formatDay(validUntil)} · {label}</span>;
}

export function SuppliersTab({
  suppliers,
  today,
  canEdit,
  onEdit,
  onCreate,
}: {
  suppliers: FuelSupplier[];
  today: string;
  canEdit: boolean;
  onEdit: (supplier: FuelSupplier) => void;
  onCreate?: () => void;
}) {
  const notify = useNotify();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "approved" | "rejected" | "expiring">("all");

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase();
    return suppliers.filter((item) => {
      const approved = supplierApproved(item, today);
      if (filter === "approved" && !approved) return false;
      if (filter === "rejected" && approved) return false;
      if (filter === "expiring" && permitState(item.permit_valid_until, today).state === "vigente") return false;
      if (!term) return true;
      return [item.business_name, item.rfc, ...item.products.map((product) => product.name)].join(" ").toLowerCase().includes(term);
    });
  }, [suppliers, query, filter, today]);

  async function viewPdf(path: string) {
    if (!(await openPermit(path))) notify("error", "No se pudo abrir el PDF", "Revisa tu conexión o que el archivo siga en el almacenamiento.");
  }

  return (
    <>
      <div className="directory-toolbar">
        <div className="site-tabs" role="tablist">
          {([["all", "Todos"], ["approved", "Aprobados"], ["rejected", "Rechazados"], ["expiring", "Permiso por vencer"]] as const).map(([key, label]) => (
            <button key={key} role="tab" aria-selected={filter === key} className={`site-tab${filter === key ? " active" : ""}`} onClick={() => setFilter(key)}>{label}</button>
          ))}
        </div>
        <label className="search-box">
          <Search size={15} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar proveedor" aria-label="Buscar proveedor" />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Limpiar búsqueda"><X size={14} /></button>}
        </label>
      </div>
      <div className="table-scroll">
        <table className="employee-table">
          <thead>
            <tr><th>Proveedor</th><th>Vigencia de permiso</th><th><span className="sr-only">Acciones</span></th></tr>
          </thead>
          <tbody>
            {rows.map((item) => {
              return (
                <tr key={item.id}>
                  <td><strong>{item.business_name}</strong>{item.contact_name && <><br /><small className="epp-muted">{item.contact_name}</small></>}</td>
                  <td data-label="Permiso SEMARNAT"><PermitBadge validUntil={item.permit_valid_until} today={today} /></td>
                  <td className="row-actions">
                    <div className="epp-actions">
                      {canEdit && <button className="button button-outline" onClick={() => onEdit(item)}><Pencil size={14} /> Editar</button>}
                      {item.permit_path && (
                        <button className="icon-button sca-ghost" onClick={() => void viewPdf(item.permit_path!)} aria-label={`Ver permiso SEMARNAT de ${item.business_name}`} title="Ver permiso SEMARNAT">
                          <FileText size={16} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 &&
              (suppliers.length ? (
                <EmptyRow colSpan={3} icon={SearchX} title="Sin coincidencias" action={<button className="button button-outline" onClick={() => { setQuery(""); setFilter("all"); }}>Limpiar filtros</button>}>
                  Ningún proveedor coincide con la búsqueda o el filtro.
                </EmptyRow>
              ) : (
                <EmptyRow colSpan={3} icon={Building2} title="Aún no hay proveedores" action={onCreate && <button className="button button-gold" onClick={onCreate}><Plus size={16} /> Nuevo proveedor</button>}>
                  Da de alta el primero con su permiso SEMARNAT y los residuos que entregará.
                </EmptyRow>
              ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
