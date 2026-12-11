import { randomBytes } from 'node:crypto';
import { descuentoDe, textoDescuento, type ConceptoCargo, type Descuento, type FormaPago, type ModoDescuento } from '../../shared/tipos';
import { MONEDA_BASE } from '../domain/caja';
import { calcularCargos, reconciliarCargos, resumenCuenta, type DatosEstadia, type ResumenCuenta } from '../domain/cuenta';
import { cuposPorTipo, type Ocupacion } from '../domain/disponibilidad';
import { rangoFechas, soloFecha, sumarDias } from '../domain/fechas';
import { contarPersonas, validarCapacidad } from '../domain/personas';
import type { Ctx } from '../nucleo/contexto';
import { conflicto, invalido, noEncontrado } from '../nucleo/errores';
import { registrarMovimiento, type Movimiento } from './caja';
import { alertarNoDeseado, guardarVehiculo } from './clientes';
import { crearComprobante } from './comprobantes';
import { cargarTarifario } from './tarifas';

export interface Estadia {
  id: number;
  reserva_id: number | null;
  habitacion_id: number;
  titular_id: number;
  vehiculo_id: number | null;
  entrada: string;
  salida_prevista: string;
  salida: string | null;
  personas_base: number;
  /** Porcentaje de descuento, si `descuento_modo` es 'porcentaje'. */
  descuento_pct: number;
  descuento_modo: ModoDescuento;
  /** Guaraníes por noche, si `descuento_modo` es 'monto'. */
  descuento_monto: number;
  /** Descuento configurado que se aplicó (Configuración › Descuentos). Nulo si es uno puntual o no hay. */
  descuento_tipo_id: number | null;
  descuento_motivo: string | null;
  observaciones: string | null;
  estado: 'activa' | 'finalizada' | 'anulada';
}

/**
 * Descuento que se pide para una estadía:
 *  - `{ tipo_id }`: uno de los configurados, que cualquier usuario puede aplicar a cualquier cliente;
 *  - `{ modo, valor, motivo }`: uno puntual, solo administrador;
 *  - `null`: sin descuento.
 */
export type DescuentoEntrada = { tipo_id: number } | { modo: ModoDescuento; valor: number; motivo: string } | null;

interface DescuentoResuelto {
  descuento_pct: number;
  descuento_modo: ModoDescuento;
  descuento_monto: number;
  descuento_tipo_id: number | null;
  descuento_motivo: string | null;
}

const SIN_DESCUENTO: DescuentoResuelto = { descuento_pct: 0, descuento_modo: 'porcentaje', descuento_monto: 0, descuento_tipo_id: null, descuento_motivo: null };

function columnasDe(d: Descuento | null, tipoId: number | null, motivo: string | null): DescuentoResuelto {
  if (!d) return SIN_DESCUENTO;
  return {
    descuento_pct: d.modo === 'porcentaje' ? d.valor : 0,
    descuento_modo: d.modo,
    descuento_monto: d.modo === 'monto' ? Math.round(d.valor) : 0,
    descuento_tipo_id: tipoId,
    descuento_motivo: motivo,
  };
}

/** Valida el descuento pedido y lo traduce a las columnas de la estadía. `undefined` usa el del tipo de cliente del titular. */
function resolverDescuento(ctx: Ctx, entrada: DescuentoEntrada | undefined, titularId: number): DescuentoResuelto {
  if (entrada === null) return SIN_DESCUENTO;
  if (entrada === undefined) {
    const tipo = ctx.db.get<{ id: number; nombre: string; descuento_modo: string; descuento_pct: number; descuento_monto: number }>(
      `SELECT tc.id, tc.nombre, tc.descuento_modo, tc.descuento_pct, tc.descuento_monto
       FROM clientes c JOIN tipos_cliente tc ON tc.id = c.tipo_cliente_id AND tc.activo = 1 WHERE c.id = ?`,
      titularId,
    );
    return tipo ? columnasDe(descuentoDe(tipo), tipo.id, tipo.nombre) : SIN_DESCUENTO;
  }
  if ('tipo_id' in entrada) {
    const tipo = ctx.db.get<{ id: number; nombre: string; activo: number; descuento_modo: string; descuento_pct: number; descuento_monto: number }>(
      'SELECT id, nombre, activo, descuento_modo, descuento_pct, descuento_monto FROM tipos_cliente WHERE id = ?',
      entrada.tipo_id,
    );
    if (!tipo || !tipo.activo) throw noEncontrado('El descuento');
    return columnasDe(descuentoDe(tipo), tipo.id, tipo.nombre);
  }
  // Un descuento que no está en la lista configurada lo decide el administrador
  ctx.exigirAdmin();
  if (!entrada.motivo?.trim()) throw invalido('Indique el motivo del descuento');
  if (!(entrada.valor > 0)) throw invalido('El descuento debe ser mayor a cero');
  if (entrada.modo === 'porcentaje' && entrada.valor > 100) throw invalido('El porcentaje no puede superar el 100 %');
  if (entrada.modo === 'monto' && !Number.isInteger(entrada.valor)) throw invalido('El monto debe ser un número entero de guaraníes');
  return columnasDe({ modo: entrada.modo, valor: entrada.valor }, null, entrada.motivo.trim());
}

export interface Cargo {
  id: number;
  estadia_id: number;
  concepto: ConceptoCargo;
  clave: string | null;
  fecha: string;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  monto_calculado: number;
  monto_final: number;
  ajustado: number;
  ajuste_motivo: string | null;
  iva: number;
  producto_id: number | null;
  habitacion_id: number | null;
  pagado_movimiento_id: number | null;
  anulado: number;
}

export interface PagoEntrada {
  forma_pago: FormaPago;
  moneda?: string;
  monto: number;
  referencia?: string | null;
}

interface Habitacion {
  id: number;
  numero: string;
  tipo_id: number;
  capacidad_max: number;
  estado: 'libre' | 'limpieza' | 'fuera_servicio';
  activo: number;
}

export function obtenerEstadia(ctx: Ctx, id: number): Estadia {
  const e = ctx.db.get<Estadia>('SELECT * FROM estadias WHERE id = ?', id);
  if (!e) throw noEncontrado('La estadía');
  return e;
}

function exigirActiva(ctx: Ctx, id: number): Estadia {
  const e = obtenerEstadia(ctx, id);
  if (e.estado !== 'activa') throw conflicto('La estadía ya está cerrada');
  return e;
}

function obtenerHabitacion(ctx: Ctx, id: number): Habitacion {
  const h = ctx.db.get<Habitacion>('SELECT id, numero, tipo_id, capacidad_max, estado, activo FROM habitaciones WHERE id = ?', id);
  if (!h || !h.activo) throw noEncontrado('La habitación');
  return h;
}

/** Estadías activas y reservas pendientes como bloqueos de fechas, para validar disponibilidad. */
export function cargarOcupaciones(ctx: Ctx): Ocupacion[] {
  const hoy = ctx.hoy();
  const estadias = ctx.db.all<Ocupacion & { salida_prevista: string }>(
    `SELECT 'estadia' AS clase, e.id, e.habitacion_id, h.tipo_id, substr(e.entrada, 1, 10) AS desde, e.salida_prevista,
            (SELECT COUNT(*) FROM estadia_huespedes eh WHERE eh.estadia_id = e.id AND eh.anulado = 0 AND eh.hasta IS NULL) AS personas
     FROM estadias e JOIN habitaciones h ON h.id = e.habitacion_id WHERE e.estado = 'activa'`,
  );
  const reservas = ctx.db.all<Ocupacion>(
    `SELECT 'reserva' AS clase, id, habitacion_id, tipo_id, fecha_entrada AS desde, fecha_salida AS hasta, personas + ninos AS personas
     FROM reservas WHERE estado = 'pendiente' AND fecha_salida > ?`,
    hoy,
  );
  return [
    // una estadía que pasó su salida prevista sigue ocupando hasta mañana
    ...estadias.map((e) => ({ ...e, hasta: e.salida_prevista > hoy ? e.salida_prevista : sumarDias(hoy, 1) })),
    ...reservas,
  ];
}

