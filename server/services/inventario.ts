import type { Ctx } from '../nucleo/contexto';
import { conflicto, invalido, noEncontrado } from '../nucleo/errores';

export interface Articulo {
  id: number;
  nombre: string;
  categoria: string;
  unidad: string;
  stock_minimo: number;
  activo: number;
  /** Entradas − salidas ± ajustes, sin contar movimientos anulados. */
  stock: number;
  /** El stock llegó al mínimo: hay que reponer. */
  bajo_minimo: boolean;
  /** Producto del frigobar ligado a este artículo, si lo hay. */
  producto: string | null;
  ultimo_costo: number | null;
  ultimo_movimiento: string | null;
}

export interface MovimientoStock {
  id: number;
  articulo_id: number;
  tipo: 'entrada' | 'salida' | 'ajuste';
  cantidad: number;
  costo_unitario: number | null;
  motivo: string | null;
  fecha: string;
  usuario_id: number | null;
  cargo_id: number | null;
  anulado: number;
  anulado_motivo: string | null;
}

export interface DatosArticulo {
  nombre: string;
  categoria: string;
  unidad: string;
  stock_minimo: number;
  activo?: boolean;
}

const redondear = (n: number) => Math.round(n * 1000) / 1000;

// Una salida resta; la entrada suma y el ajuste ya trae su signo.
const SUMA_STOCK = "SUM(CASE m.tipo WHEN 'salida' THEN -m.cantidad ELSE m.cantidad END)";

const SELECT = `SELECT a.id, a.nombre, a.categoria, a.unidad, a.stock_minimo, a.activo,
    COALESCE((SELECT ${SUMA_STOCK} FROM movimientos_stock m WHERE m.articulo_id = a.id AND m.anulado = 0), 0) AS stock,
    (SELECT p.nombre FROM productos p WHERE p.articulo_id = a.id ORDER BY p.activo DESC, p.id LIMIT 1) AS producto,
    (SELECT m.costo_unitario FROM movimientos_stock m
      WHERE m.articulo_id = a.id AND m.anulado = 0 AND m.tipo = 'entrada' AND m.costo_unitario IS NOT NULL
      ORDER BY m.fecha DESC, m.id DESC LIMIT 1) AS ultimo_costo,
    (SELECT MAX(m.fecha) FROM movimientos_stock m WHERE m.articulo_id = a.id AND m.anulado = 0) AS ultimo_movimiento
  FROM articulos a`;

type Fila = Omit<Articulo, 'bajo_minimo'>;

function completar(fila: Fila): Articulo {
  const stock = redondear(fila.stock);
  return { ...fila, stock, bajo_minimo: fila.stock_minimo > 0 && stock <= fila.stock_minimo };
}

/** RF-41: mercaderías de uso del hotel con su stock actual. */
export function listarArticulos(ctx: Ctx): Articulo[] {
  return ctx.db.all<Fila>(`${SELECT} ORDER BY a.categoria, a.nombre`).map(completar);
}

export function obtenerArticulo(ctx: Ctx, id: number): Articulo {
  const fila = ctx.db.get<Fila>(`${SELECT} WHERE a.id = ?`, id);
  if (!fila) throw noEncontrado('El artículo');
  return completar(fila);
}

function limpiar(d: Partial<DatosArticulo>) {
  const datos: Record<string, string | number | boolean> = {};
  if (d.nombre !== undefined) datos.nombre = d.nombre.trim();
  if (d.categoria !== undefined) datos.categoria = d.categoria.trim();
  if (d.unidad !== undefined) datos.unidad = d.unidad.trim();
  if (d.stock_minimo !== undefined) datos.stock_minimo = d.stock_minimo;
  if (d.activo !== undefined) datos.activo = d.activo;
  if (datos.nombre === '') throw invalido('Ingrese el nombre del artículo');
  if (datos.categoria === '') throw invalido('Ingrese la categoría');
  if (datos.unidad === '') throw invalido('Ingrese la unidad de medida');
  if (typeof datos.stock_minimo === 'number' && datos.stock_minimo < 0) throw invalido('El stock mínimo no puede ser negativo');
  return datos;
}

