# Sistema de Gestión Hotelera — Hotel Don Vicente

Documento de diseño · 1 de diciembre de 2026

Fuente de requisitos: `Requerimientos_Sistema_Hotelero.docx` (30 de septiembre de 2026). Los códigos RF-xx y RNF-xx de este documento son los de ese archivo.

## 1. Decisiones tomadas con el cliente

| Tema | Decisión |
|---|---|
| Instalación | Aplicación de escritorio local en una PC con Windows. Base de datos en la misma PC. Funciona sin internet. |
| Impresión | Impresora térmica de 80 mm con el controlador de Windows, sin diálogo de impresión. Opción A4 en cualquier impresora. |
| Facturación electrónica (RF-40) | El sistema queda preparado para conectarse a un proveedor externo por API. Hasta configurarlo, emite un comprobante interno. |
| Datos iniciales | Datos de ejemplo (24 habitaciones, tarifas, productos), editables desde Configuración. |
| Identidad visual | Logo recreado en bordó sobre fondo blanco. Interfaz clara, sin colores oscuros ni degradados fuertes, sin tarjetas con borde de color, sin emojis, con iconos propios. |

## 2. Arquitectura

```
┌──────────────────────── Aplicación de escritorio (Electron) ─────────────────────────┐
│                                                                                      │
│  Ventana (Chromium)                Proceso principal (Node)                          │
│  ┌──────────────────────┐  HTTP   ┌───────────────────────────────────────────────┐  │
│  │ Interfaz React       │ ──────▶ │ Servidor local 127.0.0.1                      │  │
│  │ src/                 │ ◀────── │  rutas ─▶ servicios ─▶ dominio (reglas puras) │  │
│  └──────────────────────┘  JSON   │                 │                             │  │
│           │ puente (preload)      │                 ▼                             │  │
│           ▼                       │        SQLite  (archivo hotel.db)             │  │
│  Impresión silenciosa, PDF,       └───────────────────────────────────────────────┘  │
│  lista de impresoras, carpetas     Respaldo diario · Proveedor de facturación (API)  │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

- **Interfaz** (`src/`): React + TypeScript + Vite. Una sola página con rutas del lado del cliente.
- **Servidor local** (`server/`): Hono sobre Node, escuchando solo en `127.0.0.1`. Toda la lógica y todas las validaciones viven aquí; la interfaz no calcula montos por su cuenta.
- **Dominio** (`server/domain/`): funciones puras sin base de datos ni reloj (tarifas, recargo de salida, cuenta, arqueo, disponibilidad). Es la parte con pruebas automatizadas escritas antes que el código.
- **Base de datos**: SQLite mediante `node:sqlite`, que viene incluido en Node y en Electron. No hay módulos nativos que compilar, lo que simplifica el instalador de Windows.
- **Escritorio** (`electron/`): crea la ventana, arranca el servidor, imprime, genera PDF y programa el respaldo.

Por qué un servidor HTTP local en vez de mensajes internos de Electron: la interfaz se puede probar en un navegador común con pruebas de extremo a extremo, y habilitar más adelante el acceso desde otro equipo de la red es un cambio de configuración y no una reescritura.

### Estructura de carpetas

```
electron/            proceso principal, preload, impresión, respaldo
server/
  db/                conexión, migraciones SQL numeradas, datos de ejemplo
  domain/            reglas de negocio puras + pruebas
  services/          casos de uso con transacciones (check-in, cobro, cierre de caja…)
  routes/            API HTTP por módulo
  facturacion/       adaptadores de proveedor de factura electrónica
src/
  design/            tokens, tipografías, iconos, componentes base
  modules/           una carpeta por módulo (tablero, reservas, estadias, clientes, caja…)
  print/             plantillas de ticket 80 mm, A4 y reportes
