# Hotel Don Vicente — Sistema de gestión hotelera

Aplicación de escritorio para la recepción y la administración del hotel: tablero de habitaciones, reservas, estadías, consumos, cobros, caja por turno, gastos, inventario, historial de clientes y análisis.

Funciona en una PC con Windows, sin internet, con la base de datos en la misma PC. Imprime en una impresora térmica de 80 mm y también en A4.

- Requisitos de origen: `Requerimientos_Sistema_Hotelero.docx` (30 de septiembre de 2026).
- Diseño: [`docs/superpowers/specs/2026-12-01-sistema-hotelero-design.md`](docs/superpowers/specs/2026-12-01-sistema-hotelero-design.md)
- Plan por fases: [`docs/superpowers/plans/2026-12-01-sistema-hotelero.md`](docs/superpowers/plans/2026-12-01-sistema-hotelero.md)

## Instalación en la PC del hotel

1. En GitHub, abrir la pestaña **Actions**, elegir **Instalador de Windows** y pulsar **Run workflow**. Al terminar, descargar el archivo `HotelDonVicente-Instalador` de la sección *Artifacts*.
2. Ejecutar el instalador en la PC de recepción. Crea el acceso directo "Hotel Don Vicente" en el escritorio.
3. Instalar la impresora térmica con el controlador del fabricante, como cualquier impresora de Windows.

El instalador no está firmado digitalmente, por lo que Windows puede mostrar el aviso de SmartScreen la primera vez. Se continúa con "Más información" y "Ejecutar de todas formas".

## Primer uso

| Usuario | Contraseña | Rol |
|---|---|---|
| `admin` | `admin123` | Administrador |
| `recepcion` | `recepcion123` | Recepcionista |

Antes de empezar a trabajar, como administrador:

1. **Configuración › Usuarios**: cambiar las dos contraseñas y crear un usuario por recepcionista.
2. **Configuración › Hotel y ticket**: razón social, RUC, dirección, teléfono y pie del ticket.
3. **Configuración › Impresión**: elegir la impresora térmica y probarla.
4. **Configuración › Habitaciones y Tarifas**: corregir los datos de ejemplo con los reales.
5. **Configuración › Reglas de negocio**: revisar horario de check-out, recargo por hora, hora de corte, edad de niños sin costo y precio del desayuno.

La base arranca con 24 habitaciones de ejemplo (3 plantas de 8), tarifas y productos. Todo se edita desde Configuración.

## Tareas frecuentes

| Para… | Dónde |
|---|---|
| Cambiar el número, el tipo o la planta de una habitación | **Tablero** › clic en la habitación › *Editar número y tipo* (administrador), o **Configuración › Habitaciones** |
| Cambiar los tipos de habitación y su capacidad | **Configuración › Tipos de habitación** |
| Definir el descuento de vendedores (monto fijo por noche o porcentaje) | **Configuración › Descuentos** |
| Aplicar un descuento a cualquier cliente | En el **check-in** (campo *Descuento*) o, con la estadía abierta, *Descuento › Aplicar* |
| Cargar el vehículo del huésped (chapa, modelo, color) | Después del check-in, con la estadía abierta: panel *Vehículo › Cargar*. También desde el tablero: habitación ocupada › *Cargar vehículo* |
| Sacar efectivo de la caja para depositarlo | **Caja** › *Retiro para el banco*. Queda en la pestaña *Retiros al banco*, con su boleta, y **no resta de la ganancia** |
| Copiar los datos a la factura del talonario | Al terminar el check-out, o desde la estadía: *Datos para la factura*. Trae cada valor en su columna (exentas, 5 %, 10 %), el total en letras y la liquidación del IVA |
| Corregir un gasto | **Gastos** › *Editar* en la fila |

Una instalación que ya está en uso conserva sus habitaciones y sus datos al actualizar: la base se adapta sola al abrir la versión nueva. Los datos de ejemplo de 8 habitaciones por planta solo se cargan en una base nueva.

## Dónde quedan los datos

| Qué | Dónde |
|---|---|
| Base de datos | `%APPDATA%\Hotel Don Vicente\datos\hotel.db` |
| Respaldos automáticos | `%APPDATA%\Hotel Don Vicente\respaldos\` |

Se hace un respaldo por día y se conservan los últimos 30. En **Configuración › Respaldo** se puede indicar una segunda carpeta (un disco externo o una carpeta sincronizada con la nube) y pedir un respaldo en el momento. Para restaurar, cerrar la aplicación y reemplazar `hotel.db` por la copia elegida.

## Facturación electrónica

El sistema emite por defecto un comprobante interno. En **Configuración › Facturación electrónica** se elige el proveedor:

- **Interno**: comprobante no fiscal, numerado.
- **Simulador**: devuelve un CDC y un QR de prueba para verificar el flujo y la impresión del KuDE.
- **HTTP**: envía el documento a la API del proveedor con la URL y la clave configuradas.

Para conectar un proveedor concreto se adapta un solo archivo, [`server/facturacion/proveedores.ts`](server/facturacion/proveedores.ts): allí se traduce el documento al formato de su API y se lee su respuesta (estado, CDC y QR). Si el envío falla, el comprobante queda pendiente y se reenvía desde la estadía sin volver a cobrar.

## Desarrollo

Requiere Node 22 o superior.

```bash
npm install
```

```bash
npm run demo
```

Carga unos 14 meses de operación simulada en `datos/hotel.db`, para ver el sistema con contenido.

```bash
npm run dev
```

Abre la interfaz en `http://localhost:5173` con la API en el puerto 4317.

| Comando | Qué hace |
|---|---|
| `npm test` | Pruebas de reglas de negocio y de la API |
| `npm run typecheck` | Verificación de tipos |
| `npm run build` | Compila la interfaz, el servidor y el proceso de escritorio en `dist/` |
| `npm run e2e` | Recorrido de un turno completo en un navegador real, sobre lo compilado |
| `npm run electron` | Abre la aplicación de escritorio con lo compilado |
| `npm run dist:win` | Genera el instalador de Windows en `release/` (ejecutar en Windows) |

### Estructura

```
electron/            ventana, impresión silenciosa, PDF, respaldo
server/
  db/                conexión, migraciones y datos iniciales
  domain/            reglas de negocio puras, con sus pruebas
  services/          casos de uso con transacciones
  routes/            API por módulo
  facturacion/       adaptadores de proveedor de factura electrónica
  pruebas/           pruebas de la API sobre base en memoria
src/
  design/            colores, tipografías, iconos y componentes
  modules/           una carpeta por módulo de la interfaz
shared/              tipos compartidos entre servidor e interfaz
e2e/                 recorrido en navegador y herramienta de capturas
scripts/             datos de demostración, compilación y generador del logo
```

### Convenciones

- Montos en guaraníes como enteros. Fechas y horas como texto ISO en hora local.
- Nada se borra: los registros se anulan con motivo y quedan en la auditoría.
- Toda regla de negocio nueva empieza por su prueba en `server/domain/`.
- Los cambios de esquema se agregan como una migración nueva en `server/db/migraciones.ts`; no se editan las ya publicadas.