function verificarNombre(ctx: Ctx, nombre: string, propioId = 0) {
  const otro = ctx.db.get('SELECT 1 FROM articulos WHERE nombre = ? COLLATE NOCASE AND activo = 1 AND id <> ?', nombre, propioId);
  if (otro) throw conflicto('Ya existe un artículo activo con ese nombre');
}

export function crearArticulo(ctx: Ctx, d: DatosArticulo & { stock_inicial?: number }): Articulo {
  ctx.exigirAdmin();
  const datos = limpiar({ ...d, activo: d.activo ?? true });
  verificarNombre(ctx, String(datos.nombre));
  const inicial = d.stock_inicial ?? 0;
  if (inicial < 0) throw invalido('El stock inicial no puede ser negativo');
  return ctx.db.tx(() => {
    const id = ctx.db.insertar('articulos', datos);
    if (inicial > 0) {
      ctx.db.insertar('movimientos_stock', {
        articulo_id: id,
        tipo: 'entrada',
        cantidad: inicial,
        motivo: 'Stock inicial',
        fecha: ctx.ahora(),
        usuario_id: ctx.usuario.id,
      });
    }
    ctx.auditar({ accion: 'crear', entidad: 'articulo', entidad_id: id, descripcion: String(datos.nombre), despues: { ...datos, stock_inicial: inicial } });
    return obtenerArticulo(ctx, id);
  });
}

export function editarArticulo(ctx: Ctx, id: number, d: Partial<DatosArticulo>): Articulo {
  ctx.exigirAdmin();
  const antes = ctx.db.get<Record<string, unknown>>('SELECT nombre, categoria, unidad, stock_minimo, activo FROM articulos WHERE id = ?', id);
  if (!antes) throw noEncontrado('El artículo');
  const datos = limpiar(d);
  const quedaActivo = datos.activo === undefined ? !!antes.activo : !!datos.activo;
  if (quedaActivo && (datos.nombre !== undefined || datos.activo !== undefined)) {
    verificarNombre(ctx, String(datos.nombre ?? antes.nombre), id);
  }
  ctx.db.actualizar('articulos', id, datos);
  const despues = ctx.db.get('SELECT nombre, categoria, unidad, stock_minimo, activo FROM articulos WHERE id = ?', id);
  ctx.auditar({ accion: 'editar', entidad: 'articulo', entidad_id: id, descripcion: String(antes.nombre), antes, despues });
  return obtenerArticulo(ctx, id);
}

export interface NuevoMovimientoStock {
  tipo: 'entrada' | 'salida' | 'ajuste';
  /** Entrada y salida: cantidad positiva. Ajuste: con signo, lo que hay que sumar o restar. */
  cantidad: number;
  costo_unitario?: number | null;
  motivo?: string | null;
}

/** Entrada por compra, salida por uso interno o ajuste por conteo. El stock nunca queda negativo. */
export function registrarMovimientoStock(ctx: Ctx, articuloId: number, d: NuevoMovimientoStock): MovimientoStock {
  ctx.exigirAdmin();
  const a = obtenerArticulo(ctx, articuloId);
  if (!a.activo) throw conflicto('El artículo está dado de baja. Actívelo para registrar movimientos.');
  const motivo = d.motivo?.trim() || null;
  const cantidad = redondear(d.cantidad);

  if (d.tipo === 'ajuste') {
    if (!cantidad) throw invalido('Indique cuánto hay que sumar o restar');
    if (!motivo) throw invalido('Indique el motivo del ajuste');
    if (a.stock + cantidad < 0) throw invalido(`El ajuste dejaría el stock en negativo: hay ${a.stock} ${a.unidad}`);
  } else {
    if (!(cantidad > 0)) throw invalido('La cantidad debe ser mayor a cero');
    if (d.tipo === 'salida') {
      if (!motivo) throw invalido('Indique el motivo de la salida');
      if (cantidad > a.stock) throw invalido(`No hay stock suficiente: quedan ${a.stock} ${a.unidad}`);
    }
  }
  const costo = d.tipo === 'entrada' && d.costo_unitario != null ? d.costo_unitario : null;
  if (costo != null && (costo < 0 || !Number.isInteger(costo))) throw invalido('El costo unitario debe ser un número entero y no negativo');

  const id = ctx.db.insertar('movimientos_stock', {
    articulo_id: articuloId,
    tipo: d.tipo,
    cantidad,
    costo_unitario: costo,
    motivo: motivo ?? (d.tipo === 'entrada' ? 'Compra' : null),
    fecha: ctx.ahora(),
    usuario_id: ctx.usuario.id,
  });
  const movimiento = ctx.db.get<MovimientoStock>('SELECT * FROM movimientos_stock WHERE id = ?', id)!;
  ctx.auditar({
    accion: 'crear',
    entidad: 'movimiento_stock',
    entidad_id: id,
    descripcion: `${a.nombre}: ${d.tipo}`,
    despues: { articulo: a.nombre, tipo: d.tipo, cantidad, costo_unitario: costo, motivo: movimiento.motivo, stock_anterior: a.stock, stock_nuevo: redondear(a.stock + (d.tipo === 'salida' ? -cantidad : cantidad)) },
  });
  return movimiento;
}

