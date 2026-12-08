-- SCA: catálogo estándar de materiales, reprogramación, descarga (tipo de valor o rechazo) y báscula con total y tara.
-- Ejecutar DESPUÉS de 202612080001_sca_recepcion_salidas_y_estandares.sql. Es seguro repetirla. No borra datos.
--
-- Flujo de una carga:
--   Programación  folio PRG-000001; se puede reprogramar (nueva fecha + motivo, queda la fecha original).
--   Recepción     llega la unidad: placas, chofer, vehículo. El manifiesto se revisa en físico (ya no se captura)
--                 y ya no se pide destino.                                   → ticket en_planta
--   Descarga      se revisa la carga y se marca el tipo de valor: se cobra, se paga o valor cero
--                 (si los valores no son adecuados y requiere mano de obra). Si el proveedor no acepta,
--                 se rechaza con motivo obligatorio.                          → descargado / rechazado
--   Báscula       con el ticket de báscula se capturan TOTAL (camión cargado) y TARA (camión vacío);
--                 el NETO = total − tara es lo que ingresó a planta.          → cerrado
-- Residuos peligrosos: siempre se cobran, entre $1,000 y $1,500 por tonelada.

begin;

-- ---------------------------------------------------------------------------
-- 1. Catálogo estándar de materiales (igual para todos los proveedores)
-- ---------------------------------------------------------------------------
create table if not exists public.fuel_materials (
  code text primary key,
  category text not null,
  name text not null,
  sort_order int not null default 0,
  hazardous boolean not null default false,
  min_rate numeric(12,2),
  max_rate numeric(12,2)
);
insert into public.fuel_materials (code, category, name, sort_order, hazardous, min_rate, max_rate) values
  ('carton',               'Cartón',                  'Cartón',                  1,  false, null, null),
  ('pet',                  'PET',                     'PET',                     2,  false, null, null),
  ('caucho_llanta',        'Cauchos',                 'Llanta',                  3,  false, null, null),
  ('caucho_manguera',      'Cauchos',                 'Manguera',                4,  false, null, null),
  ('caucho_hule',          'Cauchos',                 'Hule',                    5,  false, null, null),
  ('polietileno_alta',     'Polietilenos',            'Alta densidad',           6,  false, null, null),
  ('polietileno_baja',     'Polietilenos',            'Baja densidad',           7,  false, null, null),
  ('textiles',             'Textiles',                'Textiles',                8,  false, null, null),
  ('alfombras',            'Alfombras',               'Alfombras',               9,  false, null, null),
  ('madera',               'Madera',                  'Madera',                  10, false, null, null),
  ('plasticos_ingenieria', 'Plásticos de ingeniería', 'Plásticos de ingeniería', 11, false, null, null),
  ('residuos_peligrosos',  'Residuos peligrosos',     'Residuos peligrosos',     12, true,  1000, 1500)
on conflict (code) do update set category = excluded.category, name = excluded.name, sort_order = excluded.sort_order,
  hazardous = excluded.hazardous, min_rate = excluded.min_rate, max_rate = excluded.max_rate;

alter table public.fuel_materials enable row level security;
drop policy if exists "fuel_materials_select" on public.fuel_materials;
create policy "fuel_materials_select" on public.fuel_materials for select to authenticated using (public.has_app_permission('fuels.view'));
revoke all on public.fuel_materials from public, anon, authenticated;
grant select on public.fuel_materials to authenticated;

-- Nombre del producto según el catálogo: "Cauchos · Llanta" o "Cartón".
create or replace function public.fuel_material_label(p_code text)
returns text language sql stable security definer set search_path = public as $$
  select case when category = name then name else category || ' · ' || name end from public.fuel_materials where code = p_code
$$;
revoke all on function public.fuel_material_label(text) from public, anon;

alter table public.fuel_products add column if not exists material_code text references public.fuel_materials(code);
create unique index if not exists fuel_products_material_key on public.fuel_products (supplier_id, material_code) where material_code is not null;

