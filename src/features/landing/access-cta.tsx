"use client";

import { ArrowRight, LogIn } from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/features/auth/auth-provider";
import { LANDING } from "./content";

/**
 * Bloque final de la portada. Sin sesión invita a iniciar sesión; si la persona ya tiene la sesión
 * abierta en este navegador, la saluda y el botón la lleva directo al sistema. Mientras se revisa la
 * sesión (y en lo que ve Google) se muestra la versión normal, así que no hay saltos ni cambios para el público.
 */
export function AccessCta({ href }: { href: string }) {
  const { status, access } = useAuth();
  const text = LANDING.access;
  const signedIn = status === "signedIn";
  const firstName = access?.full_name?.trim().split(/\s+/)[0];

  return (
    <>
      <div>
        <h2 className="landing-access-title">{signedIn ? `${text.signedInTitle}${firstName ? `, ${firstName}` : ""}` : text.title}</h2>
        <p>{signedIn ? text.signedInText : text.text}</p>
      </div>
      <Link className="landing-btn outline" href={href} prefetch={false}>
        {signedIn ? <>{text.signedInButton} <ArrowRight size={16} /></> : <><LogIn size={16} /> {text.button}</>}
      </Link>
    </>
  );
}
