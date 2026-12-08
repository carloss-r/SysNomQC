-- ⚠️  BORRA TODOS LOS DATOS DEL SCA y carga datos de prueba nuevos para verificar el flujo completo.
-- Ejecutar AL FINAL, después de 202612080004_sca_validacion_de_carga.sql.
--
-- Se vacían (y los folios PRG / TKT vuelven a empezar en 1): proveedores, productos, validaciones, agenda,
-- tickets de báscula, consumo de coque y alertas. NO se tocan: estándares de calidad, catálogo de materiales,
-- roles, usuarios, la bitácora (audit_log) ni los PDF de permisos ya subidos al almacenamiento.
-- Volver a ejecutarlo deja otra vez exactamente estos datos de prueba.
--
-- Qué queda para probar (fechas relativas a "hoy" de la planta):
--   · 7 proveedores con materiales del catálogo (uno con permiso por vencer y uno rechazado).
--   · Validaciones en verde, amarillo y rojo, y materiales sin validar.
--   · Agenda de hoy con varias cargas iguales del mismo proveedor (para probar el buscador), atrasadas,
--     una reprogramada, próximas y una cancelada.
--   · Hoy: una unidad por validar, una validada por descargar y una descargada esperando báscula;
--     una carga rechazada y tickets cerrados de días anteriores con su análisis de carga y los tres tipos
--     de valor (se cobra, se paga, valor cero), incluido un residuo peligroso.
-- Todo queda con created_by_name / updated_by_name = 'Datos de prueba'.

begin;

truncate table public.fuel_receptions, public.fuel_schedule, public.fuel_validations, public.fuel_products,
  public.fuel_suppliers, public.fuel_alerts_sent, public.fuel_coke_consumption restart identity cascade;

-- Captura una validación (mismos cálculos que fuel_validate_product) y la copia al producto.
create or replace function pg_temp.seed_validate(p_product bigint, p_days_ago int, p_s numeric, p_cl numeric, p_cal numeric, p_h2o numeric, p_folio text)
returns void language plpgsql as $fn$
declare v_prod public.fuel_products; v_s text; v_cl text; v_cal text; v_h2o text; v_level text; v_id bigint; v_day date := public.fuel_today() - p_days_ago;
begin
  select * into v_prod from public.fuel_products where id = p_product;
  v_s := public.fuel_param_level('sulfur', p_s);
  v_cl := public.fuel_param_level('chlorine', p_cl);
  v_cal := public.fuel_param_level('calorific', p_cal);
  v_h2o := public.fuel_param_level('water', p_h2o);
  v_level := public.fuel_worst_level(array[v_s, v_cl, v_cal, v_h2o]);
  insert into public.fuel_validations (product_id, supplier_id, sampled_on, lab_folio, sulfur_pct, chlorine_pct, calorific_value, water_pct,
    sulfur_level, chlorine_level, calorific_level, water_level, level, created_by_name, created_at)
  values (v_prod.id, v_prod.supplier_id, v_day, p_folio, p_s, p_cl, p_cal, p_h2o, v_s, v_cl, v_cal, v_h2o, v_level, 'Datos de prueba', v_day + time '10:00')
  returning id into v_id;
  update public.fuel_products set sulfur_pct = p_s, chlorine_pct = p_cl, calorific_value = p_cal, water_pct = p_h2o,
    validation_level = v_level, validated_on = v_day, validated_by_name = 'Datos de prueba', validation_id = v_id
  where id = v_prod.id;
end;
$fn$;

-- Producto del catálogo para un proveedor.
create or replace function pg_temp.seed_product(p_supplier bigint, p_code text, p_description text default null)
returns bigint language sql as $fn$
  insert into public.fuel_products (supplier_id, name, material_code, description, updated_by_name)
  values (p_supplier, public.fuel_material_label(p_code), p_code, p_description, 'Datos de prueba')
  returning id
$fn$;

-- Carga en la agenda.
create or replace function pg_temp.seed_schedule(p_product bigint, p_days int, p_tons numeric, p_notes text default null, p_status text default 'programado')
returns bigint language sql as $fn$
  insert into public.fuel_schedule (scheduled_on, supplier_id, product_id, estimated_tons, notes, status, created_by_name, updated_by_name, created_at)
  select public.fuel_today() + p_days, p.supplier_id, p.id, p_tons, p_notes, p_status, 'Datos de prueba', 'Datos de prueba',
    least(now(), ((public.fuel_today() + p_days - 2) + time '09:00') at time zone 'America/Mexico_City')
  from public.fuel_products p where p.id = p_product
  returning id
