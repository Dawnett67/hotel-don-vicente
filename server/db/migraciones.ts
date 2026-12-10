/**
 * Migraciones numeradas. Nunca se edita una migración ya publicada:
 * los cambios de esquema se agregan como una entrada nueva al final.
 */
export interface Migracion {
  id: number;
  nombre: string;
  sql: string;
}

const ANULACION = `
  anulado INTEGER NOT NULL DEFAULT 0,
  anulado_motivo TEXT,
  anulado_por INTEGER REFERENCES usuarios(id),
  anulado_en TEXT`;

export const MIGRACIONES: Migracion[] = [
  {
    id: 1,
    nombre: 'esquema inicial',
    sql: `
-- ───────────────────────── Seguridad
CREATE TABLE usuarios (
  id INTEGER PRIMARY KEY,
  usuario TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('admin','recepcionista')),
  password_hash TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL
);

CREATE TABLE sesiones (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  creado_en TEXT NOT NULL,
  expira_en TEXT NOT NULL
);

CREATE TABLE auditoria (
  id INTEGER PRIMARY KEY,
  fecha TEXT NOT NULL,
  usuario_id INTEGER REFERENCES usuarios(id),
  caja_id INTEGER,
  accion TEXT NOT NULL,
  entidad TEXT NOT NULL,
  entidad_id TEXT,
  descripcion TEXT,
  valor_anterior TEXT,
  valor_nuevo TEXT,
  motivo TEXT
);
CREATE INDEX auditoria_fecha ON auditoria(fecha);
CREATE INDEX auditoria_entidad ON auditoria(entidad, entidad_id);

-- ───────────────────────── Configuración
CREATE TABLE config (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

CREATE TABLE turnos_config (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL,
  hora_inicio TEXT NOT NULL,
  hora_fin TEXT NOT NULL,
  orden INTEGER NOT NULL DEFAULT 0,
  activo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE monedas (
  codigo TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  simbolo TEXT NOT NULL,
  decimales INTEGER NOT NULL DEFAULT 0,
  es_base INTEGER NOT NULL DEFAULT 0,
  activa INTEGER NOT NULL DEFAULT 1,
  orden INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE cotizaciones (
  id INTEGER PRIMARY KEY,
  moneda TEXT NOT NULL REFERENCES monedas(codigo),
  fecha TEXT NOT NULL,
  valor REAL NOT NULL CHECK (valor > 0),
  usuario_id INTEGER REFERENCES usuarios(id),
  creado_en TEXT NOT NULL,
  UNIQUE (moneda, fecha)
);

-- ───────────────────────── Habitaciones
CREATE TABLE tipos_habitacion (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
  capacidad_min INTEGER NOT NULL DEFAULT 1,
  capacidad_max INTEGER NOT NULL,
  descripcion TEXT,
  orden INTEGER NOT NULL DEFAULT 0,
  activo INTEGER NOT NULL DEFAULT 1,
  CHECK (capacidad_min >= 1 AND capacidad_max >= capacidad_min)
);

CREATE TABLE habitaciones (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL UNIQUE,
  tipo_id INTEGER NOT NULL REFERENCES tipos_habitacion(id),
  piso TEXT,
  capacidad_min INTEGER NOT NULL DEFAULT 1,
  capacidad_max INTEGER NOT NULL,
  camas TEXT,
  estado TEXT NOT NULL DEFAULT 'libre' CHECK (estado IN ('libre','limpieza','fuera_servicio')),
  estado_nota TEXT,
  orden INTEGER NOT NULL DEFAULT 0,
  activo INTEGER NOT NULL DEFAULT 1,
  CHECK (capacidad_min >= 1 AND capacidad_max >= capacidad_min)
);

-- ───────────────────────── Tarifas
CREATE TABLE temporadas (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL,
  fecha_inicio TEXT NOT NULL,
  fecha_fin TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1,
  CHECK (fecha_fin >= fecha_inicio)
);

CREATE TABLE tarifas (
  id INTEGER PRIMARY KEY,
  tipo_id INTEGER NOT NULL REFERENCES tipos_habitacion(id),
  temporada_id INTEGER REFERENCES temporadas(id),
  personas INTEGER NOT NULL CHECK (personas >= 1),
  precio INTEGER NOT NULL CHECK (precio >= 0)
);
CREATE UNIQUE INDEX tarifas_unica ON tarifas(tipo_id, IFNULL(temporada_id, 0), personas);

CREATE TABLE tarifas_adicional (
  id INTEGER PRIMARY KEY,
  tipo_id INTEGER NOT NULL REFERENCES tipos_habitacion(id),
  temporada_id INTEGER REFERENCES temporadas(id),
  precio INTEGER NOT NULL CHECK (precio >= 0)
);
CREATE UNIQUE INDEX tarifas_adicional_unica ON tarifas_adicional(tipo_id, IFNULL(temporada_id, 0));

CREATE TABLE tipos_cliente (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
  descuento_pct REAL NOT NULL DEFAULT 0 CHECK (descuento_pct >= 0 AND descuento_pct <= 100),
  activo INTEGER NOT NULL DEFAULT 1
);

-- ───────────────────────── Clientes
CREATE TABLE clientes (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL,
  apellido TEXT NOT NULL DEFAULT '',
  documento TEXT,
  telefono TEXT,
  fecha_nacimiento TEXT,
  email TEXT,
  ruc TEXT,
  razon_social TEXT,
  tipo_cliente_id INTEGER REFERENCES tipos_cliente(id),
  observaciones TEXT,
  no_deseado INTEGER NOT NULL DEFAULT 0,
  no_deseado_motivo TEXT,
  no_deseado_en TEXT,
  no_deseado_por INTEGER REFERENCES usuarios(id),
  creado_en TEXT NOT NULL,
  creado_por INTEGER REFERENCES usuarios(id),
  ${ANULACION}
);
CREATE UNIQUE INDEX clientes_documento ON clientes(documento) WHERE documento IS NOT NULL AND anulado = 0;
CREATE INDEX clientes_nombre ON clientes(apellido, nombre);

CREATE TABLE vehiculos (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  chapa TEXT NOT NULL,
  modelo TEXT,
  color TEXT,
  creado_en TEXT NOT NULL,
  ${ANULACION}
);
CREATE INDEX vehiculos_cliente ON vehiculos(cliente_id);

CREATE TABLE cliente_notas (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  estadia_id INTEGER,
  fecha TEXT NOT NULL,
  usuario_id INTEGER REFERENCES usuarios(id),
  texto TEXT NOT NULL,
  ${ANULACION}
);
CREATE INDEX cliente_notas_cliente ON cliente_notas(cliente_id);

-- ───────────────────────── Reservas
CREATE TABLE reservas (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  tipo_id INTEGER NOT NULL REFERENCES tipos_habitacion(id),
  habitacion_id INTEGER REFERENCES habitaciones(id),
  fecha_entrada TEXT NOT NULL,
  fecha_salida TEXT NOT NULL,
  personas INTEGER NOT NULL CHECK (personas >= 1),
  ninos INTEGER NOT NULL DEFAULT 0,
  con_desayuno INTEGER NOT NULL DEFAULT 0,
  monto_estimado INTEGER NOT NULL DEFAULT 0,
  observaciones TEXT,
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','checkin','cancelada','no_show')),
  estadia_id INTEGER,
  creado_en TEXT NOT NULL,
  creado_por INTEGER REFERENCES usuarios(id),
  cancelada_en TEXT,
  cancelada_por INTEGER REFERENCES usuarios(id),
  cancelada_motivo TEXT,
  CHECK (fecha_salida > fecha_entrada)
);
CREATE INDEX reservas_fechas ON reservas(fecha_entrada, fecha_salida);
CREATE INDEX reservas_cliente ON reservas(cliente_id);

-- ───────────────────────── Estadías
CREATE TABLE estadias (
  id INTEGER PRIMARY KEY,
  reserva_id INTEGER REFERENCES reservas(id),
  habitacion_id INTEGER NOT NULL REFERENCES habitaciones(id),
  titular_id INTEGER NOT NULL REFERENCES clientes(id),
  vehiculo_id INTEGER REFERENCES vehiculos(id),
  entrada TEXT NOT NULL,
  salida_prevista TEXT NOT NULL,
  salida TEXT,
  personas_base INTEGER NOT NULL CHECK (personas_base >= 1),
  descuento_pct REAL NOT NULL DEFAULT 0,
  descuento_motivo TEXT,
  observaciones TEXT,
  estado TEXT NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa','finalizada','anulada')),
  creado_en TEXT NOT NULL,
  creado_por INTEGER REFERENCES usuarios(id),
  caja_id INTEGER,
  cerrado_por INTEGER REFERENCES usuarios(id),
  anulado_motivo TEXT,
  anulado_por INTEGER REFERENCES usuarios(id),
  anulado_en TEXT
);
CREATE INDEX estadias_estado ON estadias(estado);
CREATE INDEX estadias_habitacion ON estadias(habitacion_id);
CREATE INDEX estadias_titular ON estadias(titular_id);
CREATE INDEX estadias_fechas ON estadias(entrada, salida);

CREATE TABLE estadia_huespedes (
  id INTEGER PRIMARY KEY,
  estadia_id INTEGER NOT NULL REFERENCES estadias(id),
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  es_titular INTEGER NOT NULL DEFAULT 0,
  desde TEXT NOT NULL,
  hasta TEXT,
  creado_por INTEGER REFERENCES usuarios(id),
  ${ANULACION}
);
CREATE INDEX estadia_huespedes_estadia ON estadia_huespedes(estadia_id);
CREATE INDEX estadia_huespedes_cliente ON estadia_huespedes(cliente_id);

CREATE TABLE estadia_habitaciones (
  id INTEGER PRIMARY KEY,
  estadia_id INTEGER NOT NULL REFERENCES estadias(id),
  habitacion_id INTEGER NOT NULL REFERENCES habitaciones(id),
  tipo_id INTEGER NOT NULL REFERENCES tipos_habitacion(id),
  desde TEXT NOT NULL,
  hasta TEXT,
  motivo TEXT,
  usuario_id INTEGER REFERENCES usuarios(id)
);
CREATE INDEX estadia_habitaciones_estadia ON estadia_habitaciones(estadia_id);
CREATE INDEX estadia_habitaciones_hab ON estadia_habitaciones(habitacion_id);

CREATE TABLE estadia_desayunos (
  id INTEGER PRIMARY KEY,
  estadia_id INTEGER NOT NULL REFERENCES estadias(id),
  fecha TEXT NOT NULL,
  cantidad INTEGER NOT NULL CHECK (cantidad >= 0),
  UNIQUE (estadia_id, fecha)
);

CREATE TABLE objetos_catalogo (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
  activo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE estadia_objetos (
  id INTEGER PRIMARY KEY,
  estadia_id INTEGER NOT NULL REFERENCES estadias(id),
  objeto TEXT NOT NULL,
  cantidad INTEGER NOT NULL DEFAULT 1 CHECK (cantidad >= 1),
  entregado_en TEXT NOT NULL,
  entregado_por INTEGER REFERENCES usuarios(id),
  devuelto_cantidad INTEGER NOT NULL DEFAULT 0,
  devuelto_en TEXT,
  devuelto_por INTEGER REFERENCES usuarios(id),
  observacion TEXT,
  ${ANULACION}
);
CREATE INDEX estadia_objetos_estadia ON estadia_objetos(estadia_id);

-- ───────────────────────── Productos y cuenta
CREATE TABLE productos (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL,
  categoria TEXT NOT NULL DEFAULT 'Frigobar',
  precio INTEGER NOT NULL CHECK (precio >= 0),
  iva INTEGER NOT NULL DEFAULT 10 CHECK (iva IN (0, 5, 10)),
  articulo_id INTEGER,
  orden INTEGER NOT NULL DEFAULT 0,
  activo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE cargos (
  id INTEGER PRIMARY KEY,
  estadia_id INTEGER NOT NULL REFERENCES estadias(id),
  concepto TEXT NOT NULL CHECK (concepto IN
    ('alojamiento','persona_adicional','desayuno','hora_extra','dia_adicional','consumo','dano','ajuste')),
  clave TEXT,
  fecha TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  cantidad REAL NOT NULL DEFAULT 1,
  precio_unitario INTEGER NOT NULL DEFAULT 0,
  monto_calculado INTEGER NOT NULL,
  monto_final INTEGER NOT NULL,
  ajustado INTEGER NOT NULL DEFAULT 0,
  ajuste_motivo TEXT,
  ajuste_por INTEGER REFERENCES usuarios(id),
  ajuste_en TEXT,
  detalle TEXT,
  iva INTEGER NOT NULL DEFAULT 10,
  producto_id INTEGER REFERENCES productos(id),
  habitacion_id INTEGER REFERENCES habitaciones(id),
  pagado_movimiento_id INTEGER,
  creado_en TEXT NOT NULL,
  creado_por INTEGER REFERENCES usuarios(id),
  caja_id INTEGER,
  ${ANULACION}
);
CREATE INDEX cargos_estadia ON cargos(estadia_id);
CREATE UNIQUE INDEX cargos_clave ON cargos(estadia_id, clave) WHERE clave IS NOT NULL AND anulado = 0;
CREATE INDEX cargos_fecha ON cargos(fecha);

-- ───────────────────────── Caja
CREATE TABLE cajas (
  id INTEGER PRIMARY KEY,
  turno_id INTEGER REFERENCES turnos_config(id),
  turno_nombre TEXT NOT NULL,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  abierta_en TEXT NOT NULL,
  cerrada_en TEXT,
  cerrada_por INTEGER REFERENCES usuarios(id),
  observaciones TEXT
);
CREATE INDEX cajas_abierta ON cajas(abierta_en);

CREATE TABLE caja_arqueos (
  id INTEGER PRIMARY KEY,
  caja_id INTEGER NOT NULL REFERENCES cajas(id),
  moneda TEXT NOT NULL REFERENCES monedas(codigo),
  inicial REAL NOT NULL DEFAULT 0,
  esperado REAL,
  contado REAL,
  diferencia REAL,
  cotizacion REAL,
  UNIQUE (caja_id, moneda)
);

CREATE TABLE movimientos (
  id INTEGER PRIMARY KEY,
  caja_id INTEGER NOT NULL REFERENCES cajas(id),
  fecha TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('ingreso','egreso')),
  concepto TEXT NOT NULL CHECK (concepto IN
    ('cobro_estadia','sena','vuelto','devolucion','gasto','retiro','aporte','otro')),
  forma_pago TEXT NOT NULL CHECK (forma_pago IN ('efectivo','transferencia','qr','tarjeta')),
  moneda TEXT NOT NULL REFERENCES monedas(codigo),
  monto REAL NOT NULL CHECK (monto > 0),
  cotizacion REAL NOT NULL DEFAULT 1,
  monto_gs INTEGER NOT NULL,
  descripcion TEXT,
  referencia TEXT,
  estadia_id INTEGER REFERENCES estadias(id),
  reserva_id INTEGER REFERENCES reservas(id),
  gasto_id INTEGER,
  grupo TEXT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  ${ANULACION}
);
CREATE INDEX movimientos_caja ON movimientos(caja_id);
CREATE INDEX movimientos_estadia ON movimientos(estadia_id);
CREATE INDEX movimientos_reserva ON movimientos(reserva_id);
CREATE INDEX movimientos_fecha ON movimientos(fecha);

-- ───────────────────────── Gastos
CREATE TABLE categorias_gasto (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
  activo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE gastos (
  id INTEGER PRIMARY KEY,
  fecha TEXT NOT NULL,
  categoria_id INTEGER NOT NULL REFERENCES categorias_gasto(id),
  monto INTEGER NOT NULL CHECK (monto > 0),
  descripcion TEXT NOT NULL,
  proveedor TEXT,
  forma_pago TEXT NOT NULL DEFAULT 'efectivo' CHECK (forma_pago IN ('efectivo','transferencia','qr','tarjeta')),
  de_caja INTEGER NOT NULL DEFAULT 0,
  movimiento_id INTEGER,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  creado_en TEXT NOT NULL,
  ${ANULACION}
);
CREATE INDEX gastos_fecha ON gastos(fecha);

-- ───────────────────────── Inventario
CREATE TABLE articulos (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL,
  categoria TEXT NOT NULL DEFAULT 'Limpieza',
  unidad TEXT NOT NULL DEFAULT 'unidad',
  stock_minimo REAL NOT NULL DEFAULT 0,
  activo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE movimientos_stock (
  id INTEGER PRIMARY KEY,
  articulo_id INTEGER NOT NULL REFERENCES articulos(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('entrada','salida','ajuste')),
  cantidad REAL NOT NULL,
  costo_unitario INTEGER,
  motivo TEXT,
  fecha TEXT NOT NULL,
  usuario_id INTEGER REFERENCES usuarios(id),
  cargo_id INTEGER,
  ${ANULACION}
);
CREATE INDEX movimientos_stock_articulo ON movimientos_stock(articulo_id);

-- ───────────────────────── Comprobantes
CREATE TABLE comprobantes (
  id INTEGER PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('interno','factura')),
  numero TEXT NOT NULL,
  estadia_id INTEGER REFERENCES estadias(id),
  reserva_id INTEGER REFERENCES reservas(id),
  fecha TEXT NOT NULL,
  receptor_nombre TEXT NOT NULL,
  receptor_documento TEXT,
  total INTEGER NOT NULL,
  documento TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'emitido' CHECK (estado IN ('emitido','pendiente_envio','aprobado','rechazado')),
  proveedor TEXT NOT NULL DEFAULT 'interno',
  cdc TEXT,
  qr TEXT,
  respuesta TEXT,
  usuario_id INTEGER REFERENCES usuarios(id),
  caja_id INTEGER,
  ${ANULACION}
);
CREATE INDEX comprobantes_estadia ON comprobantes(estadia_id);
CREATE INDEX comprobantes_fecha ON comprobantes(fecha);
`,
  },
  {
    id: 2,
    nombre: 'descuento por monto fijo y descuento elegido por estadía',
    sql: `
-- El descuento puede ser un porcentaje (descuento_pct) o un monto fijo por noche (descuento_monto).
ALTER TABLE tipos_cliente ADD COLUMN descuento_modo TEXT NOT NULL DEFAULT 'porcentaje' CHECK (descuento_modo IN ('porcentaje','monto'));
ALTER TABLE tipos_cliente ADD COLUMN descuento_monto INTEGER NOT NULL DEFAULT 0 CHECK (descuento_monto >= 0);
ALTER TABLE estadias ADD COLUMN descuento_modo TEXT NOT NULL DEFAULT 'porcentaje';
ALTER TABLE estadias ADD COLUMN descuento_monto INTEGER NOT NULL DEFAULT 0;
ALTER TABLE estadias ADD COLUMN descuento_tipo_id INTEGER REFERENCES tipos_cliente(id);

-- Instalaciones ya en uso: se quita "Particular" (no descontaba nada) y el descuento queda para vendedores.
-- Los tipos que algún cliente todavía usa no se tocan; el administrador decide desde Configuración.
UPDATE clientes SET tipo_cliente_id = NULL
 WHERE tipo_cliente_id IN (SELECT id FROM tipos_cliente WHERE nombre = 'Particular' AND descuento_pct = 0);
UPDATE tipos_cliente SET activo = 0
 WHERE nombre IN ('Particular', 'Frecuente', 'Empresa')
   AND id NOT IN (SELECT tipo_cliente_id FROM clientes WHERE tipo_cliente_id IS NOT NULL);
INSERT INTO tipos_cliente (nombre, descuento_pct, descuento_modo, descuento_monto)
 SELECT 'Vendedor', 0, 'monto', 20000
  WHERE EXISTS (SELECT 1 FROM usuarios) AND NOT EXISTS (SELECT 1 FROM tipos_cliente WHERE nombre = 'Vendedor');
`,
  },
];