// ───────────────────────── Cuenta

function cargarHechos(ctx: Ctx, e: Estadia): DatosEstadia {
  const hoy = ctx.hoy();
  const fin = e.salida ? soloFecha(e.salida) : e.salida_prevista > hoy ? e.salida_prevista : hoy;
  const entrada = soloFecha(e.entrada);
  return {
    entrada: e.entrada,
    fin,
    salida: e.salida,
    personas_base: e.personas_base,
    descuento: descuentoDe(e),
    huespedes: ctx.db.all(
      `SELECT eh.cliente_id, c.fecha_nacimiento, eh.desde, eh.hasta
       FROM estadia_huespedes eh JOIN clientes c ON c.id = eh.cliente_id
       WHERE eh.estadia_id = ? AND eh.anulado = 0`,
      e.id,
    ),
    habitaciones: ctx.db.all(
      `SELECT eh.habitacion_id, h.numero, eh.tipo_id, t.nombre AS tipo_nombre, eh.desde, eh.hasta
       FROM estadia_habitaciones eh JOIN habitaciones h ON h.id = eh.habitacion_id JOIN tipos_habitacion t ON t.id = eh.tipo_id
       WHERE eh.estadia_id = ? ORDER BY eh.desde, eh.id`,
      e.id,
    ),
    desayunos: ctx.db
      .all<{ fecha: string; cantidad: number }>('SELECT fecha, cantidad FROM estadia_desayunos WHERE estadia_id = ?', e.id)
      .filter((d) => d.fecha >= entrada && d.fecha <= fin),
  };
}

/** Recalcula los cargos automáticos y deja la tabla `cargos` al día. Es idempotente. */
export function sincronizarCargos(ctx: Ctx, estadiaId: number): void {
  const e = obtenerEstadia(ctx, estadiaId);
  if (e.estado === 'anulada') return;
  const negocio = ctx.config('negocio');
  const calculados = calcularCargos(cargarHechos(ctx, e), cargarTarifario(ctx.db), negocio);
  const guardados = ctx.db.all<{ id: number; clave: string; firma: string | null; monto_calculado: number }>(
    'SELECT id, clave, detalle AS firma, monto_calculado FROM cargos WHERE estadia_id = ? AND clave IS NOT NULL AND anulado = 0',
    estadiaId,
  );
  const r = reconciliarCargos(guardados, calculados);
  const ahora = ctx.ahora();
  const iva = (concepto: ConceptoCargo) => (concepto === 'desayuno' ? 10 : negocio.iva_alojamiento);

  for (const c of r.insertar) {
    ctx.db.insertar('cargos', {
      estadia_id: estadiaId,
      concepto: c.concepto,
      clave: c.clave,
      fecha: c.fecha,
      descripcion: c.descripcion,
      cantidad: c.cantidad,
      precio_unitario: c.precio_unitario,
      monto_calculado: c.monto,
      monto_final: c.monto,
      detalle: c.firma,
      iva: iva(c.concepto),
      habitacion_id: c.habitacion_id,
      creado_en: ahora,
      creado_por: ctx.usuario.id,
      caja_id: ctx.caja()?.id ?? null,
    });
  }
  for (const { id, cargo } of r.actualizar) {
    ctx.db.run(
      `UPDATE cargos SET fecha = ?, descripcion = ?, cantidad = ?, precio_unitario = ?, monto_calculado = ?, detalle = ?, habitacion_id = ?,
         monto_final = CASE WHEN ajustado = 1 THEN monto_final ELSE ? END
       WHERE id = ?`,
      cargo.fecha,
      cargo.descripcion,
      cargo.cantidad,
      cargo.precio_unitario,
      cargo.monto,
      cargo.firma,
      cargo.habitacion_id,
      cargo.monto,
      id,
    );
  }
  for (const id of r.anular) {
    ctx.db.run(
      "UPDATE cargos SET anulado = 1, anulado_motivo = 'Recalculado por cambio en la estadía', anulado_por = ?, anulado_en = ? WHERE id = ?",
      ctx.usuario.id,
      ahora,
      id,
    );
  }
}

export interface Cuenta {
  cargos: Cargo[];
  pagos: (Movimiento & { usuario: string; es_sena: number })[];
  resumen: ResumenCuenta;
}

export function cuentaEstadia(ctx: Ctx, e: Estadia): Cuenta {
  const cargos = ctx.db.all<Cargo>(
    `SELECT c.*, u.nombre AS ajuste_por_nombre FROM cargos c LEFT JOIN usuarios u ON u.id = c.ajuste_por
     WHERE c.estadia_id = ? AND c.anulado = 0 ORDER BY c.fecha, c.id`,
    e.id,
  );
  const pagos = ctx.db.all<Movimiento & { usuario: string; es_sena: number }>(
    `SELECT m.*, u.nombre AS usuario, CASE WHEN m.reserva_id IS NOT NULL AND m.estadia_id IS NULL THEN 1 ELSE 0 END AS es_sena
     FROM movimientos m JOIN usuarios u ON u.id = m.usuario_id
     WHERE m.anulado = 0 AND (m.estadia_id = ? OR (m.estadia_id IS NULL AND m.reserva_id IS NOT NULL AND m.reserva_id = ?))
     ORDER BY m.id`,
    e.id,
    e.reserva_id,
  );
  const resumen = resumenCuenta(
    cargos,
    pagos.map((p) => ({ tipo: p.tipo, monto_gs: p.monto_gs, es_sena: !!p.es_sena })),
  );
  return { cargos, pagos, resumen };
}

/**
 * RF-39: registra uno o varios pagos (mixtos) contra una estadía o una reserva.
 * Si lo recibido supera el límite, la diferencia sale como vuelto en guaraníes, siempre que haya efectivo que la cubra.
 */
export function registrarPagos(
  ctx: Ctx,
  destino: { estadia_id?: number; reserva_id?: number },
  pagos: PagoEntrada[],
  concepto: 'cobro_estadia' | 'sena',
  limiteGs: number | null,
  descripcion?: string,
): { movimientos: Movimiento[]; total_gs: number; vuelto: number } {
  if (pagos.length === 0) return { movimientos: [], total_gs: 0, vuelto: 0 };
  const grupo = randomBytes(6).toString('hex');
  const movimientos = pagos.map((p) =>
    registrarMovimiento(ctx, {
      tipo: 'ingreso',
      concepto,
      forma_pago: p.forma_pago,
      moneda: p.moneda ?? MONEDA_BASE,
      monto: p.monto,
      referencia: p.referencia ?? null,
      descripcion: descripcion ?? null,
      grupo,
      ...destino,
    }),
  );
  const total_gs = movimientos.reduce((s, m) => s + m.monto_gs, 0);
  let vuelto = 0;
  if (limiteGs != null && total_gs > limiteGs) {
    vuelto = total_gs - limiteGs;
    const efectivo = movimientos.filter((m) => m.forma_pago === 'efectivo').reduce((s, m) => s + m.monto_gs, 0);
    if (vuelto > efectivo) {
      throw invalido('El pago supera el saldo pendiente. Solo se puede dar vuelto sobre lo recibido en efectivo.');
    }
    movimientos.push(
      registrarMovimiento(ctx, {
        tipo: 'egreso',
        concepto: 'vuelto',
        forma_pago: 'efectivo',
        moneda: MONEDA_BASE,
        monto: vuelto,
        descripcion: 'Vuelto',
        grupo,
        ...destino,
      }),
    );
  }
  return { movimientos, total_gs, vuelto };
}

