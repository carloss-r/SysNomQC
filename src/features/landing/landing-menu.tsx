"use client";

import { Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Link = { href: string; label: string };

/**
 * Menú de secciones en teléfono y tableta (en computadora las secciones van en el encabezado).
 * Se abre como panel bajo el encabezado; se cierra al elegir una sección, con Escape o tocando fuera.
 */
export function LandingMenu({ links, contactHref }: { links: Link[]; contactHref: string }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>("a")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="landing-menu-button"
        aria-expanded={open}
        aria-controls="landing-menu"
        aria-label={open ? "Cerrar menú" : "Abrir menú"}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X size={20} /> : <Menu size={20} />}
      </button>
      <div ref={panelRef} id="landing-menu" className={`landing-menu${open ? " open" : ""}`} hidden={!open}>
        <nav aria-label="Secciones">
          {links.map((link) => (
            <a key={link.href} href={link.href} data-section-link onClick={() => setOpen(false)}>{link.label}</a>
          ))}
        </nav>
        <a className="landing-btn primary" href={contactHref} onClick={() => setOpen(false)}>Contacto</a>
      </div>
    </>
  );
}