export function movimientosDeArticulo(ctx: Ctx, articuloId: number) {
  ctx.exigirAdmin();
  obtenerArticulo(ctx, articuloId);
  return ctx.db.all(
    `SELECT m.id, m.tipo, m.cantidad, m.costo_unitario, m.motivo, m.fecha, m.cargo_id, m.anulado, m.anulado_motivo, m.anulado_en,
            u.nombre AS usuario, ua.nombre AS anulado_por,
            (SELECT c.estadia_id FROM cargos c WHERE c.id = m.cargo_id) AS estadia_id,
            (SELECT h.numero FROM cargos c JOIN estadias e ON e.id = c.estadia_id JOIN habitaciones h ON h.id = e.habitacion_id
              WHERE c.id = m.cargo_id) AS habitacion
     FROM movimientos_stock m
     LEFT JOIN usuarios u ON u.id = m.usuario_id
     LEFT JOIN usuarios ua ON ua.id = m.anulado_por
     WHERE m.articulo_id = ? ORDER BY m.fecha DESC, m.id DESC LIMIT 300`,
    articuloId,
  );
}

/** Un movimiento cargado por error se anula con motivo; no se borra (RNF-06). */
export function anularMovimientoStock(ctx: Ctx, movimientoId: number, motivo: string): void {
  ctx.exigirAdmin();
  if (!motivo?.trim()) throw invalido('Indique el motivo');
  const m = ctx.db.get<MovimientoStock>('SELECT * FROM movimientos_stock WHERE id = ?', movimientoId);
  if (!m) throw noEncontrado('El movimiento');
  if (m.anulado) throw conflicto('El movimiento ya está anulado');
  if (m.cargo_id) throw conflicto('Este movimiento corresponde a un consumo de un huésped. Anule el consumo desde la cuenta de la estadía.');
  const a = obtenerArticulo(ctx, m.articulo_id);
  const efecto = m.tipo === 'salida' ? -m.cantidad : m.cantidad;
  if (redondear(a.stock - efecto) < 0) {
    throw conflicto(`No se puede anular: el stock de ${a.nombre} quedaría en negativo. Registre un ajuste por la diferencia.`);
  }
  ctx.db.run(
    'UPDATE movimientos_stock SET anulado = 1, anulado_motivo = ?, anulado_por = ?, anulado_en = ? WHERE id = ?',
    motivo.trim(),
    ctx.usuario.id,
    ctx.ahora(),
    movimientoId,
  );
  ctx.auditar({
    accion: 'anular',
    entidad: 'movimiento_stock',
    entidad_id: movimientoId,
    descripcion: `${a.nombre}: ${m.tipo}`,
    antes: { articulo: a.nombre, tipo: m.tipo, cantidad: m.cantidad, motivo: m.motivo, fecha: m.fecha },
    motivo: motivo.trim(),
  });
}
