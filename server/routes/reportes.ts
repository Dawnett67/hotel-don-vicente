import { Hono } from 'hono';
import { z } from 'zod';
import { ctxDe, validar, type Entorno } from '../nucleo/contexto';
import * as analisis from '../services/analisis';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');
const rango = z.object({ desde: fecha, hasta: fecha });

/** Análisis histórico y exportación (RF-44 a RF-48). Solo para el administrador. */
export function rutasReportes() {
  const r = new Hono<Entorno>();

  r.use('/reportes/*', async (c, next) => {
    ctxDe(c).exigirAdmin();
    await next();
  });

  // RF-44, RF-45, RF-46: cifras del período, desgloses y comparación con el anterior y con el año pasado
  r.get('/reportes/resumen', (c) => {
    const q = validar(rango, c.req.query());
    return c.json(analisis.resumen(ctxDe(c), q.desde, q.hasta));
  });

  // Evolución mes a mes de un año, con el año anterior de referencia
  r.get('/reportes/serie', (c) => {
    const ctx = ctxDe(c);
    const q = validar(z.object({ anio: z.coerce.number().int().min(2000).max(2100).optional() }), c.req.query());
    return c.json(analisis.serie(ctx, q.anio ?? Number(ctx.hoy().slice(0, 4))));
  });

  // RF-46: temporadas entre sí
  r.get('/reportes/temporadas', (c) => c.json(analisis.temporadas(ctxDe(c))));

  // RF-47: tipos de habitación más vendidos, clientes más frecuentes y productos más consumidos
  r.get('/reportes/rankings', (c) => {
    const q = validar(rango.extend({ limite: z.coerce.number().int().min(3).max(50).default(10) }), c.req.query());
    return c.json(analisis.rankings(ctxDe(c), q.desde, q.hasta, q.limite));
  });

  // RF-48: exportación a Excel
  r.get('/reportes/excel', async (c) => {
    const q = validar(rango, c.req.query());
    const archivo = await analisis.excel(ctxDe(c), q.desde, q.hasta);
    return c.body(archivo as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="analisis-${q.desde}_${q.hasta}.xlsx"`,
      'Cache-Control': 'no-store',
    });
  });

  return r;
}
