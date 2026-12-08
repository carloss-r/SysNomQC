-- SCA: validación de cada carga antes de descargar. Ejecutar DESPUÉS de 202612080002_sca_descarga_reprogramacion_y_materiales.sql.
-- Es seguro repetirla. No borra datos.
--
-- Flujo de una carga desde que llega:
--   Recepción           llega la unidad (placas, chofer).                               → en_planta
--   Validación de carga se analiza el embarque (azufre, cloro, poder calorífico, humedad) contra los estándares
--                       y se decide el tipo de valor: se cobra, se paga o valor cero. Si los valores no son
--                       adecuados (rojo) solo puede pasar como valor cero; si el proveedor no acepta, se rechaza
--                       con motivo obligatorio.                                         → validado / rechazado
--   Descarga            se confirma que la carga ya se descargó.                        → descargado
--   Báscula             TOTAL y TARA del ticket; NETO = total − tara. Fin del flujo.    → cerrado
-- Residuos peligrosos: siempre se cobran, entre $1,000 y $1,500 por tonelada (aunque salgan en rojo).

begin;

-- ---------------------------------------------------------------------------
-- 1. Análisis de la carga en el ticket (el cloro del embarque ya existía: chlorine_pct)
-- ---------------------------------------------------------------------------
alter table public.fuel_receptions add column if not exists load_sulfur_pct numeric(5,2) check (load_sulfur_pct is null or (load_sulfur_pct >= 0 and load_sulfur_pct <= 100));
alter table public.fuel_receptions add column if not exists load_calorific numeric(8,1) check (load_calorific is null or (load_calorific >= 0 and load_calorific <= 20000));
alter table public.fuel_receptions add column if not exists load_water_pct numeric(5,2) check (load_water_pct is null or (load_water_pct >= 0 and load_water_pct <= 100));
alter table public.fuel_receptions add column if not exists load_level text check (load_level is null or load_level in ('verde', 'amarillo', 'rojo'));
alter table public.fuel_receptions add column if not exists load_lab_folio text;
alter table public.fuel_receptions add column if not exists load_notes text;
alter table public.fuel_receptions add column if not exists load_validated_at timestamptz;
alter table public.fuel_receptions add column if not exists load_validated_by uuid;
alter table public.fuel_receptions add column if not exists load_validated_by_name text;

alter table public.fuel_receptions drop constraint if exists fuel_receptions_status_check;
alter table public.fuel_receptions add constraint fuel_receptions_status_check
  check (status in ('en_planta', 'validado', 'descargado', 'cerrado', 'rechazado', 'cancelado'));
drop index if exists public.fuel_receptions_open_plates_idx;
create index if not exists fuel_receptions_open_plates2_idx on public.fuel_receptions (upper(plates)) where status in ('en_planta', 'validado', 'descargado');

-- ---------------------------------------------------------------------------
-- 2. Funciones
-- ---------------------------------------------------------------------------
drop function if exists public.fuel_reception_discharge(bigint, text, numeric);

-- Validación de carga: análisis del embarque + tipo de valor.
create or replace function public.fuel_reception_validate(
  p_id bigint, p_sulfur numeric, p_chlorine numeric, p_calorific numeric, p_water numeric,
  p_scheme text, p_rate numeric default null, p_lab_folio text default null, p_notes text default null
) returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_rec public.fuel_receptions; v_mat public.fuel_materials; v_rate numeric := p_rate;
  v_s text; v_cl text; v_cal text; v_h2o text; v_level text;
