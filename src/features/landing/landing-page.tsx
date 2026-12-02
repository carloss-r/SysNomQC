import {
  ArrowRight, Check, Facebook, Flame, Hammer, HardHat, Leaf, Mail, MapPin, MessageCircle, Phone, Plus, Recycle, Truck,
} from "lucide-react";
import Image from "next/image";
import type { CSSProperties } from "react";
import { LANDING } from "./content";
import { landingJsonLd } from "./structured-data";
import { AccessCta } from "./access-cta";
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

/** Página pública: lo único que ve quien no es del personal y lo único que indexa Google. */
export function LandingPage() {
  const { brand, hero, operation, planet, mascot, services, furniture, values, faq, contact } = LANDING;
  const year = new Date().getFullYear();
  const contactRows = [
    { icon: MapPin, label: "Dirección", value: contact.address, href: contact.mapsUrl || undefined },
    { icon: Phone, label: "Teléfono", value: contact.phone, href: contact.phone ? `tel:+52${digits(contact.phone)}` : undefined },
    { icon: MessageCircle, label: "WhatsApp", value: contact.whatsapp, href: contact.whatsapp ? `https://wa.me/52${digits(contact.whatsapp)}` : undefined },
    { icon: Mail, label: "Correo", value: contact.email, href: contact.email ? `mailto:${contact.email}` : undefined },
    { icon: Facebook, label: "Facebook", value: contact.facebook, href: contact.facebookUrl || undefined },
  ].filter((row) => row.value);

  return (
    <div className="landing">
      <LandingMotion />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: landingJsonLd() }} />

      <header className="landing-header">
        <a className="landing-brand" href="#inicio">
          <Image src="/logo-cooperativa.jpg" alt="" width={40} height={40} priority />
          <span>{brand}</span>
        </a>
        <nav className="landing-nav" aria-label="Secciones">
          <a href="#operacion">Operación</a>
          <a href="#planeta">Quinta Generación</a>
          <a href="#servicios">Servicios</a>
          <a href="#muebles">Muebles</a>
          <a href="#preguntas">Preguntas</a>
        </nav>
        <a className="landing-btn primary small" href="#contacto">Contacto</a>
      </header>

      <main>
        {/* Portada: texto arriba y la foto panorámica de la planta a todo lo ancho, en su proporción original */}
        <section className="landing-hero" id="inicio">
          <div className="landing-hero-inner">
            <div>
              <div className="landing-hero-brand rise d1">
                <Image className="landing-hero-logo" src="/logo-cooperativa.jpg" alt="Logotipo de Quinta Generación" width={120} height={120} priority />
                <p className="landing-eyebrow">{hero.eyebrow}</p>
              </div>
              <h1 className="rise d2">{hero.title}</h1>
            </div>
            <div>
              <p className="landing-lead rise d3">{hero.lead}</p>
              <div className="landing-actions rise d4">
                <a className="landing-btn primary" href="#servicios">Nuestros servicios <ArrowRight size={16} /></a>
                <a className="landing-btn gold" href="#planeta">Conócenos</a>
              </div>
            </div>
          </div>
          <div className="landing-hero-media rise d3">
            <ZoomImage
              priority
              src={operacionImg}
              alt="Trabajadores de Quinta Generación en la planta de reciclaje de llantas de desecho en Tula de Allende, Hidalgo"
              sizes="100vw"
            />
          </div>
        </section>

        {/* Operación: franja con cifras */}
        <section className="landing-section strip" id="operacion">
          <div className="landing-strip" data-reveal>
            <div>
              <p className="landing-eyebrow">{operation.eyebrow}</p>
              <h2>{operation.title}</h2>
              <p className="landing-text">{operation.text}</p>
            </div>
            <ul className="landing-stats">
              {operation.stats.map((stat, index) => (
                <li key={stat.label} className="landing-box" data-reveal style={delay(index * 120)}>
                  <strong>{stat.value}</strong>
                  <span>{stat.label}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Quinta Generación: el logotipo del mundo */}
        <section className="landing-section" id="planeta">
          <div className="landing-split" data-reveal>
            <div className="landing-split-media round">
              <ZoomImage className="round" src={mundoImg} alt="Quinta Generación: el mundo con hojas y el símbolo de reciclaje, compromiso con el medio ambiente" sizes="(max-width: 860px) 80vw, 440px" />
            </div>
            <div className="landing-split-text">
              <p className="landing-eyebrow">{planet.eyebrow}</p>
              <h2>{planet.title}</h2>
              {planet.paragraphs.map((text) => <p key={text} className="landing-text">{text}</p>)}
              <ul className="landing-checks">
                {planet.points.map((point) => <li key={point}><Check size={16} /> {point}</li>)}
              </ul>
            </div>
          </div>
        </section>

        {/* Mascota */}
        <section className="landing-section tint" id="guardian">
          <div className="landing-split reverse" data-reveal>
            <div className="landing-split-text">
              <p className="landing-eyebrow">{mascot.eyebrow}</p>
              <h2>{mascot.title}</h2>
              {mascot.paragraphs.map((text) => <p key={text} className="landing-text">{text}</p>)}
              <ul className="landing-checks">
                {mascot.badges.map((badge) => <li key={badge}><Check size={16} /> {badge}</li>)}
              </ul>
            </div>
            <div className="landing-split-media">
              <ZoomImage src={mascotaImg} alt="Mascota de Quinta Generación en el área de combustibles alternos y energías limpias, sosteniendo el mundo: economía circular" sizes="(max-width: 860px) 90vw, 50vw" />
            </div>
          </div>
        </section>

        {/* Servicios */}
        <section className="landing-section" id="servicios">
          <div className="landing-heading center" data-reveal>
            <p className="landing-eyebrow">{services.eyebrow}</p>
            <h2>{services.title}</h2>
            <p className="landing-text">{services.lead}</p>
          </div>
          <div className="landing-cards">
            {services.items.map((item, index) => {
              const Icon = ICONS[item.icon];
              return (
                <article className="landing-box landing-card" key={item.title} data-reveal style={delay(index * 90)}>
                  <span className="landing-card-icon"><Icon size={26} strokeWidth={1.6} /></span>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* Muebles de madera */}
        <section className="landing-section tint" id="muebles">
          <div className="landing-heading center" data-reveal>
            <p className="landing-eyebrow">{furniture.eyebrow}</p>
            <h2>{furniture.title}</h2>
            <p className="landing-text">{furniture.lead}</p>
          </div>
          <div className="landing-gallery" data-reveal>
            <ZoomImage src={maderaMesaImg} alt="Mesa con bancos de madera reciclada hecha por Quinta Generación: belleza natural y durabilidad" sizes="(max-width: 720px) 92vw, 46vw" />
            <ZoomImage src={maderaSillonImg} alt="Sillón de tarimas de madera reciclada hecho por Quinta Generación: muebles de madera para tu hogar" sizes="(max-width: 720px) 92vw, 46vw" />
          </div>
        </section>

        {/* Valores */}
        <section className="landing-section" id="valores">
          <div className="landing-heading center" data-reveal>
            <h2>{values.title}</h2>
          </div>
          <ul className="landing-values">
            {values.items.map((item, index) => (
              <li key={item.title} className="landing-box" data-reveal style={delay(index * 90)}>
                <span className="landing-value-num">{String(index + 1).padStart(2, "0")}</span>
                <strong>{item.title}</strong>
                <span>{item.text}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Preguntas frecuentes */}
        <section className="landing-section tint" id="preguntas">
          <div className="landing-heading center" data-reveal>
            <p className="landing-eyebrow">{faq.eyebrow}</p>
            <h2>{faq.title}</h2>
          </div>
          <div className="landing-faq" data-reveal>
            {faq.items.map((item) => (
              <details key={item.q}>
                <summary><h3>{item.q}</h3><Plus size={20} aria-hidden="true" /></summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Contacto: solo texto, en una tarjeta que se monta sobre la franja de color */}
        <section className="landing-contact-band" id="contacto">
          <div className="landing-contact-card" data-reveal>
            <p className="landing-eyebrow">{contact.eyebrow}</p>
            <h2>{contact.title}</h2>
            <p className="landing-text">{contact.lead}</p>
            <ul className="landing-contact">
              {contactRows.map(({ icon: Icon, label, value, href }) => (
                <li key={label}>
                  <span className="landing-contact-icon"><Icon size={18} /></span>
                  <div>
                    <span className="landing-contact-label">{label}</span>
                    {href
                      ? <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer">{value}</a>
                      : <span>{value}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      {/* Pie: bloque dorado con el logo + bloque azul con el acceso al sistema (único botón de inicio de sesión) */}
      <footer className="landing-footer">
        <div className="landing-footer-top" id="acceso">
          <div className="landing-footer-gold">
            <Image src="/logo-cooperativa.jpg" alt={brand} width={72} height={72} />
          </div>
          <div className="landing-footer-blue">
            <AccessCta href={SYSTEM_PATH} />
          </div>
        </div>
        <div className="landing-footer-bottom">
          <span>© {year} {brand} · Reciclaje de llantas y combustibles alternos</span>
          <span>Tula de Allende, Hidalgo</span>
        </div>
      </footer>
    </div>
  );
}
