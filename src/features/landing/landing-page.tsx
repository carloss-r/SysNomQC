import {
  ArrowRight, ArrowUpRight, Check, Facebook, Flame, Hammer, HardHat, Leaf, Mail, MapPin, MessageCircle, Phone, Plus, Recycle, Truck,
} from "lucide-react";
import Image from "next/image";
import type { CSSProperties } from "react";
import { LANDING } from "./content";
import { landingJsonLd } from "./structured-data";
import { AccessCta } from "./access-cta";
import { LandingMenu } from "./landing-menu";
import { LandingMotion } from "./landing-motion";
import { ZoomImage } from "./zoom-image";
import maderaMesaImg from "./img/madera-mesa.jpg";
import maderaSillonImg from "./img/madera-sillon.jpg";
import mascotaImg from "./img/mascota.jpg";
import mundoImg from "./img/mundo.jpg";
import operacionImg from "./img/operacion.jpg";
import "./landing.css";

const ICONS = { truck: Truck, recycle: Recycle, flame: Flame, leaf: Leaf, shield: HardHat, hammer: Hammer } as const;
const SYSTEM_PATH = "/personal";
const digits = (value: string) => value.replace(/\D/g, "");
const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

const SECTIONS = [
  { href: "#operacion", label: "Operación" },
  { href: "#planeta", label: "Nosotros" },
  { href: "#servicios", label: "Servicios" },
  { href: "#muebles", label: "Muebles" },
  { href: "#preguntas", label: "Preguntas" },
];

/**
 * Página pública: lo único que ve quien no es del personal y lo único que indexa Google.
 * Orden de lectura: qué hacemos (portada) → cómo trabajamos → por qué → servicios → muebles → dudas → contacto.
 * La acción que importa es contactar (llamada o WhatsApp): aparece en la portada, al final y, en teléfono,
 * en una barra fija al alcance del pulgar.
 */