begin
  if not (public.has_app_permission('fuels.scale') or public.has_app_permission('fuels.validation')) then
    raise exception 'Tu rol no tiene permiso para validar cargas.' using errcode = '42501';
  end if;
  select * into v_rec from public.fuel_receptions where id = p_id for update;
  if not found then raise exception 'El ticket no existe.'; end if;
  if v_rec.status <> 'en_planta' then raise exception 'El ticket % ya no está por validar (estatus: %).', v_rec.id, v_rec.status; end if;
  if p_sulfur is null or p_chlorine is null or p_calorific is null or p_water is null then
    raise exception 'Captura azufre, cloro, poder calorífico y humedad de la carga.';
  end if;
  if least(p_sulfur, p_chlorine, p_water) < 0 or greatest(p_sulfur, p_chlorine, p_water) > 100 then raise exception 'Los porcentajes deben estar entre 0 y 100.'; end if;
  if p_calorific < 0 or p_calorific > 20000 then raise exception 'El poder calorífico debe estar entre 0 y 20,000 cal/g.'; end if;
  if p_scheme is null or p_scheme not in ('cobro', 'pago', 'valor_cero') then raise exception 'Marca el tipo de valor: se cobra, se paga o valor cero.'; end if;

  v_s := public.fuel_param_level('sulfur', p_sulfur);
  v_cl := public.fuel_param_level('chlorine', p_chlorine);
  v_cal := public.fuel_param_level('calorific', p_calorific);
  v_h2o := public.fuel_param_level('water', p_water);
  v_level := public.fuel_worst_level(array[v_s, v_cl, v_cal, v_h2o]);
  if v_level = 'pendiente' then v_level := 'verde'; end if;

  select m.* into v_mat from public.fuel_products p join public.fuel_materials m on m.code = p.material_code where p.id = v_rec.product_id;
  if v_mat.hazardous then
    if p_scheme <> 'cobro' then raise exception 'Los residuos peligrosos siempre se cobran.' using errcode = 'P0001'; end if;
    if v_rate is null or v_rate < v_mat.min_rate or v_rate > v_mat.max_rate then
      raise exception 'La tarifa de residuos peligrosos debe estar entre $% y $% por tonelada.', v_mat.min_rate, v_mat.max_rate using errcode = 'P0001';
    end if;
  elsif v_level = 'rojo' and p_scheme <> 'valor_cero' then
    raise exception 'La carga está fuera de estándar: solo puede pasar como valor cero (o rechazarse).' using errcode = 'P0001';
  end if;
  if p_scheme = 'valor_cero' then v_rate := 0; end if;
  if v_rate is not null and (v_rate < 0 or v_rate > 1000000) then raise exception 'La tarifa por tonelada no es válida.'; end if;

  update public.fuel_receptions set
    status = 'validado', load_sulfur_pct = round(p_sulfur, 2), chlorine_pct = round(p_chlorine, 2), load_calorific = round(p_calorific, 1),
    load_water_pct = round(p_water, 2), load_level = v_level, load_lab_folio = nullif(btrim(p_lab_folio), ''), load_notes = nullif(btrim(p_notes), ''),
    scheme = p_scheme, rate_per_ton = round(v_rate, 2),
    load_validated_at = now(), load_validated_by = auth.uid(), load_validated_by_name = public.epp_actor_name()
  where id = p_id;
  return jsonb_build_object('id', p_id, 'level', v_level,
    'levels', jsonb_build_object('sulfur', v_s, 'chlorine', v_cl, 'calorific', v_cal, 'water', v_h2o));
end;
$fn$;

-- Descarga: confirma que la carga validada ya se descargó; pasa a báscula.
create or replace function public.fuel_reception_discharge(p_id bigint)
returns void language plpgsql security definer set search_path = public as $fn$
declare v_rec public.fuel_receptions;
begin
  if not public.has_app_permission('fuels.scale') then
    raise exception 'Tu rol no tiene permiso para confirmar descargas.' using errcode = '42501';
  end if;
  select * into v_rec from public.fuel_receptions where id = p_id for update;
  if not found then raise exception 'El ticket no existe.'; end if;
  if v_rec.status = 'en_planta' then raise exception 'La carga del ticket % todavía no se valida.', v_rec.id; end if;
  if v_rec.status <> 'validado' then raise exception 'El ticket % no está por descargar (estatus: %).', v_rec.id, v_rec.status; end if;
  update public.fuel_receptions set status = 'descargado', discharged_at = now(), discharged_by = auth.uid(), discharged_by_name = public.epp_actor_name()
  where id = p_id;
end;
$fn$;