// ───────────────────────── Check-in (RF-21, RF-22)

export interface DatosCheckin {
  reserva_id?: number | null;
  habitacion_id: number;
  titular_id: number;
  acompanantes?: number[];
  vehiculo_id?: number | null;
  salida_prevista: string;
  desayuno?: boolean;
  observaciones?: string | null;
  confirmar_no_deseado?: boolean;
  /** Si no se indica, se aplica el descuento del tipo de cliente del titular. */
  descuento?: DescuentoEntrada;
}

function validarHabitacionLibre(ctx: Ctx, h: Habitacion, hasta: string, ignorar?: { clase: 'reserva' | 'estadia'; id: number }) {
  if (h.estado === 'fuera_servicio') throw conflicto(`La habitación ${h.numero} está fuera de servicio`);
  if (h.estado === 'limpieza') throw conflicto(`La habitación ${h.numero} está en limpieza. Márquela como lista antes de asignarla.`);
  const ocupada = ctx.db.get<{ id: number }>("SELECT id FROM estadias WHERE habitacion_id = ? AND estado = 'activa'", h.id);
  if (ocupada && !(ignorar?.clase === 'estadia' && ignorar.id === ocupada.id)) {
    throw conflicto(`La habitación ${h.numero} está ocupada`);
  }
  const hoy = ctx.hoy();
  const reserva = ctx.db.get<{ id: number; fecha_entrada: string; nombre: string; apellido: string }>(
    `SELECT r.id, r.fecha_entrada, c.nombre, c.apellido FROM reservas r JOIN clientes c ON c.id = r.cliente_id
     WHERE r.estado = 'pendiente' AND r.habitacion_id = ? AND r.fecha_entrada < ? AND r.fecha_salida > ? AND r.id <> ?
     ORDER BY r.fecha_entrada LIMIT 1`,
    h.id,
    hasta,
    hoy,
    ignorar?.clase === 'reserva' ? ignorar.id : 0,
  );
  if (reserva) {
    throw conflicto(
      `La habitación ${h.numero} está reservada para ${reserva.nombre} ${reserva.apellido} desde el ${reserva.fecha_entrada.split('-').reverse().join('/')}`,
    );
  }
  const todas = ctx.db.all<{ id: number; tipo_id: number; estado: Habitacion['estado'] }>(
    'SELECT id, tipo_id, estado FROM habitaciones WHERE activo = 1',
  );
  const cupos = cuposPorTipo(todas, cargarOcupaciones(ctx), hoy, hasta, ignorar);
  if ((cupos[h.tipo_id] ?? 0) <= 0) {
    throw conflicto('No hay cupo: las habitaciones libres de ese tipo ya están comprometidas con reservas en esas fechas.');
  }
}

function validarHuespedes(ctx: Ctx, ids: number[], estadiaPropia?: number) {
  for (const id of ids) {
    const c = ctx.db.get<{ nombre: string; apellido: string; anulado: number }>(
      'SELECT nombre, apellido, anulado FROM clientes WHERE id = ?',
      id,
    );
    if (!c || c.anulado) throw noEncontrado('El huésped');
    const otra = ctx.db.get<{ numero: string }>(
      `SELECT h.numero FROM estadia_huespedes eh JOIN estadias e ON e.id = eh.estadia_id JOIN habitaciones h ON h.id = e.habitacion_id
       WHERE eh.cliente_id = ? AND eh.anulado = 0 AND eh.hasta IS NULL AND e.estado = 'activa' AND e.id <> ?`,
      id,
      estadiaPropia ?? 0,
    );
    if (otra) throw conflicto(`${c.nombre} ${c.apellido} ya está alojado en la habitación ${otra.numero}`.trim());
  }
}

function conteoDe(ctx: Ctx, clienteIds: number[]) {
  const negocio = ctx.config('negocio');
  const personas = clienteIds.map(
    (id) => ctx.db.get<{ fecha_nacimiento: string | null }>('SELECT fecha_nacimiento FROM clientes WHERE id = ?', id)!,
  );
  return { conteo: contarPersonas(personas, ctx.hoy(), negocio.edad_nino_sin_costo), negocio };
}

export function checkin(ctx: Ctx, d: DatosCheckin): number {
  const hoy = ctx.hoy();
  if (d.salida_prevista <= hoy) throw invalido('La fecha de salida debe ser posterior a hoy');
  const habitacion = obtenerHabitacion(ctx, d.habitacion_id);

  const reserva = d.reserva_id
    ? ctx.db.get<{ id: number; estado: string; cliente_id: number }>('SELECT id, estado, cliente_id FROM reservas WHERE id = ?', d.reserva_id)
    : undefined;
  if (d.reserva_id && !reserva) throw noEncontrado('La reserva');
  if (reserva && reserva.estado !== 'pendiente') throw conflicto('La reserva ya fue utilizada o cancelada');

  const huespedes = [...new Set([d.titular_id, ...(d.acompanantes ?? [])])];
  validarHuespedes(ctx, huespedes);
  alertarNoDeseado(ctx, huespedes, !!d.confirmar_no_deseado);
  validarHabitacionLibre(ctx, habitacion, d.salida_prevista, reserva ? { clase: 'reserva', id: reserva.id } : undefined);

  const { conteo, negocio } = conteoDe(ctx, huespedes);
  const capacidad = validarCapacidad(conteo, habitacion.capacidad_max, negocio.ninos_cuentan_capacidad);
  if (!capacidad.ok) throw invalido(capacidad.mensaje!);

  if (d.vehiculo_id) {
    const v = ctx.db.get<{ cliente_id: number }>('SELECT cliente_id FROM vehiculos WHERE id = ? AND anulado = 0', d.vehiculo_id);
    if (!v || !huespedes.includes(v.cliente_id)) throw invalido('El vehículo no pertenece a ninguno de los huéspedes');
  }

  const descuento = resolverDescuento(ctx, d.descuento, d.titular_id);
  const ahora = ctx.ahora();

  return ctx.db.tx(() => {
    const id = ctx.db.insertar('estadias', {
      reserva_id: reserva?.id ?? null,
      habitacion_id: habitacion.id,
      titular_id: d.titular_id,
      vehiculo_id: d.vehiculo_id ?? null,
      entrada: ahora,
      salida_prevista: d.salida_prevista,
      personas_base: Math.max(1, conteo.pagan),
      ...descuento,
      observaciones: d.observaciones?.trim() || null,
      creado_en: ahora,
      creado_por: ctx.usuario.id,
      caja_id: ctx.caja()?.id ?? null,
    });
    for (const clienteId of huespedes) {
      ctx.db.insertar('estadia_huespedes', {
        estadia_id: id,
        cliente_id: clienteId,
        es_titular: clienteId === d.titular_id,
        desde: ahora,
        creado_por: ctx.usuario.id,
      });
    }
    ctx.db.insertar('estadia_habitaciones', {
      estadia_id: id,
      habitacion_id: habitacion.id,
      tipo_id: habitacion.tipo_id,
      desde: ahora,
      usuario_id: ctx.usuario.id,
    });
    if (d.desayuno) {
      // el desayuno corresponde a cada mañana siguiente a una noche
      for (const fecha of rangoFechas(sumarDias(hoy, 1), sumarDias(d.salida_prevista, 1))) {
        ctx.db.insertar('estadia_desayunos', { estadia_id: id, fecha, cantidad: Math.max(1, conteo.pagan) });
      }
    }
    if (reserva) ctx.db.run("UPDATE reservas SET estado = 'checkin', estadia_id = ?, habitacion_id = ? WHERE id = ?", id, habitacion.id, reserva.id);
    sincronizarCargos(ctx, id);
    ctx.auditar({
      accion: 'checkin',
      entidad: 'estadia',
      entidad_id: id,
      descripcion: `Check-in habitación ${habitacion.numero}`,
      despues: { habitacion: habitacion.numero, huespedes, salida_prevista: d.salida_prevista, reserva_id: reserva?.id ?? null, descuento: textoDescuento(descuentoDe(descuento)) },
    });
    return id;
  });
}

