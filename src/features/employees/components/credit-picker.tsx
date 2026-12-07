"use client";

import { Check, ChevronDown, Plus, Search, X } from "lucide-react";
import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { COMMON_CREDITS, creditKey, mergeCredits } from "@/lib/employees";

const MAX_CREDITS = 20;
const MAX_LENGTH = 80;

/**
 * Créditos activos del trabajador: buscador con lista desplegable.
 * Sugiere los más comunes de México y los ya capturados en otros expedientes; si no está, se escribe y se agrega.
 */
export function CreditPicker({ value, known, onChange }: { value: string[]; known: string[]; onChange: (next: string[]) => void }) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const options = useMemo(() => mergeCredits(COMMON_CREDITS, known), [known]);
  const selectedKeys = useMemo(() => new Set(value.map(creditKey)), [value]);
  const query = creditKey(text);
  const matches = useMemo(
    () => (query ? options.filter((item) => creditKey(item).includes(query)) : options),
    [options, query],
  );
  const exact = query !== "" && options.some((item) => creditKey(item) === query);
  const clean = text.replace(/\s+/g, " ").trim().slice(0, MAX_LENGTH);
  // Lo que se ve en la lista: "Agregar «…»" (si no existe) y luego las coincidencias.
  const items: { label: string; isNew: boolean }[] = [
    ...(clean && !exact && !selectedKeys.has(query) ? [{ label: clean, isNew: true }] : []),
    ...matches.map((label) => ({ label, isNew: false })),
  ];
  const full = value.length >= MAX_CREDITS;

  function toggle(label: string) {
    const key = creditKey(label);
    if (selectedKeys.has(key)) onChange(value.filter((item) => creditKey(item) !== key));
    else if (!full) onChange([...value, label]);
    setText("");
    setActive(0);
    inputRef.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(index + 1, items.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      // Enter nunca envía el formulario desde aquí: elige la opción marcada.
      event.preventDefault();
      const item = open ? items[active] : undefined;
      if (item) toggle(item.label);
      else if (clean) toggle(clean);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Backspace" && text === "" && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  }

  return (
    <div
      className="credit-picker"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <div className="credit-picker-box" onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
          inputRef.current?.focus();
          setOpen(true);
        }
      }}>
        {value.map((credit) => (
          <span className="credit-chip" key={credit}>
            {credit}
            <button type="button" onClick={() => toggle(credit)} aria-label={`Quitar ${credit}`} title="Quitar"><X size={12} /></button>
          </span>
        ))}
        <span className="credit-picker-input">
          <Search size={14} />
          <input
            ref={inputRef}
            value={text}
            onChange={(event) => { setText(event.target.value.slice(0, MAX_LENGTH)); setOpen(true); setActive(0); }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder={full ? "Máximo 20 créditos" : value.length ? "Agregar otro…" : "Buscar o escribir un crédito (Infonavit, Fonacot…)"}
            disabled={full}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-label="Buscar o escribir un crédito"
            autoComplete="off"
          />
        </span>
        <button type="button" className="credit-picker-toggle" onClick={() => { setOpen((current) => !current); inputRef.current?.focus(); }} aria-label="Ver créditos" tabIndex={-1}>
          <ChevronDown size={15} />
        </button>
      </div>
      {open && !full && (
        <ul className="credit-picker-list" id={listId} role="listbox" aria-multiselectable="true">
          {items.map((item, index) => {
            const selected = !item.isNew && selectedKeys.has(creditKey(item.label));
            return (
              <li
                key={`${item.isNew ? "new" : "opt"}-${item.label}`}
                role="option"
                aria-selected={selected}
                className={`credit-picker-option${index === active ? " active" : ""}${selected ? " selected" : ""}`}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => toggle(item.label)}
              >
                {item.isNew ? <><Plus size={14} /> Agregar «{item.label}»</> : <><span className="credit-picker-check">{selected && <Check size={14} />}</span>{item.label}</>}
              </li>
            );
          })}
          {items.length === 0 && <li className="credit-picker-empty">Escribe el nombre del crédito para agregarlo.</li>}
        </ul>
      )}
    </div>
  );
}