docs/superpowers/    este documento y el plan
```

## 3. Modelo de datos

Los nombres del dominio están en español. Montos en guaraníes como enteros. Fechas y horas como texto ISO en hora local del hotel (`AAAA-MM-DD` y `AAAA-MM-DDTHH:MM:SS`).

| Grupo | Tablas |
|---|---|
| Seguridad | `usuarios`, `sesiones`, `auditoria` |
| Configuración | `config` (clave/valor), `turnos_config`, `monedas`, `cotizaciones` |
| Habitaciones | `tipos_habitacion`, `habitaciones` |
| Tarifas | `temporadas`, `tarifas` (tipo × temporada × personas), `tarifas_adicional` (tipo × temporada), `tipos_cliente` |
| Clientes | `clientes` (titulares y acompañantes), `vehiculos`, `cliente_notas` |
| Reservas | `reservas` |
| Estadías | `estadias`, `estadia_huespedes`, `estadia_habitaciones`, `estadia_desayunos`, `estadia_objetos`, `estadia_danos` |
| Cuenta | `cargos` (monto calculado y monto final por línea), `consumos`, `productos` |
| Caja | `cajas` (un turno abierto), `caja_arqueos` (por moneda), `movimientos` (ingresos y egresos, incluye los cobros a huéspedes) |
| Gastos | `categorias_gasto`, `gastos` |
| Inventario | `articulos`, `movimientos_stock` |
| Comprobantes | `comprobantes` (ticket interno o factura electrónica, con la respuesta del proveedor) |

Reglas transversales:

- **Nada se borra** (RNF-06). Las tablas operativas tienen `anulado`, `anulado_motivo`, `anulado_por`, `anulado_en`.
- **Auditoría** (RNF-01). Cada alta, edición, anulación y cambio de monto escribe en `auditoria`: usuario, turno de caja, fecha y hora, entidad, valor anterior y valor nuevo.
- **Todo valor de negocio es configurable**. Horarios, recargos, edad límite, tarifas, capacidades, turnos, monedas y datos del ticket viven en la base, no en el código.

## 4. Reglas de negocio

### 4.1 Tarifa por noche (RF-09, RF-10, RF-12)

1. Se busca una temporada activa que contenga la fecha y que tenga tarifa cargada para ese tipo de habitación. Si existe, reemplaza a la tarifa base.
2. Dentro de esa lista se toma el precio para la cantidad de personas que pagan. Si no hay una fila exacta, se usa la fila inferior más cercana y se suma el recargo por persona adicional por cada persona de diferencia. Si la cantidad es menor a todas las filas, se cobra la fila más baja.
3. Si el cliente tiene un tipo con descuento (frecuente, empresa), el porcentaje se aplica al alojamiento y a las personas adicionales, no a consumos ni daños.

### 4.2 Personas que pagan (RF-07, RF-18, RF-23)

- Un huésped no paga si su edad en la fecha de la noche es menor a la edad límite configurada (5 años al inicio). Se calcula con la fecha de nacimiento registrada.
- La cantidad de personas que pagan al momento del check-in define la tarifa de alojamiento. Las que se agregan después se cobran como **persona adicional** por noche desde el día en que ingresan, y quedan en el historial.
- El sistema bloquea superar la capacidad máxima de la habitación. Un parámetro define si los niños sin costo cuentan para ese máximo (por defecto no cuentan).

### 4.3 Noches y recargo de salida (RF-28, sección 4.1 de los requisitos)

- Noches cobradas: una por cada fecha desde el día de entrada hasta el día anterior a la salida, con un mínimo de una.
- En el día de salida, con los valores de Configuración (10:00, 17:00 y 10.000 Gs al inicio):

| Hora de salida | Se cobra |
|---|---|
| Hasta la hora de check-out | Sin recargo |
| Después del check-out y hasta la hora de corte | Horas pasadas desde el check-out, redondeadas hacia arriba, por el recargo por hora |
| Después de la hora de corte | Un día adicional con la tarifa vigente de ese día, en lugar de horas extra |

- El desglose se muestra antes de confirmar. El administrador puede ajustar cualquier monto indicando el motivo.
- Si la salida ocurre el mismo día de la entrada se cobra una noche y no se aplica recargo.

### 4.4 Cuenta del huésped (RF-37, RF-38, RF-39)

La cuenta es una lista de **cargos**. Cada cargo guarda concepto, fecha, cantidad, precio unitario, `monto_calculado` y `monto_final`.

- Conceptos: alojamiento, persona adicional, desayuno, hora extra, día adicional, consumo, daño, ajuste.
- Los cargos automáticos se recalculan cuando cambia un hecho de la estadía (personas, habitación, desayunos, salida). El precio de una noche ya registrada no cambia si después se edita la tarifa; solo se recalcula si cambian el tipo de habitación o las personas de esa noche.
- Cuando el administrador cambia un `monto_final`, se guarda el motivo y el usuario, se registra en auditoría y aparece en el historial del cliente como diferencia entre lo calculado y lo cobrado.
- Saldo = suma de `monto_final` − seña de la reserva − pagos de la estadía.
- Un cobro puede dividirse en varias formas de pago y monedas. También se admiten pagos parciales durante la estadía.

### 4.5 Caja y moneda extranjera (RF-32 a RF-36)

- Solo puede haber un turno de caja abierto. Todo ingreso o egreso exige caja abierta y queda ligado a ella.
- Cada movimiento guarda forma de pago (efectivo, transferencia, QR, tarjeta), moneda, monto en esa moneda, cotización usada y equivalente en guaraníes.
- Un cobro en moneda extranjera usa la cotización del día cargada en el sistema. Si hay vuelto, se registra como egreso en guaraníes ligado al mismo cobro, para que el arqueo de cada moneda cierre.
- Cierre: por cada moneda con efectivo, monto esperado (inicial + ingresos − egresos en efectivo), monto contado y diferencia. Las demás formas de pago se informan como totales.

### 4.6 Estado de la habitación (RF-08, RF-21b)

El estado visible se deriva con esta prioridad: fuera de servicio → ocupada (tiene estadía activa) → en limpieza → reservada (reserva vigente para hoy sin check-in) → libre. Al hacer el check-out la habitación pasa sola a "en limpieza" hasta que se marque como lista.

### 4.7 Disponibilidad (RF-20)

Una habitación está disponible entre dos fechas si no está fuera de servicio y no se superpone con una estadía activa ni con una reserva que la tenga asignada. Las reservas hechas por tipo, sin habitación asignada, descuentan una unidad de ese tipo en las fechas superpuestas, para que no se pueda sobrevender.

## 5. Facturación electrónica por proveedor (RF-40)

El módulo de comprobantes arma un documento neutro (emisor, receptor, ítems con IVA, totales, formas de pago) y lo entrega a un **adaptador**:

| Adaptador | Comportamiento |
|---|---|
| `interno` | No envía nada. Numera e imprime un comprobante interno no fiscal. Es el valor por defecto. |
| `simulador` | Devuelve un CDC y un QR de prueba. Sirve para probar el flujo y la impresión del KuDE. |
| `http` | Envía el documento por HTTPS a la URL del proveedor con la clave configurada y guarda la respuesta (CDC, QR, estado). Es el punto de integración: al elegir proveedor se ajusta el formato del mensaje en un solo archivo. |

Configuración prevista: proveedor, URL, clave de API, timbrado, establecimiento, punto de expedición y numeración. Las plantillas de KuDE en ticket de 80 mm y en A4 ya muestran CDC y QR cuando existen. Si el envío falla, el comprobante queda "pendiente de envío" y se puede reintentar sin volver a cobrar.

## 6. Impresión (RNF-03)

- Las plantillas son HTML con medidas en milímetros: ticket de 72 mm de ancho útil y hoja A4.
- En la aplicación de escritorio se imprime sin diálogo en la impresora elegida en Configuración; el alto del ticket se ajusta al contenido.
- Documentos: comprobante de cobro o KuDE, cuenta del huésped, comprobante de seña, cierre de caja.
- Los datos del encabezado y el pie salen de la configuración del hotel (RF-01), incluido el logo.

## 7. Respaldo (RNF-05)

Copia diaria automática del archivo de base de datos a una carpeta local, con la opción de una segunda carpeta (un disco externo o una carpeta sincronizada con la nube). Se conservan las últimas 30 copias. El administrador puede respaldar a pedido y ver la fecha de la última copia.

## 8. Diseño de la interfaz

Referencias de producto: tableros de recepción y calendarios por habitación de sistemas hoteleros profesionales, y aplicaciones de gestión con tablas densas y tipografía cuidada.

- **Color**. Fondo blanco y gris cálido muy claro. Bordó de marca `#7A1E2C` como único acento, en acciones principales, navegación activa y logo. Texto en marrón casi negro para lectura, nunca como superficie. Sin degradados.
- **Estados de habitación**. Cada estado tiene icono, etiqueta y un tinte suave de fondo en toda la celda. No se usan bordes laterales de color, y el estado nunca depende solo del color.
- **Tipografía**. Besley (serif de estilo Clarendon, cercana a la del logo) en títulos y cifras destacadas. Una sans para la interfaz, con números tabulares en montos y horarios. Las fuentes van incluidas en la aplicación.
- **Iconos**. Juego propio dibujado en una grilla de 24 px con trazo uniforme. Todos los botones de acción llevan icono y texto.
- **Forma**. Líneas finas de 1 px, radios de 6 a 8 px, sombra solo en ventanas flotantes.
- **Flujo** (RNF-04). Check-in y check-out se inician desde la celda de la habitación en el tablero y se completan en un panel lateral de pocos pasos.

