import { redirect } from "next/navigation";
import { SCA_HOME } from "@/features/fuels-system/navigation";

// Comercial y Ecología quedan fuera del SCA por ahora: la ruta regresa al inicio.
export default function Page() {
  redirect(SCA_HOME);
}
