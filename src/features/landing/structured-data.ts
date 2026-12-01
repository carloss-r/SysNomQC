import { siteUrl } from "@/lib/site";
import { ADDRESS, LANDING, SEO_KEYWORDS } from "./content";

const digits = (value: string) => value.replace(/\D/g, "");

/**
 * Datos estructurados (JSON-LD) de la portada para Google: el negocio local (centro de reciclaje con
 * dirección, teléfono y servicios) y las preguntas frecuentes. Ayudan a aparecer en búsquedas como
 * "reciclaje de llantas en Tula" o "dónde tirar llantas usadas en Hidalgo" y en Google Maps.
 * La organización (logo, nombre) se declara en src/app/layout.tsx y aquí se enlaza por su @id.
 */
export function landingJsonLd(): string {
  const url = siteUrl();
  const { brand, contact, services, faq, hero } = LANDING;

  const business = {
    "@type": ["RecyclingCenter", "LocalBusiness"],
    "@id": `${url}/#negocio`,
    name: brand,
    description: hero.lead,
    url: `${url}/`,
    logo: `${url}/logo-cooperativa.jpg`,
    image: `${url}/logo-cooperativa.jpg`,
    parentOrganization: { "@id": `${url}/#organizacion` },
    telephone: `+52${digits(contact.phone)}`,
    email: contact.email,
    address: { "@type": "PostalAddress", ...ADDRESS },
    areaServed: [
      { "@type": "City", name: "Tula de Allende" },
      { "@type": "State", name: "Hidalgo" },
      { "@type": "Country", name: "México" },
    ],
    hasMap: contact.mapsUrl || undefined,
    contactPoint: [
      { "@type": "ContactPoint", contactType: "customer service", telephone: `+52${digits(contact.phone)}`, availableLanguage: "es" },
      { "@type": "ContactPoint", contactType: "WhatsApp", telephone: `+52${digits(contact.whatsapp)}`, availableLanguage: "es" },
    ],
    knowsAbout: SEO_KEYWORDS,
    keywords: SEO_KEYWORDS.join(", "),
    hasOfferCatalog: {
      "@type": "OfferCatalog",
      name: services.title,
      itemListElement: services.items.map((item) => ({
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: item.title,
          description: item.text,
          provider: { "@id": `${url}/#negocio` },
          areaServed: "Tula de Allende, Hidalgo, México",
        },
      })),
    },
  };

  const questions = {
    "@type": "FAQPage",
    "@id": `${url}/#preguntas`,
    mainEntity: faq.items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };

  return JSON.stringify({ "@context": "https://schema.org", "@graph": [business, questions] }).replace(/</g, "\\u003c");
}
