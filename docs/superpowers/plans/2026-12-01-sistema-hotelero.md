# Plan de desarrollo — Sistema de Gestión Hotelera Don Vicente

1 de diciembre de 2026 · Diseño de referencia: `docs/superpowers/specs/2026-12-01-sistema-hotelero-design.md`

## Estado al 2 de diciembre de 2026

Todas las tareas del plan están hechas. Verificación:

| Qué | Cómo se verificó |
|---|---|
| Reglas de negocio y API | 194 pruebas automáticas (`npm test`) |
| Flujo completo en pantalla | Recorrido de 17 pasos en navegador sobre la aplicación compilada (`npm run e2e`) |
| Aplicación de escritorio | Arranque real de Electron con base nueva, respaldo y ticket generado por el circuito de impresión |
| Instalador de Windows | Generado por GitHub Actions en una máquina Windows, con las pruebas y la verificación de tipos en verde |

Pendiente de verificar fuera de este entorno:

- **Instalación en la PC del hotel**: el instalador se generó, pero no se ejecutó en una PC real. Falta instalarlo y abrirlo una vez.
- **Impresora térmica real**: el ticket se generó como PDF de 80 mm de ancho y una sola página; falta la prueba en la impresora física del hotel (botón de prueba en Configuración › Impresión).
- **Proveedor de factura electrónica**: probado con el simulador y con un proveedor caído. Falta adaptar `server/facturacion/proveedores.ts` al formato del proveedor que se elija.

## Ajustes pedidos por el hotel (10 de diciembre de 2026)

| Pedido | Cómo quedó |
|---|---|
| Datos de ejemplo con 8 habitaciones por piso | 3 plantas de 8 (101–108, 201–208, 301–308), con todos los tipos en cada planta |
| Editar los gastos | Botón *Editar* en cada fila; se corrigen todos los datos. Si el gasto salió de la caja abierta, también se corrige su egreso; si esa caja ya cerró, se avisa |
| Quitar "Particular"; descuento solo a vendedores, con monto configurable | Queda un único tipo, *Vendedor*, con monto fijo por noche o porcentaje (Configuración › Descuentos). La migración 2 quita los tipos que no se usan |
| Aplicar el descuento a cualquier cliente cuando haga falta | Se elige en el check-in o se cambia con la estadía abierta. El administrador puede poner uno puntual con motivo. Queda en auditoría |
| Retiro de caja para depositar en el banco, con registro, sin restar de la ganancia | Caja › *Retiro para el banco*: baja el efectivo esperado, no cuenta como egreso ni como gasto. Pestaña *Retiros al banco* con boleta, comprobante impreso y columna *Al banco* en los cierres |
| Factura con el IVA calculado para copiar al formato físico | *Datos para la factura*: valores por columna (exentas, 5 %, 10 %), subtotales, total en números y en letras, liquidación del IVA. Se ve en pantalla y se imprime como guía |
| Editar números de habitaciones y tipos | Desde el tablero (administrador) o desde Configuración. Una reserva hecha para esa habitación la sigue si cambia de tipo |

Verificación de esa tanda: 265 pruebas automáticas, verificación de tipos sin errores y recorrido de 23 pasos en navegador sobre la aplicación compilada.

## Ajustes de presentación (11 de diciembre de 2026, versión 0.2.1)

| Pedido | Cómo quedó |
|---|---|
| En la lista de reservas, que diga *Total* en vez de *Estimado* | La columna se llama *Total*; el pie aclara que se calcula con la tarifa vigente al reservar |
| Mejorar lo que se encima | Se midieron todas las pantallas a 1440, 1366 y 1280 px de ancho y se corrigió lo que se cortaba o se partía (detalle abajo) |

Lo que se corrigió en pantallas chicas (1366×768 y 1280×720):

- **Reservas**: entrada y salida en una sola columna, las personas bajo el tipo de habitación y el cliente como única columna elástica. La tabla entra completa; a menos de 1320 px los íconos de editar, señar y cancelar se quitan de la fila y siguen en el detalle, que se abre al tocarla. Los filtros quedan en una sola línea.
- **Tablero**: en las fichas de habitación el saldo ya no se parte en dos renglones; en *Llegadas* y *Salidas* el nombre y el botón van arriba y el detalle debajo, en una línea.
- **Check-in**: el *Estimado a cobrar* queda fijo en el pie del panel, junto a *Confirmar check-in*; antes quedaba tapado por el pie cuando el contenido no entraba.
- **Caja**: las siete cifras del turno tienen rótulos de una línea (*Al banco* en vez de *Retirado al banco*), así los montos quedan a la misma altura. La tabla de cierres entra a 1280 px.
- **Configuración › Usuarios**: la tabla se salía de su panel a 1280 px; ahora entra (la fecha de alta se oculta en pantallas chicas).
- **Clientes**: las siete pestañas del historial entran sin desplazarse; la edad pasa a su propio renglón de la ficha.
- **General**: a 1366 px o menos la barra lateral y los márgenes son algo más angostos, y ninguna tabla puede salirse de su panel: si no entra, se desplaza dentro de él.

