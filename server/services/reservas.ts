import { descuentoDe } from '../../shared/tipos';
import { cuposPorTipo, habitacionesLibres } from '../domain/disponibilidad';
import type { Ctx } from '../nucleo/contexto';
import { conflicto, invalido, noEncontrado } from '../nucleo/errores';
import { registrarMovimiento } from './caja';
import { alertarNoDeseado, obtenerCliente } from './clientes';
import { cargarOcupaciones, registrarPagos, type PagoEntrada } from './estadias';
import { cotizarEstadia } from './tarifas';

export interface Reserva {
  id: number;
  cliente_id: number;
  tipo_id: number;
  habitacion_id: number | null;
  fecha_entrada: string;
  fecha_salida: string;
  personas: number;
  ninos: number;
  con_desayuno: number;
  monto_estimado: number;
  observaciones: string | null;
  estado: 'pendiente' | 'checkin' | 'cancelada' | 'no_show';
  estadia_id: number | null;
}

export interface DatosReserva {
  cliente_id: number;
  tipo_id?: number | null;
  habitacion_id?: number | null;
  fecha_entrada: string;
  fecha_salida: string;
  personas: number;
  ninos?: number;
  con_desayuno?: boolean;
  observaciones?: string | null;
  confirmar_no_deseado?: boolean;
  /** Seña que se cobra al crear la reserva. */
  sena?: PagoEntrada[];
}

interface HabitacionFila {
  id: number;
  numero: string;
  tipo_id: number;
  capacidad_max: number;
  estado: 'libre' | 'limpieza' | 'fuera_servicio';
}

function habitacionesActivas(ctx: Ctx): HabitacionFila[] {
  return ctx.db.all<HabitacionFila>(
    'SELECT id, numero, tipo_id, capacidad_max, estado FROM habitaciones WHERE activo = 1 ORDER BY orden, numero',
  );
}

/** RF-20: disponibilidad entre dos fechas, por tipo y por habitación. */
export function disponibilidad(ctx: Ctx, desde: string, hasta: string, ignorarReserva?: number) {
  if (hasta <= desde) throw invalido('La fecha de salida debe ser posterior a la de entrada');
  const habitaciones = habitacionesActivas(ctx);
  const ocupaciones = cargarOcupaciones(ctx);
  const ignorar = ignorarReserva ? ({ clase: 'reserva', id: ignorarReserva } as const) : undefined;
  const libres = habitacionesLibres(habitaciones, ocupaciones, desde, hasta, ignorar);
  const cupos = cuposPorTipo(habitaciones, ocupaciones, desde, hasta, ignorar);
  const tipos = ctx.db.all<{ id: number; nombre: string; capacidad_min: number; capacidad_max: number }>(
    'SELECT id, nombre, capacidad_min, capacidad_max FROM tipos_habitacion WHERE activo = 1 ORDER BY orden, nombre',
  );
  return {
    desde,
    hasta,
    tipos: tipos.map((t) => ({
      ...t,
      total: habitaciones.filter((h) => h.tipo_id === t.id && h.estado !== 'fuera_servicio').length,
      disponibles: cupos[t.id] ?? 0,
      habitaciones: libres.filter((h) => h.tipo_id === t.id).map((h) => ({ id: h.id, numero: h.numero, capacidad_max: h.capacidad_max })),
    })),
  };
}

