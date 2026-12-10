import type { FormaPago } from '../../shared/tipos';
import { sumarMeses } from '../domain/fechas';
import type { Ctx } from '../nucleo/contexto';
import { conflicto, invalido, noEncontrado } from '../nucleo/errores';
import { anularMovimiento, registrarMovimiento } from './caja';

export interface Gasto {
  id: number;
  fecha: string;
  categoria_id: number;
  categoria: string;
  monto: number;
  descripcion: string;
  proveedor: string | null;
  forma_pago: FormaPago;
  /** Pagado con efectivo de la caja del turno: tiene un egreso asociado. */
  de_caja: number;
  movimiento_id: number | null;
  usuario_id: number;
  usuario: string;
  creado_en: string;
  anulado: number;
  anulado_motivo: string | null;
  anulado_por_nombre: string | null;
  anulado_en: string | null;
}

export interface DatosGasto {
  fecha: string;
  categoria_id: number;
  monto: number;
  descripcion: string;
  proveedor?: string | null;
  forma_pago: FormaPago;
  de_caja?: boolean;
}

const SELECT = `SELECT g.id, g.fecha, g.categoria_id, c.nombre AS categoria, g.monto, g.descripcion, g.proveedor, g.forma_pago,
    g.de_caja, g.movimiento_id, g.usuario_id, u.nombre AS usuario, g.creado_en,
    g.anulado, g.anulado_motivo, ua.nombre AS anulado_por_nombre, g.anulado_en
  FROM gastos g
  JOIN categorias_gasto c ON c.id = g.categoria_id
  JOIN usuarios u ON u.id = g.usuario_id
  LEFT JOIN usuarios ua ON ua.id = g.anulado_por`;

export function obtenerGasto(ctx: Ctx, id: number): Gasto {
  const g = ctx.db.get<Gasto>(`${SELECT} WHERE g.id = ?`, id);
  if (!g) throw noEncontrado('El gasto');
  return g;
}

/** Gastos entre dos fechas, incluidos los anulados (vienen marcados). */
export function listarGastos(ctx: Ctx, f: { desde: string; hasta: string; categoria_id?: number }): Gasto[] {
  ctx.exigirAdmin();
  return ctx.db.all<Gasto>(
    `${SELECT} WHERE g.fecha BETWEEN ? AND ? AND (? IS NULL OR g.categoria_id = ?) ORDER BY g.fecha DESC, g.id DESC LIMIT 1000`,
    f.desde,
    f.hasta,
    f.categoria_id ?? null,
    f.categoria_id ?? null,
  );
}

function validar(ctx: Ctx, d: { fecha: string; categoria_id: number; monto: number; descripcion: string }) {
  if (!d.descripcion.trim()) throw invalido('Describa el gasto');
  if (!Number.isInteger(d.monto) || d.monto <= 0) throw invalido('El monto debe ser un número entero mayor a cero');
  if (d.fecha > ctx.hoy()) throw invalido('La fecha del gasto no puede ser futura');
  const categoria = ctx.db.get<{ activo: number }>('SELECT activo FROM categorias_gasto WHERE id = ?', d.categoria_id);
  if (!categoria) throw invalido('Elija una categoría de gasto');
  return categoria;
}

/**
 * RF-42: registro de un gasto. Si se paga con efectivo de la caja, sale además como egreso del turno,
 * para que el arqueo cierre.
 */
export function crearGasto(ctx: Ctx, d: DatosGasto): Gasto {
  ctx.exigirAdmin();
  const categoria = validar(ctx, d);
  if (!categoria.activo) throw invalido('La categoría está dada de baja. Elija otra.');
  if (d.de_caja) {
    if (d.forma_pago !== 'efectivo') throw invalido('De la caja solo sale efectivo. Para otra forma de pago desmarque "pagado de la caja".');
    if (d.fecha !== ctx.hoy()) throw invalido('Un gasto pagado de la caja se registra con la fecha de hoy, que es cuando sale el dinero.');
    ctx.exigirCaja();
  }
  return ctx.db.tx(() => {
    const id = ctx.db.insertar('gastos', {
      fecha: d.fecha,
      categoria_id: d.categoria_id,
      monto: d.monto,
      descripcion: d.descripcion.trim(),
      proveedor: d.proveedor?.trim() || null,
      forma_pago: d.forma_pago,
      de_caja: !!d.de_caja,
      usuario_id: ctx.usuario.id,
      creado_en: ctx.ahora(),
    });
    if (d.de_caja) {
      const movimiento = registrarMovimiento(ctx, {
        tipo: 'egreso',
        concepto: 'gasto',
        forma_pago: 'efectivo',
        monto: d.monto,
        descripcion: d.descripcion.trim(),
        gasto_id: id,
      });
      ctx.db.run('UPDATE gastos SET movimiento_id = ? WHERE id = ?', movimiento.id, id);
    }
    const gasto = obtenerGasto(ctx, id);
    ctx.auditar({
      accion: 'crear',
      entidad: 'gasto',
      entidad_id: id,
      descripcion: gasto.descripcion,
      despues: { fecha: gasto.fecha, categoria: gasto.categoria, monto: gasto.monto, descripcion: gasto.descripcion, proveedor: gasto.proveedor, forma_pago: gasto.forma_pago, de_caja: gasto.de_caja },
    });
    return gasto;
  });
}