-- ---------------------------------------------------------------------------
-- 2. Agenda: reprogramación y estatus rechazado
-- ---------------------------------------------------------------------------
alter table public.fuel_schedule add column if not exists original_date date;
alter table public.fuel_schedule add column if not exists reschedule_count int not null default 0;
alter table public.fuel_schedule add column if not exists reschedule_note text;
alter table public.fuel_schedule add column if not exists rescheduled_at timestamptz;
alter table public.fuel_schedule add column if not exists rescheduled_by_name text;
alter table public.fuel_schedule drop constraint if exists fuel_schedule_status_check;
alter table public.fuel_schedule add constraint fuel_schedule_status_check
  check (status in ('programado', 'en_planta', 'recibido', 'rechazado', 'cancelado'));

-- ---------------------------------------------------------------------------
-- 3. Tickets: sin manifiesto ni bruto al llegar; descarga y rechazo
-- ---------------------------------------------------------------------------
alter table public.fuel_receptions alter column manifest_folio drop not null;
alter table public.fuel_receptions alter column gross_kg drop not null;
alter table public.fuel_receptions add column if not exists discharged_at timestamptz;
alter table public.fuel_receptions add column if not exists discharged_by uuid;
alter table public.fuel_receptions add column if not exists discharged_by_name text;
alter table public.fuel_receptions add column if not exists reject_reason text;
alter table public.fuel_receptions drop constraint if exists fuel_receptions_status_check;
alter table public.fuel_receptions add constraint fuel_receptions_status_check
  check (status in ('en_planta', 'descargado', 'cerrado', 'rechazado', 'cancelado'));
alter table public.fuel_receptions drop constraint if exists fuel_receptions_scheme_check;
alter table public.fuel_receptions add constraint fuel_receptions_scheme_check
  check (scheme is null or scheme in ('cobro', 'pago', 'valor_cero'));
create index if not exists fuel_receptions_open_plates_idx on public.fuel_receptions (upper(plates)) where status in ('en_planta', 'descargado');

-- Un ticket cerrado no se modifica (salvo el cloro de laboratorio si quedó vacío); uno rechazado o cancelado, tampoco.
create or replace function public.fuel_receptions_lock()
returns trigger language plpgsql as $fn$
declare v_new public.fuel_receptions;
begin
  if tg_op = 'DELETE' then
    raise exception 'Los tickets de báscula no se pueden eliminar.';
  end if;
  if old.status = 'cerrado' then
    v_new := new;
    if old.chlorine_pct is null then v_new.chlorine_pct := null; end if;
    if v_new is distinct from old then
      raise exception 'El ticket % está cerrado y no se puede modificar.', old.id;
    end if;
  end if;
  if old.status in ('cancelado', 'rechazado') then
    raise exception 'El ticket % está %.', old.id, old.status;
  end if;
  return new;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 4. Funciones
-- ---------------------------------------------------------------------------
drop function if exists public.fuel_scale_entry(bigint, text, text, text, text, text, text, numeric, text);
drop function if exists public.fuel_scale_exit(bigint, numeric, numeric, bigint);

-- Reprogramar: nueva fecha y motivo. Se guarda la fecha original (la primera) y cuántas veces se movió.
create or replace function public.fuel_schedule_reschedule(p_id bigint, p_date date, p_reason text)
returns void language plpgsql security definer set search_path = public as $fn$
declare v_sch public.fuel_schedule; v_sup public.fuel_suppliers;
begin
  if not public.has_app_permission('fuels.schedule') then
    raise exception 'Tu rol no tiene permiso para cambiar la agenda.' using errcode = '42501';
  end if;
  select * into v_sch from public.fuel_schedule where id = p_id for update;
  if not found then raise exception 'La recepción programada no existe.'; end if;
  if v_sch.status <> 'programado' then raise exception 'Solo se reprograma una recepción que siga programada (estatus: %).', v_sch.status; end if;
  if p_date is null or p_date < public.fuel_today() then raise exception 'La nueva fecha debe ser hoy o posterior.'; end if;
  if p_date > public.fuel_today() + 120 then raise exception 'Solo se puede programar hasta 120 días adelante.'; end if;
  if p_date = v_sch.scheduled_on then raise exception 'Elige una fecha distinta a la programada.'; end if;
  if length(coalesce(btrim(p_reason), '')) < 3 then raise exception 'Escribe el motivo de la reprogramación.'; end if;
  select * into v_sup from public.fuel_suppliers where id = v_sch.supplier_id;
  if v_sup.permit_valid_until < p_date then
    raise exception 'El permiso SEMARNAT de % vence el % (antes de la nueva fecha).', v_sup.business_name, to_char(v_sup.permit_valid_until, 'DD/MM/YYYY')
      using errcode = 'P0001';
  end if;
  update public.fuel_schedule set
    original_date = coalesce(original_date, scheduled_on), scheduled_on = p_date,
    reschedule_count = reschedule_count + 1, reschedule_note = btrim(p_reason),
    rescheduled_at = now(), rescheduled_by_name = public.epp_actor_name(),
    updated_at = now(), updated_by_name = public.epp_actor_name()
  where id = p_id;
