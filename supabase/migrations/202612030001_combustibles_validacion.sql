-- Validación de residuos con semáforo (verde / amarillo / rojo). Ejecutar DESPUÉS de 202611300001_facturas_folio_y_contrarecibo.sql.
-- Es seguro repetirla.
--
-- Flujo nuevo del SCA:
--   1. Proveedores   alta del proveedor con uno o varios residuos / productos para quema (solo el nombre).
--   2. Validación    se capturan azufre, cloro, poder calorífico y humedad de cada residuo; cada valor se
--                    compara con nuestros estándares (fuel_quality_standards) y queda en verde, amarillo o rojo.
--   3. Programación  solo acepta residuos con validación vigente en verde o amarillo.
--   4. Báscula       mismo candado al registrar la entrada.
--
-- Antes el análisis se capturaba en el alta del proveedor y un CHECK impedía guardar lo que no pasaba.
-- Ahora el residuo se registra sin análisis y la validación queda como historial (fuel_validations);
-- los valores de la última validación se copian al producto (los usa la memoria de cálculo de M5).
-- Permiso nuevo: fuels.validation (se da a los roles que ya tenían fuels.suppliers).

-- ---------------------------------------------------------------------------
-- 1. Estándares (un renglón por parámetro)
--    max: valor <= verde → verde; valor <= rojo → amarillo; mayor → rojo
--    min: valor >= verde → verde; valor >= rojo → amarillo; menor → rojo
-- ---------------------------------------------------------------------------
create table if not exists public.fuel_quality_standards (
  parameter text primary key check (parameter in ('sulfur', 'chlorine', 'calorific', 'water')),
  label text not null,
  unit text not null,
  direction text not null check (direction in ('max', 'min')),
  green_limit numeric(10,2) not null,
  red_limit numeric(10,2) not null,
  sort_order int not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  updated_by_name text,
  constraint fuel_quality_standards_order check (
    (direction = 'max' and green_limit <= red_limit) or (direction = 'min' and green_limit >= red_limit)
  )
);

-- Rojo (no pasa): poder calorífico < 5,000 cal/g, cloro > 1.80 %, agua > 12.0 %, azufre > 1.0 %.
-- Amarillo: el 10 % antes del límite (5,500 cal/g, 1.62 % Cl, 10.8 % agua, 0.90 % S). Se ajustan en Validación.
insert into public.fuel_quality_standards (parameter, label, unit, direction, green_limit, red_limit, sort_order) values
  ('sulfur',    'Azufre',            '%',     'max', 0.90, 1.00, 1),
  ('chlorine',  'Cloro',             '%',     'max', 1.62, 1.80, 2),
  ('calorific', 'Poder calorífico',  'cal/g', 'min', 5500, 5000, 3),
  ('water',     'Humedad',           '%',     'max', 10.8, 12.0, 4)
on conflict (parameter) do nothing;

-- Si ya se había corrido la versión anterior de esta migración, cambia los valores provisionales
-- (solo si nadie los ha ajustado desde la pantalla).
update public.fuel_quality_standards s set green_limit = v.green
from (values ('sulfur', 0.80, 0.90), ('chlorine', 1.50, 1.62), ('calorific', 6000, 5500), ('water', 10.0, 10.8)) as v(parameter, old, green)
where s.parameter = v.parameter and s.green_limit = v.old and s.updated_by is null;

create or replace function public.fuel_param_level(p_param text, p_value numeric)
returns text language sql stable security definer set search_path = public as $$
  select case
    when p_value is null or s.parameter is null then 'pendiente'
    when s.direction = 'max' and p_value <= s.green_limit then 'verde'
    when s.direction = 'max' and p_value <= s.red_limit then 'amarillo'
    when s.direction = 'max' then 'rojo'
    when p_value >= s.green_limit then 'verde'
    when p_value >= s.red_limit then 'amarillo'
    else 'rojo'
  end
  from (select 1) one
  left join public.fuel_quality_standards s on s.parameter = p_param
$$;

-- El peor de varios niveles (rojo > amarillo > pendiente > verde).
create or replace function public.fuel_worst_level(p_levels text[])
returns text language sql immutable as $$
  select case
    when 'rojo' = any (p_levels) then 'rojo'
    when 'amarillo' = any (p_levels) then 'amarillo'
    when 'pendiente' = any (p_levels) then 'pendiente'
    else 'verde'
  end
