/**
 * Texto de la página pública (portada). Todo lo que ve el público se edita aquí.
 * Las imágenes viven en ./img y se importan en landing-page.tsx.
 * Los datos de contacto vacíos ("") no se muestran en la página.
 */
export const LANDING = {
  hero: {
    eyebrow: "Sociedad cooperativa · Tula de Allende, Hidalgo",
    title: "Cooperativa Quinta Generación",
    lead:
      "Transformamos residuos en energía y oportunidades. Reciclaje de llantas, combustibles alternos y energías limpias, con gente comprometida con su trabajo y con el planeta.",
  },

  operation: {
    eyebrow: "Nuestra operación",
    title: "Trabajo real, en campo, todos los días",
    text:
      "Recibimos, clasificamos y trituramos llantas de desecho para convertirlas en combustible alterno. Cada cuadrilla trabaja con su equipo de protección y bajo procesos supervisados.",
    stats: [
      { value: "2007", label: "Año de fundación" },
      { value: "100%", label: "Cooperativa de socios" },
      { value: "♻", label: "Economía circular" },
    ],
  },

  planet: {
    eyebrow: "Quinta Generación",
    title: "Un compromiso con el planeta",
    paragraphs: [
      "Nuestro nombre habla de las generaciones que vienen. Por eso cada llanta que recuperamos deja de contaminar suelos y ríos y se convierte en energía útil para la industria.",
      "Reducir, reutilizar y reciclar no es un lema: es la forma en que trabajamos, cuidando el entorno de nuestra comunidad.",
    ],
    points: ["Reciclaje de llantas", "Combustibles alternos", "Energías limpias", "Cuidado del entorno"],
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
    items: [
      {
        icon: "recycle",
        title: "Reciclaje de llantas",
        text: "Recolección, corte y trituración de llantas de desecho para darles una segunda vida.",
      },
      {
        icon: "flame",
        title: "Combustibles alternos",
        text: "Recepción, pesaje y control de combustibles alternos para la sustitución térmica, dentro de los límites autorizados.",
      },
      {
        icon: "shield",
        title: "Personal y seguridad",
        text: "Cuadrillas organizadas por área, con equipo de protección personal y capacitación constante.",
      },
      {
        icon: "hammer",
        title: "Muebles de madera",
        text: "Fabricamos muebles con madera reutilizada: resistentes, naturales y hechos a mano.",
      },
    ],
  },

  furniture: {
    eyebrow: "Muebles de madera",
    title: "Belleza natural y durabilidad",
    lead: "Muebles para tu hogar hechos con madera recuperada. Pregunta por diseños y medidas a tu gusto.",
  },

  values: {
    title: "Nuestros valores",
    items: [
      { title: "Trabajo en equipo", text: "Cada socio aporta y cada socio cuenta." },
      { title: "Seguridad primero", text: "Nadie trabaja sin el equipo y la capacitación adecuados." },
      { title: "Responsabilidad", text: "Cumplimos lo que acordamos, en tiempo y forma." },
      { title: "Cuidado ambiental", text: "Lo que hacemos hoy protege a las próximas generaciones." },
    ],
  },

  contact: {
    eyebrow: "Contacto",
    title: "Hablemos",
    lead: "¿Quieres trabajar con nosotros, entregarnos material o pedir un mueble? Escríbenos o llámanos.",
    address: "Río Usumacinta N° 118, Col. Loma Bonita, C.P. 42830, El Carmen, Tula de Allende, Hgo.",
    phone: "773 228 3152",
    whatsapp: "773 155 91 49",
    email: "quinta.generacion2007@hotmail.com",
    facebook: "Cooperativa Quinta Generación",
    // Enlaces opcionales: página de Facebook y Google Maps.
    facebookUrl: "" as string,
    mapsUrl:
      "https://www.google.com/maps/search/?api=1&query=R%C3%ADo+Usumacinta+118%2C+Loma+Bonita%2C+42830+Tula+de+Allende%2C+Hgo." as string,
  },

  access: {
    title: "Acceso para usuarios y empleados",
    text: "Si formas parte de la cooperativa, entra al sistema interno con tu cuenta.",
    button: "Iniciar sesión",
  },
} as const;
