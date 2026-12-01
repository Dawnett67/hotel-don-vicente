import { Hono } from 'hono';
import type { Entorno } from '../nucleo/contexto';

/** Análisis histórico y exportación (RF-44 a RF-48). */
export function rutasReportes() {
  const r = new Hono<Entorno>();
  return r;
}
