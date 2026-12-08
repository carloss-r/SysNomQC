import { fmt, scheduleFolio, SCHEDULE_STATUS_LABELS, type FuelSchedule } from "@/lib/fuels";
import { loadLogo } from "@/shared/reports/report-export";
import { formatDateTime, formatDay } from "./format";

const ACCENT: [number, number, number] = [31, 78, 121];
const INK: [number, number, number] = [17, 24, 39];
const MUTED: [number, number, number] = [91, 100, 114];
const SOFT: [number, number, number] = [237, 242, 248];

/** PDF de un solo folio de programación (media carta): folio grande y los datos de esa carga. */
export async function downloadScheduleFolioPdf(row: FuelSchedule, supplierName: string, productName: string, generatedBy: string) {
  const [{ jsPDF }, logo] = await Promise.all([import("jspdf"), loadLogo()]);
  const doc = new jsPDF({ unit: "mm", format: [215.9, 139.7], orientation: "landscape" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const folio = scheduleFolio(row.id);

  doc.setFillColor(...ACCENT);
  doc.rect(0, 0, pageW, 3, "F");
  if (logo) doc.addImage(logo, "JPEG", margin, 9, 16, 16);
  const left = margin + (logo ? 20 : 0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...ACCENT);
  doc.text("QUINTA GENERACIÓN", left, 15);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text("Combustibles alternos · Folio de programación", left, 20.5);

  // Folio
  doc.setFillColor(...SOFT);
  doc.roundedRect(margin, 31, pageW - margin * 2, 26, 2, 2, "F");
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text("FOLIO DE PROGRAMACIÓN", pageW / 2, 38, { align: "center" });
  doc.setFont("courier", "bold");
  doc.setFontSize(30);
  doc.setTextColor(...ACCENT);
  doc.text(folio, pageW / 2, 51, { align: "center" });

  // Datos de la carga
  const rows: [string, string][] = [
    ["Proveedor", supplierName],
    ["Material", productName],
    ["Fecha programada", formatDay(row.scheduled_on)],
    ["Peso estimado", `${fmt(row.estimated_tons, 2)} t`],
    ["Estatus", SCHEDULE_STATUS_LABELS[row.status]],
    ["Programó", row.created_by_name ?? "—"],
  ];
  if (row.original_date) rows.push(["Reprogramada", `Fecha original ${formatDay(row.original_date)}${row.reschedule_note ? ` · ${row.reschedule_note}` : ""}`]);
  if (row.notes) rows.push(["Notas", row.notes]);

  const colW = (pageW - margin * 2 - 8) / 2;
  let y = 66;
  rows.forEach(([label, value], index) => {
    const wide = index >= 6;
    const x = wide ? margin : margin + (index % 2) * (colW + 8);
    if (!wide && index % 2 === 0 && index > 0) y += 11;
    if (wide) y += 11;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(label.toUpperCase(), x, y);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    const lines = doc.splitTextToSize(value || "—", wide ? pageW - margin * 2 : colW) as string[];
    doc.text(lines.slice(0, 2), x, y + 4.5);
  });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...MUTED);
  doc.text(`Generado el ${formatDateTime(new Date().toISOString())} por ${generatedBy} · SysNomQC. Presente este folio al llegar a planta.`, margin, pageH - 8);
  doc.save(`Folio_${folio}.pdf`);
}