function resolver(ctx: Ctx, d: DatosReserva, propiaId?: number) {
  const hoy = ctx.hoy();
  if (d.fecha_salida <= d.fecha_entrada) throw invalido('La fecha de salida debe ser posterior a la de entrada');
  if (!propiaId && d.fecha_entrada < hoy) throw invalido('La fecha de entrada no puede ser anterior a hoy');
  if (!(d.personas >= 1)) throw invalido('Indique cuántas personas se alojan');

  const habitaciones = habitacionesActivas(ctx);
  const habitacion = d.habitacion_id ? habitaciones.find((h) => h.id === d.habitacion_id) : undefined;
  if (d.habitacion_id && !habitacion) throw noEncontrado('La habitación');
  const tipoId = habitacion?.tipo_id ?? d.tipo_id;
  if (!tipoId) throw invalido('Elija una habitación o un tipo de habitación');
  const tipo = ctx.db.get<{ id: number; nombre: string; capacidad_max: number }>(
    'SELECT id, nombre, capacidad_max FROM tipos_habitacion WHERE id = ?',
    tipoId,
  );
  if (!tipo) throw noEncontrado('El tipo de habitación');

  const capacidad = habitacion?.capacidad_max ?? tipo.capacidad_max;
  const ocupan = d.personas + (ctx.config('negocio').ninos_cuentan_capacidad ? (d.ninos ?? 0) : 0);
  if (ocupan > capacidad) {
    throw invalido(`${habitacion ? `La habitación ${habitacion.numero}` : `El tipo ${tipo.nombre}`} admite hasta ${capacidad} personas`);
  }

  const ocupaciones = cargarOcupaciones(ctx);
  const ignorar = propiaId ? ({ clase: 'reserva', id: propiaId } as const) : undefined;
  if (habitacion) {
    if (habitacion.estado === 'fuera_servicio') throw conflicto(`La habitación ${habitacion.numero} está fuera de servicio`);
    const libre = habitacionesLibres(habitaciones, ocupaciones, d.fecha_entrada, d.fecha_salida, ignorar).some((h) => h.id === habitacion.id);
    if (!libre) throw conflicto(`La habitación ${habitacion.numero} no está disponible en esas fechas`);
  }
  const cupos = cuposPorTipo(habitaciones, ocupaciones, d.fecha_entrada, d.fecha_salida, ignorar);
  if ((cupos[tipoId] ?? 0) <= 0) throw conflicto(`No hay habitaciones ${tipo.nombre} disponibles en esas fechas`);

  const cliente = obtenerCliente(ctx, d.cliente_id);
  const estimado = cotizarEstadia(ctx, {
    tipo_id: tipoId,
    personas: d.personas,
    desde: d.fecha_entrada,
    hasta: d.fecha_salida,
    descuento: descuentoDe(cliente),
    desayunos: d.con_desayuno ? d.personas : 0,
  });
  return { tipoId, habitacion, estimado };
}

/** RF-19: reserva con fechas, habitación o tipo, cantidad de personas, seña y saldo pendiente. */
export function crearReserva(ctx: Ctx, d: DatosReserva): number {
  alertarNoDeseado(ctx, [d.cliente_id], !!d.confirmar_no_deseado);
  const { tipoId, habitacion, estimado } = resolver(ctx, d);
  return ctx.db.tx(() => {
    const id = ctx.db.insertar('reservas', {
      cliente_id: d.cliente_id,
      tipo_id: tipoId,
      habitacion_id: habitacion?.id ?? null,
      fecha_entrada: d.fecha_entrada,
      fecha_salida: d.fecha_salida,
      personas: d.personas,
      ninos: d.ninos ?? 0,
      con_desayuno: !!d.con_desayuno,
      monto_estimado: estimado.total,
      observaciones: d.observaciones?.trim() || null,
      creado_en: ctx.ahora(),
      creado_por: ctx.usuario.id,
    });
    if (d.sena?.length) registrarPagos(ctx, { reserva_id: id }, d.sena, 'sena', null, 'Seña de reserva');
    ctx.auditar({ accion: 'crear', entidad: 'reserva', entidad_id: id, despues: { ...d, sena: undefined, monto_estimado: estimado.total } });
    return id;
  });
}

function exigirPendiente(ctx: Ctx, id: number): Reserva {
  const r = ctx.db.get<Reserva>('SELECT * FROM reservas WHERE id = ?', id);
  if (!r) throw noEncontrado('La reserva');
  if (r.estado !== 'pendiente') throw conflicto('La reserva ya no está pendiente');
  return r;
}

export function editarReserva(ctx: Ctx, id: number, d: Omit<DatosReserva, 'cliente_id' | 'sena'>): void {
  const antes = exigirPendiente(ctx, id);
  const { tipoId, habitacion, estimado } = resolver(ctx, { ...d, cliente_id: antes.cliente_id }, id);
  ctx.db.actualizar('reservas', id, {
    tipo_id: tipoId,
    habitacion_id: habitacion?.id ?? null,
    fecha_entrada: d.fecha_entrada,
    fecha_salida: d.fecha_salida,
    personas: d.personas,
    ninos: d.ninos ?? 0,
    con_desayuno: !!d.con_desayuno,
    monto_estimado: estimado.total,
    observaciones: d.observaciones?.trim() || null,
  });
  ctx.auditar({ accion: 'editar', entidad: 'reserva', entidad_id: id, antes, despues: d });
}

export function agregarSena(ctx: Ctx, id: number, pagos: PagoEntrada[]): void {
  exigirPendiente(ctx, id);
  if (pagos.length === 0) throw invalido('Ingrese el monto de la seña');
  ctx.db.tx(() => registrarPagos(ctx, { reserva_id: id }, pagos, 'sena', null, 'Seña de reserva'));
}

