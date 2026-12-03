/**
 * Texto de la página pública (portada). Todo lo que ve el público se edita aquí.
 * Está escrito para que Google relacione la página con lo que la gente busca: reciclaje y
 * residuos de llantas, combustibles alternos, coprocesamiento, muebles de madera, Tula de Allende, Hidalgo.
 * Las imágenes viven en ./img y se importan en landing-page.tsx.
 * Los datos de contacto vacíos ("") no se muestran en la página.
 */
export const LANDING = {
  brand: "Quinta Generación",

  hero: {
    eyebrow: "Desde 2007 · Tula de Allende, Hidalgo",
    // El título dice qué hacemos (lo que la gente busca); la marca va en el encabezado y en la etiqueta.
    title: "Transformamos llantas de desecho en energía",
    lead:
      "Acopio y reciclaje de llantas, combustibles alternos y manejo de residuos para empresas, llanteras, talleres y la comunidad, con gente comprometida con su trabajo y con el planeta.",
    note: "Recibimos llantas usadas de llanteras, talleres, transportistas y particulares.",
  },

  operation: {
    eyebrow: "Nuestra operación",
    title: "Reciclaje de llantas en Tula de Allende, Hidalgo",
    text:
      "Recibimos, clasificamos, cortamos y trituramos llantas usadas y neumáticos fuera de uso para convertirlos en combustible alterno. Cada cuadrilla trabaja con su equipo de protección y bajo procesos supervisados.",
    stats: [
      { value: "2007", label: "Año de fundación" },
      { value: "6", label: "Servicios" },
      { value: "Hidalgo", label: "Tula de Allende y la región" },
    ],
  },

  planet: {
    eyebrow: "Quinta Generación",
    title: "Un compromiso con el planeta",
    paragraphs: [
      "Nuestro nombre habla de las generaciones que vienen. Cada llanta de desecho que recuperamos deja de contaminar suelos, ríos y tiraderos, y se convierte en energía útil para la industria.",
      "Reducir, reutilizar y reciclar no es un lema: es la forma en que trabajamos. Damos un manejo responsable a los residuos y cuidamos el entorno de nuestra comunidad.",
    ],
    points: ["Reciclaje de llantas", "Manejo de residuos", "Combustibles alternos", "Energías limpias"],
  },

  mascot: {
    eyebrow: "Conoce a nuestro guardián",
    title: "El guardián de la economía circular",
    paragraphs: [
      "Nuestra mascota representa lo que somos: trabajo seguro, equipo de protección completo y un mundo que cuidamos con nuestras manos.",
      "Lo encontrarás en el Área de Combustibles Alternos y Energías Limpias, recordándonos que la seguridad y el medio ambiente van primero.",
    ],
    badges: ["Seguridad primero", "Economía circular", "Energías limpias"],
  },

  services: {
    eyebrow: "Servicios",
    title: "Lo que hacemos",
    lead: "Servicios de reciclaje, manejo de residuos y energía alterna para empresas, talleres, llanteras y la comunidad de Tula y la región de Hidalgo.",
    items: [
      {
        icon: "truck",
        title: "Acopio de llantas de desecho",
        text: "Recibimos llantas usadas y neumáticos fuera de uso de llanteras, talleres, transportistas y particulares para darles una disposición responsable.",
      },
      {
        icon: "recycle",
        title: "Reciclaje y trituración de llantas",
        text: "Corte, trituración y aprovechamiento del hule de las llantas, evitando que terminen en tiraderos o quemas a cielo abierto.",
      },
      {
        icon: "flame",
        title: "Combustibles alternos",
        text: "Preparamos combustible alterno derivado de llantas y residuos para su coprocesamiento en la industria, con recepción, pesaje y control dentro de los límites autorizados.",
      },
      {
        icon: "leaf",
        title: "Manejo de residuos",
        text: "Registro y seguimiento de lo que recibimos y procesamos para cumplir con la normatividad ambiental y reducir residuos.",
      },
      {
        icon: "shield",
        title: "Personal y seguridad",
        text: "Cuadrillas organizadas por área, con equipo de protección personal, capacitación constante y supervisión.",
      },
      {
        icon: "hammer",
        title: "Muebles de madera",
        text: "Fabricamos muebles con madera reutilizada de tarimas: mesas, bancos y sillones resistentes, naturales y hechos a mano.",
      },
    ],
  },

  furniture: {
    eyebrow: "Muebles de madera",
    title: "Muebles de madera reciclada: belleza natural y durabilidad",
    lead: "Muebles para tu hogar, jardín o negocio hechos con madera recuperada. Pregunta por diseños y medidas a tu gusto.",
  },

  values: {
    title: "Nuestros valores",
    items: [
      { title: "Trabajo en equipo", text: "Cada integrante aporta y cada integrante cuenta." },
      { title: "Seguridad primero", text: "Nadie trabaja sin el equipo y la capacitación adecuados." },
      { title: "Responsabilidad", text: "Cumplimos lo que acordamos, en tiempo y forma." },
      { title: "Cuidado ambiental", text: "Lo que hacemos hoy protege a las próximas generaciones." },
    ],
  },

  // Preguntas frecuentes: responden búsquedas reales y Google las puede mostrar como resultado.
  faq: {
    eyebrow: "Preguntas frecuentes",
    title: "Dudas sobre el reciclaje de llantas",
    items: [
      {
        q: "¿Dónde puedo dejar llantas usadas o de desecho en Tula, Hidalgo?",
        a: "En Quinta Generación recibimos llantas usadas y neumáticos fuera de uso. Estamos en Río Usumacinta N° 118, Col. Loma Bonita, El Carmen, Tula de Allende, Hgo. Llámanos o escríbenos por WhatsApp para coordinar la entrega.",
      },
      {
        q: "¿Qué hacen con las llantas que reciben?",
        a: "Las clasificamos, cortamos y trituramos para aprovecharlas como combustible alterno en la industria. Así dejan de contaminar suelos, ríos y tiraderos.",
      },
      {
        q: "¿Atienden a llanteras, talleres y empresas?",
        a: "Sí. Trabajamos con llanteras, talleres mecánicos, transportistas y empresas que generan llantas de desecho u otros residuos aprovechables. Contáctanos para acordar volúmenes y recolección.",
      },
      {
        q: "¿Qué son los combustibles alternos?",
        a: "Son materiales como las llantas de desecho que, en lugar de ir a un tiradero, se aprovechan como fuente de energía en procesos industriales, reduciendo el uso de combustibles fósiles.",
      },
      {
        q: "¿Venden muebles de madera?",
        a: "Sí. Fabricamos muebles con madera reutilizada: mesas, bancos y sillones para casa, jardín o negocio. Pregunta por diseños y precios.",
      },
    ],
  },

  contact: {
    eyebrow: "Contacto",
    title: "Hablemos",
    lead: "¿Tienes llantas de desecho o residuos, quieres trabajar con nosotros o pedir un mueble? Escríbenos o llámanos.",
    address: "Río Usumacinta N° 118, Col. Loma Bonita, C.P. 42830, El Carmen, Tula de Allende, Hgo.",
    phone: "773 228 3152",
    whatsapp: "773 155 91 49",
    email: "quinta.generacion2007@hotmail.com",
    facebook: "Quinta Generación",
    // Enlaces opcionales: página de Facebook y Google Maps.
    facebookUrl: "" as string,
    mapsUrl:
      "https://www.google.com/maps/search/?api=1&query=R%C3%ADo+Usumacinta+118%2C+Loma+Bonita%2C+42830+Tula+de+Allende%2C+Hgo." as string,
  },

  access: {
    title: "Acceso para usuarios y empleados",
    text: "Si formas parte de Quinta Generación, entra al sistema interno con tu cuenta.",
    button: "Iniciar sesión",
    // Si la persona ya tiene la sesión abierta en este navegador, el bloque cambia a esto:
    signedInTitle: "Hola de nuevo",
    signedInText: "Ya tienes una sesión abierta. Entra directo al sistema interno.",
    signedInButton: "Entrar al sistema",
  },
} as const;

/** Dirección separada para los datos estructurados de Google (ficha de negocio local). */
export const ADDRESS = {
  streetAddress: "Río Usumacinta N° 118, Col. Loma Bonita, El Carmen",
  addressLocality: "Tula de Allende",
  addressRegion: "Hidalgo",
  postalCode: "42830",
  addressCountry: "MX",
} as const;

/** Palabras con las que la gente busca estos servicios (meta keywords y datos estructurados). */
export const SEO_KEYWORDS = [
  "Quinta Generación",
  "reciclaje de llantas",
  "reciclaje de llantas Hidalgo",
  "reciclaje de llantas Tula",
  "residuos de llantas",
  "llantas de desecho",
  "llantas usadas",
  "dónde tirar llantas",
  "neumáticos fuera de uso",
  "trituración de llantas",
  "acopio de llantas",
  "combustibles alternos",
  "combustible derivado de llantas",
  "coprocesamiento",
  "manejo de residuos",
  "economía circular",
  "energías limpias",
  "muebles de madera reciclada",
  "muebles de tarima",
  "Tula de Allende",
  "Hidalgo",
];