// ───────────────────────── Durante la estadía

/** RF-23: agrega una persona. El adicional se cobra solo desde esta noche. */
export function agregarHuesped(ctx: Ctx, estadiaId: number, clienteId: number, confirmarNoDeseado = false): void {
  const e = exigirActiva(ctx, estadiaId);
  const actuales = ctx.db
    .all<{ cliente_id: number }>('SELECT cliente_id FROM estadia_huespedes WHERE estadia_id = ? AND anulado = 0 AND hasta IS NULL', estadiaId)
    .map((h) => h.cliente_id);
  if (actuales.includes(clienteId)) throw conflicto('Esa persona ya está registrada en la estadía');
  validarHuespedes(ctx, [clienteId], estadiaId);
  alertarNoDeseado(ctx, [clienteId], confirmarNoDeseado);
  const habitacion = obtenerHabitacion(ctx, e.habitacion_id);
  const { conteo, negocio } = conteoDe(ctx, [...actuales, clienteId]);
  const capacidad = validarCapacidad(conteo, habitacion.capacidad_max, negocio.ninos_cuentan_capacidad);
  if (!capacidad.ok) throw invalido(capacidad.mensaje!);
  ctx.db.tx(() => {
    ctx.db.insertar('estadia_huespedes', {
      estadia_id: estadiaId,
      cliente_id: clienteId,
      es_titular: false,
      desde: ctx.ahora(),
      creado_por: ctx.usuario.id,
    });
    sincronizarCargos(ctx, estadiaId);
    ctx.auditar({ accion: 'agregar_huesped', entidad: 'estadia', entidad_id: estadiaId, despues: { cliente_id: clienteId } });
  });
}

export function retirarHuesped(ctx: Ctx, estadiaId: number, huespedId: number): void {
  exigirActiva(ctx, estadiaId);
  const h = ctx.db.get<{ id: number; es_titular: number; hasta: string | null; cliente_id: number }>(
    'SELECT id, es_titular, hasta, cliente_id FROM estadia_huespedes WHERE id = ? AND estadia_id = ? AND anulado = 0',
    huespedId,
    estadiaId,
  );
  if (!h) throw noEncontrado('El huésped');
  if (h.es_titular) throw invalido('El titular no se puede retirar. Para terminar la estadía haga el check-out.');
  if (h.hasta) throw conflicto('Esa persona ya se retiró');
  ctx.db.tx(() => {
    ctx.db.run('UPDATE estadia_huespedes SET hasta = ? WHERE id = ?', ctx.ahora(), huespedId);
    sincronizarCargos(ctx, estadiaId);
    ctx.auditar({ accion: 'retirar_huesped', entidad: 'estadia', entidad_id: estadiaId, despues: { cliente_id: h.cliente_id } });
  });
}

/** RF-24: cambio de habitación o de tipo, conservando el historial del cambio. */
export function cambiarHabitacion(ctx: Ctx, estadiaId: number, nuevaId: number, motivo: string | null): void {
  const e = exigirActiva(ctx, estadiaId);
  if (nuevaId === e.habitacion_id) throw invalido('Elija una habitación distinta a la actual');
  const anterior = obtenerHabitacion(ctx, e.habitacion_id);
  const nueva = obtenerHabitacion(ctx, nuevaId);
  const hoy = ctx.hoy();
  const hasta = e.salida_prevista > hoy ? e.salida_prevista : sumarDias(hoy, 1);
  validarHabitacionLibre(ctx, nueva, hasta, { clase: 'estadia', id: estadiaId });
  const actuales = ctx.db
    .all<{ cliente_id: number }>('SELECT cliente_id FROM estadia_huespedes WHERE estadia_id = ? AND anulado = 0 AND hasta IS NULL', estadiaId)
    .map((h) => h.cliente_id);
  const { conteo, negocio } = conteoDe(ctx, actuales);
  const capacidad = validarCapacidad(conteo, nueva.capacidad_max, negocio.ninos_cuentan_capacidad);
  if (!capacidad.ok) throw invalido(capacidad.mensaje!);
  const ahora = ctx.ahora();
  ctx.db.tx(() => {
    ctx.db.run('UPDATE estadia_habitaciones SET hasta = ? WHERE estadia_id = ? AND hasta IS NULL', ahora, estadiaId);
    ctx.db.insertar('estadia_habitaciones', {
      estadia_id: estadiaId,
      habitacion_id: nueva.id,
      tipo_id: nueva.tipo_id,
      desde: ahora,
      motivo: motivo?.trim() || null,
      usuario_id: ctx.usuario.id,
    });
    ctx.db.run('UPDATE estadias SET habitacion_id = ? WHERE id = ?', nueva.id, estadiaId);
    ctx.db.run("UPDATE habitaciones SET estado = 'limpieza', estado_nota = NULL WHERE id = ?", anterior.id);
    sincronizarCargos(ctx, estadiaId);
    ctx.auditar({
      accion: 'cambiar_habitacion',
      entidad: 'estadia',
      entidad_id: estadiaId,
      antes: { habitacion: anterior.numero },
      despues: { habitacion: nueva.numero },
      motivo,
    });
  });
}

export function cambiarSalidaPrevista(ctx: Ctx, estadiaId: number, fecha: string): void {
  const e = exigirActiva(ctx, estadiaId);
  if (fecha <= soloFecha(e.entrada)) throw invalido('La salida prevista debe ser posterior a la entrada');
  if (fecha > e.salida_prevista) {
    const habitacion = obtenerHabitacion(ctx, e.habitacion_id);
    const reserva = ctx.db.get<{ fecha_entrada: string }>(
      `SELECT fecha_entrada FROM reservas WHERE estado = 'pendiente' AND habitacion_id = ? AND fecha_entrada < ? AND fecha_salida > ?
       ORDER BY fecha_entrada LIMIT 1`,
      habitacion.id,
      fecha,
      e.salida_prevista,
    );
    if (reserva) {
      throw conflicto(`No se puede extender: la habitación está reservada desde el ${reserva.fecha_entrada.split('-').reverse().join('/')}`);
    }
  }
  ctx.db.tx(() => {
    ctx.db.run('UPDATE estadias SET salida_prevista = ? WHERE id = ?', fecha, estadiaId);
    sincronizarCargos(ctx, estadiaId);
    ctx.auditar({
      accion: 'editar',
      entidad: 'estadia',
      entidad_id: estadiaId,
      antes: { salida_prevista: e.salida_prevista },
      despues: { salida_prevista: fecha },
    });
  });
}

/**
 * RF-12: aplica, cambia o quita el descuento de una estadía en curso, para cualquier cliente.
 * Las noches se recalculan con el descuento nuevo y el cambio queda en la auditoría.
 */
