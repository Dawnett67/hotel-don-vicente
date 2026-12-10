import type { ConceptoMovimiento, FormaPago } from '../../shared/tipos';
import { aGuaranies, arqueoCaja, MONEDA_BASE, type Arqueo } from '../domain/caja';
import { minutosDe, minutosDelDia } from '../domain/fechas';
import type { Ctx } from '../nucleo/contexto';
import { conflicto, invalido, noEncontrado } from '../nucleo/errores';
import { cotizacionParaCobro, cotizacionVigente } from './monedas';

export interface Movimiento {
  id: number;
  caja_id: number;
  fecha: string;
  tipo: 'ingreso' | 'egreso';
  concepto: ConceptoMovimiento;
  forma_pago: FormaPago;
  moneda: string;
  monto: number;
  cotizacion: number;
  monto_gs: number;
  descripcion: string | null;
  referencia: string | null;
  estadia_id: number | null;
  reserva_id: number | null;
  gasto_id: number | null;
  grupo: string | null;
  usuario_id: number;
  anulado: number;
  anulado_motivo: string | null;
}

export interface NuevoMovimiento {
  tipo: 'ingreso' | 'egreso';
  concepto: ConceptoMovimiento;
  forma_pago: FormaPago;
  moneda?: string;
  monto: number;
  descripcion?: string | null;
  referencia?: string | null;
  estadia_id?: number | null;
  reserva_id?: number | null;
  gasto_id?: number | null;
  grupo?: string | null;
}

/** Turno configurado que contiene la hora actual. Contempla turnos que cruzan la medianoche. */
export function turnoActual(ctx: Ctx): { id: number; nombre: string } | undefined {
  const ahora = minutosDelDia(ctx.ahora());
  const turnos = ctx.db.all<{ id: number; nombre: string; hora_inicio: string; hora_fin: string }>(
    'SELECT id, nombre, hora_inicio, hora_fin FROM turnos_config WHERE activo = 1 ORDER BY orden',
  );
  return turnos.find((t) => {
    const inicio = minutosDe(t.hora_inicio);
    const fin = minutosDe(t.hora_fin);
    return inicio < fin ? ahora >= inicio && ahora < fin : ahora >= inicio || ahora < fin;
  });
}

/** RF-32: apertura de caja por turno con monto inicial y recepcionista responsable. */
export function abrirCaja(
  ctx: Ctx,
  d: { turno_id?: number | null; iniciales?: Record<string, number>; observaciones?: string | null },
): number {
  if (ctx.caja()) throw conflicto('Ya hay una caja abierta. Ciérrela antes de abrir otra.');
  const turno = d.turno_id
    ? ctx.db.get<{ id: number; nombre: string }>('SELECT id, nombre FROM turnos_config WHERE id = ?', d.turno_id)
    : turnoActual(ctx);
  const iniciales = { [MONEDA_BASE]: 0, ...(d.iniciales ?? {}) };
  for (const [moneda, monto] of Object.entries(iniciales)) {
    if (monto < 0) throw invalido('El monto inicial no puede ser negativo');
    if (!ctx.db.get('SELECT 1 FROM monedas WHERE codigo = ? AND activa = 1', moneda)) throw invalido(`Moneda inválida: ${moneda}`);
  }
  return ctx.db.tx(() => {
    const id = ctx.db.insertar('cajas', {
      turno_id: turno?.id ?? null,
      turno_nombre: turno?.nombre ?? 'Sin turno',
      usuario_id: ctx.usuario.id,
      abierta_en: ctx.ahora(),
      observaciones: d.observaciones ?? null,
    });
    for (const [moneda, inicial] of Object.entries(iniciales)) {
      if (moneda !== MONEDA_BASE && !inicial) continue;
      ctx.db.insertar('caja_arqueos', { caja_id: id, moneda, inicial });
    }
    ctx.auditar({ accion: 'abrir', entidad: 'caja', entidad_id: id, despues: { turno: turno?.nombre, iniciales } });
    return id;
  });
}