$fn$;

-- Ticket de báscula en cualquier estado del flujo.
create or replace function pg_temp.seed_ticket(
  p_schedule bigint, p_status text, p_plates text, p_driver text, p_vehicle text, p_hour time,
  p_scheme text default null, p_rate numeric default null, p_gross numeric default null, p_tare numeric default null, p_reject text default null,
  p_load numeric[] default null  -- análisis de la carga: {azufre %, cloro %, cal/g, humedad %}
) returns bigint language plpgsql as $fn$
declare v_sch public.fuel_schedule; v_prod public.fuel_products; v_sup public.fuel_suppliers; v_id bigint; v_at timestamptz; v_net numeric; v_level text;
begin
  if p_load is not null then
    v_level := public.fuel_worst_level(array[public.fuel_param_level('sulfur', p_load[1]), public.fuel_param_level('chlorine', p_load[2]),
      public.fuel_param_level('calorific', p_load[3]), public.fuel_param_level('water', p_load[4])]);
  end if;
  select * into v_sch from public.fuel_schedule where id = p_schedule;
  select * into v_prod from public.fuel_products where id = v_sch.product_id;
  select * into v_sup from public.fuel_suppliers where id = v_sch.supplier_id;
  v_at := (v_sch.scheduled_on + p_hour) at time zone 'America/Mexico_City';
  v_net := case when p_gross is null then null else p_gross - p_tare end;
  insert into public.fuel_receptions (schedule_id, supplier_id, generator_name, generator_rfc, product_id, product_name, calorific_value,
    driver, plates, vehicle, destination, gross_at, status, scheme, rate_per_ton, discharged_at, discharged_by_name,
    gross_kg, tare_kg, net_kg, tare_at, received_on, subtotal, reject_reason, created_by_name, closed_by_name, created_at,
    load_sulfur_pct, chlorine_pct, load_calorific, load_water_pct, load_level, load_validated_at, load_validated_by_name)
  values (v_sch.id, v_sup.id, v_sup.business_name, v_sup.rfc, v_prod.id, v_prod.name, v_prod.calorific_value,
    p_driver, p_plates, p_vehicle, 'Horno de clínker (coprocesamiento)', v_at, p_status, p_scheme, p_rate,
    case when p_status in ('descargado', 'cerrado') then v_at + interval '40 minutes' end,
    case when p_status in ('descargado', 'cerrado') then 'Datos de prueba' end,
    p_gross, p_tare, v_net,
    case when p_status = 'cerrado' then v_at + interval '95 minutes' when p_status = 'rechazado' then v_at + interval '30 minutes' end,
    case when p_status = 'cerrado' then v_sch.scheduled_on end,
    case when p_status = 'cerrado' and p_rate is not null then round(v_net / 1000 * p_rate, 2) end,
    p_reject, 'Datos de prueba', case when p_status in ('cerrado', 'rechazado') then 'Datos de prueba' end, v_at,
    p_load[1], p_load[2], p_load[3], p_load[4], v_level,
    case when p_load is not null then v_at + interval '25 minutes' end, case when p_load is not null then 'Datos de prueba' end)
  returning id into v_id;
  update public.fuel_schedule set status = case p_status
      when 'en_planta' then 'en_planta' when 'validado' then 'en_planta' when 'descargado' then 'en_planta' when 'cerrado' then 'recibido' when 'rechazado' then 'rechazado' else status end,
    status_note = case when p_status = 'rechazado' then p_reject else status_note end
  where id = v_sch.id;
  return v_id;
end;
$fn$;

do $seed$
declare
  c_who constant text := 'Datos de prueba';
  v_today date := public.fuel_today();
  s1 bigint; s2 bigint; s3 bigint; s4 bigint; s5 bigint; s6 bigint; s7 bigint;
  p_carton bigint; p_pet bigint; p_pe_alta bigint; p_pe_baja bigint;
  p_llanta bigint; p_manguera bigint; p_hule bigint;
  p_textil bigint; p_alfombra bigint; p_madera bigint; p_ing bigint; p_pet2 bigint; p_pel bigint; p_rech bigint;
  g bigint;
