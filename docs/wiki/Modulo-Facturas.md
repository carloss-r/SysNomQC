# Módulo Facturas

Pantalla `/facturas` (menú **Finanzas → Facturas**). Requiere las migraciones de facturas hasta `202611250002_facturas_cierre_y_roles.sql`. Las facturas son nuestras: **nosotros las cobramos** (nos depositan). No carga datos de prueba.

## Permisos y rol

| Permiso | Qué permite |
| --- | --- |
| `invoices.view` | Ver la lista, los PDF (factura, contrarecibo, complemento), el texto, el historial y los resúmenes |
| `invoices.manage` | Cargar facturas, marcarlas firmadas y cargadas al sistema, subir contrarecibos y complementos de pago, y eliminar una factura mientras está enviada |

Roles (se asignan en *Usuarios y roles*): **Cuentas por cobrar** (`invoices.view` + `invoices.manage`: carga y avanza cada paso) y **Supervisión de facturas** (`invoices.view`: revisa el avance y el cierre semanal sin modificar). El rol anterior *Cuentas por pagar* conserva los mismos permisos que Cuentas por cobrar.

## Regla principal: lo cargado no se modifica

La factura se carga del PDF y **así se queda**: no hay edición de datos. La base lo garantiza con el trigger `invoices_guard` (solo deja escribir los pasos del flujo, cada uno una sola vez y en orden). Si se subió el PDF equivocado, se elimina **antes de firmarla** y se vuelve a cargar; después solo el Super administrador puede eliminarla.

- **Folio = número de la factura**: el que trae el PDF en la esquina superior (p. ej. `5356`); lo asigna el trigger `invoices_assign_folio` a partir de `pdf_folio` y es único. Con ese número se buscan y revisan las facturas. Solo las facturas antiguas sin número legible conservan `FAC-00001` (migración `202611300001_facturas_folio_y_contrarecibo.sql`).
- **Moneda**: siempre nacional (MXN). Ya no se captura emisor ni moneda.

## Flujo

1. **Cargar factura**: el navegador sube el PDF (máx. 10 MB) al bucket privado `invoices`; el servidor lo digitaliza con `unpdf` y detecta fecha, vencimiento, folio del PDF, UUID, subtotal, IVA y total (`parseInvoiceText`). Queda **enviada**.
2. Los **tres cuadritos** del documento (rojo = pendiente, verde = hecho):
   1. **Enviada**: al cargarla.
   2. **Firmada / autorizada**: botón *Firmada*.
   3. **Cargada al sistema**: botón *Cargada al sistema*.
3. **Contrarecibo** (ya cargada al sistema): se sube el PDF y se **compara con la factura**: debe traer el mismo **número de factura** (el de la esquina superior, p. ej. `FACTURA 5356`) y el mismo **folio fiscal (UUID)**. Si no coinciden, si el PDF no trae texto o si es la propia factura (CFDI), se **rechaza** y el archivo se borra. La **fecha programada de pago** se lee del PDF ("Su factura será programada a pago para el día 20/11/26", formato dd/mm/aa); solo si no se puede leer se pide a mano. El contrarecibo se revisa **en el momento de elegir el PDF** (en el navegador) con indicadores verde/rojo: *Folio de factura coincide*, *Folio fiscal coincide* y *Fecha de pago*; si algo sale en rojo no se puede guardar. La API repite la revisión y guarda lo verificado (`receipt_folio`, `receipt_uuid`, `payment_date_from_pdf`), que se muestra en el detalle de la factura. Después **falta el complemento**.
4. **Complemento de pago** (con contrarecibo): se sube el PDF; debe mencionar el **folio fiscal (UUID)** de la factura o se **rechaza**. Si el PDF no trae texto se guarda sin verificar (`complement_verified` = null). Con él la factura queda **cerrada**.

Estado en la lista: *En trámite* → *Falta contrarecibo* → *Falta complemento* → *Cerrada*. No hay estados de por cobrar, pago programado ni atrasado.

### Ventana de revisión (contrarecibo y complemento)

Al cargar un contrarecibo o un complemento se abre una ventana amplia:

- **Izquierda, vista previa**: el PDF elegido (se puede arrastrar o seleccionar) dibujado antes de subirlo, con pestañas para ver la **factura** y, en el complemento, el **contrarecibo** y compararlos.
- **Derecha, comparación**: tabla *Dato · Factura · Documento · Estado* con indicadores verde (coincide), rojo (no coincide), ámbar (revisar) o gris (sin comparar), y un veredicto arriba.
  - Contrarecibo: folio de factura, folio fiscal, fecha de pago (y el total de la factura como referencia).
  - Complemento: folio fiscal (obligatorio), folio de factura, total pagado y fecha de pago contra la programada.