Verificación: 265 pruebas automáticas, verificación de tipos sin errores y recorrido de 24 pasos en navegador sobre la aplicación compilada. El paso nuevo crea una reserva y comprueba que la tabla no desborda a 1366 ni a 1280 px.

El instalador de Windows de la versión 0.2.1 se generó en GitHub Actions el 11 de diciembre de 2026, con las pruebas y la verificación de tipos en verde en la máquina Windows. Falta instalarlo en la PC del hotel. Se ejecuta encima de la versión anterior: los datos están en la carpeta del usuario, fuera de la carpeta de instalación, así que deberían conservarse; esa actualización no se probó en una PC real, por lo que conviene hacer antes un respaldo desde Configuración.

## Vehículo fuera del check-in (11 de diciembre de 2026, versión 0.2.2)

| Pedido | Cómo quedó |
|---|---|
| Que la chapa, el modelo y el color no se pidan en el check-in y se carguen después, donde se cargan los objetos y los consumos | El check-in ya no tiene campos de vehículo. La pantalla de la estadía tiene un panel *Vehículo* con *Cargar* o *Cambiar*; en el tablero, la habitación ocupada muestra el vehículo o el botón *Cargar vehículo*, que abre la estadía directo en esa carga |

Detalle:

- Al cargar se elige un vehículo ya registrado del titular o de un acompañante, se anota uno nuevo o se deja *Sin vehículo*. El nuevo queda en la ficha del titular, así que la próxima vez aparece para elegir y sirve para buscar al cliente por la chapa.
- Si la chapa escrita ya estaba registrada para ese huésped no se duplica: se usa la existente y se completan el modelo o el color que faltaban.
- Solo se puede cambiar con la estadía en curso, y cada cambio queda en la auditoría con el valor anterior y el nuevo.
- Los datos existentes no cambian: las estadías que ya tenían vehículo lo conservan. No hizo falta ninguna migración.

Verificación: 271 pruebas automáticas (6 nuevas para esta carga), verificación de tipos sin errores y recorrido de 25 pasos en navegador sobre la aplicación compilada; el paso nuevo comprueba que el check-in no pide vehículo, lo carga desde la estadía y lo ve en el tablero.

El instalador de Windows de la versión 0.2.2 se generó en GitHub Actions el 12 de diciembre de 2026, con las pruebas y la verificación de tipos en verde en la máquina Windows. Falta instalarlo en la PC del hotel; igual que con la 0.2.1, conviene hacer antes un respaldo desde Configuración.

## Forma de trabajo

- **Pruebas primero** en las reglas de negocio: se escribe la prueba, se la ve fallar, se programa lo mínimo para que pase.
- **Pruebas de API** contra una base en memoria para cada caso de uso (check-in, cobro, cierre de caja…).
- **Verificación visual**: cada pantalla se abre en un navegador real y se revisa con capturas antes de darla por terminada.
- **Un commit por tarea terminada**, con el código de requisito que cubre.
- Una fase se cierra cuando pasan `npm test`, `npm run typecheck` y el recorrido de extremo a extremo de esa fase.

Tecnología: TypeScript, React 19, Vite, Hono, SQLite (`node:sqlite`), Vitest, Playwright, Electron, electron-builder.

## Fase 0 — Base, identidad y acceso

Resultado: la aplicación abre, se inicia sesión y se ve el esqueleto con la identidad del hotel.

- [x] 0.1 Proyecto: `package.json`, TypeScript, Vite, Vitest, scripts `dev`, `test`, `typecheck`, `build`.
- [x] 0.2 Base de datos: conexión, ejecutor de migraciones numeradas, esquema completo `001_esquema.sql`.
- [x] 0.3 Datos de ejemplo: 24 habitaciones, 6 tipos, tarifas, temporadas, turnos, monedas, productos, usuarios `admin` y `recepcion`.
- [x] 0.4 Servidor: aplicación Hono, manejo de errores, validación de entrada, registro de auditoría.
- [x] 0.5 Acceso (RNF-02): login, sesión, cierre de sesión, control de rol por ruta. Pruebas de API.
- [x] 0.6 Logo: recreación vectorial en bordó (corona de laurel, monograma, "Don Vicente", "HOTEL"), versiones completa, horizontal y de una tinta para el ticket.
- [x] 0.7 Sistema de diseño: tokens, tipografías incluidas, juego de iconos propio, componentes base (botón, campo, selector, tabla, diálogo, panel lateral, pestañas, etiqueta de estado, aviso).
- [x] 0.8 Esqueleto: pantalla de acceso, barra lateral, barra superior con turno de caja y usuario, rutas vacías por módulo.

## Fase 1 — Reglas de negocio con pruebas

Resultado: el dominio calcula todo lo que indica la sección 4 de los requisitos, cubierto por pruebas.