begin
  -- -------------------------------------------------------------------------
  -- Proveedores
  -- -------------------------------------------------------------------------
  insert into public.fuel_suppliers (business_name, rfc, address, contact_name, phone, email, permit_number, permit_valid_until, status, created_by_name, updated_by_name)
  values ('Recicladora Peninsular del Sureste S.A. de C.V.', 'RPS150312AB1', 'Carr. Campeche–Mérida km 12, Campeche, Camp.', 'Ing. Laura Cauich', '981 812 4410', 'logistica@rps-prueba.mx', 'SEMARNAT-04-2026-118', v_today + 300, 'aprobado', c_who, c_who)
  returning id into s1;
  insert into public.fuel_suppliers (business_name, rfc, address, contact_name, phone, email, permit_number, permit_valid_until, status, created_by_name, updated_by_name)
  values ('Llantas y Cauchos de Campeche S.A. de C.V.', 'LCC180905XY2', 'Parque Industrial Lerma, Campeche, Camp.', 'Lic. Mario Poot', '981 816 0021', 'ventas@lcc-prueba.mx', 'SEMARNAT-04-2025-077', v_today + 240, 'aprobado', c_who, c_who)
  returning id into s2;
  insert into public.fuel_suppliers (business_name, rfc, address, contact_name, phone, email, permit_number, permit_valid_until, status, created_by_name, updated_by_name)
  values ('Textiles y Alfombras del Golfo S.A. de C.V.', 'TAG200114KL3', 'Cd. del Carmen, Camp.', 'Ing. Andrea Ku', '938 828 3307', null, 'SEMARNAT-04-2026-203', v_today + 18, 'aprobado', c_who, c_who)
  returning id into s3;
  insert into public.fuel_suppliers (business_name, rfc, address, contact_name, phone, email, permit_number, permit_valid_until, status, created_by_name, updated_by_name)
  values ('Maderas Recuperadas de Champotón S.P.R. de R.L.', 'MRC170620MN4', 'Champotón, Camp.', 'C. Roberto Sansores', '982 112 9054', 'maderas@mrc-prueba.mx', 'SEMARNAT-04-2026-031', v_today + 400, 'aprobado', c_who, c_who)
  returning id into s4;
  insert into public.fuel_suppliers (business_name, rfc, address, contact_name, phone, email, permit_number, permit_valid_until, status, created_by_name, updated_by_name)
  values ('Plásticos Técnicos del Carmen S.A. de C.V.', 'PTC190402QR5', 'Av. Periférica Norte 88, Cd. del Carmen, Camp.', 'Ing. Sofía Chan', '938 384 1200', 'calidad@ptc-prueba.mx', 'SEMARNAT-04-2026-145', v_today + 180, 'aprobado', c_who, c_who)
  returning id into s5;
  insert into public.fuel_suppliers (business_name, rfc, address, contact_name, phone, email, permit_number, permit_valid_until, status, created_by_name, updated_by_name)
  values ('Gestión Ambiental Integral del Sureste S.A. de C.V.', 'GAI160818ST6', 'Carr. Federal 180 km 40, Escárcega, Camp.', 'Q. Daniela Euán', '982 824 7710', 'residuos@gai-prueba.mx', 'SEMARNAT-04-2026-009', v_today + 330, 'aprobado', c_who, c_who)
  returning id into s6;
  insert into public.fuel_suppliers (business_name, rfc, address, contact_name, phone, email, permit_number, permit_valid_until, status, status_note, created_by_name, updated_by_name)
  values ('Acopio Industrial Escárcega S.A. de C.V.', 'AIE210730UV7', 'Escárcega, Camp.', 'C. Pedro Uc', '982 824 0099', null, 'SEMARNAT-04-2024-210', v_today + 90, 'rechazado', 'Auditoría documental pendiente', c_who, c_who)
  returning id into s7;

  -- -------------------------------------------------------------------------
  -- Materiales del catálogo y validaciones (S %, Cl %, cal/g, H2O %)
  -- Estándares: S ≤ 5 · Cl ≤ 0.8 · H2O ≤ 3 · PC ≥ 7,500 (amarillo en el 10 % previo al límite)
  -- -------------------------------------------------------------------------
  p_carton   := pg_temp.seed_product(s1, 'carton', 'Pacas de cartón corrugado');
  p_pet      := pg_temp.seed_product(s1, 'pet', 'Botella molida');
  p_pe_alta  := pg_temp.seed_product(s1, 'polietileno_alta', 'Tambos y cubetas triturados');
  p_pe_baja  := pg_temp.seed_product(s1, 'polietileno_baja', 'Película stretch');
  p_llanta   := pg_temp.seed_product(s2, 'caucho_llanta', 'Llanta triturada 2"');
  p_manguera := pg_temp.seed_product(s2, 'caucho_manguera');
  p_hule     := pg_temp.seed_product(s2, 'caucho_hule');
  p_textil   := pg_temp.seed_product(s3, 'textiles');
  p_alfombra := pg_temp.seed_product(s3, 'alfombras');
  p_madera   := pg_temp.seed_product(s4, 'madera', 'Tarima y astilla');
  p_ing      := pg_temp.seed_product(s5, 'plasticos_ingenieria', 'Nylon y ABS');
  p_pet2     := pg_temp.seed_product(s5, 'pet');
  p_pel      := pg_temp.seed_product(s6, 'residuos_peligrosos', 'Sólidos impregnados con hidrocarburo');
  p_rech     := pg_temp.seed_product(s7, 'carton');

  perform pg_temp.seed_validate(p_carton,   20, 0.20, 0.10, 8400, 2.10, 'LAB-2026-101');  -- verde
  perform pg_temp.seed_validate(p_pet,      18, 0.05, 0.08, 8900, 0.90, 'LAB-2026-102');  -- verde
  perform pg_temp.seed_validate(p_pe_alta,  15, 0.10, 0.05, 10200, 0.60, 'LAB-2026-103'); -- verde
  perform pg_temp.seed_validate(p_pe_baja,  15, 0.10, 0.76, 9800, 1.20, 'LAB-2026-104');  -- amarillo (cloro)
  perform pg_temp.seed_validate(p_llanta,   30, 1.60, 0.12, 8600, 1.00, 'LAB-2026-091');  -- verde
  perform pg_temp.seed_validate(p_manguera, 12, 4.70, 0.30, 8300, 1.40, 'LAB-2026-105');  -- amarillo (azufre)
  perform pg_temp.seed_validate(p_hule,     10, 2.20, 0.95, 7900, 2.00, 'LAB-2026-106');  -- rojo (cloro)
  perform pg_temp.seed_validate(p_textil,   9,  0.30, 0.40, 7800, 2.80, 'LAB-2026-107');  -- amarillo (humedad y PC)
  perform pg_temp.seed_validate(p_madera,   7,  0.05, 0.02, 8300, 2.50, 'LAB-2026-108');  -- verde
  perform pg_temp.seed_validate(p_ing,      6,  0.40, 0.20, 9100, 0.50, 'LAB-2026-109');  -- verde
  perform pg_temp.seed_validate(p_pel,      5,  3.10, 0.60, 8800, 1.80, 'LAB-2026-110');  -- verde
  -- Sin validar: alfombras (s3), PET (s5) y cartón del proveedor rechazado.

  -- -------------------------------------------------------------------------
  -- Historial cerrado (días anteriores): los tres tipos de valor y un residuo peligroso
  -- -------------------------------------------------------------------------
  g := pg_temp.seed_schedule(p_llanta, -6, 22);
  perform pg_temp.seed_ticket(g, 'cerrado', 'CP-4521-A', 'José Luis Canché', 'Tractocamión caja seca', '08:10', 'cobro', 350, 36840, 14320, p_load => array[1.5, 0.10, 8650, 1.1]);
  g := pg_temp.seed_schedule(p_carton, -5, 18);
  perform pg_temp.seed_ticket(g, 'cerrado', 'YUC-882-B', 'Martín Ek Chi', 'Torton', '09:30', 'pago', 120, 27950, 10180, p_load => array[0.2, 0.12, 8380, 2.2]);
  g := pg_temp.seed_schedule(p_madera, -4, 20);
  -- Humedad fuera de estándar: pasó como valor cero porque requiere mano de obra (secado).
  perform pg_temp.seed_ticket(g, 'cerrado', 'CAM-1193', 'Raúl Pech Uc', 'Góndola', '10:45', 'valor_cero', 0, 33100, 13900, p_load => array[0.05, 0.03, 8100, 3.6]);
  g := pg_temp.seed_schedule(p_pel, -3, 15, 'Contenedores sellados');
  perform pg_temp.seed_ticket(g, 'cerrado', 'TAB-7720-C', 'Fernando Dzib', 'Tractocamión con contenedor', '11:20', 'cobro', 1350, 29400, 13650, p_load => array[3.0, 0.58, 8900, 1.7]);
  g := pg_temp.seed_schedule(p_pe_alta, -2, 12);
  perform pg_temp.seed_ticket(g, 'cerrado', 'QR-5512-K', 'Carlos Huchín', 'Rabón', '12:05', 'cobro', 280, 19870, 7930, p_load => array[0.1, 0.06, 10100, 0.7]);
  g := pg_temp.seed_schedule(p_llanta, -1, 22);
  perform pg_temp.seed_ticket(g, 'cerrado', 'CP-9033-D', 'Luis Alberto May', 'Tractocamión caja seca', '08:40', 'cobro', 350, 37020, 14410, p_load => array[1.7, 0.15, 8550, 1.0]);
  g := pg_temp.seed_schedule(p_textil, -1, 10);
  perform pg_temp.seed_ticket(g, 'rechazado', 'CAM-7731', 'Jorge Cen', 'Torton', '13:15', null, null, null, null,
    'Humedad 4.2 % (máx. 3 %) y material mezclado; el proveedor no aceptó pasar a valor cero.', array[0.3, 0.45, 7600, 4.2]);

  -- -------------------------------------------------------------------------
  -- Hoy: varias cargas iguales del mismo proveedor (buscador); una por validar, una por descargar y una en báscula
  -- -------------------------------------------------------------------------
  g := pg_temp.seed_schedule(p_llanta, 0, 22, 'Viaje 1 de 4 · turno matutino');
  perform pg_temp.seed_ticket(g, 'descargado', 'CP-6610-B', 'Ángel Cocom', 'Tractocamión caja seca', '07:50', 'cobro', 350, p_load => array[1.6, 0.11, 8600, 1.2]);
  g := pg_temp.seed_schedule(p_llanta, 0, 22, 'Viaje 2 de 4 · turno matutino');
  perform pg_temp.seed_ticket(g, 'en_planta', 'YUC-415-C', 'Miguel Tun', 'Tractocamión caja seca', '09:05');
  perform pg_temp.seed_schedule(p_llanta, 0, 21, 'Viaje 3 de 4 · turno vespertino');
  perform pg_temp.seed_schedule(p_llanta, 0, 20, 'Viaje 4 de 4 · turno vespertino');
  perform pg_temp.seed_schedule(p_manguera, 0, 8, 'Lote mixto, revisar humedad');
  perform pg_temp.seed_schedule(p_carton, 0, 16);
  g := pg_temp.seed_schedule(p_carton, 0, 15, 'Segunda unidad del día');
  -- Validada en amarillo (humedad cerca del límite): se paga; falta confirmar la descarga.
  perform pg_temp.seed_ticket(g, 'validado', 'YUC-730-D', 'Rosa Chablé', 'Torton', '08:20', 'pago', 110, p_load => array[0.2, 0.15, 8300, 2.85]);
  perform pg_temp.seed_schedule(p_pel, 0, 14, 'Requiere hoja de seguridad');
  perform pg_temp.seed_schedule(p_ing, 0, 9);

  -- Atrasadas (todavía se pueden recibir) y una reprogramada
  perform pg_temp.seed_schedule(p_madera, -1, 18, 'No llegó ayer');
  perform pg_temp.seed_schedule(p_pe_baja, -3, 10);
  g := pg_temp.seed_schedule(p_pet, 2, 12);
  update public.fuel_schedule set original_date = v_today - 1, reschedule_count = 1,
    reschedule_note = 'Unidad descompuesta en carretera; el proveedor pidió moverla.', rescheduled_at = now(), rescheduled_by_name = c_who
  where id = g;

  -- Próximas y una cancelada
  perform pg_temp.seed_schedule(p_llanta, 1, 22);
  perform pg_temp.seed_schedule(p_llanta, 1, 22);
  perform pg_temp.seed_schedule(p_textil, 3, 10);
  perform pg_temp.seed_schedule(p_madera, 5, 20);
  perform pg_temp.seed_schedule(p_pel, 7, 15);
  g := pg_temp.seed_schedule(p_carton, 4, 16, null, 'cancelado');
  update public.fuel_schedule set status_note = 'El proveedor no tiene material esta semana.' where id = g;
end;
$seed$;

commit;

-- Verificación:
-- select status, count(*) from public.fuel_schedule group by status;
-- select status, count(*) from public.fuel_receptions group by status;
