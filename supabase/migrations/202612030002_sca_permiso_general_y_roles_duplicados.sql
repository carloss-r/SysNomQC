-- SCA con un solo permiso y unión de roles duplicados. Ejecutar DESPUÉS de 202612030001_combustibles_validacion.sql.
-- Es seguro repetirla.
--
--   1. SCA: por ahora hay un permiso general. Quien tiene "fuels.view" puede hacer todo en el SCA
--      (proveedores, validación, programación, báscula, comercial y ecología). Los permisos finos
--      (fuels.suppliers, fuels.scale, …) siguen existiendo en las funciones de la base, así que para
--      volver a separarlos basta con restaurar has_app_permission y dar de nuevo esos permisos a los roles.
--   2. Roles duplicados (mismos permisos): sus usuarios pasan al rol que se queda y el duplicado se borra.
--        · SCA: "Operador de báscula", "Ecología", "Contabilidad de combustibles", "Laboratorio de combustibles"
--          → "Combustibles alternos" (con el permiso general ya eran idénticos).
--        · "Almacenista de EPP" → "Seguridad".
--        · "Cuentas por pagar" → "Cuentas por cobrar".
--      Un rol solo se une si sus permisos son iguales a los del rol que se queda: si alguien los cambió en
--      "Usuarios y roles", se deja como está y se avisa con un NOTICE.
--   No se tocan "Super administrador" (rol de sistema) ni los roles de solo consulta.

-- ---------------------------------------------------------------------------
-- 1. Permiso general del SCA
-- ---------------------------------------------------------------------------
create or replace function public.has_app_permission(permission text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.authorized_users au
    join public.roles r
      on r.id_rol = au.role_id
      or r.id_rol in (select ur.role_id from public.authorized_user_roles ur where ur.user_id = au.user_id)
    where au.user_id = auth.uid()
      and au.active = true
      and (
        r.es_sistema = true
        or permission = any (r.permisos)
        -- SCA: un solo permiso general.
        or (permission like 'fuels.%' and 'fuels.view' = any (r.permisos))
      )
  );
$$;
revoke all on function public.has_app_permission(text) from public, anon;
grant execute on function public.has_app_permission(text) to authenticated;

-- Los roles guardan solo el permiso general: cualquier permiso fino del SCA se vuelve "fuels.view".
update public.roles
set permisos = array(
  select distinct p from unnest(permisos) as p where p not like 'fuels.%'
  union
  select 'fuels.view'
)
where coalesce(es_sistema, false) = false
  and exists (select 1 from unnest(permisos) as p where p like 'fuels.%')
  and permisos <> array(select distinct p from unnest(permisos) as p where p not like 'fuels.%' union select 'fuels.view');

-- ---------------------------------------------------------------------------
-- 2. Unir roles duplicados
-- ---------------------------------------------------------------------------
create or replace function pg_temp.merge_role(p_from text, p_into text)
returns void language plpgsql as $$
declare
  v_from public.roles;
  v_into public.roles;
begin
  select * into v_from from public.roles where nombre = p_from;
  select * into v_into from public.roles where nombre = p_into;
  if v_from.id_rol is null then return; end if;
  if v_into.id_rol is null then
    -- No existe el rol destino: el duplicado solo cambia de nombre.
    update public.roles set nombre = p_into where id_rol = v_from.id_rol;
    return;
  end if;
  if coalesce(v_from.es_sistema, false) or coalesce(v_into.es_sistema, false)
     or coalesce(v_from.solo_consulta, false) <> coalesce(v_into.solo_consulta, false)
     or not (v_from.permisos @> v_into.permisos and v_from.permisos <@ v_into.permisos) then
    raise notice 'No se unió "%" con "%": sus permisos son distintos. Revísalo en Usuarios y roles.', p_from, p_into;
    return;
  end if;

  insert into public.authorized_user_roles (user_id, role_id)
  select user_id, v_into.id_rol from public.authorized_user_roles where role_id = v_from.id_rol
  on conflict do nothing;
  delete from public.authorized_user_roles where role_id = v_from.id_rol;
  update public.authorized_users set role_id = v_into.id_rol where role_id = v_from.id_rol;
  delete from public.roles where id_rol = v_from.id_rol;
end;
$$;

insert into public.roles (nombre, descripcion, permisos)
values ('Combustibles alternos', 'Sistema SCA completo: proveedores, validación, programación, báscula, comercial y ecología', array['fuels.view'])
on conflict (nombre) do nothing;
update public.roles
set descripcion = 'Sistema SCA completo: proveedores, validación, programación, báscula, comercial y ecología'
where nombre = 'Combustibles alternos';

select pg_temp.merge_role('Operador de báscula', 'Combustibles alternos');
select pg_temp.merge_role('Ecología', 'Combustibles alternos');
select pg_temp.merge_role('Contabilidad de combustibles', 'Combustibles alternos');
select pg_temp.merge_role('Laboratorio de combustibles', 'Combustibles alternos');
select pg_temp.merge_role('Almacenista de EPP', 'Seguridad');
select pg_temp.merge_role('Cuentas por pagar', 'Cuentas por cobrar');
