# Plan de desarrollo — Sistema de Gestión Hotelera Don Vicente

1 de diciembre de 2026 · Diseño de referencia: `docs/superpowers/specs/2026-12-01-sistema-hotelero-design.md`

## Forma de trabajo

- **Pruebas primero** en las reglas de negocio: se escribe la prueba, se la ve fallar, se programa lo mínimo para que pase.
- **Pruebas de API** contra una base en memoria para cada caso de uso (check-in, cobro, cierre de caja…).
- **Verificación visual**: cada pantalla se abre en un navegador real y se revisa con capturas antes de darla por terminada.
- **Un commit por tarea terminada**, con el código de requisito que cubre.
- Una fase se cierra cuando pasan `npm test`, `npm run typecheck` y el recorrido de extremo a extremo de esa fase.

Tecnología: TypeScript, React 19, Vite, Hono, SQLite (`node:sqlite`), Vitest, Playwright, Electron, electron-builder.

## Fase 0 — Base, identidad y acceso

Resultado: la aplicación abre, se inicia sesión y se ve el esqueleto con la identidad del hotel.

- [ ] 0.1 Proyecto: `package.json`, TypeScript, Vite, Vitest, scripts `dev`, `test`, `typecheck`, `build`.
- [ ] 0.2 Base de datos: conexión, ejecutor de migraciones numeradas, esquema completo `001_esquema.sql`.
- [ ] 0.3 Datos de ejemplo: 24 habitaciones, 6 tipos, tarifas, temporadas, turnos, monedas, productos, usuarios `admin` y `recepcion`.
- [ ] 0.4 Servidor: aplicación Hono, manejo de errores, validación de entrada, registro de auditoría.
- [ ] 0.5 Acceso (RNF-02): login, sesión, cierre de sesión, control de rol por ruta. Pruebas de API.
- [ ] 0.6 Logo: recreación vectorial en bordó (corona de laurel, monograma, "Don Vicente", "HOTEL"), versiones completa, horizontal y de una tinta para el ticket.
- [ ] 0.7 Sistema de diseño: tokens, tipografías incluidas, juego de iconos propio, componentes base (botón, campo, selector, tabla, diálogo, panel lateral, pestañas, etiqueta de estado, aviso).
- [ ] 0.8 Esqueleto: pantalla de acceso, barra lateral, barra superior con turno de caja y usuario, rutas vacías por módulo.

## Fase 1 — Reglas de negocio con pruebas

Resultado: el dominio calcula todo lo que indica la sección 4 de los requisitos, cubierto por pruebas.

- [ ] 1.1 `tarifas`: precio por tipo, personas y fecha; temporada reemplaza base; persona adicional; descuento por tipo de cliente (RF-09, RF-10, RF-12).
- [ ] 1.2 `personas`: edad en una fecha, quién paga, validación de capacidad (RF-07, RF-18).
- [ ] 1.3 `salida`: las cinco filas de la tabla 4.1 más los bordes exactos (10:00, 10:01, 17:00, 17:01) con parámetros distintos a los iniciales (RF-28).
- [ ] 1.4 `cuenta`: generación de cargos por noche, personas adicionales desde su fecha de ingreso, cambio de habitación, desayunos, saldo con seña y pagos (RF-23, RF-24, RF-25, RF-37).
- [ ] 1.5 `caja`: esperado, contado y diferencia por moneda; conversión por cotización; vuelto (RF-34, RF-35).
- [ ] 1.6 `disponibilidad` y `estado`: superposición de fechas, reservas por tipo, estado derivado y ocupación por día (RF-08, RF-20, RF-21c).

## Fase 2 — Configuración y catálogos

Resultado: el administrador puede dejar el hotel cargado sin tocar código.

- [ ] 2.1 Datos del hotel y del ticket, con logo (RF-01).
- [ ] 2.2 Parámetros de negocio (RF-02) y turnos (RF-03).
- [ ] 2.3 Monedas y cotización del día (RF-04).
- [ ] 2.4 Tipos de habitación y habitaciones (RF-05, RF-06, RF-07).
- [ ] 2.5 Tarifas base, recargo por persona adicional, temporadas, desayuno, tipos de cliente (RF-09 a RF-12).
- [ ] 2.6 Productos (RF-31), objetos entregables, categorías de gasto.
- [ ] 2.7 Usuarios y roles.

## Fase 3 — Operación diaria

Resultado: recepción trabaja un turno completo en el sistema.

- [ ] 3.1 Tablero de habitaciones con estados y acciones rápidas (RF-08, RNF-04).
- [ ] 3.2 Clientes: ficha, vehículos, acompañantes, lista negra con alerta, cumpleaños, historial (RF-13 a RF-18).
- [ ] 3.3 Caja: apertura, movimientos por forma de pago, cierre con arqueo, reportes por turno, día y recepcionista (RF-32 a RF-36).
- [ ] 3.4 Reservas: alta con seña, disponibilidad, cancelación (RF-19, RF-20).
- [ ] 3.5 Calendario por habitación con ocupación diaria (RF-21a, RF-21b, RF-21c).
- [ ] 3.6 Check-in directo y desde reserva, arrastrando la seña (RF-21, RF-22).
- [ ] 3.7 Estadía: agregar personas, cambiar de habitación, desayunos, objetos, daños (RF-23 a RF-27).
- [ ] 3.8 Consumos con pago en el momento o pendiente (RF-29, RF-30).
- [ ] 3.9 Cuenta, ajuste de montos con motivo, cobros parciales y mixtos (RF-37, RF-38, RF-39).
- [ ] 3.10 Check-out con desglose previo (RF-28) y comprobante.
- [ ] 3.11 Recorrido de extremo a extremo: reserva con seña → check-in → consumo → persona adicional → check-out tardío → cobro mixto → cierre de caja.

## Fase 4 — Administración

- [ ] 4.1 Inventario: artículos, entradas, salidas, stock y mínimo; baja automática por consumo de frigobar (RF-41).
- [ ] 4.2 Gastos y reporte mensual por categoría (RF-42, RF-43).
- [ ] 4.3 Análisis histórico por mes y año, desglose por concepto y forma de pago, comparación entre períodos, rankings (RF-44 a RF-47).
- [ ] 4.4 Filtros por fechas y exportación a PDF y Excel (RF-48).
- [ ] 4.5 Visor de auditoría (RNF-01).

## Fase 5 — Escritorio, impresión, respaldo y facturación

- [ ] 5.1 Electron: ventana, arranque del servidor, ubicación de datos en la carpeta del usuario.
- [ ] 5.2 Plantillas de impresión: ticket 80 mm y A4 (RNF-03); impresión silenciosa con impresora configurable.
- [ ] 5.3 Respaldo diario automático y a pedido (RNF-05).
- [ ] 5.4 Comprobantes: numeración, adaptadores `interno`, `simulador` y `http`, KuDE con CDC y QR (RF-40).
- [ ] 5.5 Instalador de Windows generado por un flujo de GitHub Actions.
- [ ] 5.6 Guía breve de instalación y primer uso.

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