-- Rechazo (motivo obligatorio): por validar o ya validada pero sin descargar.
create or replace function public.fuel_reception_reject(p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = public as $fn$
declare v_rec public.fuel_receptions;
begin
  if not (public.has_app_permission('fuels.scale') or public.has_app_permission('fuels.validation')) then
    raise exception 'Tu rol no tiene permiso para rechazar cargas.' using errcode = '42501';
  end if;
  if length(coalesce(btrim(p_reason), '')) < 5 then raise exception 'Escribe el motivo del rechazo.'; end if;
  select * into v_rec from public.fuel_receptions where id = p_id for update;
  if not found then raise exception 'El ticket no existe.'; end if;
  if v_rec.status not in ('en_planta', 'validado') then raise exception 'Solo se rechaza una carga que no se ha descargado (estatus: %).', v_rec.status; end if;
  update public.fuel_receptions set status = 'rechazado', reject_reason = btrim(p_reason), tare_at = now(),
    closed_by = auth.uid(), closed_by_name = public.epp_actor_name()
  where id = p_id;
  if v_rec.schedule_id is not null then
    update public.fuel_schedule set status = 'rechazado', status_note = btrim(p_reason), updated_at = now(), updated_by_name = public.epp_actor_name()
    where id = v_rec.schedule_id;
  end if;
end;
$fn$;

-- Báscula: solo cargas descargadas.
create or replace function public.fuel_scale_exit(p_id bigint, p_gross_kg numeric, p_tare_kg numeric)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare v_rec public.fuel_receptions; v_net numeric; v_subtotal numeric;
begin
  if not public.has_app_permission('fuels.scale') then
    raise exception 'Tu rol no tiene permiso para operar la báscula.' using errcode = '42501';
  end if;
  select * into v_rec from public.fuel_receptions where id = p_id for update;
  if not found then raise exception 'El ticket no existe.'; end if;
  if v_rec.status = 'en_planta' then raise exception 'La carga del ticket % todavía no se valida.', v_rec.id; end if;
  if v_rec.status = 'validado' then raise exception 'La carga del ticket % todavía no se confirma en Descarga.', v_rec.id; end if;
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

-- Cancelar con la unidad en planta (sin cerrar): la carga vuelve a programado.
create or replace function public.fuel_scale_cancel(p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = public as $fn$
declare v_rec public.fuel_receptions;
begin
  if not public.has_app_permission('fuels.scale') then
    raise exception 'Tu rol no tiene permiso para operar la báscula.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Explica el motivo de la cancelación.'; end if;
  select * into v_rec from public.fuel_receptions where id = p_id for update;
  if not found or v_rec.status not in ('en_planta', 'validado', 'descargado') then raise exception 'Solo se cancela un ticket con la unidad en planta.'; end if;
  update public.fuel_receptions set status = 'cancelado', cancel_reason = btrim(p_reason), closed_by = auth.uid(), closed_by_name = public.epp_actor_name(), tare_at = now()
  where id = p_id;
  if v_rec.schedule_id is not null then
    update public.fuel_schedule set status = 'programado', updated_at = now() where id = v_rec.schedule_id and status = 'en_planta';
  end if;
end;
$fn$;

-- Llegada: una placa solo puede tener una unidad abierta (por validar, por descargar o esperando báscula).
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
  where status in ('en_planta', 'validado', 'descargado')
    and regexp_replace(upper(plates), '[^A-Z0-9Ñ]', '', 'g') = regexp_replace(v_plates, '[^A-Z0-9Ñ]', '', 'g')
  limit 1;
  if v_busy is not null then
    raise exception 'La unidad con placas % ya está en planta (ticket %). Termina su ticket antes de registrar otra llegada.', v_plates, v_busy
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

do $$
declare f text;
begin
  foreach f in array array[
    'public.fuel_reception_validate(bigint, numeric, numeric, numeric, numeric, text, numeric, text, text)',
    'public.fuel_reception_discharge(bigint)',
    'public.fuel_reception_reject(bigint, text)',
    'public.fuel_scale_exit(bigint, numeric, numeric)',
    'public.fuel_scale_cancel(bigint, text)',
    'public.fuel_reception_arrive(bigint, text, text, text, text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

commit;