/**
 * Corrige cualquier dato de un gasto. Si se pagó con efectivo de la caja abierta, el egreso del turno se corrige con él.
 * Si esa caja ya cerró, el cierre no se modifica y se avisa.
 */
export function editarGasto(ctx: Ctx, id: number, d: Partial<Omit<DatosGasto, 'de_caja'>>): Gasto & { aviso: string | null } {
  ctx.exigirAdmin();
  const antes = obtenerGasto(ctx, id);
  if (antes.anulado) throw conflicto('El gasto está anulado');
  const nuevo = {
    fecha: d.fecha ?? antes.fecha,
    categoria_id: d.categoria_id ?? antes.categoria_id,
    monto: d.monto ?? antes.monto,
    descripcion: (d.descripcion ?? antes.descripcion).trim(),
    proveedor: d.proveedor === undefined ? antes.proveedor : d.proveedor?.trim() || null,
    forma_pago: d.forma_pago ?? antes.forma_pago,
  };
  validar(ctx, nuevo);
  if (antes.de_caja && nuevo.forma_pago !== 'efectivo') {
    throw invalido('Este gasto se pagó con efectivo de la caja. Para cambiar la forma de pago, anúlelo y regístrelo de nuevo.');
  }
  return ctx.db.tx(() => {
    let aviso: string | null = null;
    if (antes.movimiento_id) {
      const m = ctx.db.get<{ caja_id: number; anulado: number }>('SELECT caja_id, anulado FROM movimientos WHERE id = ?', antes.movimiento_id);
      if (m && !m.anulado) {
        if (ctx.caja()?.id === m.caja_id) {
          ctx.db.run('UPDATE movimientos SET monto = ?, monto_gs = ?, descripcion = ? WHERE id = ?', nuevo.monto, nuevo.monto, nuevo.descripcion, antes.movimiento_id);
        } else if (nuevo.monto !== antes.monto) {
          aviso = 'El gasto quedó corregido. El egreso de la caja de ese turno conserva el monto original, porque esa caja ya se cerró.';
        }
      }
    }
    ctx.db.actualizar('gastos', id, nuevo);
    const despues = obtenerGasto(ctx, id);
    const resumen = (g: Gasto) => ({ fecha: g.fecha, categoria: g.categoria, monto: g.monto, descripcion: g.descripcion, proveedor: g.proveedor, forma_pago: g.forma_pago });
    ctx.auditar({ accion: 'editar', entidad: 'gasto', entidad_id: id, descripcion: despues.descripcion, antes: resumen(antes), despues: resumen(despues) });
    return { ...despues, aviso };
  });
}

/**
 * Anula un gasto con motivo. Si su egreso está en la caja abierta también se anula;
 * una caja cerrada no cambia su balance, así que se avisa cómo corregir.
 */
