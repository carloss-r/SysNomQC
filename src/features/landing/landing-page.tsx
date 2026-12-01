import {
  ArrowRight, ChevronDown, Facebook, Flame, Hammer, HardHat, Leaf, LogIn, Mail, MapPin, MessageCircle, Phone, Plus, Recycle, Truck,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { LANDING } from "./content";
import { landingJsonLd } from "./structured-data";
import { LandingMotion } from "./landing-motion";
import { ZoomImage } from "./zoom-image";
import contactoImg from "./img/contacto.jpg";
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
  const { brand, hero, operation, planet, mascot, services, furniture, values, faq, contact, access } = LANDING;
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
      <div className="landing-progress" aria-hidden="true" />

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
          <a href="#contacto">Contacto</a>
        </nav>
      </header>

      <main>
        {/* Portada */}
        <section className="landing-hero" id="inicio">
          <div className="landing-hero-bg" aria-hidden="true">
            <span className="blob b1" /><span className="blob b2" /><span className="blob b3" />
          </div>
          <div className="landing-hero-text">
            <p className="landing-eyebrow rise d1">{hero.eyebrow}</p>
            <h1 className="rise d2">{hero.title}</h1>
            <p className="landing-lead rise d3">{hero.lead}</p>
            <div className="landing-actions rise d4">
              <a className="landing-button primary" href="#planeta">Conócenos <ArrowRight size={16} /></a>
              <a className="landing-button ghost" href="#contacto">Contáctanos</a>
            </div>
          </div>
          <div className="landing-hero-logo pop">
            <span className="ring" aria-hidden="true" />
            <Image src="/logo-cooperativa.jpg" alt="Logotipo de Quinta Generación" width={300} height={300} priority />
          </div>
          <a className="landing-scroll" href="#operacion" aria-label="Bajar a la siguiente sección"><ChevronDown size={22} /></a>
        </section>

        {/* Operación: banner con la foto de la planta */}
        <section className="landing-section" id="operacion">
          <div className="landing-heading" data-reveal>
            <p className="landing-eyebrow">{operation.eyebrow}</p>
            <h2>{operation.title}</h2>
            <p className="landing-section-lead">{operation.text}</p>
          </div>
          <div className="landing-banner" data-reveal="zoom">
            <ZoomImage src={operacionImg} alt="Trabajadores de Quinta Generación en la planta de reciclaje de llantas de desecho en Tula de Allende, Hidalgo" sizes="(max-width: 1240px) 100vw, 1180px" />
          </div>
          <ul className="landing-stats">
            {operation.stats.map((stat, index) => (
              <li key={stat.label} data-reveal style={delay(index * 120)}>
                <strong>{stat.value}</strong>
                <span>{stat.label}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Quinta Generación: el logotipo del mundo */}
        <section className="landing-section planet" id="planeta">
          <div className="landing-split">
            <div className="landing-globe" data-reveal="left">
              <span className="orbit o1" aria-hidden="true" />
              <span className="orbit o2" aria-hidden="true" />
              <ZoomImage className="round" src={mundoImg} alt="Quinta Generación: el mundo con hojas y el símbolo de reciclaje, compromiso con el medio ambiente" sizes="(max-width: 860px) 80vw, 460px" />
            </div>
            <div className="landing-split-text" data-reveal="right">
              <p className="landing-eyebrow">{planet.eyebrow}</p>
              <h2>{planet.title}</h2>
              {planet.paragraphs.map((text) => <p key={text}>{text}</p>)}
              <ul className="landing-chips">
                {planet.points.map((point) => <li key={point}><Leaf size={15} /> {point}</li>)}
              </ul>
            </div>
          </div>
        </section>

        {/* Mascota */}
        <section className="landing-section mascot" id="guardian">
          <div className="landing-split reverse">
            <div className="landing-split-text" data-reveal="left">
              <p className="landing-eyebrow">{mascot.eyebrow}</p>
              <h2>{mascot.title}</h2>
              {mascot.paragraphs.map((text) => <p key={text}>{text}</p>)}
              <ul className="landing-chips">
                {mascot.badges.map((badge) => <li key={badge}><Recycle size={15} /> {badge}</li>)}
              </ul>
            </div>
            <div className="landing-mascot" data-reveal="right">
              <ZoomImage src={mascotaImg} alt="Mascota de Quinta Generación en el área de combustibles alternos y energías limpias, sosteniendo el mundo: economía circular" sizes="(max-width: 860px) 90vw, 520px" />
            </div>
          </div>
        </section>

        {/* Servicios */}
        <section className="landing-section alt" id="servicios">
          <div className="landing-heading" data-reveal>
            <p className="landing-eyebrow">{services.eyebrow}</p>
            <h2>{services.title}</h2>
            <p className="landing-section-lead">{services.lead}</p>
          </div>
          <div className="landing-cards">
            {services.items.map((item, index) => {
              const Icon = ICONS[item.icon];
              return (
                <article className="landing-card" key={item.title} data-reveal style={delay(index * 110)}>
                  <span className="landing-card-icon"><Icon size={22} /></span>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* Muebles de madera */}
        <section className="landing-section wood" id="muebles">
          <div className="landing-heading" data-reveal>
            <p className="landing-eyebrow">{furniture.eyebrow}</p>
            <h2>{furniture.title}</h2>
            <p className="landing-section-lead">{furniture.lead}</p>
          </div>
          <div className="landing-gallery">
            <div data-reveal="left">
              <ZoomImage src={maderaMesaImg} alt="Mesa con bancos de madera reciclada hecha por Quinta Generación: belleza natural y durabilidad" sizes="(max-width: 720px) 92vw, 46vw" />
            </div>
            <div data-reveal="right">
              <ZoomImage src={maderaSillonImg} alt="Sillón de tarimas de madera reciclada hecho por Quinta Generación: muebles de madera para tu hogar" sizes="(max-width: 720px) 92vw, 46vw" />
            </div>
          </div>
        </section>

        {/* Valores */}
        <section className="landing-section" id="valores">
          <div className="landing-heading" data-reveal>
            <h2>{values.title}</h2>
          </div>
          <ul className="landing-values">
            {values.items.map((item, index) => (
              <li key={item.title} data-reveal style={delay(index * 110)}>
                <strong>{item.title}</strong>
                <span>{item.text}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Preguntas frecuentes */}
        <section className="landing-section alt" id="preguntas">
          <div className="landing-heading" data-reveal>
            <p className="landing-eyebrow">{faq.eyebrow}</p>
            <h2>{faq.title}</h2>
          </div>
          <div className="landing-faq">
            {faq.items.map((item, index) => (
              <details key={item.q} data-reveal style={delay(index * 90)}>
                <summary><h3>{item.q}</h3><Plus size={20} aria-hidden="true" /></summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Contacto */}
        <section className="landing-section contact" id="contacto">
          <div className="landing-contact-grid">
            <div data-reveal="left">
              <p className="landing-eyebrow light">{contact.eyebrow}</p>
              <h2>{contact.title}</h2>
              <p className="landing-contact-lead">{contact.lead}</p>
              <ul className="landing-contact">
                {contactRows.map(({ icon: Icon, label, value, href }) => (
                  <li key={label}>
                    <span className="landing-contact-icon"><Icon size={18} /></span>
                    <span className="landing-contact-label">{label}</span>
                    {href
                      ? <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer">{value}</a>
                      : <span>{value}</span>}
                  </li>
                ))}
              </ul>
            </div>
            <div className="landing-contact-card" data-reveal="right">
              <ZoomImage src={contactoImg} alt="Contacto de Quinta Generación: Río Usumacinta 118, Loma Bonita, Tula de Allende, Hidalgo. Teléfono 773 228 3152" sizes="(max-width: 960px) 92vw, 560px" />
            </div>
          </div>
        </section>

        {/* Acceso al sistema: el único botón hacia el inicio de sesión */}
        <section className="landing-access-cta" id="acceso">
          <div data-reveal="zoom">
            <Image className="landing-access-logo" src="/logo-cooperativa.jpg" alt="" width={72} height={72} />
            <h2>{access.title}</h2>
            <p>{access.text}</p>
            <Link className="landing-button gold big" href={SYSTEM_PATH} prefetch={false}>
              <LogIn size={18} /> {access.button}
            </Link>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <span>© {year} {brand} · Reciclaje de llantas y combustibles alternos</span>
        <span>Tula de Allende, Hidalgo</span>
      </footer>
    </div>
  );
}