- [x] 1.1 `tarifas`: precio por tipo, personas y fecha; temporada reemplaza base; persona adicional; descuento por tipo de cliente (RF-09, RF-10, RF-12).
- [x] 1.2 `personas`: edad en una fecha, quién paga, validación de capacidad (RF-07, RF-18).
- [x] 1.3 `salida`: las cinco filas de la tabla 4.1 más los bordes exactos (10:00, 10:01, 17:00, 17:01) con parámetros distintos a los iniciales (RF-28).
- [x] 1.4 `cuenta`: generación de cargos por noche, personas adicionales desde su fecha de ingreso, cambio de habitación, desayunos, saldo con seña y pagos (RF-23, RF-24, RF-25, RF-37).
- [x] 1.5 `caja`: esperado, contado y diferencia por moneda; conversión por cotización; vuelto (RF-34, RF-35).
- [x] 1.6 `disponibilidad` y `estado`: superposición de fechas, reservas por tipo, estado derivado y ocupación por día (RF-08, RF-20, RF-21c).

## Fase 2 — Configuración y catálogos

Resultado: el administrador puede dejar el hotel cargado sin tocar código.

- [x] 2.1 Datos del hotel y del ticket, con logo (RF-01).
- [x] 2.2 Parámetros de negocio (RF-02) y turnos (RF-03).
- [x] 2.3 Monedas y cotización del día (RF-04).
- [x] 2.4 Tipos de habitación y habitaciones (RF-05, RF-06, RF-07).
- [x] 2.5 Tarifas base, recargo por persona adicional, temporadas, desayuno, tipos de cliente (RF-09 a RF-12).
- [x] 2.6 Productos (RF-31), objetos entregables, categorías de gasto.
- [x] 2.7 Usuarios y roles.

## Fase 3 — Operación diaria

Resultado: recepción trabaja un turno completo en el sistema.

- [x] 3.1 Tablero de habitaciones con estados y acciones rápidas (RF-08, RNF-04).
- [x] 3.2 Clientes: ficha, vehículos, acompañantes, lista negra con alerta, cumpleaños, historial (RF-13 a RF-18).
- [x] 3.3 Caja: apertura, movimientos por forma de pago, cierre con arqueo, reportes por turno, día y recepcionista (RF-32 a RF-36).
- [x] 3.4 Reservas: alta con seña, disponibilidad, cancelación (RF-19, RF-20).
- [x] 3.5 Calendario por habitación con ocupación diaria (RF-21a, RF-21b, RF-21c).
- [x] 3.6 Check-in directo y desde reserva, arrastrando la seña (RF-21, RF-22).
- [x] 3.7 Estadía: agregar personas, cambiar de habitación, desayunos, objetos, daños (RF-23 a RF-27).
- [x] 3.8 Consumos con pago en el momento o pendiente (RF-29, RF-30).
- [x] 3.9 Cuenta, ajuste de montos con motivo, cobros parciales y mixtos (RF-37, RF-38, RF-39).
- [x] 3.10 Check-out con desglose previo (RF-28) y comprobante.
- [x] 3.11 Recorrido de extremo a extremo: reserva con seña → check-in → consumo → persona adicional → check-out tardío → cobro mixto → cierre de caja.

## Fase 4 — Administración

- [x] 4.1 Inventario: artículos, entradas, salidas, stock y mínimo; baja automática por consumo de frigobar (RF-41).
- [x] 4.2 Gastos y reporte mensual por categoría (RF-42, RF-43).
- [x] 4.3 Análisis histórico por mes y año, desglose por concepto y forma de pago, comparación entre períodos, rankings (RF-44 a RF-47).
- [x] 4.4 Filtros por fechas y exportación a PDF y Excel (RF-48).
- [x] 4.5 Visor de auditoría (RNF-01).

## Fase 5 — Escritorio, impresión, respaldo y facturación

- [x] 5.1 Electron: ventana, arranque del servidor, ubicación de datos en la carpeta del usuario.
- [x] 5.2 Plantillas de impresión: ticket 80 mm y A4 (RNF-03); impresión silenciosa con impresora configurable.
- [x] 5.3 Respaldo diario automático y a pedido (RNF-05).
- [x] 5.4 Comprobantes: numeración, adaptadores `interno`, `simulador` y `http`, KuDE con CDC y QR (RF-40).
- [x] 5.5 Instalador de Windows generado por un flujo de GitHub Actions.
- [x] 5.6 Guía breve de instalación y primer uso.

## Trazabilidad

| Requisitos | Fase |
|---|---|
| RF-01 a RF-12, RF-31 | 2 |
| RF-08, RF-13 a RF-39 | 3 (reglas en 1) |
| RF-40 | 5 |
| RF-41 a RF-48 | 4 |
| RNF-01, RNF-02, RNF-06 | 0 (transversales) |
| RNF-03, RNF-05 | 5 |
| RNF-04 | 3 |
