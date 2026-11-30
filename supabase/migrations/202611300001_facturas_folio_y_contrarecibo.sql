-- Facturas: el folio ES el número de la factura y el contrarecibo queda verificado.
-- Ejecutar DESPUÉS de 202611270001_epp_fecha_editable.sql. Es seguro repetirla.
--
--   1. El folio de cada factura es el número que trae su PDF (p. ej. 5356, el de la esquina superior), no un
--      consecutivo del sistema: con ese número se buscan y se revisan. Solo una factura sin número legible
--      (anteriores a este cambio) conserva FAC-00001. El folio sigue siendo único.
--   2. Las facturas que ya existían toman el número de su PDF cuando lo tienen y no se repite.
--   3. Contrarecibo verificado: se guarda el número de factura y el folio fiscal (UUID) que trae (la API solo lo
--      acepta si son los de la factura) y si la fecha de pago se leyó del PDF o se capturó a mano.

-- ---------------------------------------------------------------------------
-- 1. Folio = número de la factura
-- ---------------------------------------------------------------------------
create or replace function public.invoices_assign_folio()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.folio := coalesce(nullif(upper(btrim(new.pdf_folio)), ''), 'FAC-' || lpad(nextval('public.invoice_folio_seq')::text, 5, '0'));
  new.currency := 'MXN';
  return new;
end;
$$;
revoke all on function public.invoices_assign_folio() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Facturas existentes: toman el número de su PDF (si lo tienen y no lo usa otra)
-- ---------------------------------------------------------------------------
alter table public.invoices disable trigger invoices_guard;
alter table public.invoices disable trigger invoices_log_event;

with candidates as (
  select id, folio as old_folio, upper(btrim(pdf_folio)) as new_folio
  from public.invoices
  where nullif(btrim(pdf_folio), '') is not null and folio like 'FAC-%'
),
unique_candidates as (
  select c.*
  from candidates c
  where (select count(*) from candidates d where d.new_folio = c.new_folio) = 1
    and not exists (select 1 from public.invoices i where i.folio = c.new_folio and i.id <> c.id)
),
renamed as (
  update public.invoices i set folio = u.new_folio
  from unique_candidates u
  where i.id = u.id
  returning i.id, u.new_folio
)
update public.invoice_events e set folio = r.new_folio
from renamed r
where e.invoice_id = r.id;

alter table public.invoices enable trigger invoices_log_event;
alter table public.invoices enable trigger invoices_guard;

comment on column public.invoices.folio is 'Número de la factura (el de su PDF, p. ej. 5356). Único. FAC-00001 solo en facturas sin número legible.';

-- ---------------------------------------------------------------------------
-- 3. Verificación del contrarecibo
-- ---------------------------------------------------------------------------
alter table public.invoices add column if not exists receipt_folio text;
alter table public.invoices add column if not exists receipt_uuid text;
alter table public.invoices add column if not exists payment_date_from_pdf boolean;

comment on column public.invoices.receipt_folio is 'Número de factura que trae el contrarecibo (verificado contra el de la factura).';
comment on column public.invoices.receipt_uuid is 'Folio fiscal (UUID) que trae el contrarecibo (verificado contra el de la factura).';
comment on column public.invoices.payment_date_from_pdf is 'true: la fecha de pago se leyó del contrarecibo · false: se capturó a mano porque el PDF no la dejaba leer.';
comment on column public.invoices.payment_date is 'Fecha programada de pago (del contrarecibo). Genera los avisos de pago.';

create or replace function public.invoices_guard()
returns trigger language plpgsql set search_path = '' as $$
declare
  step_cols text[] := array[
    'stage', 'signed_at', 'signed_by_name', 'loaded_at', 'loaded_by_name',
    'receipt_path', 'receipt_name', 'receipt_text', 'payment_date', 'receipt_at', 'receipt_by_name',
    'receipt_folio', 'receipt_uuid', 'payment_date_from_pdf',
    'complement_path', 'complement_name', 'complement_text', 'complement_at', 'complement_by_name', 'complement_verified',
    'updated_at', 'updated_by_name',
    -- Columna calculada: en un trigger BEFORE todavía no tiene valor.
    'has_text'];
  stage_order text[] := array['enviada', 'firmada', 'cargada'];
