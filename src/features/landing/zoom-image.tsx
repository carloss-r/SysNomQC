"use client";

import { Maximize2, X } from "lucide-react";
import Image, { type StaticImageData } from "next/image";
import { useRef } from "react";

type Props = {
  src: StaticImageData;
  alt: string;
  sizes: string;
  className?: string;
  priority?: boolean;
};

/** Imagen que se abre en grande (pantalla completa) al tocarla, para que se lea con claridad. */
export function ZoomImage({ src, alt, sizes, className = "", priority }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button type="button" className={`landing-zoom ${className}`} onClick={() => dialogRef.current?.showModal()} aria-label={`Ver en grande: ${alt}`}>
        <Image src={src} alt={alt} sizes={sizes} placeholder="blur" priority={priority} />
        <span className="landing-zoom-hint" aria-hidden="true"><Maximize2 size={16} /></span>
      </button>
      <dialog
        ref={dialogRef}
        className="landing-lightbox"
        aria-label={alt}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <button type="button" className="landing-lightbox-close" onClick={() => dialogRef.current?.close()} aria-label="Cerrar">
          <X size={22} />
        </button>
        <Image src={src} alt={alt} sizes="100vw" quality={90} />
      </dialog>
    </>
  );
}
