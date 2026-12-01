import { Hono } from 'hono';
import type { Entorno } from '../nucleo/contexto';

/** Inventario, gastos y auditoría (RF-41 a RF-43, RNF-01). */
export function rutasAdministracion() {
  const r = new Hono<Entorno>();
  return r;
}
