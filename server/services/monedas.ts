import type { BaseDatos } from '../db/conexion';
import { invalido } from '../nucleo/errores';

export interface Cotizacion {
  moneda: string;
  fecha: string;
  valor: number;
}

/** Última cotización cargada hasta la fecha indicada. */
export function cotizacionVigente(db: BaseDatos, moneda: string, fecha: string): Cotizacion | undefined {
  return db.get<Cotizacion>(
    'SELECT moneda, fecha, valor FROM cotizaciones WHERE moneda = ? AND fecha <= ? ORDER BY fecha DESC LIMIT 1',
    moneda,
    fecha,
  );
}

/** Cotización para cobrar: 1 para la moneda base; para las demás exige que esté cargada. */
export function cotizacionParaCobro(db: BaseDatos, moneda: string, fecha: string): number {
  const m = db.get<{ es_base: number; activa: number; nombre: string }>(
    'SELECT es_base, activa, nombre FROM monedas WHERE codigo = ?',
    moneda,
  );
  if (!m || !m.activa) throw invalido('La moneda no está habilitada');
  if (m.es_base) return 1;
  const cot = cotizacionVigente(db, moneda, fecha);
  if (!cot) throw invalido(`Cargue la cotización de ${m.nombre} antes de cobrar en esa moneda`);
  return cot.valor;
}