end;
$fn$;

-- Recepción: llega la unidad. Una placa solo puede tener una unidad abierta (por descargar o esperando báscula).
create or replace function public.fuel_reception_arrive(
  p_schedule bigint, p_plates text, p_driver text, p_vehicle text default null, p_carrier text default null, p_notes text default null
) returns bigint language plpgsql security definer set search_path = public as $fn$
declare
  v_sch public.fuel_schedule; v_prod public.fuel_products; v_sup public.fuel_suppliers; v_id bigint;
  v_today date := public.fuel_today();
  v_plates text := upper(btrim(coalesce(p_plates, '')));
  v_busy bigint;
begin
  if not public.has_app_permission('fuels.scale') then
    raise exception 'Tu rol no tiene permiso para operar la recepción.' using errcode = '42501';
  end if;
  select * into v_sch from public.fuel_schedule where id = p_schedule for update;
  if not found then raise exception 'Selecciona una recepción de la agenda.'; end if;
  if v_sch.status <> 'programado' then raise exception 'Esa recepción ya no está programada (estatus: %).', v_sch.status; end if;
  if v_sch.scheduled_on > v_today then
    raise exception 'La recepción está programada para el %. Reprográmala para hoy si ya llegó.', to_char(v_sch.scheduled_on, 'DD/MM/YYYY');
  end if;
  if v_sch.scheduled_on < v_today - 7 then raise exception 'La recepción tiene más de 7 días de atraso; reprográmala.'; end if;

  select * into v_prod from public.fuel_products where id = v_sch.product_id;
  select * into v_sup from public.fuel_suppliers where id = v_sch.supplier_id;
  if not v_prod.active or v_sup.status <> 'aprobado' then raise exception 'El proveedor o el residuo ya no están aprobados.' using errcode = 'P0001'; end if;
  perform public.fuel_product_usable(v_prod);
  if v_sup.permit_valid_until < v_today then
    raise exception 'El permiso SEMARNAT de % venció el %; no se puede recibir.', v_sup.business_name, to_char(v_sup.permit_valid_until, 'DD/MM/YYYY')
      using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_driver), '') = '' or length(v_plates) < 3 then raise exception 'Completa chofer y placas.'; end if;

  select id into v_busy from public.fuel_receptions
  where status in ('en_planta', 'descargado')
    and regexp_replace(upper(plates), '[^A-Z0-9Ñ]', '', 'g') = regexp_replace(v_plates, '[^A-Z0-9Ñ]', '', 'g')
  limit 1;
  if v_busy is not null then
    raise exception 'La unidad con placas % ya está en planta (ticket %). Captura su salida antes de registrar otra llegada.', v_plates, v_busy
      using errcode = 'P0001';
  end if;

  insert into public.fuel_receptions (schedule_id, supplier_id, generator_name, generator_rfc, product_id, product_name,
    calorific_value, carrier, driver, plates, vehicle, destination, notes, created_by, created_by_name)
  values (v_sch.id, v_sup.id, v_sup.business_name, v_sup.rfc, v_prod.id, v_prod.name,
    v_prod.calorific_value, nullif(btrim(p_carrier), ''), btrim(p_driver), v_plates, nullif(btrim(p_vehicle), ''),
    'Horno de clínker (coprocesamiento)', nullif(btrim(p_notes), ''), auth.uid(), public.epp_actor_name())
  returning id into v_id;
  update public.fuel_schedule set status = 'en_planta', updated_at = now() where id = v_sch.id;
  return v_id;