$$;

-- ---------------------------------------------------------------------------
-- 2. Productos: el análisis deja de ser obligatorio al alta
-- ---------------------------------------------------------------------------
alter table public.fuel_products drop constraint if exists fuel_products_quality;
alter table public.fuel_products alter column calorific_value drop not null;
alter table public.fuel_products alter column chlorine_pct drop not null;
alter table public.fuel_products alter column water_pct drop not null;
alter table public.fuel_products alter column sulfur_pct drop not null;
alter table public.fuel_products add column if not exists description text;
alter table public.fuel_products add column if not exists validation_level text not null default 'pendiente';
alter table public.fuel_products add column if not exists validated_on date;
alter table public.fuel_products add column if not exists validated_by_name text;
alter table public.fuel_products add column if not exists validation_id bigint;
alter table public.fuel_products drop constraint if exists fuel_products_validation_level;
alter table public.fuel_products add constraint fuel_products_validation_level
  check (validation_level in ('pendiente', 'verde', 'amarillo', 'rojo'));
alter table public.fuel_products drop constraint if exists fuel_products_values_range;
alter table public.fuel_products add constraint fuel_products_values_range check (
  (calorific_value is null or (calorific_value >= 0 and calorific_value <= 20000))
  and (chlorine_pct is null or (chlorine_pct >= 0 and chlorine_pct <= 100))
  and (water_pct is null or (water_pct >= 0 and water_pct <= 100))
  and (sulfur_pct is null or (sulfur_pct >= 0 and sulfur_pct <= 100))
);

-- ---------------------------------------------------------------------------
-- 3. Historial de validaciones (no se edita ni se borra: una nueva validación sustituye a la anterior)
-- ---------------------------------------------------------------------------
create table if not exists public.fuel_validations (
  id bigint generated always as identity primary key,
  product_id bigint not null references public.fuel_products(id) on delete cascade,
  supplier_id bigint not null references public.fuel_suppliers(id) on delete cascade,
  sampled_on date not null,
  lab_folio text,
  sulfur_pct numeric(5,2) not null check (sulfur_pct >= 0 and sulfur_pct <= 100),
  chlorine_pct numeric(5,2) not null check (chlorine_pct >= 0 and chlorine_pct <= 100),
  calorific_value numeric(8,1) not null check (calorific_value >= 0 and calorific_value <= 20000),
  water_pct numeric(5,2) not null check (water_pct >= 0 and water_pct <= 100),
  sulfur_level text not null,
  chlorine_level text not null,
  calorific_level text not null,
  water_level text not null,
  level text not null check (level in ('verde', 'amarillo', 'rojo')),
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid,
  created_by_name text
);
create index if not exists fuel_validations_product_idx on public.fuel_validations (product_id, created_at desc);

create or replace function public.fuel_validations_lock()
returns trigger language plpgsql as $fn$
begin
  raise exception 'Las validaciones no se modifican: captura una nueva.';
end;
$fn$;
drop trigger if exists fuel_validations_lock on public.fuel_validations;
create trigger fuel_validations_lock before update on public.fuel_validations
for each row execute function public.fuel_validations_lock();

-- Productos que ya tenían análisis (pasaron el candado anterior): quedan validados con los estándares.
update public.fuel_products p set
  validation_level = public.fuel_worst_level(array[
    public.fuel_param_level('sulfur', p.sulfur_pct), public.fuel_param_level('chlorine', p.chlorine_pct),
    public.fuel_param_level('calorific', p.calorific_value), public.fuel_param_level('water', p.water_pct)]),
  validated_on = coalesce(p.validated_on, p.updated_at::date)
where p.validation_level = 'pendiente' and p.calorific_value is not null and p.chlorine_pct is not null
  and p.water_pct is not null and p.sulfur_pct is not null;