/** RF-33: todo ingreso o egreso queda en la caja abierta, con forma de pago, moneda y cotización. */
export function registrarMovimiento(ctx: Ctx, m: NuevoMovimiento): Movimiento {
  const caja = ctx.exigirCaja();
  if (!(m.monto > 0)) throw invalido('El monto debe ser mayor a cero');
  const moneda = m.moneda ?? MONEDA_BASE;
  const cotizacion = cotizacionParaCobro(ctx.db, moneda, ctx.hoy());
  const monto = moneda === MONEDA_BASE ? Math.round(m.monto) : Math.round(m.monto * 100) / 100;
  const id = ctx.db.insertar('movimientos', {
    caja_id: caja.id,
    fecha: ctx.ahora(),
    tipo: m.tipo,
    concepto: m.concepto,
    forma_pago: m.forma_pago,
    moneda,
    monto,
    cotizacion,
    monto_gs: aGuaranies(monto, cotizacion),
    descripcion: m.descripcion ?? null,
    referencia: m.referencia ?? null,
    estadia_id: m.estadia_id ?? null,
    reserva_id: m.reserva_id ?? null,
    gasto_id: m.gasto_id ?? null,
    grupo: m.grupo ?? null,
    usuario_id: ctx.usuario.id,
  });
  return ctx.db.get<Movimiento>('SELECT * FROM movimientos WHERE id = ?', id)!;
}

/** Solo se anulan movimientos de la caja abierta: una caja cerrada no cambia su balance. */
export function anularMovimiento(ctx: Ctx, id: number, motivo: string): void {
  const m = ctx.db.get<Movimiento>('SELECT * FROM movimientos WHERE id = ?', id);
  if (!m) throw noEncontrado('El movimiento');
  if (m.anulado) throw conflicto('El movimiento ya está anulado');
  const caja = ctx.exigirCaja();
  if (m.caja_id !== caja.id) {
    throw conflicto('El movimiento pertenece a una caja cerrada. Registre un movimiento de corrección en la caja actual.');
  }
  ctx.db.tx(() => {
    const ids = m.grupo
      ? ctx.db.all<{ id: number }>("SELECT id FROM movimientos WHERE grupo = ? AND concepto = 'vuelto' AND anulado = 0", m.grupo).map((x) => x.id)
      : [];
    for (const mid of [id, ...ids]) {
      ctx.db.run(
        'UPDATE movimientos SET anulado = 1, anulado_motivo = ?, anulado_por = ?, anulado_en = ? WHERE id = ?',
        motivo,
        ctx.usuario.id,
        ctx.ahora(),
        mid,
      );
    }
    ctx.db.run('UPDATE cargos SET pagado_movimiento_id = NULL WHERE pagado_movimiento_id = ?', id);
    ctx.auditar({ accion: 'anular', entidad: 'movimiento', entidad_id: id, antes: m, motivo });
  });
}

export interface DetalleCaja {
  caja: Record<string, unknown>;
  movimientos: (Movimiento & { usuario: string })[];
  arqueo: Arqueo;
  arqueos: { moneda: string; inicial: number; esperado: number | null; contado: number | null; diferencia: number | null; cotizacion: number | null }[];
}

export function detalleCaja(ctx: Ctx, id: number): DetalleCaja {
  const caja = ctx.db.get<Record<string, unknown>>(
    `SELECT c.*, u.nombre AS usuario, cu.nombre AS cerrada_por_nombre
     FROM cajas c JOIN usuarios u ON u.id = c.usuario_id LEFT JOIN usuarios cu ON cu.id = c.cerrada_por
     WHERE c.id = ?`,
    id,
  );
  if (!caja) throw noEncontrado('La caja');
  const movimientos = ctx.db.all<Movimiento & { usuario: string }>(
    `SELECT m.*, u.nombre AS usuario,
            (SELECT h.numero FROM estadias e JOIN habitaciones h ON h.id = e.habitacion_id WHERE e.id = m.estadia_id) AS habitacion
     FROM movimientos m JOIN usuarios u ON u.id = m.usuario_id
     WHERE m.caja_id = ? ORDER BY m.id DESC`,
    id,
  );
  const arqueos = ctx.db.all<DetalleCaja['arqueos'][number]>(
    'SELECT moneda, inicial, esperado, contado, diferencia, cotizacion FROM caja_arqueos WHERE caja_id = ?',
    id,
  );
  const iniciales = Object.fromEntries(arqueos.map((a) => [a.moneda, a.inicial]));
  const arqueo = arqueoCaja(iniciales, movimientos.filter((m) => !m.anulado));
  return { caja, movimientos, arqueo, arqueos };
}