export function cambiarDescuento(ctx: Ctx, estadiaId: number, entrada: DescuentoEntrada): void {
  const e = exigirActiva(ctx, estadiaId);
  const nuevo = resolverDescuento(ctx, entrada, e.titular_id);
  ctx.db.tx(() => {
    ctx.db.actualizar('estadias', estadiaId, { ...nuevo });
    sincronizarCargos(ctx, estadiaId);
    ctx.auditar({
      accion: 'descuento',
      entidad: 'estadia',
      entidad_id: estadiaId,
      descripcion: 'Descuento de la estadía',
      antes: { descuento: textoDescuento(descuentoDe(e)), motivo: e.descuento_motivo },
      despues: { descuento: textoDescuento(descuentoDe(nuevo)), motivo: nuevo.descuento_motivo },
      motivo: nuevo.descuento_motivo,
    });
  });
}

// ───────────── RF-15: vehículo de la estadía. Se carga después del check-in, desde la cuenta.

interface VehiculoHuesped {
  id: number;
  chapa: string;
  modelo: string | null;
  color: string | null;
  cliente_id: number;
  propietario: string;
  es_titular: number;
}

const textoVehiculo = (v: { chapa: string; modelo: string | null; color: string | null } | undefined): string | null =>
  v ? [v.chapa, v.modelo, v.color].filter(Boolean).join(' · ') : null;

/** Vehículos ya registrados de los huéspedes que siguen alojados: primero los del titular. */
export function vehiculosDeEstadia(ctx: Ctx, estadiaId: number): VehiculoHuesped[] {
  obtenerEstadia(ctx, estadiaId);
  return ctx.db.all<VehiculoHuesped>(
    `SELECT v.id, v.chapa, v.modelo, v.color, v.cliente_id, TRIM(c.nombre || ' ' || c.apellido) AS propietario, MAX(eh.es_titular) AS es_titular
     FROM vehiculos v
     JOIN estadia_huespedes eh ON eh.cliente_id = v.cliente_id AND eh.estadia_id = ? AND eh.anulado = 0 AND eh.hasta IS NULL
     JOIN clientes c ON c.id = v.cliente_id
     WHERE v.anulado = 0
     GROUP BY v.id ORDER BY es_titular DESC, v.id DESC`,
    estadiaId,
  );
}

export interface VehiculoEntrada {
  /** Uno ya registrado de los huéspedes, o `null` para dejar la estadía sin vehículo. */
  vehiculo_id?: number | null;
  /** Con chapa se registra un vehículo nuevo a nombre del titular (o se reutiliza si ya estaba). */
  chapa?: string | null;
  modelo?: string | null;
  color?: string | null;
}

/**
 * Carga, cambia o quita el vehículo de una estadía en curso. El check-in ya no lo pide: recepción
 * lo anota después, cuando el huésped estacionó, sin frenar el ingreso.
 */
export function cambiarVehiculo(ctx: Ctx, estadiaId: number, entrada: VehiculoEntrada): void {
  const e = exigirActiva(ctx, estadiaId);
  const chapa = entrada.chapa?.trim().toUpperCase() ?? '';
  if (!chapa && entrada.vehiculo_id === undefined) throw invalido('Ingrese el número de chapa o elija un vehículo');

  ctx.db.tx(() => {
    const disponibles = vehiculosDeEstadia(ctx, estadiaId);
    let nuevoId: number | null = null;
    if (chapa) {
      const modelo = entrada.modelo?.trim() || null;
      const color = entrada.color?.trim() || null;
      const repetido = disponibles.find((v) => v.chapa === chapa);
      if (!repetido) {
        nuevoId = guardarVehiculo(ctx, e.titular_id, { chapa, modelo, color });
      } else {
        // Misma chapa que una ya registrada: se usa esa, completando el modelo o el color si ahora se indicaron
        nuevoId = repetido.id;
        const completo = { chapa, modelo: modelo ?? repetido.modelo, color: color ?? repetido.color };
        if (completo.modelo !== repetido.modelo || completo.color !== repetido.color) guardarVehiculo(ctx, repetido.cliente_id, completo, repetido.id);
      }
    } else if (entrada.vehiculo_id) {
      if (!disponibles.some((v) => v.id === entrada.vehiculo_id)) throw invalido('El vehículo no pertenece a ninguno de los huéspedes');
      nuevoId = entrada.vehiculo_id;
    }
    if (nuevoId === e.vehiculo_id) return;

    const texto = (id: number | null) =>
      id ? textoVehiculo(ctx.db.get<{ chapa: string; modelo: string | null; color: string | null }>('SELECT chapa, modelo, color FROM vehiculos WHERE id = ?', id)) : null;
    const antes = texto(e.vehiculo_id);
    ctx.db.run('UPDATE estadias SET vehiculo_id = ? WHERE id = ?', nuevoId, estadiaId);
    ctx.auditar({
      accion: 'editar',
      entidad: 'estadia',
      entidad_id: estadiaId,
      descripcion: 'Vehículo de la estadía',
      antes: { vehiculo: antes },
      despues: { vehiculo: texto(nuevoId) },
    });
  });
}

/** RF-25: desayuno marcado por día, modificable en cualquier momento. */
export function guardarDesayunos(ctx: Ctx, estadiaId: number, dias: { fecha: string; cantidad: number }[]): void {
  exigirActiva(ctx, estadiaId);
  ctx.db.tx(() => {
    for (const d of dias) {
      if (d.cantidad < 0) throw invalido('La cantidad no puede ser negativa');
      ctx.db.run(
        `INSERT INTO estadia_desayunos (estadia_id, fecha, cantidad) VALUES (?, ?, ?)
         ON CONFLICT(estadia_id, fecha) DO UPDATE SET cantidad = excluded.cantidad`,
        estadiaId,
        d.fecha,
        d.cantidad,
      );
    }
    sincronizarCargos(ctx, estadiaId);
    ctx.auditar({ accion: 'desayunos', entidad: 'estadia', entidad_id: estadiaId, despues: dias });
  });
}

/** RF-26: objetos entregados, con control de devolución. */
export function entregarObjeto(ctx: Ctx, estadiaId: number, objeto: string, cantidad: number, observacion?: string | null): number {
  exigirActiva(ctx, estadiaId);
  if (!objeto.trim()) throw invalido('Indique el objeto');
  if (!(cantidad >= 1)) throw invalido('La cantidad debe ser al menos 1');
  return ctx.db.insertar('estadia_objetos', {
    estadia_id: estadiaId,
    objeto: objeto.trim(),
    cantidad,
    entregado_en: ctx.ahora(),
    entregado_por: ctx.usuario.id,
    observacion: observacion?.trim() || null,
  });
}

export function devolverObjeto(ctx: Ctx, estadiaId: number, objetoId: number, cantidad?: number): void {
  const o = ctx.db.get<{ cantidad: number; devuelto_cantidad: number }>(
    'SELECT cantidad, devuelto_cantidad FROM estadia_objetos WHERE id = ? AND estadia_id = ? AND anulado = 0',
    objetoId,
    estadiaId,
  );
  if (!o) throw noEncontrado('El objeto');
  const devuelto = Math.min(o.cantidad, Math.max(0, cantidad ?? o.cantidad));
  ctx.db.run(
    'UPDATE estadia_objetos SET devuelto_cantidad = ?, devuelto_en = ?, devuelto_por = ? WHERE id = ?',
    devuelto,
    devuelto > 0 ? ctx.ahora() : null,
    devuelto > 0 ? ctx.usuario.id : null,
    objetoId,
  );
}

