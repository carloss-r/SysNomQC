import type { MetadataRoute } from "next";
import contactoImg from "@/features/landing/img/contacto.jpg";
import maderaMesaImg from "@/features/landing/img/madera-mesa.jpg";
import maderaSillonImg from "@/features/landing/img/madera-sillon.jpg";
import mascotaImg from "@/features/landing/img/mascota.jpg";
import mundoImg from "@/features/landing/img/mundo.jpg";
import operacionImg from "@/features/landing/img/operacion.jpg";
import { siteUrl } from "@/lib/site";

// Solo la portada (página pública) es pública. Las pantallas internas requieren sesión y no se indexan.
// Las fotos de la portada se declaran para que también aparezcan en Google Imágenes.
export default function sitemap(): MetadataRoute.Sitemap {
  const url = siteUrl();
  const images = [operacionImg, mundoImg, mascotaImg, maderaMesaImg, maderaSillonImg, contactoImg].map((img) => `${url}${img.src}`);
  return [{ url: `${url}/`, lastModified: new Date(), changeFrequency: "monthly", priority: 1, images: [`${url}/logo-cooperativa.jpg`, ...images] }];
}