- Con algo en rojo el botón de guardar queda bloqueado; la API repite la revisión.

En el detalle de cada factura, la sección *Contrarecibo y cierre* muestra la misma tabla con lo que se verificó.

### Al cargar la factura

Del PDF se leen el **número de factura** y el **folio fiscal (UUID)**; son los datos que después se comparan con el contrarecibo. Si falta alguno (o el PDF es escaneado) la factura se rechaza, y también si ese folio fiscal ya está registrado.

### Avisos de pago

Mientras una factura tiene contrarecibo y no tiene complemento, la campana (`/notificaciones`, tipo *Pago de factura*) avisa a quien tiene `invoices.view`: 3 días antes (menor), **el día del pago** (importante) y si la fecha ya pasó sin complemento (grave). En la lista, la columna *Cierre* muestra la fecha de pago y la resalta si es hoy o ya venció.

## Historial

`invoice_events` guarda cada paso con quién y cuándo: cargada, firmada, cargada al sistema, contrarecibo (archivo y fecha posible de cobro), complemento (verificado o no) y, si ocurre, que se eliminó. Lo escribe la base (trigger `invoices_log_event`), nadie lo puede modificar y se conserva aunque se elimine la factura. Se ve en la pestaña **Historial** de cada factura.

## Pantalla (una sola, con buscador)

Sin pestañas: una lista y un buscador (`src/lib/invoice-search.ts`) que entiende y combina:

| Escribes | Busca |
| --- | --- |
| `5356` (número) | Folio de factura exacto (sin ceros a la izquierda); las antiguas también con `FAC-00012` / `fac12` |
| texto | Folio fiscal (UUID), nombres de archivo o quién hizo cada paso |
| `por firmar`, `por cargar`, `falta contrarecibo`, `falta complemento`, `cerradas`, `abiertas`, `incidente` | Estado de la factura |
| `esta semana`, `semana pasada`, `este mes`, `mes pasado`, `hoy`, `ayer` | Día de carga al sistema |
| `noviembre`, `nov 2026`, `2026-11`, `11/2026` · `24/11`, `24/11/2026` · `semana 24/11` | Un mes · un día · la semana (lunes a domingo) de ese día |
| `$1,160`, `1160.00`, `>5000`, `<1000` | Total de la factura |

Ejemplo: `falta complemento semana pasada`.

Junto al buscador, el botón **Filtros** abre un menú desplegable (`filters-dropdown.tsx`) con: **estado**, **periodo rápido** (hoy, ayer, esta semana, semana pasada, este mes, mes pasado; llena el calendario), **rango de fechas con calendario** (desde / hasta), **a qué fecha aplica** (carga al sistema o fecha de la factura) y **rango de total** (mínimo / máximo). El botón muestra cuántos filtros hay activos; lo del menú y lo escrito en el buscador se combinan.

Debajo de la caja se muestra lo que se está filtrando (con *Quitar todo*) y, si hay un periodo de carga, cómo va su **cierre** (cargadas, cerradas, cuántas faltan o *periodo cerrado*). Arriba: en proceso, falta contrarecibo, falta complemento y cerradas esta semana.

La descarga (PDF / Excel) lleva las facturas de la búsqueda y su cierre por semana.

Las facturas anteriores al flujo nuevo conservan sus datos (incluido un incidente, si lo tenían, que las deja cerradas).

## API

| Método | Ruta | Permiso | Uso |
| --- | --- | --- | --- |
| GET | `/api/invoices` | `invoices.view` | Lista (sin textos); `?from=YYYY-MM-DD` por fecha de carga; las que no están cerradas siempre se incluyen |
| POST | `/api/invoices` | `invoices.manage` | Registra un PDF ya subido: `{ file_path, file_name }` |
| GET | `/api/invoices/:id` | `invoices.view` | Factura con `text_content` y `events` (historial) |
| PATCH | `/api/invoices/:id` | `invoices.manage` | `{ action: "stage", stage: "firmada" \| "cargada" }`, `{ action: "receipt", file_path: "cr-….pdf", file_name, payment_date }` o `{ action: "complement", file_path: "cp-….pdf", file_name }` |
| DELETE | `/api/invoices/:id` | `invoices.manage` | Solo enviada (o Super administrador); borra sus PDF, el historial se conserva |