function insertarCargoManual(
  ctx: Ctx,
  estadiaId: number,
  c: { concepto: ConceptoCargo; descripcion: string; cantidad: number; precio_unitario: number; monto: number; iva?: number; producto_id?: number | null },
): number {
  return ctx.db.insertar('cargos', {
    estadia_id: estadiaId,
    concepto: c.concepto,
    fecha: ctx.hoy(),
    descripcion: c.descripcion,
    cantidad: c.cantidad,
    precio_unitario: c.precio_unitario,
    monto_calculado: c.monto,
    monto_final: c.monto,
    iva: c.iva ?? 10,
    producto_id: c.producto_id ?? null,
    creado_en: ctx.ahora(),
    creado_por: ctx.usuario.id,
    caja_id: ctx.caja()?.id ?? null,
  });
}

/** RF-27: daños o pérdidas con descripción y monto a cobrar. */
export function registrarDano(ctx: Ctx, estadiaId: number, descripcion: string, monto: number): number {
  exigirActiva(ctx, estadiaId);
  if (!descripcion.trim()) throw invalido('Describa el daño o la pérdida');
  if (!(monto > 0)) throw invalido('El monto debe ser mayor a cero');
  const id = insertarCargoManual(ctx, estadiaId, {
    concepto: 'dano',
    descripcion: descripcion.trim(),
    cantidad: 1,
    precio_unitario: monto,
    monto,
  });
  ctx.auditar({ accion: 'crear', entidad: 'cargo', entidad_id: id, descripcion: 'Daño o pérdida', despues: { descripcion, monto } });
  return id;
}

/** RF-29, RF-30: consumos a la cuenta; se pagan en el momento o quedan pendientes para el check-out. */
export function agregarConsumos(
  ctx: Ctx,
  estadiaId: number,
  items: { producto_id: number; cantidad: number }[],
  pagos?: PagoEntrada[],
): { cargos: number[]; total: number; vuelto: number } {
  exigirActiva(ctx, estadiaId);
  if (items.length === 0) throw invalido('Agregue al menos un producto');
  return ctx.db.tx(() => {
    const ids: number[] = [];
    let total = 0;
    for (const item of items) {
      if (!(item.cantidad > 0)) throw invalido('La cantidad debe ser mayor a cero');
      const p = ctx.db.get<{ id: number; nombre: string; precio: number; iva: number; articulo_id: number | null; activo: number }>(
        'SELECT id, nombre, precio, iva, articulo_id, activo FROM productos WHERE id = ?',
        item.producto_id,
      );
      if (!p || !p.activo) throw noEncontrado('El producto');
      const monto = Math.round(p.precio * item.cantidad);
      const id = insertarCargoManual(ctx, estadiaId, {
        concepto: 'consumo',
        descripcion: p.nombre,
        cantidad: item.cantidad,
        precio_unitario: p.precio,
        monto,
        iva: p.iva,
        producto_id: p.id,
      });
      if (p.articulo_id) {
        ctx.db.insertar('movimientos_stock', {
          articulo_id: p.articulo_id,
          tipo: 'salida',
          cantidad: item.cantidad,
          motivo: 'Consumo de huésped',
          fecha: ctx.ahora(),
          usuario_id: ctx.usuario.id,
          cargo_id: id,
        });
      }
      ids.push(id);
      total += monto;
    }
    let vuelto = 0;
    if (pagos && pagos.length > 0) {
      const r = registrarPagos(ctx, { estadia_id: estadiaId }, pagos, 'cobro_estadia', total, 'Consumo pagado en el momento');
      const cobrado = r.total_gs - r.vuelto;
      if (cobrado < total) throw invalido('El pago no cubre el total del consumo. Déjelo pendiente o complete el monto.');
      vuelto = r.vuelto;
      const movimiento = r.movimientos[0].id;
      for (const id of ids) ctx.db.run('UPDATE cargos SET pagado_movimiento_id = ? WHERE id = ?', movimiento, id);
    }
    return { cargos: ids, total, vuelto };
  });
}

/** RF-38: cambio de un monto de la cuenta. Guarda calculado, final, usuario y motivo. Solo administrador. */
export function ajustarCargo(ctx: Ctx, cargoId: number, montoFinal: number, motivo: string): void {
  ctx.exigirAdmin();
  if (!motivo?.trim()) throw invalido('Indique el motivo del ajuste');
  if (!Number.isInteger(montoFinal) || montoFinal < 0) throw invalido('El monto debe ser un número entero y no negativo');
  const c = ctx.db.get<Cargo>('SELECT * FROM cargos WHERE id = ? AND anulado = 0', cargoId);
  if (!c) throw noEncontrado('El cargo');
  exigirActiva(ctx, c.estadia_id);
  const ajustado = montoFinal !== c.monto_calculado;
  ctx.db.run(
    'UPDATE cargos SET monto_final = ?, ajustado = ?, ajuste_motivo = ?, ajuste_por = ?, ajuste_en = ? WHERE id = ?',
    montoFinal,
    ajustado,
    ajustado ? motivo.trim() : null,
    ajustado ? ctx.usuario.id : null,
    ajustado ? ctx.ahora() : null,
    cargoId,
  );
  ctx.auditar({
    accion: 'ajustar_monto',
    entidad: 'cargo',
    entidad_id: cargoId,
    descripcion: c.descripcion,
    antes: { monto_calculado: c.monto_calculado, monto_final: c.monto_final },
    despues: { monto_calculado: c.monto_calculado, monto_final: montoFinal },
    motivo,
  });
}

/** Descuento o recargo manual sobre el total, con motivo. Solo administrador. */
export function agregarAjuste(ctx: Ctx, estadiaId: number, monto: number, motivo: string): number {
  ctx.exigirAdmin();
  exigirActiva(ctx, estadiaId);
  if (!motivo?.trim()) throw invalido('Indique el motivo');
  if (!Number.isInteger(monto) || monto === 0) throw invalido('Ingrese un monto distinto de cero');
  const id = ctx.db.insertar('cargos', {
    estadia_id: estadiaId,
    concepto: 'ajuste',
    fecha: ctx.hoy(),
    descripcion: motivo.trim(),
    cantidad: 1,
    precio_unitario: monto,
    monto_calculado: 0,
    monto_final: monto,
    ajustado: true,
    ajuste_motivo: motivo.trim(),
    ajuste_por: ctx.usuario.id,
    ajuste_en: ctx.ahora(),
    creado_en: ctx.ahora(),
    creado_por: ctx.usuario.id,
    caja_id: ctx.caja()?.id ?? null,
  });
  ctx.auditar({ accion: 'ajustar_monto', entidad: 'cargo', entidad_id: id, antes: { monto_final: 0 }, despues: { monto_final: monto }, motivo });
  return id;
}

/** Anula un consumo, daño o ajuste cargado por error. Los cargos automáticos no se anulan: se ajustan. */
export function anularCargo(ctx: Ctx, cargoId: number, motivo: string): void {
  if (!motivo?.trim()) throw invalido('Indique el motivo');
  const c = ctx.db.get<Cargo>('SELECT * FROM cargos WHERE id = ? AND anulado = 0', cargoId);
  if (!c) throw noEncontrado('El cargo');
  exigirActiva(ctx, c.estadia_id);
  if (c.clave) throw invalido('Este cargo lo calcula el sistema. Para cambiarlo ajuste el monto.');
  if (c.concepto === 'ajuste') ctx.exigirAdmin();
  if (c.pagado_movimiento_id) throw conflicto('Este consumo ya fue cobrado. Anule primero el cobro en la caja.');
  ctx.db.tx(() => {
    ctx.db.run('UPDATE cargos SET anulado = 1, anulado_motivo = ?, anulado_por = ?, anulado_en = ? WHERE id = ?', motivo.trim(), ctx.usuario.id, ctx.ahora(), cargoId);
    ctx.db.run(
      'UPDATE movimientos_stock SET anulado = 1, anulado_motivo = ?, anulado_por = ?, anulado_en = ? WHERE cargo_id = ? AND anulado = 0',
      'Consumo anulado',
      ctx.usuario.id,
      ctx.ahora(),
      cargoId,
    );
    ctx.auditar({ accion: 'anular', entidad: 'cargo', entidad_id: cargoId, antes: c, motivo });
  });
}