/** RF-34: cierre con monto esperado, monto contado y diferencia por moneda. */
export function cerrarCaja(ctx: Ctx, d: { contado: Record<string, number>; observaciones?: string | null }): DetalleCaja {
  const caja = ctx.exigirCaja();
  const { arqueo } = detalleCaja(ctx, caja.id);
  const hoy = ctx.hoy();
  ctx.db.tx(() => {
    for (const e of arqueo.efectivo) {
      const contado = d.contado[e.moneda];
      if (contado == null || contado < 0) throw invalido(`Ingrese el efectivo contado en ${e.moneda}`);
      const cotizacion = e.moneda === MONEDA_BASE ? 1 : (cotizacionVigente(ctx.db, e.moneda, hoy)?.valor ?? null);
      const diferencia = Math.round((contado - e.esperado) * 100) / 100;
      ctx.db.run(
        `INSERT INTO caja_arqueos (caja_id, moneda, inicial, esperado, contado, diferencia, cotizacion) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(caja_id, moneda) DO UPDATE SET esperado = excluded.esperado, contado = excluded.contado,
           diferencia = excluded.diferencia, cotizacion = excluded.cotizacion`,
        caja.id,
        e.moneda,
        e.inicial,
        e.esperado,
        contado,
        diferencia,
        cotizacion,
      );
    }
    ctx.db.run(
      'UPDATE cajas SET cerrada_en = ?, cerrada_por = ?, observaciones = COALESCE(?, observaciones) WHERE id = ?',
      ctx.ahora(),
      ctx.usuario.id,
      d.observaciones || null,
      caja.id,
    );
    ctx.auditar({
      accion: 'cerrar',
      entidad: 'caja',
      entidad_id: caja.id,
      despues: { efectivo: arqueo.efectivo, contado: d.contado },
    });
  });
  return detalleCaja(ctx, caja.id);
}

export interface FilaCierre {
  id: number;
  turno_nombre: string;
  usuario: string;
  abierta_en: string;
  cerrada_en: string | null;
  inicial: number;
  ingresos: number;
  /** Vueltos, devoluciones, gastos y otros pagos. Sin los retiros para el banco. */
  egresos: number;
  /** Retiros para depósito bancario. */
  retiros: number;
  efectivo: number;
  transferencia: number;
  qr: number;
  tarjeta: number;
  esperado: number | null;
  contado: number | null;
  diferencia: number | null;
}

/** RF-36: cierres entre dos fechas, para ver por turno, por día o por recepcionista. */
export function listarCierres(ctx: Ctx, f: { desde: string; hasta: string; usuario_id?: number }): FilaCierre[] {
  const formas = (['efectivo', 'transferencia', 'qr', 'tarjeta'] as const)
    .map(
      (fp) =>
        `COALESCE((SELECT SUM(monto_gs) FROM movimientos m WHERE m.caja_id = c.id AND m.anulado = 0 AND m.tipo = 'ingreso' AND m.forma_pago = '${fp}'), 0) AS ${fp}`,
    )
    .join(',\n');
  return ctx.db.all<FilaCierre>(
    `SELECT c.id, c.turno_nombre, u.nombre AS usuario, c.abierta_en, c.cerrada_en,
       COALESCE(a.inicial, 0) AS inicial,
       COALESCE((SELECT SUM(monto_gs) FROM movimientos m WHERE m.caja_id = c.id AND m.anulado = 0 AND m.tipo = 'ingreso'), 0) AS ingresos,
       COALESCE((SELECT SUM(monto_gs) FROM movimientos m WHERE m.caja_id = c.id AND m.anulado = 0 AND m.tipo = 'egreso' AND m.concepto <> 'retiro'), 0) AS egresos,
       COALESCE((SELECT SUM(monto_gs) FROM movimientos m WHERE m.caja_id = c.id AND m.anulado = 0 AND m.tipo = 'egreso' AND m.concepto = 'retiro'), 0) AS retiros,
       ${formas},
       a.esperado, a.contado, a.diferencia
     FROM cajas c
     JOIN usuarios u ON u.id = c.usuario_id
     LEFT JOIN caja_arqueos a ON a.caja_id = c.id AND a.moneda = '${MONEDA_BASE}'
     WHERE substr(c.abierta_en, 1, 10) BETWEEN ? AND ? AND (? IS NULL OR c.usuario_id = ?)
     ORDER BY c.abierta_en DESC`,
    f.desde,
    f.hasta,
    f.usuario_id ?? null,
    f.usuario_id ?? null,
  );
}

// ───────────────────────── Retiro de caja para depósito bancario

