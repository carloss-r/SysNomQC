import type { Metadata } from "next";
import { LandingPage } from "@/features/landing/landing-page";
import { SEO_KEYWORDS } from "@/features/landing/content";
import operacionImg from "@/features/landing/img/operacion.jpg";
import { SITE_NAME } from "@/lib/site";

const TITLE = `${SITE_NAME} | Reciclaje de llantas y combustibles alternos en Tula, Hidalgo`;
const DESCRIPTION =
  "Quinta Generación: acopio y reciclaje de llantas usadas y de desecho, trituración, combustibles alternos y manejo de residuos en Tula de Allende, Hidalgo. También muebles de madera reciclada. Contáctanos: 773 228 3152.";

// Página pública: lo único que Google puede indexar. El sistema interno vive en /personal (con sesión).
export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  keywords: SEO_KEYWORDS,
  alternates: { canonical: "/" },
  robots: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  openGraph: {
    type: "website",
    locale: "es_MX",
    siteName: SITE_NAME,
    url: "/",
    title: TITLE,
    description: DESCRIPTION,
    images: [
      { url: operacionImg.src, width: operacionImg.width, height: operacionImg.height, alt: "Planta de reciclaje de llantas de Quinta Generación" },
      { url: "/logo-cooperativa.jpg", width: 447, height: 447, alt: SITE_NAME },
    ],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [operacionImg.src] },
  other: { "geo.region": "MX-HID", "geo.placename": "Tula de Allende, Hidalgo" },
};

export default function Home() {
  return <LandingPage />;
}
