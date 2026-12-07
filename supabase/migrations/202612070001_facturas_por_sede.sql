-- Facturas por sede. Ejecutar DESPUÉS de 202612030002_sca_permiso_general_y_roles_duplicados.sql. Es seguro repetirla.
--
-- * Cada factura pertenece a una sede: Campeche, Lagunas, Cruz Azul o El Carmen.
-- * Las facturas que ya existen (todas de Campeche) quedan en Campeche.
-- * La sede se elige al cargar la factura y después no se modifica (el candado invoices_guard ya impide
--   cambiar cualquier dato que no sea un paso del flujo).
-- * Como en EPP: una cuenta con sede asignada solo ve y carga facturas de su sede; sin sede o SuperAdmin, todas.

begin;

-- Al agregar la columna con valor por omisión, las filas existentes toman 'Campeche' sin pasar por los triggers.
alter table public.invoices add column if not exists site text not null default 'Campeche';
-- Desde ahora la sede se indica siempre al cargar.
alter table public.invoices alter column site drop default;

alter table public.invoices drop constraint if exists invoices_site_check;
alter table public.invoices add constraint invoices_site_check
  check (site in ('Campeche', 'Lagunas', 'Cruz Azul', 'El Carmen'));

create index if not exists invoices_site_idx on public.invoices (site, created_at desc);

comment on column public.invoices.site is 'Sede de la factura (Campeche, Lagunas, Cruz Azul o El Carmen). No se modifica después de cargarla.';

-- Acceso por sede (además del permiso de facturas).
drop policy if exists "invoices_select" on public.invoices;
drop policy if exists "invoices_insert" on public.invoices;
create policy "invoices_select" on public.invoices for select to authenticated
using (public.has_app_permission('invoices.view') and public.can_access_site(site));
create policy "invoices_insert" on public.invoices for insert to authenticated
with check (
  public.has_app_permission('invoices.manage')
  and public.can_access_site(site)
  and status = 'pendiente' and paid_on is null
  and stage = 'enviada' and signed_at is null and loaded_at is null
  and receipt_path is null and complement_path is null
);

commit;

-- Verificación (opcional): cuántas facturas hay por sede.
-- select site, count(*) from public.invoices group by site order by site;
