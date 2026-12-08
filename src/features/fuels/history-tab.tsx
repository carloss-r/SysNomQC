"use client";

import { History, RefreshCw, Search, SearchX, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { describeError, requestApi } from "@/lib/api-client";
import { VALIDATION_LABELS } from "@/lib/fuels";
import { HISTORY_MODULES, type HistoryEntry, type HistoryModule, type HistoryPage } from "@/lib/fuels-history";
import { useAuth } from "@/features/auth/auth-provider";
import { ExportButtons } from "@/shared/reports/export-buttons";
import type { Report } from "@/shared/reports/report-export";
import { BusyLabel, LoadingState } from "@/shared/ui/loading";
import { EmptyRow } from "./empty-state";
import { formatDateTime } from "./format";
import { FUELS_SUBTITLE } from "./suppliers-tab";

const moduleLabel = (key: HistoryEntry["module"]) => (key === "other" ? "Otro" : HISTORY_MODULES[key].label);

function historyReport(rows: HistoryEntry[], filters: string, generatedBy: string): Report {
  return {
    subtitle: FUELS_SUBTITLE,
    title: "Historial de movimientos del SCA",
    info: [["Filtro", filters], ["Movimientos", String(rows.length)]],
    sections: [
      {
        title: "Movimientos",
        columns: [
          { header: "Fecha y hora", width: 17 },
          { header: "Usuario", width: 22 },
          { header: "Módulo", width: 13 },
          { header: "Acción", width: 48 },
          { header: "Detalle", width: 40 },
        ],
        rows: rows.map((row) => [formatDateTime(row.at), row.actor, moduleLabel(row.module), `${row.verb} ${row.subject}`, [row.level ? `Dictamen ${VALIDATION_LABELS[row.level]}` : "", row.detail].filter(Boolean).join(" · ")]),
        empty: "Sin movimientos.",
      },
    ],
    generatedBy,
    fileName: "Historial_SCA",
  };
}

/**
 * Historial del SCA: quién registró, validó, programó, pesó o cambió algo, y cuándo.
 * Se lee de la bitácora del servidor; nadie puede editarla ni borrarla desde el sistema.
 */
export function HistoryTab({ today }: { today: string }) {
  const { session } = useAuth();
  const [moduleKey, setModuleKey] = useState<HistoryModule | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<HistoryEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (nextPage: number) => {
      if (!session) return;
      const params = new URLSearchParams({ page: String(nextPage) });
      if (moduleKey) params.set("module", moduleKey);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (nextPage === 0) setLoading(true);
      else setMore(true);
      setError("");
      try {
        const result = await requestApi<HistoryPage>(session, `/api/fuels/history?${params}`);
        setRows((current) => (nextPage === 0 ? result.rows : [...current, ...result.rows]));
        setTotal(result.total);
        setPage(nextPage);
      } catch (err) {
        setError(describeError(err, "No se pudo cargar el historial."));
      } finally {
        setLoading(false);
        setMore(false);
      }
    },
    [session, moduleKey, from, to],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial y al cambiar los filtros
    void load(0);
  }, [load]);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((row) => `${row.actor} ${row.email ?? ""} ${row.verb} ${row.subject} ${row.detail}`.toLowerCase().includes(term));
  }, [rows, query]);

  const filterText = [moduleKey ? HISTORY_MODULES[moduleKey].label : "Todos los módulos", from || to ? `${from || "inicio"} a ${to || "hoy"}` : "", query ? `"${query}"` : ""].filter(Boolean).join(" · ");
  const hasFilters = Boolean(moduleKey || from || to || query);

  return (
    <>
      <div className="directory-toolbar sca-history-toolbar">
        <label className="search-box">
          <Search size={15} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar usuario, proveedor, material, placas o folio" aria-label="Buscar en el historial" />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Limpiar búsqueda"><X size={14} /></button>}
        </label>
        <select className="epp-select" value={moduleKey} onChange={(e) => setModuleKey(e.target.value as HistoryModule | "")} aria-label="Módulo">
          <option value="">Todos los módulos</option>
          {(Object.keys(HISTORY_MODULES) as HistoryModule[]).map((key) => <option key={key} value={key}>{HISTORY_MODULES[key].label}</option>)}
        </select>
        <label className="sca-date-filter"><span>Desde</span><input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="sca-date-filter"><span>Hasta</span><input type="date" value={to} min={from || undefined} max={today} onChange={(e) => setTo(e.target.value)} /></label>
        {hasFilters && <button type="button" className="button button-neutral" onClick={() => { setModuleKey(""); setFrom(""); setTo(""); setQuery(""); }}>Limpiar</button>}
        <button type="button" className="icon-button sca-ghost" onClick={() => void load(0)} disabled={loading} aria-label="Actualizar" title="Actualizar"><RefreshCw size={16} /></button>
        <ExportButtons build={(by) => historyReport(visible, filterText, by)} />
      </div>

      {error && <div className="error-banner" role="alert">{error}<button className="text-button" onClick={() => void load(page)}>Reintentar</button></div>}

      {loading ? (
        <LoadingState label="Cargando historial…" rows={8} />
      ) : (
        <div className="table-scroll">
          <table className="employee-table sca-table-compact sca-history">
            <thead>
              <tr><th>Fecha y hora</th><th>Usuario</th><th>Módulo</th><th>Movimiento</th></tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <td data-label="Fecha y hora">{formatDateTime(row.at)}</td>
                  <td data-label="Usuario"><strong>{row.actor}</strong>{row.email && row.email !== row.actor && <small className="sca-sub">{row.email}</small>}</td>
                  <td data-label="Módulo"><span className={`sca-module sca-module-${row.module}`}>{moduleLabel(row.module)}</span></td>
                  <td data-label="Movimiento">
                    <span>{row.verb} <strong>{row.subject}</strong></span>
                    {row.level && <> <span className={`fuel-level fuel-level-${row.level === "pendiente" ? "sin_datos" : row.level}`}>{VALIDATION_LABELS[row.level]}</span></>}
                    {row.detail && <small className="sca-sub">{row.detail}</small>}
                  </td>
                </tr>
              ))}
              {visible.length === 0 && (
                <EmptyRow colSpan={4} icon={rows.length ? SearchX : History} title={rows.length || hasFilters ? "Sin coincidencias" : "Aún no hay movimientos"}>
                  {rows.length || hasFilters ? "Ningún movimiento coincide con los filtros." : "Aquí aparecerá cada alta, validación, programación y pesaje que se registre."}
                </EmptyRow>
              )}
            </tbody>
          </table>
        </div>
      )}

      {!loading && (
        <div className="sca-history-foot">
          <span>{query ? `${visible.length} de ${rows.length} cargados` : `${rows.length} de ${total} movimientos`}</span>
          {rows.length < total && (
            <button type="button" className="button button-outline" onClick={() => void load(page + 1)} disabled={more}>
              {more ? <BusyLabel>Cargando…</BusyLabel> : "Cargar más"}
            </button>
          )}
        </div>
      )}
      <p className="sca-footnote">El historial lo escribe el servidor en cada registro y no se puede editar ni borrar desde el sistema.</p>
    </>
  );
}
