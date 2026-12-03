"use client";

import { useEffect } from "react";

/**
 * Animaciones de la portada: muestra cada bloque `[data-reveal]` al entrar en pantalla, compacta el
 * encabezado al bajar y marca en el menú la sección que se está leyendo. Sin JavaScript (o con
 * "reducir movimiento") todo se ve de inmediato: solo se ocultan bloques cuando existe `.motion`.
 */
export function LandingMotion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".landing");
    if (!root) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const items = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    let observer: IntersectionObserver | undefined;

    if (!reduce && "IntersectionObserver" in window) {
      root.classList.add("motion");
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.classList.add("is-visible");
            observer?.unobserve(entry.target);
          }
        },
        { threshold: 0.15, rootMargin: "0px 0px -8% 0px" },
      );
      items.forEach((item) => observer?.observe(item));
    }

    // Sección activa: la que cruza la franja central de la pantalla se marca en el menú (aria-current).
    const links = Array.from(root.querySelectorAll<HTMLAnchorElement>("[data-section-link]"));
    const sections = Array.from(new Set(links.map((link) => link.hash.slice(1))))
      .map((id) => document.getElementById(id))
      .filter((section): section is HTMLElement => section !== null);
    let spy: IntersectionObserver | undefined;
    if ("IntersectionObserver" in window && sections.length) {
      spy = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            for (const link of links) {
              if (link.hash === `#${entry.target.id}`) link.setAttribute("aria-current", "true");
              else link.removeAttribute("aria-current");
            }
          }
        },
        { rootMargin: "-45% 0px -50% 0px" },
      );
      sections.forEach((section) => spy?.observe(section));
    }

    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        root.style.setProperty("--scroll", String(max > 0 ? window.scrollY / max : 0));
        root.classList.toggle("scrolled", window.scrollY > 24);
        // Barra de contacto del teléfono: solo cuando la portada (con sus propios botones) ya quedó atrás.
        root.classList.toggle("past-hero", window.scrollY > window.innerHeight * 0.7);
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      observer?.disconnect();
      spy?.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      root.classList.remove("motion", "scrolled", "past-hero");
    };
  }, []);

  return null;
}
