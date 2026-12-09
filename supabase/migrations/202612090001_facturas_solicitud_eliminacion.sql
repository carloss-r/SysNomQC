-- Facturas: solo el Super administrador elimina, siempre con motivo.
-- Ejecutar DESPUÉS de 202612070001_facturas_por_sede.sql. Es seguro repetirla.
--
--   1. Nadie más puede borrar una factura (ni enviada): política RLS + candado en la base.
--   2. invoice_deletion_requests: quien lleva facturas (invoices.manage) solicita la eliminación con un
--      motivo obligatorio; el Super administrador la aprueba (se elimina) o la rechaza.
--   3. resolve_invoice_deletion / delete_invoice: aprobar, rechazar o eliminar directo, en una sola transacción.
--   4. El historial de la factura registra la solicitud, el rechazo y la eliminación con su motivo.

-- ---------------------------------------------------------------------------
-- 1. Solo el Super administrador borra facturas
-- ---------------------------------------------------------------------------
drop policy if exists "invoices_delete" on public.invoices;
create policy "invoices_delete" on public.invoices for delete to authenticated
using ((select public.is_super_admin()));

create or replace function public.invoices_delete_only_super_admin()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_super_admin() then
    raise exception 'Solo el Super administrador puede eliminar facturas: solicita la eliminación con el motivo.'
      using errcode = '42501';
  end if;
  return old;
end;
$$;

drop trigger if exists invoices_delete_only_super_admin on public.invoices;
create trigger invoices_delete_only_super_admin before delete on public.invoices
for each row execute function public.invoices_delete_only_super_admin();

-- ---------------------------------------------------------------------------
-- 2. Solicitudes de eliminación (se conservan aunque la factura se elimine)
-- ---------------------------------------------------------------------------
create table if not exists public.invoice_deletion_requests (
  id bigint generated always as identity primary key,
  invoice_id bigint not null,
  folio text not null,
  site text not null,
  reason text not null check (char_length(btrim(reason)) between 10 and 1000),
  status text not null default 'pendiente' check (status in ('pendiente', 'aprobada', 'rechazada')),
  requested_by uuid default auth.uid(),
  requested_by_name text,
  requested_at timestamptz not null default now(),
  resolved_by uuid,
  resolved_by_name text,
  resolved_at timestamptz,
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 1000)
);
-- Una sola solicitud pendiente por factura.
create unique index if not exists invoice_deletion_requests_one_pending
  on public.invoice_deletion_requests (invoice_id) where status = 'pendiente';
create index if not exists invoice_deletion_requests_status_idx
  on public.invoice_deletion_requests (status, requested_at);

comment on table public.invoice_deletion_requests is
  'Solicitudes de eliminación de facturas con su motivo. Solo el Super administrador las aprueba (elimina) o rechaza.';

alter table public.invoice_deletion_requests enable row level security;

drop policy if exists "invoice_deletion_requests_select" on public.invoice_deletion_requests;
create policy "invoice_deletion_requests_select" on public.invoice_deletion_requests for select to authenticated
using ((select public.has_app_permission('invoices.view')));

-- Solo se solicita sobre una factura que existe (folio y sede deben ser los de la factura).
drop policy if exists "invoice_deletion_requests_insert" on public.invoice_deletion_requests;
create policy "invoice_deletion_requests_insert" on public.invoice_deletion_requests for insert to authenticated
with check (
  (select public.has_app_permission('invoices.manage'))
  and status = 'pendiente'
  and requested_by = auth.uid()
  and exists (
    select 1 from public.invoices i
    where i.id = invoice_id and i.folio = invoice_deletion_requests.folio and i.site = invoice_deletion_requests.site
  )
);