export function cobrarEstadia(ctx: Ctx, estadiaId: number, pagos: PagoEntrada[]): { vuelto: number; saldo: number } {
  const e = exigirActiva(ctx, estadiaId);
  if (pagos.length === 0) throw invalido('Ingrese al menos un pago');
  return ctx.db.tx(() => {
    sincronizarCargos(ctx, estadiaId);
    const saldo = cuentaEstadia(ctx, e).resumen.saldo;
    if (saldo <= 0) throw conflicto('La cuenta no tiene saldo pendiente');
    const r = registrarPagos(ctx, { estadia_id: estadiaId }, pagos, 'cobro_estadia', saldo);
    return { vuelto: r.vuelto, saldo: cuentaEstadia(ctx, e).resumen.saldo };
  });
}

// ───────────────────────── Check-out (RF-28)

export interface DatosCheckout {
  salida?: string | null;
  pagos?: PagoEntrada[];
  /** Ajustes del administrador sobre cargos por id o por clave ('hextra', 'diaextra'). */
  ajustes?: { cargo_id?: number; clave?: string; monto_final: number; motivo: string }[];
  devolucion?: { forma_pago: FormaPago } | null;
  confirmar_objetos?: boolean;
  receptor?: { nombre?: string | null; documento?: string | null } | null;
}

function fijarSalida(ctx: Ctx, e: Estadia, salida: string | null | undefined): string {
  const ahora = ctx.ahora();
  let hora = salida ? (salida.length === 16 ? `${salida}:00` : salida) : ahora;
  // La pantalla envía la hora sin segundos. Dentro del mismo minuto de la entrada se toma la hora exacta de entrada,
  // para que un check-out inmediato no quede "antes" del check-in.
  if (hora < e.entrada && hora.slice(0, 16) === e.entrada.slice(0, 16)) hora = e.entrada;
  if (hora > ahora) throw invalido('La hora de salida no puede ser futura');
  if (hora < e.entrada) throw invalido('La hora de salida no puede ser anterior a la entrada');
  return hora;
}

/** Desglose de la cuenta con la hora de salida indicada, sin guardar nada. */
export function previsualizarSalida(ctx: Ctx, estadiaId: number, salida?: string | null) {
  const e = exigirActiva(ctx, estadiaId);
  const hora = fijarSalida(ctx, e, salida);
  return ctx.db.simular(() => {
    ctx.db.run('UPDATE estadias SET salida = ? WHERE id = ?', hora, estadiaId);
    sincronizarCargos(ctx, estadiaId);
    const cuenta = cuentaEstadia(ctx, { ...e, salida: hora });
    return {
      salida: hora,
      cuenta,
      objetos_pendientes: objetosPendientes(ctx, estadiaId),
      recargo: cuenta.cargos.find((c) => c.clave === 'hextra' || c.clave === 'diaextra') ?? null,
    };
  });
}

function objetosPendientes(ctx: Ctx, estadiaId: number) {
  return ctx.db.all<{ id: number; objeto: string; cantidad: number; devuelto_cantidad: number }>(
    'SELECT id, objeto, cantidad, devuelto_cantidad FROM estadia_objetos WHERE estadia_id = ? AND anulado = 0 AND devuelto_cantidad < cantidad',
    estadiaId,
  );
}

export function checkout(ctx: Ctx, estadiaId: number, d: DatosCheckout): { estadia_id: number; comprobante_id: number; vuelto: number } {
  const e = exigirActiva(ctx, estadiaId);
  const salida = fijarSalida(ctx, e, d.salida);
  const pendientes = objetosPendientes(ctx, estadiaId);
  if (pendientes.length > 0 && !d.confirmar_objetos) {
    throw conflicto('Hay objetos entregados sin devolver. Regístrelos como devueltos o confirme la salida.', {
      alerta: 'objetos_pendientes',
      objetos: pendientes,
    });
  }
  if (d.ajustes?.length) ctx.exigirAdmin();

  return ctx.db.tx(() => {
    ctx.db.run('UPDATE estadias SET salida = ? WHERE id = ?', salida, estadiaId);
    const conSalida = { ...e, salida };
    sincronizarCargos(ctx, estadiaId);

    for (const a of d.ajustes ?? []) {
      const cargo = a.cargo_id
        ? ctx.db.get<{ id: number }>('SELECT id FROM cargos WHERE id = ? AND estadia_id = ? AND anulado = 0', a.cargo_id, estadiaId)
        : ctx.db.get<{ id: number }>('SELECT id FROM cargos WHERE clave = ? AND estadia_id = ? AND anulado = 0', a.clave ?? '', estadiaId);
      if (!cargo) throw noEncontrado('El cargo a ajustar');
      ajustarCargo(ctx, cargo.id, a.monto_final, a.motivo);
    }

    let saldo = cuentaEstadia(ctx, conSalida).resumen.saldo;
    let vuelto = 0;
    if (d.pagos?.length) {
      if (saldo <= 0) throw conflicto('La cuenta no tiene saldo pendiente. Quite los pagos.');
      vuelto = registrarPagos(ctx, { estadia_id: estadiaId }, d.pagos, 'cobro_estadia', saldo).vuelto;
      saldo = cuentaEstadia(ctx, conSalida).resumen.saldo;
    }
    if (saldo > 0) {
      throw invalido(`Queda un saldo de ${saldo.toLocaleString('es-PY')} Gs. Registre el pago completo para cerrar la estadía.`);
    }
    if (saldo < 0) {
      if (!d.devolucion) {
        throw conflicto(`El huésped pagó ${(-saldo).toLocaleString('es-PY')} Gs de más. Indique cómo se le devuelve.`, {
          alerta: 'devolucion',
          monto: -saldo,
        });
      }
      registrarMovimiento(ctx, {
        tipo: 'egreso',
        concepto: 'devolucion',
        forma_pago: d.devolucion.forma_pago,
        monto: -saldo,
        descripcion: 'Devolución por saldo a favor',
        estadia_id: estadiaId,
      });
    }

    ctx.db.run("UPDATE estadias SET estado = 'finalizada', cerrado_por = ? WHERE id = ?", ctx.usuario.id, estadiaId);
    ctx.db.run('UPDATE estadia_habitaciones SET hasta = ? WHERE estadia_id = ? AND hasta IS NULL', salida, estadiaId);
    ctx.db.run('UPDATE estadia_huespedes SET hasta = ? WHERE estadia_id = ? AND hasta IS NULL AND anulado = 0', salida, estadiaId);
    ctx.db.run("UPDATE habitaciones SET estado = 'limpieza', estado_nota = NULL WHERE id = ?", e.habitacion_id);

    const comprobante_id = crearComprobante(ctx, estadiaId, d.receptor ?? null);
    ctx.auditar({
      accion: 'checkout',
      entidad: 'estadia',
      entidad_id: estadiaId,
      descripcion: 'Check-out',
      despues: { salida, objetos_sin_devolver: pendientes.map((p) => p.objeto) },
    });
    return { estadia_id: estadiaId, comprobante_id, vuelto };
  });
}