## 9. Seguridad (RNF-02)

- Usuario y contraseña. Contraseñas guardadas con `scrypt` y sal por usuario.
- Sesión por token con vencimiento. El servidor valida el rol en cada ruta; la interfaz además oculta lo que el rol no puede usar.
- Recepcionista: reservas, check-in y check-out, consumos, cobros, apertura y cierre de su turno. Administrador: todo lo anterior más configuración, tarifas, ajuste de montos, gastos, inventario, reportes y usuarios.
- El servidor escucha solo en la propia PC.

## 10. Supuestos a confirmar

Son interpretaciones donde el documento de requisitos no es explícito. Todas quedan como parámetros o son fáciles de cambiar.

1. Los niños sin costo no cuentan para la capacidad máxima (parámetro).
2. El desayuno se marca por día con una cantidad de personas, que por defecto es la de personas que pagan.
3. El descuento por tipo de cliente es un porcentaje sobre el alojamiento.
4. Quien ingresa de madrugada paga la noche de la fecha en que ingresa.
5. IVA incluido en los precios, 10 % por defecto, editable por producto.
6. Monedas de ejemplo: guaraní, dólar, real y peso argentino.

## 11. Fuera de alcance

La landing page pública (sección 6 de los requisitos) y la integración directa con SIFEN sin proveedor.