-- ---------------------------------------------------------------------------
-- 4. Capturar una validación
-- ---------------------------------------------------------------------------
create or replace function public.fuel_validate_product(
  p_product bigint, p_sampled_on date, p_sulfur numeric, p_chlorine numeric, p_calorific numeric, p_water numeric,
  p_lab_folio text default null, p_notes text default null
) returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_prod public.fuel_products;
  v_actor text := public.epp_actor_name();
  v_s text; v_cl text; v_cal text; v_h2o text; v_level text; v_id bigint;
begin
  if not public.has_app_permission('fuels.validation') then
    raise exception 'Tu rol no tiene permiso para validar residuos.' using errcode = '42501';
  end if;
  select * into v_prod from public.fuel_products where id = p_product for update;
  if not found or not v_prod.active then raise exception 'El residuo ya no está activo.'; end if;
  if p_sampled_on is null or p_sampled_on > public.fuel_today() then raise exception 'La fecha de muestreo no puede ser futura.'; end if;
  if p_sulfur is null or p_chlorine is null or p_calorific is null or p_water is null then
    raise exception 'Captura azufre, cloro, poder calorífico y humedad.';
  end if;
  if least(p_sulfur, p_chlorine, p_water) < 0 or greatest(p_sulfur, p_chlorine, p_water) > 100 then
    raise exception 'Los porcentajes deben estar entre 0 y 100.';
  end if;
  if p_calorific < 0 or p_calorific > 20000 then raise exception 'El poder calorífico debe estar entre 0 y 20,000 cal/g.'; end if;

  v_s := public.fuel_param_level('sulfur', p_sulfur);
  v_cl := public.fuel_param_level('chlorine', p_chlorine);
  v_cal := public.fuel_param_level('calorific', p_calorific);
  v_h2o := public.fuel_param_level('water', p_water);
  v_level := public.fuel_worst_level(array[v_s, v_cl, v_cal, v_h2o]);

  insert into public.fuel_validations (product_id, supplier_id, sampled_on, lab_folio, sulfur_pct, chlorine_pct, calorific_value, water_pct,
    sulfur_level, chlorine_level, calorific_level, water_level, level, notes, created_by, created_by_name)
  values (v_prod.id, v_prod.supplier_id, p_sampled_on, nullif(btrim(p_lab_folio), ''), round(p_sulfur, 2), round(p_chlorine, 2),
    round(p_calorific, 1), round(p_water, 2), v_s, v_cl, v_cal, v_h2o, v_level, nullif(btrim(p_notes), ''), auth.uid(), v_actor)
  returning id into v_id;

  update public.fuel_products set
    sulfur_pct = round(p_sulfur, 2), chlorine_pct = round(p_chlorine, 2), calorific_value = round(p_calorific, 1), water_pct = round(p_water, 2),
    validation_level = v_level, validated_on = p_sampled_on, validated_by_name = v_actor, validation_id = v_id,
    updated_at = now(), updated_by_name = v_actor
  where id = v_prod.id;

  return jsonb_build_object('id', v_id, 'level', v_level,
    'levels', jsonb_build_object('sulfur', v_s, 'chlorine', v_cl, 'calorific', v_cal, 'water', v_h2o));
end;
$fn$;

-- Cambiar un estándar. No recalcula validaciones pasadas (quedan como se dictaminaron);
-- el residuo vuelve a dictaminarse con su siguiente validación.
create or replace function public.fuel_set_standard(p_param text, p_green numeric, p_red numeric)
returns void language plpgsql security definer set search_path = public as $fn$
declare v_std public.fuel_quality_standards;
begin
  if not public.has_app_permission('fuels.validation') then
    raise exception 'Tu rol no tiene permiso para cambiar los estándares.' using errcode = '42501';
  end if;
  select * into v_std from public.fuel_quality_standards where parameter = p_param for update;
  if not found then raise exception 'Parámetro no válido.'; end if;
  if p_green is null or p_red is null or p_green < 0 or p_red < 0 then raise exception 'Los límites deben ser cero o mayores.'; end if;
  if v_std.direction = 'max' and p_green > p_red then
    raise exception 'En % el límite verde (%) no puede ser mayor que el rojo (%).', v_std.label, p_green, p_red;
  end if;
  if v_std.direction = 'min' and p_green < p_red then
    raise exception 'En % el límite verde (%) no puede ser menor que el rojo (%).', v_std.label, p_green, p_red;
  end if;
  update public.fuel_quality_standards
  set green_limit = p_green, red_limit = p_red, updated_at = now(), updated_by = auth.uid(), updated_by_name = public.epp_actor_name()
  where parameter = p_param;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 5. Alta de proveedor: residuos solo con nombre (y descripción opcional). Ya no lleva análisis.