end;
$fn$;

-- Descarga aceptada con su tipo de valor. Residuos peligrosos: siempre cobro, dentro del rango por tonelada.
create or replace function public.fuel_reception_discharge(p_id bigint, p_scheme text, p_rate numeric default null)
returns void language plpgsql security definer set search_path = public as $fn$
declare v_rec public.fuel_receptions; v_mat public.fuel_materials; v_rate numeric := p_rate;
begin
  if not public.has_app_permission('fuels.scale') then
    raise exception 'Tu rol no tiene permiso para autorizar descargas.' using errcode = '42501';
  end if;
  select * into v_rec from public.fuel_receptions where id = p_id for update;
  if not found then raise exception 'El ticket no existe.'; end if;
  if v_rec.status <> 'en_planta' then raise exception 'El ticket % ya no está por descargar (estatus: %).', v_rec.id, v_rec.status; end if;
  if p_scheme is null or p_scheme not in ('cobro', 'pago', 'valor_cero') then raise exception 'Marca el tipo de valor: se cobra, se paga o valor cero.'; end if;
  select m.* into v_mat from public.fuel_products p join public.fuel_materials m on m.code = p.material_code where p.id = v_rec.product_id;
  if v_mat.hazardous then
    if p_scheme <> 'cobro' then raise exception 'Los residuos peligrosos siempre se cobran.' using errcode = 'P0001'; end if;
    if v_rate is null or v_rate < v_mat.min_rate or v_rate > v_mat.max_rate then
      raise exception 'La tarifa de residuos peligrosos debe estar entre $% y $% por tonelada.', v_mat.min_rate, v_mat.max_rate using errcode = 'P0001';
    end if;
  end if;
  if p_scheme = 'valor_cero' then v_rate := 0; end if;
  if v_rate is not null and (v_rate < 0 or v_rate > 1000000) then raise exception 'La tarifa por tonelada no es válida.'; end if;
  update public.fuel_receptions set status = 'descargado', scheme = p_scheme, rate_per_ton = round(v_rate, 2),
    discharged_at = now(), discharged_by = auth.uid(), discharged_by_name = public.epp_actor_name()
  where id = p_id;
end;
$fn$;