export function anularGasto(ctx: Ctx, id: number, motivo: string): { ok: true; aviso: string | null } {
  ctx.exigirAdmin();
  if (!motivo?.trim()) throw invalido('Indique el motivo');
  const g = obtenerGasto(ctx, id);
  if (g.anulado) throw conflicto('El gasto ya está anulado');
  return ctx.db.tx(() => {
    let aviso: string | null = null;
    if (g.movimiento_id) {
      const m = ctx.db.get<{ caja_id: number; anulado: number }>('SELECT caja_id, anulado FROM movimientos WHERE id = ?', g.movimiento_id);
      if (m && !m.anulado) {
        if (ctx.caja()?.id === m.caja_id) {
          anularMovimiento(ctx, g.movimiento_id, `Gasto anulado: ${motivo.trim()}`);
        } else {
          aviso =
            'El gasto quedó anulado, pero su egreso pertenece a una caja ya cerrada y ese balance no se modifica. ' +
            'Si el dinero volvió, regístrelo como ingreso en la caja actual.';
        }
      }
    }
    ctx.db.run('UPDATE gastos SET anulado = 1, anulado_motivo = ?, anulado_por = ?, anulado_en = ? WHERE id = ?', motivo.trim(), ctx.usuario.id, ctx.ahora(), id);
    ctx.auditar({
      accion: 'anular',
      entidad: 'gasto',
      entidad_id: id,
      descripcion: g.descripcion,
      antes: { fecha: g.fecha, categoria: g.categoria, monto: g.monto, descripcion: g.descripcion, forma_pago: g.forma_pago, de_caja: g.de_caja },
      motivo: motivo.trim(),
    });
    return { ok: true as const, aviso };
  });
}

export interface ResumenGastos {
  mes: string;
  mes_anterior: string;
  total: number;
  total_anterior: number;
  cantidad: number;
  /** Variación del total contra el mes anterior, en porcentaje. Nulo si el mes anterior no tuvo gastos. */
  variacion_pct: number | null;
  categorias: {
    categoria_id: number;
    categoria: string;
    total: number;
    cantidad: number;
    anterior: number;
    /** Parte del total del mes, en porcentaje. */
    porcentaje: number;
    variacion_pct: number | null;
  }[];
  /** Total de cada uno de los últimos seis meses, del más antiguo al consultado. */
  ultimos_meses: { mes: string; total: number }[];
}

const variacion = (actual: number, anterior: number) => (anterior > 0 ? Math.round(((actual - anterior) / anterior) * 100) : null);

/** RF-43: gastos del mes por categoría, comparados con el mes anterior. No cuenta los anulados. */
export function resumenGastos(ctx: Ctx, mes: string): ResumenGastos {
  ctx.exigirAdmin();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw invalido('Indique el mes como AAAA-MM');
  const inicio = `${mes}-01`;
  const anterior = sumarMeses(inicio, -1).slice(0, 7);
  const siguiente = sumarMeses(inicio, 1);

  const filas = ctx.db.all<{ categoria_id: number; categoria: string; total: number; cantidad: number; anterior: number }>(
    `SELECT c.id AS categoria_id, c.nombre AS categoria,
            COALESCE(SUM(CASE WHEN substr(g.fecha, 1, 7) = ? THEN g.monto END), 0) AS total,
            COUNT(CASE WHEN substr(g.fecha, 1, 7) = ? THEN 1 END) AS cantidad,
            COALESCE(SUM(CASE WHEN substr(g.fecha, 1, 7) = ? THEN g.monto END), 0) AS anterior
     FROM gastos g JOIN categorias_gasto c ON c.id = g.categoria_id
     WHERE g.anulado = 0 AND g.fecha >= ? AND g.fecha < ?
     GROUP BY c.id ORDER BY total DESC, anterior DESC, c.nombre`,
    mes,
    mes,
    anterior,
    `${anterior}-01`,
    siguiente,
  );
  const total = filas.reduce((s, f) => s + f.total, 0);
  const total_anterior = filas.reduce((s, f) => s + f.anterior, 0);

  const desdeSeis = sumarMeses(inicio, -5);
  const porMes = new Map(
    ctx.db
      .all<{ mes: string; total: number }>(
        'SELECT substr(fecha, 1, 7) AS mes, SUM(monto) AS total FROM gastos WHERE anulado = 0 AND fecha >= ? AND fecha < ? GROUP BY 1',
        desdeSeis,
        siguiente,
      )
      .map((f) => [f.mes, f.total]),
  );
  const ultimos_meses = Array.from({ length: 6 }, (_, i) => {
    const m = sumarMeses(desdeSeis, i).slice(0, 7);
    return { mes: m, total: porMes.get(m) ?? 0 };
  });

  return {
    mes,
    mes_anterior: anterior,
    total,
    total_anterior,
    cantidad: filas.reduce((s, f) => s + f.cantidad, 0),
    variacion_pct: variacion(total, total_anterior),
    categorias: filas.map((f) => ({
      ...f,
      porcentaje: total > 0 ? Math.round((f.total / total) * 100) : 0,
      variacion_pct: variacion(f.total, f.anterior),
    })),
    ultimos_meses,
  };
}