export function senaDe(ctx: Ctx, reservaId: number): number {
  return (
    ctx.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(CASE WHEN tipo = 'ingreso' THEN monto_gs ELSE -monto_gs END), 0) AS total
       FROM movimientos WHERE reserva_id = ? AND estadia_id IS NULL AND anulado = 0`,
      reservaId,
    )?.total ?? 0
  );
}

/** Cancela la reserva. La seña se puede devolver, total o parcialmente, como egreso de caja. */
export function cancelarReserva(
  ctx: Ctx,
  id: number,
  d: { motivo: string; no_show?: boolean; devolver?: { monto: number; forma_pago: PagoEntrada['forma_pago'] } | null },
): void {
  const r = exigirPendiente(ctx, id);
  if (!d.motivo?.trim()) throw invalido('Indique el motivo');
  const sena = senaDe(ctx, id);
  if (d.devolver && d.devolver.monto > sena) throw invalido('No se puede devolver más que la seña recibida');
  ctx.db.tx(() => {
    if (d.devolver && d.devolver.monto > 0) {
      registrarMovimiento(ctx, {
        tipo: 'egreso',
        concepto: 'devolucion',
        forma_pago: d.devolver.forma_pago,
        monto: d.devolver.monto,
        descripcion: 'Devolución de seña',
        reserva_id: id,
      });
    }
    ctx.db.run(
      'UPDATE reservas SET estado = ?, cancelada_en = ?, cancelada_por = ?, cancelada_motivo = ? WHERE id = ?',
      d.no_show ? 'no_show' : 'cancelada',
      ctx.ahora(),
      ctx.usuario.id,
      d.motivo.trim(),
      id,
    );
    ctx.auditar({ accion: 'anular', entidad: 'reserva', entidad_id: id, antes: r, motivo: d.motivo, despues: { devuelto: d.devolver?.monto ?? 0 } });
  });
}

const SELECT = `SELECT r.*, c.nombre, c.apellido, c.documento, c.telefono, c.no_deseado, c.no_deseado_motivo,
    t.nombre AS tipo, h.numero AS habitacion, u.nombre AS creado_por_nombre,
    COALESCE((SELECT SUM(CASE WHEN m.tipo = 'ingreso' THEN m.monto_gs ELSE -m.monto_gs END)
              FROM movimientos m WHERE m.reserva_id = r.id AND m.estadia_id IS NULL AND m.anulado = 0), 0) AS sena
  FROM reservas r
  JOIN clientes c ON c.id = r.cliente_id
  JOIN tipos_habitacion t ON t.id = r.tipo_id
  LEFT JOIN habitaciones h ON h.id = r.habitacion_id
  LEFT JOIN usuarios u ON u.id = r.creado_por`;

export function obtenerReserva(ctx: Ctx, id: number) {
  const r = ctx.db.get<Reserva & { sena: number }>(`${SELECT} WHERE r.id = ?`, id);
  if (!r) throw noEncontrado('La reserva');
  const pagos = ctx.db.all(
    `SELECT m.id, m.fecha, m.tipo, m.concepto, m.forma_pago, m.moneda, m.monto, m.monto_gs, m.referencia, u.nombre AS usuario
     FROM movimientos m JOIN usuarios u ON u.id = m.usuario_id
     WHERE m.reserva_id = ? AND m.estadia_id IS NULL AND m.anulado = 0 ORDER BY m.id`,
    id,
  );
  return { ...r, saldo: r.monto_estimado - r.sena, pagos };
}

export function listarReservas(ctx: Ctx, f: { estado?: string; desde?: string; hasta?: string; q?: string }) {
  const filtros: string[] = ['1 = 1'];
  const params: (string | number)[] = [];
  if (f.estado && f.estado !== 'todas') {
    filtros.push('r.estado = ?');
    params.push(f.estado);
  }
  if (f.desde) {
    filtros.push('r.fecha_salida > ?');
    params.push(f.desde);
  }
  if (f.hasta) {
    filtros.push('r.fecha_entrada <= ?');
    params.push(f.hasta);
  }
  if (f.q?.trim()) {
    const patron = `%${f.q.trim().replace(/[%_]/g, '')}%`;
    filtros.push("(c.nombre || ' ' || c.apellido LIKE ? OR c.documento LIKE ? OR c.telefono LIKE ?)");
    params.push(patron, patron, patron);
  }
  return ctx.db
    .all<Reserva & { sena: number }>(`${SELECT} WHERE ${filtros.join(' AND ')} ORDER BY r.fecha_entrada, r.id LIMIT 400`, ...params)
    .map((r) => ({ ...r, saldo: r.monto_estimado - r.sena }));
}
