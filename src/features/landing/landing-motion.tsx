"use client";

import { useEffect } from "react";

/**
 * Animaciones de la portada: muestra cada bloque `[data-reveal]` al entrar en pantalla, dibuja la
 * barra de progreso de lectura y compacta el encabezado al bajar. Sin JavaScript (o con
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

    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        root.style.setProperty("--scroll", String(max > 0 ? window.scrollY / max : 0));
        root.classList.toggle("scrolled", window.scrollY > 24);
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      root.classList.remove("motion");
    };
  }, []);

  return null;
}
