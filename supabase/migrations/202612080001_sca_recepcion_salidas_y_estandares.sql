-- SCA: recepción y salidas por placa, sin transportista obligatorio, sin bloqueo SEMARNAT y estándares reales.
-- Ejecutar DESPUÉS de 202612070001_facturas_por_sede.sql. Es seguro repetirla. No borra datos.
--
-- 1. Programación ya no pide transportista (quien maneja puede cambiar: se registra al llegar, en Recepción).
--    En Recepción la empresa transportista es opcional; chofer y placas siguen siendo obligatorios.
-- 2. Una placa solo puede tener una unidad en planta a la vez: la salida se busca por placa.
-- 3. Ecología y Comercial quedan fuera por ahora: la agenda deja de bloquear por la proyección del 30 %.
--    Las tablas y funciones de coque, semáforo y tarifas no se tocan (se pueden volver a usar).
-- 4. Estándares reales de validación:
--      Azufre (S) ≤ 5 %   ·   Cloro (Cl) ≤ 0.8 %   ·   Humedad (H2O) ≤ 3 %   ·   Poder calorífico ≥ 7,500 cal/g
--    Fuera del límite = rojo (no se programa ni se recibe). Como antes, el 10 % antes del límite queda en
--    amarillo (pasa, pero cerca del límite). Los límites se pueden ajustar después desde Validación.
--    Igual que al cambiar un estándar desde la pantalla, las validaciones pasadas no se recalculan;
--    al final hay una consulta opcional para hacerlo.

begin;

-- ---------------------------------------------------------------------------
-- 1. Transportista opcional
-- ---------------------------------------------------------------------------
alter table public.fuel_schedule alter column carrier drop not null;
alter table public.fuel_receptions alter column carrier drop not null;

-- ---------------------------------------------------------------------------
-- 2. Programar: sin transportista y sin bloqueo SEMARNAT (misma firma: p_carrier se ignora si viene vacío)
-- ---------------------------------------------------------------------------
create or replace function public.fuel_schedule_add(p_date date, p_product bigint, p_carrier text, p_tons numeric, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_prod public.fuel_products; v_sup public.fuel_suppliers; v_id bigint;
begin
  if not public.has_app_permission('fuels.schedule') then
    raise exception 'Tu rol no tiene permiso para programar recepciones.' using errcode = '42501';
  end if;
  if p_date is null or p_date < public.fuel_today() then raise exception 'La fecha debe ser hoy o posterior.'; end if;
  if p_date > public.fuel_today() + 120 then raise exception 'Solo se puede programar hasta 120 días adelante.'; end if;
  if p_tons is null or p_tons <= 0 or p_tons > 80 then raise exception 'El peso estimado debe estar entre 0 y 80 t.'; end if;

  select * into v_prod from public.fuel_products where id = p_product;
  if not found or not v_prod.active then raise exception 'El residuo no está autorizado.'; end if;
  perform public.fuel_product_usable(v_prod);
  select * into v_sup from public.fuel_suppliers where id = v_prod.supplier_id;
  if v_sup.status <> 'aprobado' then raise exception '% no está aprobado.', v_sup.business_name using errcode = 'P0001'; end if;
  if v_sup.permit_valid_until < p_date then
    raise exception 'El permiso SEMARNAT de % vence el % (antes de la fecha programada).', v_sup.business_name, to_char(v_sup.permit_valid_until, 'DD/MM/YYYY')
      using errcode = 'P0001';
  end if;

  insert into public.fuel_schedule (scheduled_on, supplier_id, product_id, carrier, estimated_tons, notes, created_by, created_by_name, updated_by_name)
  values (p_date, v_sup.id, v_prod.id, nullif(btrim(p_carrier), ''), p_tons, nullif(btrim(p_notes), ''), auth.uid(), public.epp_actor_name(), public.epp_actor_name())
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 3. Recepción (entrada con peso bruto): transportista opcional y una sola unidad en planta por placa
-- ---------------------------------------------------------------------------
create or replace function public.fuel_scale_entry(
  p_schedule bigint, p_manifest text, p_carrier text, p_driver text, p_plates text, p_vehicle text,
  p_destination text, p_gross_kg numeric, p_notes text default null
) returns bigint language plpgsql security definer set search_path = public as $fn$
declare
  v_sch public.fuel_schedule; v_prod public.fuel_products; v_sup public.fuel_suppliers; v_id bigint;
  v_today date := public.fuel_today();
  v_plates text := upper(btrim(coalesce(p_plates, '')));
  v_busy bigint;
begin
  if not public.has_app_permission('fuels.scale') then
    raise exception 'Tu rol no tiene permiso para operar la báscula.' using errcode = '42501';
  end if;
  select * into v_sch from public.fuel_schedule where id = p_schedule for update;
  if not found then raise exception 'Selecciona una recepción de la agenda.'; end if;
  if v_sch.status <> 'programado' then raise exception 'Esa recepción ya no está programada (estatus: %).', v_sch.status; end if;
  if v_sch.scheduled_on > v_today then raise exception 'La recepción está programada para el %.', to_char(v_sch.scheduled_on, 'DD/MM/YYYY'); end if;
  if v_sch.scheduled_on < v_today - 7 then raise exception 'La recepción programada tiene más de 7 días de atraso; prográmala de nuevo.'; end if;

  select * into v_prod from public.fuel_products where id = v_sch.product_id;
  select * into v_sup from public.fuel_suppliers where id = v_sch.supplier_id;
  if not v_prod.active or v_sup.status <> 'aprobado' then raise exception 'El proveedor o el residuo ya no están aprobados.' using errcode = 'P0001'; end if;
  perform public.fuel_product_usable(v_prod);
  if v_sup.permit_valid_until < v_today then
    raise exception 'El permiso SEMARNAT de % venció el %; no se puede recibir.', v_sup.business_name, to_char(v_sup.permit_valid_until, 'DD/MM/YYYY')
      using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_manifest), '') = '' then raise exception 'Captura el folio del manifiesto.'; end if;
  if coalesce(btrim(p_driver), '') = '' or v_plates = '' then raise exception 'Completa chofer y placas.'; end if;
  if p_gross_kg is null or p_gross_kg <= 0 or p_gross_kg > 80000 then raise exception 'El peso bruto debe estar entre 0 y 80,000 kg.'; end if;

  -- La salida se busca por placa: no puede haber dos unidades en planta con la misma.
  select id into v_busy from public.fuel_receptions
  where status = 'en_planta' and regexp_replace(upper(plates), '[^A-Z0-9Ñ]', '', 'g') = regexp_replace(v_plates, '[^A-Z0-9Ñ]', '', 'g')
  limit 1;
  if v_busy is not null then
    raise exception 'La unidad con placas % ya está en planta (ticket %). Captura su salida antes de registrar otra entrada.', v_plates, v_busy
      using errcode = 'P0001';
  end if;

  insert into public.fuel_receptions (manifest_folio, schedule_id, supplier_id, generator_name, generator_rfc, product_id, product_name,
    calorific_value, carrier, driver, plates, vehicle, destination, gross_kg, notes, created_by, created_by_name)
  values (upper(btrim(p_manifest)), v_sch.id, v_sup.id, v_sup.business_name, v_sup.rfc, v_prod.id, v_prod.name,
    v_prod.calorific_value, nullif(btrim(p_carrier), ''), btrim(p_driver), v_plates, nullif(btrim(p_vehicle), ''),
    coalesce(nullif(btrim(p_destination), ''), 'Horno de clínker (coprocesamiento)'), round(p_gross_kg, 1), nullif(btrim(p_notes), ''),
    auth.uid(), public.epp_actor_name())
  returning id into v_id;
  update public.fuel_schedule set status = 'en_planta', updated_at = now() where id = v_sch.id;
  return v_id;
