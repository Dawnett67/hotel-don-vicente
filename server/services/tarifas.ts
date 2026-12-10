import type { Descuento } from '../../shared/tipos';
import type { BaseDatos } from '../db/conexion';
import { rangoFechas } from '../domain/fechas';
import { aplicarDescuento, precioNoche, type Tarifario } from '../domain/tarifas';
import type { Ctx } from '../nucleo/contexto';
import { invalido } from '../nucleo/errores';

export function cargarTarifario(db: BaseDatos): Tarifario {
  return {
    temporadas: db.all('SELECT id, nombre, fecha_inicio, fecha_fin, activo FROM temporadas ORDER BY fecha_inicio'),
    tarifas: db.all('SELECT tipo_id, temporada_id, personas, precio FROM tarifas ORDER BY tipo_id, personas'),
    adicionales: db.all('SELECT tipo_id, temporada_id, precio FROM tarifas_adicional'),
  };
}

export interface Cotizacion {
  noches: { fecha: string; precio: number; temporada: string | null }[];
  alojamiento: number;
  desayunos: number;
  total: number;
}

/** Estimación de una estadía: se usa al reservar y en el check-in para mostrar el monto antes de confirmar. */
export function cotizarEstadia(
  ctx: Ctx,
  q: { tipo_id: number; personas: number; desde: string; hasta: string; descuento?: Descuento | null; desayunos?: number },
): Cotizacion {
  if (q.hasta <= q.desde) throw invalido('La fecha de salida debe ser posterior a la de entrada');
  const tarifario = cargarTarifario(ctx.db);
  const noches = rangoFechas(q.desde, q.hasta).map((fecha) => {
    const p = precioNoche(tarifario, q.tipo_id, q.personas, fecha);
    return { fecha, precio: aplicarDescuento(p.precio, q.descuento), temporada: p.temporada };
  });
  const alojamiento = noches.reduce((s, n) => s + n.precio, 0);
  const desayunos = (q.desayunos ?? 0) * ctx.config('negocio').precio_desayuno * noches.length;
  return { noches, alojamiento, desayunos, total: alojamiento + desayunos };
}