begin
  if tg_op = 'DELETE' then
    if public.is_super_admin() or (old.stage = 'enviada' and old.status = 'pendiente') then
      return old;
    end if;
    raise exception 'La factura ya está %: solo el Super administrador puede eliminarla.',
      case when old.complement_path is not null then 'cerrada (con complemento de pago)' else old.stage end
      using errcode = '42501';
  end if;

  if old.complement_path is not null then
    raise exception 'La factura ya está cerrada (tiene su complemento de pago): no se puede modificar.' using errcode = '42501';
  end if;
  if old.status = 'incidente' then
    raise exception 'La factura está cerrada (incidente) y ya no se puede modificar.' using errcode = '42501';
  end if;

  -- Los datos de la factura quedan como se cargaron.
  if (to_jsonb(new) - step_cols) is distinct from (to_jsonb(old) - step_cols) then
    raise exception 'Los datos de la factura no se pueden modificar: quedan como se cargaron.' using errcode = '42501';
  end if;

  -- El estado solo avanza de uno en uno.
  if new.stage is distinct from old.stage
     and coalesce(array_position(stage_order, new.stage), 0) <> array_position(stage_order, old.stage) + 1 then
    raise exception 'El estado de la factura solo avanza: enviada → firmada → cargada al sistema.' using errcode = '23514';
  end if;

  -- Lo ya marcado (firma, carga, contrarecibo) no se cambia.
  if (old.signed_at is not null and (new.signed_at, new.signed_by_name) is distinct from (old.signed_at, old.signed_by_name))
     or (old.loaded_at is not null and (new.loaded_at, new.loaded_by_name) is distinct from (old.loaded_at, old.loaded_by_name))
     or (old.receipt_path is not null and
         (new.receipt_path, new.receipt_name, new.receipt_text, new.payment_date, new.receipt_at, new.receipt_by_name,
          new.receipt_folio, new.receipt_uuid, new.payment_date_from_pdf)
         is distinct from
         (old.receipt_path, old.receipt_name, old.receipt_text, old.payment_date, old.receipt_at, old.receipt_by_name,
          old.receipt_folio, old.receipt_uuid, old.payment_date_from_pdf)) then
    raise exception 'Ese paso ya está registrado y no se puede cambiar.' using errcode = '42501';
  end if;

  return new;
end;
$$;

grant update (receipt_folio, receipt_uuid, payment_date_from_pdf) on public.invoices to authenticated;

-- Historial: el contrarecibo registra también lo que se verificó.
create or replace function public.invoices_log_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.invoice_events (invoice_id, folio, event, detail, at, by_name)
    values (new.id, new.folio, 'enviada', jsonb_build_object('archivo', new.file_name, 'total', new.total, 'folio_fiscal', new.uuid), new.created_at, new.created_by_name);
    return new;
  end if;
  if tg_op = 'DELETE' then
    insert into public.invoice_events (invoice_id, folio, event, detail)
    values (old.id, old.folio, 'eliminada', jsonb_build_object('archivo', old.file_name, 'estado', old.stage));
    return old;
  end if;
  if new.stage = 'firmada' and old.stage = 'enviada' then
    insert into public.invoice_events (invoice_id, folio, event, at, by_name) values (new.id, new.folio, 'firmada', new.signed_at, new.signed_by_name);
  end if;
  if new.stage = 'cargada' and old.stage = 'firmada' then
    insert into public.invoice_events (invoice_id, folio, event, at, by_name) values (new.id, new.folio, 'cargada', new.loaded_at, new.loaded_by_name);
  end if;
  if new.receipt_path is not null and old.receipt_path is null then
    insert into public.invoice_events (invoice_id, folio, event, detail, at, by_name)
    values (new.id, new.folio, 'contrarecibo',
      jsonb_build_object('archivo', new.receipt_name, 'fecha_pago', new.payment_date, 'folio_contrarecibo', new.receipt_folio,
        'folio_fiscal', new.receipt_uuid, 'fecha_del_pdf', new.payment_date_from_pdf),
      new.receipt_at, new.receipt_by_name);
  end if;
  if new.complement_path is not null and old.complement_path is null then
    insert into public.invoice_events (invoice_id, folio, event, detail, at, by_name)
    values (new.id, new.folio, 'complemento', jsonb_build_object('archivo', new.complement_name, 'verificado', new.complement_verified), new.complement_at, new.complement_by_name);
  end if;
  return new;
end;
$$;
revoke all on function public.invoices_log_event() from public, anon, authenticated;

notify pgrst, 'reload schema';