end;
$fn$;

create index if not exists fuel_receptions_in_plant_plates_idx on public.fuel_receptions (upper(plates)) where status = 'en_planta';

do $$
declare f text;
begin
  foreach f in array array[
    'public.fuel_schedule_add(date, bigint, text, numeric, text)',
    'public.fuel_scale_entry(bigint, text, text, text, text, text, text, numeric, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Estándares reales (verde hasta el 10 % antes del límite; amarillo hasta el límite; rojo fuera)
-- ---------------------------------------------------------------------------
update public.fuel_quality_standards s set
  green_limit = v.green, red_limit = v.red, updated_at = now(), updated_by = null,
  updated_by_name = 'Estándares reales (migración 202612080001)'
from (values
  ('sulfur',    4.50, 5.00),
  ('chlorine',  0.72, 0.80),
  ('calorific', 8250, 7500),
  ('water',     2.70, 3.00)
) as v(parameter, green, red)
where s.parameter = v.parameter;

commit;

-- Verificación (opcional):
-- select parameter, direction, green_limit, red_limit from public.fuel_quality_standards order by sort_order;
--
-- OPCIONAL · volver a dictaminar el residuo vigente de cada producto con los estándares nuevos
-- (el historial de validaciones no cambia). Un residuo que quede en rojo ya no se podrá programar ni recibir.
-- update public.fuel_products p set validation_level = public.fuel_worst_level(array[
--     public.fuel_param_level('sulfur', p.sulfur_pct), public.fuel_param_level('chlorine', p.chlorine_pct),
--     public.fuel_param_level('calorific', p.calorific_value), public.fuel_param_level('water', p.water_pct)])
-- where p.validation_level <> 'pendiente' and p.calorific_value is not null and p.chlorine_pct is not null
--   and p.water_pct is not null and p.sulfur_pct is not null;
