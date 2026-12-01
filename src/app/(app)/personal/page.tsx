import type { Metadata } from "next";
import { EmployeesView } from "@/features/employees/employees-view";
import { SITE_NAME } from "@/lib/site";

// Entrada del sistema interno: sin sesión muestra el inicio de sesión. La portada pública vive en "/".
export const metadata: Metadata = {
  title: { absolute: `${SITE_NAME} · Sistema interno` },
};

export default function Page() {
  return <EmployeesView />;
}