-- Solo se capturan estos datos; el resto (estado, quién, cuándo) lo pone la base.
-- Nadie la modifica ni la borra directamente: se resuelve con resolve_invoice_deletion.
revoke all on public.invoice_deletion_requests from public, anon, authenticated;
grant select on public.invoice_deletion_requests to authenticated;
grant insert (invoice_id, folio, site, reason, requested_by_name) on public.invoice_deletion_requests to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Aprobar / rechazar una solicitud, o eliminar directo (Super administrador)
-- ---------------------------------------------------------------------------
-- Devuelve el folio y los PDF de la factura eliminada (la app los borra del bucket), o null si se rechazó.
create or replace function public.resolve_invoice_deletion(p_request bigint, p_approve boolean, p_note text, p_actor text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  req public.invoice_deletion_requests;
  inv public.invoices;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_super_admin() then
    raise exception 'Solo el Super administrador puede resolver solicitudes de eliminación.' using errcode = '42501';
  end if;
  select * into req from public.invoice_deletion_requests where id = p_request for update;
  if not found then
    raise exception 'La solicitud de eliminación no existe.';
  end if;
  if req.status <> 'pendiente' then
    raise exception 'La solicitud ya fue %.', req.status;
  end if;
  if not p_approve and v_note is null then
    raise exception 'Escribe por qué se rechaza la solicitud.';
  end if;

  update public.invoice_deletion_requests
  set status = case when p_approve then 'aprobada' else 'rechazada' end,
      resolved_by = auth.uid(), resolved_by_name = p_actor, resolved_at = now(), resolution_note = left(v_note, 1000)
  where id = p_request;

  if not p_approve then
    return null;
  end if;

  delete from public.invoices where id = req.invoice_id returning * into inv;
  if not found then
    raise exception 'La factura % ya no existe.', req.folio;
  end if;
  return jsonb_build_object('invoice_id', inv.id, 'folio', inv.folio,
    'paths', jsonb_build_array(inv.file_path, inv.receipt_path, inv.complement_path));
end;
$$;
revoke all on function public.resolve_invoice_deletion(bigint, boolean, text, text) from public, anon;
grant execute on function public.resolve_invoice_deletion(bigint, boolean, text, text) to authenticated;

-- El Super administrador elimina directo, también con motivo. Si había una solicitud pendiente queda aprobada.
create or replace function public.delete_invoice(p_invoice bigint, p_reason text, p_actor text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_super_admin() then
    raise exception 'Solo el Super administrador puede eliminar facturas.' using errcode = '42501';
  end if;
  if char_length(v_reason) < 10 then
    raise exception 'Escribe el motivo de la eliminación (al menos 10 caracteres).';
  end if;
  select * into inv from public.invoices where id = p_invoice for update;
  if not found then
    raise exception 'La factura no existe.';
  end if;

  update public.invoice_deletion_requests
  set status = 'aprobada', resolved_by = auth.uid(), resolved_by_name = p_actor, resolved_at = now(),
      resolution_note = 'Eliminada directamente por el Super administrador.'
  where invoice_id = p_invoice and status = 'pendiente';

  insert into public.invoice_deletion_requests
    (invoice_id, folio, site, reason, status, requested_by, requested_by_name, resolved_by, resolved_by_name, resolved_at)
  values (inv.id, inv.folio, inv.site, left(v_reason, 1000), 'aprobada', auth.uid(), p_actor, auth.uid(), p_actor, now());

  delete from public.invoices where id = p_invoice;
  return jsonb_build_object('invoice_id', inv.id, 'folio', inv.folio,
    'paths', jsonb_build_array(inv.file_path, inv.receipt_path, inv.complement_path));
end;
$$;
revoke all on function public.delete_invoice(bigint, text, text) from public, anon;
grant execute on function public.delete_invoice(bigint, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Historial: solicitud, rechazo y eliminación (con motivo)
-- ---------------------------------------------------------------------------
alter table public.invoice_events drop constraint if exists invoice_events_event_check;
alter table public.invoice_events add constraint invoice_events_event_check
  check (event in ('enviada', 'firmada', 'cargada', 'contrarecibo', 'complemento', 'eliminada',
                   'eliminacion_solicitada', 'eliminacion_rechazada'));

create or replace function public.invoice_deletion_requests_log_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.status = 'pendiente' then
    insert into public.invoice_events (invoice_id, folio, event, detail, at, by_name)
    values (new.invoice_id, new.folio, 'eliminacion_solicitada', jsonb_build_object('motivo', new.reason), new.requested_at, new.requested_by_name);
  elsif tg_op = 'UPDATE' and old.status = 'pendiente' and new.status = 'rechazada' then
    insert into public.invoice_events (invoice_id, folio, event, detail, at, by_name)
    values (new.invoice_id, new.folio, 'eliminacion_rechazada',
      jsonb_build_object('motivo', new.reason, 'solicito', new.requested_by_name, 'nota', new.resolution_note),
      new.resolved_at, new.resolved_by_name);
  end if;
  return new;
end;
$$;
revoke all on function public.invoice_deletion_requests_log_event() from public, anon, authenticated;

drop trigger if exists invoice_deletion_requests_log_event on public.invoice_deletion_requests;
create trigger invoice_deletion_requests_log_event after insert or update on public.invoice_deletion_requests
for each row execute function public.invoice_deletion_requests_log_event();

-- La eliminación toma el motivo de la solicitud aprobada (la última de esa factura).
create or replace function public.invoices_log_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  req public.invoice_deletion_requests;
begin
  if tg_op = 'INSERT' then
    insert into public.invoice_events (invoice_id, folio, event, detail, at, by_name)
    values (new.id, new.folio, 'enviada', jsonb_build_object('archivo', new.file_name, 'total', new.total, 'folio_fiscal', new.uuid), new.created_at, new.created_by_name);
    return new;
  end if;
  if tg_op = 'DELETE' then
    select * into req from public.invoice_deletion_requests
    where invoice_id = old.id and status = 'aprobada'
    order by id desc limit 1;
    insert into public.invoice_events (invoice_id, folio, event, detail, by_name)
    values (old.id, old.folio, 'eliminada',
      jsonb_strip_nulls(jsonb_build_object('archivo', old.file_name, 'estado', old.stage,
        'motivo', req.reason, 'solicito', req.requested_by_name)),
      req.resolved_by_name);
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