-- p_products: [{id?, name, description?}]  (los que no vengan se desactivan)
-- ---------------------------------------------------------------------------
create or replace function public.fuel_save_supplier(p_id bigint, p_supplier jsonb, p_products jsonb)
returns bigint language plpgsql security definer set search_path = public as $fn$
declare
  v_actor text := public.epp_actor_name();
  v_id bigint := p_id;
  v_keep bigint[] := '{}';
  item jsonb; v_name text; v_pid bigint;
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
    raise exception 'Agrega al menos un residuo o producto para quema.';
  end if;
  for item in select * from jsonb_array_elements(p_products) loop
    v_name := btrim(coalesce(item->>'name', ''));
    if length(v_name) < 2 then raise exception 'Escribe el nombre de cada residuo.'; end if;
  end loop;
  if (select count(distinct upper(btrim(x->>'name'))) from jsonb_array_elements(p_products) x) <> jsonb_array_length(p_products) then
    raise exception 'Hay residuos repetidos en la lista.';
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
    v_pid := nullif(item->>'id', '')::bigint;
    -- Un residuo que se había quitado y se vuelve a capturar con el mismo nombre se reactiva (con su última validación).
    if v_pid is null then
      select id into v_pid from public.fuel_products where supplier_id = v_id and upper(name) = upper(btrim(item->>'name'));
    end if;
    if v_pid is not null then
      update public.fuel_products set
        name = btrim(item->>'name'), description = nullif(btrim(item->>'description'), ''),
        active = true, updated_at = now(), updated_by_name = v_actor
      where id = v_pid and supplier_id = v_id;
      if not found then raise exception 'Uno de los residuos no pertenece a este proveedor.'; end if;
    else
      insert into public.fuel_products (supplier_id, name, description, updated_by_name)
      values (v_id, btrim(item->>'name'), nullif(btrim(item->>'description'), ''), v_actor)
      returning id into v_pid;
    end if;
    v_keep := v_keep || v_pid;
  end loop;
  update public.fuel_products set active = false, updated_at = now(), updated_by_name = v_actor
  where supplier_id = v_id and not (id = any (v_keep)) and active;

  return v_id;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 6. Programación y báscula: solo residuos validados en verde o amarillo
-- ---------------------------------------------------------------------------
create or replace function public.fuel_product_usable(p_prod public.fuel_products)
returns void language plpgsql stable as $fn$
begin
  if p_prod.validation_level = 'pendiente' or p_prod.calorific_value is null then
    raise exception 'El residuo % no tiene validación. Captúrala en Validación antes de programarlo.', p_prod.name using errcode = 'P0001';
  end if;
  if p_prod.validation_level = 'rojo' then
    raise exception 'El residuo % está en rojo en su última validación y no se puede recibir.', p_prod.name using errcode = 'P0001';
  end if;
end;
$fn$;

create or replace function public.fuel_schedule_add(p_date date, p_product bigint, p_carrier text, p_tons numeric, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_prod public.fuel_products; v_sup public.fuel_suppliers; v_summary jsonb; v_id bigint;
begin
  if not public.has_app_permission('fuels.schedule') then
    raise exception 'Tu rol no tiene permiso para programar recepciones.' using errcode = '42501';
  end if;
  if p_date is null or p_date < public.fuel_today() then raise exception 'La fecha debe ser hoy o posterior.'; end if;
  if p_date > public.fuel_today() + 120 then raise exception 'Solo se puede programar hasta 120 días adelante.'; end if;
  if coalesce(btrim(p_carrier), '') = '' then raise exception 'Indica el transportista.'; end if;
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

  v_summary := public.fuel_month_summary_raw(p_date, p_tons * v_prod.calorific_value / 1000);
  if v_summary->>'projected_level' = 'rojo' then
    raise exception 'Bloqueo SEMARNAT: con esta carga la sustitución térmica proyectada de % llegaría a % %% (máximo 30 %%). Reduce el peso o prográmala otro mes.',
      v_summary->>'month', v_summary->>'projected_pct' using errcode = 'P0001';
  end if;

  insert into public.fuel_schedule (scheduled_on, supplier_id, product_id, carrier, estimated_tons, notes, created_by, created_by_name, updated_by_name)
  values (p_date, v_sup.id, v_prod.id, btrim(p_carrier), p_tons, nullif(btrim(p_notes), ''), auth.uid(), public.epp_actor_name(), public.epp_actor_name())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'summary', v_summary);