export function LandingPage() {
  const { brand, hero, operation, planet, mascot, services, furniture, values, faq, contact } = LANDING;
  const year = new Date().getFullYear();
  const phoneHref = contact.phone ? `tel:+52${digits(contact.phone)}` : undefined;
  const whatsappHref = contact.whatsapp ? `https://wa.me/52${digits(contact.whatsapp)}` : undefined;
  const contactRows = [
    { icon: MapPin, label: "Dirección", value: contact.address, href: contact.mapsUrl || undefined },
    { icon: Phone, label: "Teléfono", value: contact.phone, href: phoneHref },
    { icon: MessageCircle, label: "WhatsApp", value: contact.whatsapp, href: whatsappHref },
    { icon: Mail, label: "Correo", value: contact.email, href: contact.email ? `mailto:${contact.email}` : undefined },
    { icon: Facebook, label: "Facebook", value: contact.facebook, href: contact.facebookUrl || undefined },
  ].filter((row) => row.value);
  const external = (href: string) => (href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {});

  return (
    <div className="landing">
      <LandingMotion />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: landingJsonLd() }} />
      <a className="landing-skip" href="#contenido">Saltar al contenido</a>

      <header className="landing-header">
        <div className="landing-header-inner">
          <a className="landing-brand" href="#inicio" aria-label={`${brand}, inicio`}>
            <Image src="/logo-cooperativa.jpg" alt="" width={36} height={36} priority />
            <span>{brand}</span>
          </a>
          <nav className="landing-nav" aria-label="Secciones">
            {SECTIONS.map((section) => <a key={section.href} href={section.href} data-section-link>{section.label}</a>)}
          </nav>
          <a className="landing-btn primary small landing-header-cta" href="#contacto">Contacto</a>
          <LandingMenu links={SECTIONS} contactHref="#contacto" />
        </div>
      </header>

      <main id="contenido" tabIndex={-1}>
        {/* Portada: qué hacemos, para quién y cómo contactarnos, antes que nada */}
        <section className="landing-hero" id="inicio" aria-labelledby="landing-title">
          <div className="landing-container landing-hero-inner">
            <p className="landing-pill rise d1"><span aria-hidden="true" />{hero.eyebrow}</p>
            <h1 id="landing-title" className="rise d2">{hero.title}</h1>
            <p className="landing-lead rise d3">{hero.lead}</p>
            <div className="landing-actions rise d4">
              {whatsappHref && (
                <a className="landing-btn primary large" href={whatsappHref} {...external(whatsappHref)}>
                  <MessageCircle size={18} /> Escríbenos por WhatsApp
                </a>
              )}
              <a className="landing-btn outline large" href="#servicios">Ver servicios <ArrowRight size={17} /></a>
            </div>
            <p className="landing-hero-note rise d4">
              <Check size={15} aria-hidden="true" /> {hero.note}
              {phoneHref && <> · <a href={phoneHref}>Llámanos al {contact.phone}</a></>}
            </p>
          </div>
          <div className="landing-container landing-hero-media rise d4">
            <ZoomImage
              priority
              src={operacionImg}
              alt="Trabajadores de Quinta Generación en la planta de reciclaje de llantas de desecho en Tula de Allende, Hidalgo"
              sizes="(max-width: 1240px) 100vw, 1200px"
            />
          </div>
        </section>

        {/* Operación: qué pasa con una llanta + cifras */}
        <section className="landing-section" id="operacion" aria-labelledby="landing-operation">
          <div className="landing-container landing-operation" data-reveal>
            <div>
              <p className="landing-eyebrow">{operation.eyebrow}</p>
              <h2 id="landing-operation">{operation.title}</h2>
              <p className="landing-text">{operation.text}</p>
            </div>
            <dl className="landing-stats">
              {operation.stats.map((stat, index) => (
                <div key={stat.label} data-reveal style={delay(index * 100)}>
                  <dt>{stat.label}</dt>
                  <dd>{stat.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Quinta Generación: el logotipo del mundo */}
        <section className="landing-section soft" id="planeta" aria-labelledby="landing-planet">
          <div className="landing-container landing-split" data-reveal>
            <div className="landing-split-media round">
              <ZoomImage className="round" src={mundoImg} alt="Quinta Generación: el mundo con hojas y el símbolo de reciclaje, compromiso con el medio ambiente" sizes="(max-width: 860px) 70vw, 420px" />
            </div>
            <div className="landing-split-text">
              <p className="landing-eyebrow">{planet.eyebrow}</p>
              <h2 id="landing-planet">{planet.title}</h2>
              {planet.paragraphs.map((text) => <p key={text} className="landing-text">{text}</p>)}
              <ul className="landing-checks">
                {planet.points.map((point) => <li key={point}><Check size={14} aria-hidden="true" /> {point}</li>)}
              </ul>
            </div>
          </div>
        </section>

        {/* Mascota */}
        <section className="landing-section" id="guardian" aria-labelledby="landing-mascot">
          <div className="landing-container landing-split reverse" data-reveal>
            <div className="landing-split-text">
              <p className="landing-eyebrow">{mascot.eyebrow}</p>
              <h2 id="landing-mascot">{mascot.title}</h2>
              {mascot.paragraphs.map((text) => <p key={text} className="landing-text">{text}</p>)}
              <ul className="landing-tags">
                {mascot.badges.map((badge) => <li key={badge}>{badge}</li>)}
              </ul>
            </div>
            <div className="landing-split-media">
              <ZoomImage src={mascotaImg} alt="Mascota de Quinta Generación en el área de combustibles alternos y energías limpias, sosteniendo el mundo: economía circular" sizes="(max-width: 860px) 92vw, 560px" />
            </div>
          </div>
        </section>

        {/* Servicios */}
        <section className="landing-section soft" id="servicios" aria-labelledby="landing-services">
          <div className="landing-container">
            <div className="landing-heading" data-reveal>
              <p className="landing-eyebrow">{services.eyebrow}</p>
              <h2 id="landing-services">{services.title}</h2>
              <p className="landing-text">{services.lead}</p>
            </div>
            <ul className="landing-cards">
              {services.items.map((item, index) => {
                const Icon = ICONS[item.icon];
                return (
                  <li className="landing-card" key={item.title} data-reveal style={delay((index % 3) * 80)}>
                    <span className="landing-card-icon" aria-hidden="true"><Icon size={22} strokeWidth={1.75} /></span>
                    <h3>{item.title}</h3>
                    <p>{item.text}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* Muebles de madera */}
        <section className="landing-section" id="muebles" aria-labelledby="landing-furniture">
          <div className="landing-container">
            <div className="landing-heading landing-heading-row" data-reveal>
              <div>
                <p className="landing-eyebrow">{furniture.eyebrow}</p>
                <h2 id="landing-furniture">{furniture.title}</h2>
                <p className="landing-text">{furniture.lead}</p>
              </div>
              {whatsappHref && (
                <a className="landing-btn outline" href={whatsappHref} {...external(whatsappHref)}>Pregunta por tu mueble <ArrowUpRight size={16} /></a>
              )}
            </div>
            <div className="landing-gallery" data-reveal>
              <ZoomImage src={maderaMesaImg} alt="Mesa con bancos de madera reciclada hecha por Quinta Generación: belleza natural y durabilidad" sizes="(max-width: 720px) 92vw, 600px" />
              <ZoomImage src={maderaSillonImg} alt="Sillón de tarimas de madera reciclada hecho por Quinta Generación: muebles de madera para tu hogar" sizes="(max-width: 720px) 92vw, 600px" />
            </div>
          </div>
        </section>

        {/* Valores */}
        <section className="landing-section soft" id="valores" aria-labelledby="landing-values">
          <div className="landing-container">
            <div className="landing-heading" data-reveal>
              <h2 id="landing-values">{values.title}</h2>
            </div>
            <ol className="landing-values">
              {values.items.map((item, index) => (
                <li key={item.title} data-reveal style={delay(index * 80)}>
                  <span className="landing-value-num" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                  <strong>{item.title}</strong>
                  <span>{item.text}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Preguntas frecuentes: título fijo a la izquierda, respuestas a la derecha */}
        <section className="landing-section" id="preguntas" aria-labelledby="landing-faq">
          <div className="landing-container landing-faq-layout">
            <div className="landing-faq-head" data-reveal>
              <p className="landing-eyebrow">{faq.eyebrow}</p>
              <h2 id="landing-faq">{faq.title}</h2>
              <p className="landing-text">¿No encuentras tu respuesta? <a href="#contacto">Escríbenos</a>.</p>
            </div>
            <div className="landing-faq" data-reveal>
              {faq.items.map((item) => (
                <details key={item.q}>
                  <summary><h3>{item.q}</h3><Plus size={18} aria-hidden="true" /></summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Contacto: acciones directas a la izquierda, datos completos a la derecha */}
        <section className="landing-contact-section" id="contacto" aria-labelledby="landing-contact">
          <div className="landing-container landing-contact-grid" data-reveal>
            <div className="landing-contact-intro">
              <p className="landing-eyebrow">{contact.eyebrow}</p>
              <h2 id="landing-contact">{contact.title}</h2>
              <p className="landing-text">{contact.lead}</p>
              <div className="landing-actions">
                {whatsappHref && <a className="landing-btn light large" href={whatsappHref} {...external(whatsappHref)}><MessageCircle size={18} /> WhatsApp</a>}
                {phoneHref && <a className="landing-btn ghost-light large" href={phoneHref}><Phone size={18} /> Llamar</a>}
              </div>
            </div>
            <ul className="landing-contact">
              {contactRows.map(({ icon: Icon, label, value, href }) => (
                <li key={label}>
                  <span className="landing-contact-icon" aria-hidden="true"><Icon size={18} /></span>
                  <div>
                    <span className="landing-contact-label">{label}</span>
                    {href ? <a href={href} {...external(href)}>{value}</a> : <span>{value}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container landing-footer-main">
          <div className="landing-footer-brand">
            <Image src="/logo-cooperativa.jpg" alt="" width={44} height={44} />
            <div>
              <strong>{brand}</strong>
              <span>Reciclaje de llantas y combustibles alternos</span>
            </div>
          </div>
          <nav className="landing-footer-nav" aria-label="Secciones (pie de página)">
            {SECTIONS.map((section) => <a key={section.href} href={section.href}>{section.label}</a>)}
            <a href="#contacto">Contacto</a>
          </nav>
        </div>
        {/* Acceso del personal: presente pero discreto; no compite con la llamada a contactar */}
        <div className="landing-container landing-access" id="acceso">
          <AccessCta href={SYSTEM_PATH} />
        </div>
        <div className="landing-container landing-footer-bottom">
          <span>© {year} {brand}</span>
          <span>Tula de Allende, Hidalgo</span>
        </div>
      </footer>

      {/* Teléfono: contacto siempre al alcance del pulgar (aparece al bajar de la portada) */}
      {(phoneHref || whatsappHref) && (
        <div className="landing-dock" aria-label="Contacto rápido" role="region">
          {phoneHref && <a className="landing-btn outline" href={phoneHref}><Phone size={17} /> Llamar</a>}
          {whatsappHref && <a className="landing-btn primary" href={whatsappHref} {...external(whatsappHref)}><MessageCircle size={17} /> WhatsApp</a>}
        </div>
      )}
    </div>
  );
}