/** Una estadía cargada por error se anula con motivo; no se borra (RNF-06). */
export function anularEstadia(ctx: Ctx, estadiaId: number, motivo: string): void {
  ctx.exigirAdmin();
  if (!motivo?.trim()) throw invalido('Indique el motivo');
  const e = exigirActiva(ctx, estadiaId);
  const pagos = ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM movimientos WHERE estadia_id = ? AND anulado = 0', estadiaId);
  if (pagos && pagos.n > 0) throw conflicto('La estadía tiene cobros registrados. Anule primero los cobros en la caja.');
  const ahora = ctx.ahora();
  ctx.db.tx(() => {
    ctx.db.run(
      "UPDATE estadias SET estado = 'anulada', anulado_motivo = ?, anulado_por = ?, anulado_en = ? WHERE id = ?",
      motivo.trim(),
      ctx.usuario.id,
      ahora,
      estadiaId,
    );
    ctx.db.run('UPDATE estadia_habitaciones SET hasta = ? WHERE estadia_id = ? AND hasta IS NULL', ahora, estadiaId);
    ctx.db.run('UPDATE estadia_huespedes SET hasta = ? WHERE estadia_id = ? AND hasta IS NULL', ahora, estadiaId);
    ctx.db.run(
      'UPDATE movimientos_stock SET anulado = 1, anulado_motivo = ?, anulado_por = ?, anulado_en = ? WHERE anulado = 0 AND cargo_id IN (SELECT id FROM cargos WHERE estadia_id = ?)',
      'Estadía anulada',
      ctx.usuario.id,
      ahora,
      estadiaId,
    );
    if (e.reserva_id) ctx.db.run("UPDATE reservas SET estado = 'pendiente', estadia_id = NULL WHERE id = ?", e.reserva_id);
    ctx.auditar({ accion: 'anular', entidad: 'estadia', entidad_id: estadiaId, antes: e, motivo });
  });
}

// ───────────────────────── Consulta

export function detalleEstadia(ctx: Ctx, id: number) {
  let e = obtenerEstadia(ctx, id);
  if (e.estado === 'activa') {
    ctx.db.tx(() => sincronizarCargos(ctx, id));
    e = obtenerEstadia(ctx, id);
  }
  const negocio = ctx.config('negocio');
  const hoy = ctx.hoy();
  const habitacion = ctx.db.get(
    `SELECT h.id, h.numero, h.capacidad_max, h.camas, h.piso, t.id AS tipo_id, t.nombre AS tipo
     FROM habitaciones h JOIN tipos_habitacion t ON t.id = h.tipo_id WHERE h.id = ?`,
    e.habitacion_id,
  );
  const titular = ctx.db.get(
    `SELECT c.id, c.nombre, c.apellido, c.documento, c.telefono, c.ruc, c.razon_social, c.no_deseado, tc.nombre AS tipo_cliente
     FROM clientes c LEFT JOIN tipos_cliente tc ON tc.id = c.tipo_cliente_id WHERE c.id = ?`,
    e.titular_id,
  );
  const huespedes = ctx.db
    .all<{ fecha_nacimiento: string | null; desde: string; hasta: string | null }>(
      `SELECT eh.id, eh.cliente_id, eh.es_titular, eh.desde, eh.hasta, c.nombre, c.apellido, c.documento, c.fecha_nacimiento
       FROM estadia_huespedes eh JOIN clientes c ON c.id = eh.cliente_id
       WHERE eh.estadia_id = ? AND eh.anulado = 0 ORDER BY eh.es_titular DESC, eh.desde, eh.id`,
      id,
    )
    .map((h) => {
      const conteo = contarPersonas([h], hoy, negocio.edad_nino_sin_costo);
      return { ...h, paga: conteo.pagan === 1, adicional: h.desde > e.entrada };
    });
  const tramos = ctx.db.all(
    `SELECT eh.id, eh.desde, eh.hasta, eh.motivo, h.numero, t.nombre AS tipo, u.nombre AS usuario
     FROM estadia_habitaciones eh JOIN habitaciones h ON h.id = eh.habitacion_id JOIN tipos_habitacion t ON t.id = eh.tipo_id
     LEFT JOIN usuarios u ON u.id = eh.usuario_id
     WHERE eh.estadia_id = ? ORDER BY eh.desde, eh.id`,
    id,
  );
  const fin = e.salida ? soloFecha(e.salida) : e.salida_prevista > hoy ? e.salida_prevista : hoy;
  const marcados = new Map(
    ctx.db
      .all<{ fecha: string; cantidad: number }>('SELECT fecha, cantidad FROM estadia_desayunos WHERE estadia_id = ?', id)
      .map((d) => [d.fecha, d.cantidad]),
  );
  const desayunos = rangoFechas(sumarDias(soloFecha(e.entrada), 1), sumarDias(fin, 1)).map((fecha) => ({
    fecha,
    cantidad: marcados.get(fecha) ?? 0,
  }));
  const objetos = ctx.db.all(
    `SELECT o.*, u.nombre AS entregado_por_nombre FROM estadia_objetos o LEFT JOIN usuarios u ON u.id = o.entregado_por
     WHERE o.estadia_id = ? AND o.anulado = 0 ORDER BY o.id`,
    id,
  );
  const vehiculo = e.vehiculo_id ? ctx.db.get('SELECT id, chapa, modelo, color FROM vehiculos WHERE id = ?', e.vehiculo_id) : null;
  const comprobantes = ctx.db.all(
    'SELECT id, tipo, numero, fecha, total, estado, cdc FROM comprobantes WHERE estadia_id = ? AND anulado = 0 ORDER BY id DESC',
    id,
  );
  const pagantes = huespedes.filter((h) => !h.hasta && h.paga).length;
  return {
    estadia: e,
    habitacion,
    titular,
    vehiculo,
    huespedes,
    tramos,
    desayunos,
    objetos,
    comprobantes,
    personas: { total: huespedes.filter((h) => !h.hasta).length, pagan: pagantes },
    descuento: descuentoDe(e),
    precio_desayuno: negocio.precio_desayuno,
    ...cuentaEstadia(ctx, e),
  };
}

export function listarEstadias(ctx: Ctx, f: { estado?: string; desde?: string; hasta?: string; q?: string }) {
  const filtros: string[] = [];
  const params: (string | number)[] = [];
  if (f.estado) {
    filtros.push('e.estado = ?');
    params.push(f.estado);
  } else {
    filtros.push("e.estado <> 'anulada'");
  }
  if (f.desde) {
    filtros.push('substr(COALESCE(e.salida, e.salida_prevista), 1, 10) >= ?');
    params.push(f.desde);
  }
  if (f.hasta) {
    filtros.push('substr(e.entrada, 1, 10) <= ?');
    params.push(f.hasta);
  }
  if (f.q?.trim()) {
    filtros.push("(c.nombre || ' ' || c.apellido LIKE ? OR c.documento LIKE ? OR h.numero = ?)");
    const patron = `%${f.q.trim().replace(/[%_]/g, '')}%`;
    params.push(patron, patron, f.q.trim());
  }
  return ctx.db.all(
    `SELECT e.id, e.entrada, e.salida, e.salida_prevista, e.estado, h.numero AS habitacion, t.nombre AS tipo,
            c.id AS titular_id, c.nombre, c.apellido, c.documento,
            (SELECT COUNT(*) FROM estadia_huespedes eh WHERE eh.estadia_id = e.id AND eh.anulado = 0) AS personas,
            COALESCE((SELECT SUM(monto_final) FROM cargos g WHERE g.estadia_id = e.id AND g.anulado = 0), 0) AS total
     FROM estadias e JOIN habitaciones h ON h.id = e.habitacion_id JOIN tipos_habitacion t ON t.id = h.tipo_id
     JOIN clientes c ON c.id = e.titular_id
     WHERE ${filtros.join(' AND ')}
     ORDER BY e.entrada DESC LIMIT 300`,
    ...params,
  );
}