end;
$fn$;

create or replace function public.fuel_scale_entry(
  p_schedule bigint, p_manifest text, p_carrier text, p_driver text, p_plates text, p_vehicle text,
  p_destination text, p_gross_kg numeric, p_notes text default null
) returns bigint language plpgsql security definer set search_path = public as $fn$
declare
  v_sch public.fuel_schedule; v_prod public.fuel_products; v_sup public.fuel_suppliers; v_id bigint;
  v_today date := public.fuel_today();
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
  if coalesce(btrim(p_driver), '') = '' or coalesce(btrim(p_plates), '') = '' or coalesce(btrim(p_carrier), '') = '' then
    raise exception 'Completa transportista, chofer y placas.';
  end if;
  if p_gross_kg is null or p_gross_kg <= 0 or p_gross_kg > 80000 then raise exception 'El peso bruto debe estar entre 0 y 80,000 kg.'; end if;

  insert into public.fuel_receptions (manifest_folio, schedule_id, supplier_id, generator_name, generator_rfc, product_id, product_name,
    calorific_value, carrier, driver, plates, vehicle, destination, gross_kg, notes, created_by, created_by_name)
  values (upper(btrim(p_manifest)), v_sch.id, v_sup.id, v_sup.business_name, v_sup.rfc, v_prod.id, v_prod.name,
    v_prod.calorific_value, btrim(p_carrier), btrim(p_driver), upper(btrim(p_plates)), nullif(btrim(p_vehicle), ''),
    coalesce(nullif(btrim(p_destination), ''), 'Horno de clínker (coprocesamiento)'), round(p_gross_kg, 1), nullif(btrim(p_notes), ''),
    auth.uid(), public.epp_actor_name())
  returning id into v_id;
  update public.fuel_schedule set status = 'en_planta', updated_at = now() where id = v_sch.id;
  return v_id;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 7. Permisos, RLS y roles
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.fuel_validate_product(bigint, date, numeric, numeric, numeric, numeric, text, text)',
    'public.fuel_set_standard(text, numeric, numeric)',
    'public.fuel_save_supplier(bigint, jsonb, jsonb)',
    'public.fuel_schedule_add(date, bigint, text, numeric, text)',
    'public.fuel_scale_entry(bigint, text, text, text, text, text, text, numeric, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
revoke all on function public.fuel_product_usable(public.fuel_products) from public, anon;
revoke all on function public.fuel_param_level(text, numeric) from public, anon;

alter table public.fuel_quality_standards enable row level security;
alter table public.fuel_validations enable row level security;
drop policy if exists "fuel_standards_select" on public.fuel_quality_standards;
drop policy if exists "fuel_validations_select" on public.fuel_validations;
create policy "fuel_standards_select" on public.fuel_quality_standards for select to authenticated using (public.has_app_permission('fuels.view'));
create policy "fuel_validations_select" on public.fuel_validations for select to authenticated using (public.has_app_permission('fuels.view'));
revoke all on public.fuel_quality_standards, public.fuel_validations from public, anon, authenticated;
grant select on public.fuel_quality_standards, public.fuel_validations to authenticated;

-- Quien ya homologaba proveedores también valida.
update public.roles set permisos = array_append(permisos, 'fuels.validation')
where 'fuels.suppliers' = any (permisos) and not ('fuels.validation' = any (permisos))
  and not coalesce(solo_consulta, false);

insert into public.roles (nombre, descripcion, permisos) values
  ('Laboratorio de combustibles', 'Validación de residuos: azufre, cloro, poder calorífico y humedad contra los estándares', array['fuels.view','fuels.validation'])
on conflict (nombre) do nothing;