export interface Retiro {
  id: number;
  caja_id: number;
  fecha: string;
  moneda: string;
  monto: number;
  monto_gs: number;
  /** Banco o cuenta de destino. */
  descripcion: string | null;
  /** Número de boleta de depósito. Se puede cargar después. */
  referencia: string | null;
  usuario: string;
  turno_nombre: string;
  anulado: number;
  anulado_motivo: string | null;
}

const SELECT_RETIRO = `SELECT m.id, m.caja_id, m.fecha, m.moneda, m.monto, m.monto_gs, m.descripcion, m.referencia, m.anulado, m.anulado_motivo,
    u.nombre AS usuario, c.turno_nombre
  FROM movimientos m JOIN usuarios u ON u.id = m.usuario_id JOIN cajas c ON c.id = m.caja_id
  WHERE m.concepto = 'retiro' AND m.tipo = 'egreso'`;

export function obtenerRetiro(ctx: Ctx, id: number): Retiro {
  const r = ctx.db.get<Retiro>(`${SELECT_RETIRO} AND m.id = ?`, id);
  if (!r) throw noEncontrado('El retiro');
  return r;
}

/**
 * Saca efectivo de la caja para depositarlo en el banco y deja el registro.
 * No es un gasto: baja el efectivo que se espera en el cajón, pero no el resultado del día ni del mes.
 */
export function retirarParaBanco(
  ctx: Ctx,
  d: { monto: number; moneda?: string; banco: string; boleta?: string | null; observacion?: string | null },
): Retiro {
  const caja = ctx.exigirCaja();
  const moneda = d.moneda ?? MONEDA_BASE;
  if (!d.banco?.trim()) throw invalido('Indique el banco o la cuenta donde se deposita');
  if (!(d.monto > 0)) throw invalido('El monto debe ser mayor a cero');
  const enCaja = detalleCaja(ctx, caja.id).arqueo.efectivo.find((e) => e.moneda === moneda)?.esperado ?? 0;
  if (d.monto > enCaja) {
    const disponible = moneda === MONEDA_BASE ? `Gs. ${Math.round(enCaja).toLocaleString('es-PY')}` : `${moneda} ${enCaja.toLocaleString('es-PY')}`;
    throw invalido(`En la caja hay ${disponible} en efectivo. No se puede retirar más de lo que hay.`);
  }
  return ctx.db.tx(() => {
    const destino = d.observacion?.trim() ? `${d.banco.trim()} · ${d.observacion.trim()}` : d.banco.trim();
    const m = registrarMovimiento(ctx, {
      tipo: 'egreso',
      concepto: 'retiro',
      forma_pago: 'efectivo',
      moneda,
      monto: d.monto,
      descripcion: destino,
      referencia: d.boleta?.trim() || null,
    });
    ctx.auditar({
      accion: 'retiro_banco',
      entidad: 'movimiento',
      entidad_id: m.id,
      descripcion: `Retiro para depósito bancario: ${destino}`,
      despues: { moneda, monto: m.monto, monto_gs: m.monto_gs, banco: destino, boleta: m.referencia },
    });
    return obtenerRetiro(ctx, m.id);
  });
}

/** La boleta se suele tener recién al volver del banco: se carga después sobre el mismo retiro. */
export function cargarBoleta(ctx: Ctx, id: number, boleta: string): Retiro {
  const antes = obtenerRetiro(ctx, id);
  if (antes.anulado) throw conflicto('El retiro está anulado');
  if (!boleta?.trim()) throw invalido('Ingrese el número de boleta');
  ctx.db.run('UPDATE movimientos SET referencia = ? WHERE id = ?', boleta.trim(), id);
  ctx.auditar({ accion: 'editar', entidad: 'movimiento', entidad_id: id, descripcion: 'Boleta de depósito', antes: { boleta: antes.referencia }, despues: { boleta: boleta.trim() } });
  return obtenerRetiro(ctx, id);
}

/** Registro de los retiros para el banco entre dos fechas. */
export function listarRetiros(ctx: Ctx, f: { desde: string; hasta: string }): { retiros: Retiro[]; total_gs: number } {
  const retiros = ctx.db.all<Retiro>(`${SELECT_RETIRO} AND substr(m.fecha, 1, 10) BETWEEN ? AND ? ORDER BY m.fecha DESC, m.id DESC`, f.desde, f.hasta);
  return { retiros, total_gs: retiros.filter((r) => !r.anulado).reduce((s, r) => s + r.monto_gs, 0) };
}