-- Rechazo: el proveedor no acepta (o la carga no se puede recibir). Motivo obligatorio; la unidad sale sin descargar.
create or replace function public.fuel_reception_reject(p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = public as $fn$
declare v_rec public.fuel_receptions;
begin
  if not public.has_app_permission('fuels.scale') then
    raise exception 'Tu rol no tiene permiso para rechazar cargas.' using errcode = '42501';
  end if;
  if length(coalesce(btrim(p_reason), '')) < 5 then raise exception 'Escribe el motivo del rechazo.'; end if;
  select * into v_rec from public.fuel_receptions where id = p_id for update;
  if not found then raise exception 'El ticket no existe.'; end if;
  if v_rec.status <> 'en_planta' then raise exception 'Solo se rechaza una carga que está por descargar (estatus: %).', v_rec.status; end if;
  update public.fuel_receptions set status = 'rechazado', reject_reason = btrim(p_reason), tare_at = now(),
    closed_by = auth.uid(), closed_by_name = public.epp_actor_name()
  where id = p_id;
  if v_rec.schedule_id is not null then
    update public.fuel_schedule set status = 'rechazado', status_note = btrim(p_reason), updated_at = now(), updated_by_name = public.epp_actor_name()
    where id = v_rec.schedule_id;
  end if;
end;
$fn$;

-- Báscula: TOTAL (camión cargado) y TARA (camión vacío) del ticket; NETO = TOTAL − TARA. Cierre irreversible.
create or replace function public.fuel_scale_exit(p_id bigint, p_gross_kg numeric, p_tare_kg numeric)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare v_rec public.fuel_receptions; v_net numeric; v_subtotal numeric;
begin
  if not public.has_app_permission('fuels.scale') then
    raise exception 'Tu rol no tiene permiso para operar la báscula.' using errcode = '42501';
  end if;
  select * into v_rec from public.fuel_receptions where id = p_id for update;
  if not found then raise exception 'El ticket no existe.'; end if;
  if v_rec.status = 'en_planta' then raise exception 'La carga del ticket % todavía no se autoriza en Descarga.', v_rec.id; end if;
  if v_rec.status <> 'descargado' then raise exception 'El ticket % ya está %.', v_rec.id, v_rec.status; end if;
  if p_gross_kg is null or p_gross_kg <= 0 or p_gross_kg > 80000 then raise exception 'El total debe estar entre 0 y 80,000 kg.'; end if;
  if p_tare_kg is null or p_tare_kg <= 0 then raise exception 'Captura la tara.'; end if;
  if p_tare_kg >= p_gross_kg then raise exception 'La tara (% kg) debe ser menor que el total (% kg).', p_tare_kg, p_gross_kg; end if;
  v_net := round(p_gross_kg, 1) - round(p_tare_kg, 1);
  v_subtotal := case when v_rec.rate_per_ton is null then null else round(v_net / 1000 * v_rec.rate_per_ton, 2) end;

  update public.fuel_receptions set
    gross_kg = round(p_gross_kg, 1), tare_kg = round(p_tare_kg, 1), tare_at = now(), net_kg = v_net, received_on = public.fuel_today(),
    subtotal = v_subtotal, status = 'cerrado', closed_by = auth.uid(), closed_by_name = public.epp_actor_name()
  where id = v_rec.id;
  if v_rec.schedule_id is not null then
    update public.fuel_schedule set status = 'recibido', updated_at = now() where id = v_rec.schedule_id;
  end if;
  return jsonb_build_object('id', v_rec.id, 'net_kg', v_net, 'subtotal', v_subtotal);
end;
$fn$;

-- La unidad se va sin cerrar (por descargar o esperando báscula): el ticket se cancela y la agenda vuelve a programado.
create or replace function public.fuel_scale_cancel(p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = public as $fn$
declare v_rec public.fuel_receptions;
begin
  if not public.has_app_permission('fuels.scale') then
    raise exception 'Tu rol no tiene permiso para operar la báscula.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Explica el motivo de la cancelación.'; end if;
  select * into v_rec from public.fuel_receptions where id = p_id for update;
  if not found or v_rec.status not in ('en_planta', 'descargado') then raise exception 'Solo se cancela un ticket con la unidad en planta.'; end if;
  update public.fuel_receptions set status = 'cancelado', cancel_reason = btrim(p_reason), closed_by = auth.uid(), closed_by_name = public.epp_actor_name(), tare_at = now()
  where id = p_id;
  if v_rec.schedule_id is not null then
    update public.fuel_schedule set status = 'programado', updated_at = now() where id = v_rec.schedule_id and status = 'en_planta';
  end if;
end;
$fn$;

-- Alta / edición de proveedor: los materiales se eligen del catálogo estándar.
-- p_products: [{id?, material, description?}]  (los que no vengan se desactivan)
create or replace function public.fuel_save_supplier(p_id bigint, p_supplier jsonb, p_products jsonb)
returns bigint language plpgsql security definer set search_path = public as $fn$
declare
  v_actor text := public.epp_actor_name();
  v_id bigint := p_id;
  v_keep bigint[] := '{}';
  item jsonb; v_code text; v_name text; v_pid bigint;
  v_rfc text := upper(btrim(coalesce(p_supplier->>'rfc', '')));
  v_status text := coalesce(p_supplier->>'status', 'aprobado');
begin
  if not public.has_app_permission('fuels.suppliers') then
    raise exception 'Tu rol no tiene permiso para dar de alta proveedores.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_supplier->>'business_name', ''))) < 3 then raise exception 'Escribe la razón social.'; end if;
  if v_rfc !~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$' then raise exception 'El RFC % no es válido.', v_rfc; end if;
  if (p_supplier->>'permit_valid_until') is null then raise exception 'Captura la vigencia del permiso SEMARNAT.'; end if;
  if v_status not in ('aprobado', 'rechazado') then raise exception 'Estatus técnico no válido.'; end if;
  if jsonb_typeof(p_products) <> 'array' or jsonb_array_length(p_products) = 0 then
    raise exception 'Marca al menos un material del catálogo.';
  end if;
  for item in select * from jsonb_array_elements(p_products) loop
    if not exists (select 1 from public.fuel_materials where code = item->>'material') then
      raise exception 'Material % no está en el catálogo.', coalesce(item->>'material', '(vacío)');
    end if;
  end loop;
  if (select count(distinct x->>'material') from jsonb_array_elements(p_products) x) <> jsonb_array_length(p_products) then
    raise exception 'Hay materiales repetidos en la lista.';
  end if;

  if v_id is null then
    insert into public.fuel_suppliers (business_name, rfc, address, contact_name, phone, email, permit_number,
      permit_valid_until, permit_path, status, status_note, created_by_name, updated_by, updated_by_name)
    values (btrim(p_supplier->>'business_name'), v_rfc, nullif(btrim(p_supplier->>'address'), ''),
      nullif(btrim(p_supplier->>'contact_name'), ''), nullif(btrim(p_supplier->>'phone'), ''), nullif(btrim(p_supplier->>'email'), ''),
      nullif(btrim(p_supplier->>'permit_number'), ''), (p_supplier->>'permit_valid_until')::date, nullif(p_supplier->>'permit_path', ''),
      v_status, nullif(btrim(p_supplier->>'status_note'), ''), v_actor, auth.uid(), v_actor)
    returning id into v_id;
  else
    update public.fuel_suppliers set
      business_name = btrim(p_supplier->>'business_name'), rfc = v_rfc,
      address = nullif(btrim(p_supplier->>'address'), ''), contact_name = nullif(btrim(p_supplier->>'contact_name'), ''),
      phone = nullif(btrim(p_supplier->>'phone'), ''), email = nullif(btrim(p_supplier->>'email'), ''),
      permit_number = nullif(btrim(p_supplier->>'permit_number'), ''),
      permit_valid_until = (p_supplier->>'permit_valid_until')::date,
      permit_path = coalesce(nullif(p_supplier->>'permit_path', ''), permit_path),
      status = v_status, status_note = nullif(btrim(p_supplier->>'status_note'), ''),
      updated_at = now(), updated_by = auth.uid(), updated_by_name = v_actor
    where id = v_id;
    if not found then raise exception 'El proveedor ya no existe.'; end if;
  end if;

  for item in select * from jsonb_array_elements(p_products) loop
    v_code := item->>'material';
    v_name := public.fuel_material_label(v_code);
    v_pid := null;
    -- Un material que se había quitado y se vuelve a marcar se reactiva con su última validación.
    select id into v_pid from public.fuel_products where supplier_id = v_id and (material_code = v_code or upper(name) = upper(v_name)) limit 1;
    if v_pid is not null then
      update public.fuel_products set
        name = v_name, material_code = v_code, description = nullif(btrim(item->>'description'), ''),
        active = true, updated_at = now(), updated_by_name = v_actor
      where id = v_pid;
    else
      insert into public.fuel_products (supplier_id, name, material_code, description, updated_by_name)
      values (v_id, v_name, v_code, nullif(btrim(item->>'description'), ''), v_actor)
      returning id into v_pid;
    end if;
    v_keep := v_keep || v_pid;
  end loop;
  update public.fuel_products set active = false, updated_at = now(), updated_by_name = v_actor
  where supplier_id = v_id and not (id = any (v_keep)) and active;

  return v_id;
end;
$fn$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.fuel_schedule_reschedule(bigint, date, text)',
    'public.fuel_reception_arrive(bigint, text, text, text, text, text)',
    'public.fuel_reception_discharge(bigint, text, numeric)',
    'public.fuel_reception_reject(bigint, text)',
    'public.fuel_scale_exit(bigint, numeric, numeric)',
    'public.fuel_scale_cancel(bigint, text)',
    'public.fuel_save_supplier(bigint, jsonb, jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

commit;
