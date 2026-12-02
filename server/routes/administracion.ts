import { Hono } from 'hono';
import { z } from 'zod';
import { FORMAS_PAGO } from '../../shared/tipos';
import { primerDiaMes } from '../domain/fechas';
import { ctxDe, idDe, leer, validar, type C, type Entorno } from '../nucleo/contexto';
import { consultarAuditoria, filtrosAuditoria } from '../services/auditoria';
import * as gastos from '../services/gastos';
import * as inventario from '../services/inventario';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');
const opcional = z.string().nullish();
const motivo = z.object({ motivo: z.string().trim().min(1, 'Indique el motivo') });
const formaPago = z.enum(FORMAS_PAGO as [string, ...string[]]) as z.ZodType<(typeof FORMAS_PAGO)[number]>;

const datosArticulo = z.object({
  nombre: z.string().trim().min(1, 'Ingrese el nombre del artículo'),
  categoria: z.string().trim().min(1, 'Ingrese la categoría'),
  unidad: z.string().trim().min(1, 'Ingrese la unidad de medida'),
  stock_minimo: z.number().min(0, 'No puede ser negativo'),
  activo: z.boolean().optional(),
});

const datosGasto = z.object({
  fecha,
  categoria_id: z.number().int(),
  monto: z.number().int('Debe ser un número entero').positive('El monto debe ser mayor a cero'),
  descripcion: z.string().trim().min(1, 'Describa el gasto'),
  proveedor: opcional,
  forma_pago: formaPago,
});

/** Todo este módulo es de administración: se verifica el rol antes de leer nada. */
function admin(c: C) {
  const ctx = ctxDe(c);
  ctx.exigirAdmin();
  return ctx;
}

/** Inventario, gastos y auditoría (RF-41 a RF-43, RNF-01). */
export function rutasAdministracion() {
  const r = new Hono<Entorno>();

  // ───────────── Inventario (RF-41)
  r.get('/articulos', (c) => c.json(inventario.listarArticulos(admin(c))));

  r.post('/articulos', async (c) => {
    const ctx = admin(c);
    const d = await leer(c, datosArticulo.extend({ stock_inicial: z.number().min(0, 'No puede ser negativo').optional() }));
    return c.json(inventario.crearArticulo(ctx, d), 201);
  });

  r.put('/articulos/:id', async (c) => {
    const ctx = admin(c);
    return c.json(inventario.editarArticulo(ctx, idDe(c), await leer(c, datosArticulo.partial())));
  });

  r.get('/articulos/:id/movimientos', (c) => c.json(inventario.movimientosDeArticulo(admin(c), idDe(c))));

  r.post('/articulos/:id/movimientos', async (c) => {
    const ctx = admin(c);
    const d = await leer(
      c,
      z.object({
        tipo: z.enum(['entrada', 'salida', 'ajuste']),
        cantidad: z.number(),
        costo_unitario: z.number().int().min(0).nullish(),
        motivo: opcional,
      }),
    );
    return c.json(inventario.registrarMovimientoStock(ctx, idDe(c), d), 201);
  });

  r.post('/stock/movimientos/:id/anular', async (c) => {
    const ctx = admin(c);
    inventario.anularMovimientoStock(ctx, idDe(c), (await leer(c, motivo)).motivo);
    return c.json({ ok: true });
  });

  // ───────────── Gastos (RF-42, RF-43)
  r.get('/gastos', (c) => {
    const ctx = admin(c);
    const q = validar(z.object({ desde: fecha.optional(), hasta: fecha.optional(), categoria_id: z.coerce.number().int().optional() }), c.req.query());
    const hoy = ctx.hoy();
    return c.json(gastos.listarGastos(ctx, { desde: q.desde ?? primerDiaMes(hoy), hasta: q.hasta ?? hoy, categoria_id: q.categoria_id }));
  });

  r.get('/gastos/resumen', (c) => {
    const ctx = admin(c);
    return c.json(gastos.resumenGastos(ctx, c.req.query('mes') ?? ctx.hoy().slice(0, 7)));
  });

  r.post('/gastos', async (c) => {
    const ctx = admin(c);
    return c.json(gastos.crearGasto(ctx, await leer(c, datosGasto.extend({ de_caja: z.boolean().default(false) }))), 201);
  });

  r.put('/gastos/:id', async (c) => {
    const ctx = admin(c);
    return c.json(gastos.editarGasto(ctx, idDe(c), await leer(c, datosGasto.partial())));
  });

  r.post('/gastos/:id/anular', async (c) => {
    const ctx = admin(c);
    return c.json(gastos.anularGasto(ctx, idDe(c), (await leer(c, motivo)).motivo));
  });

  // ───────────── Auditoría (RNF-01)
  r.get('/auditoria/filtros', (c) => c.json(filtrosAuditoria(admin(c))));

  r.get('/auditoria', (c) => {
    const ctx = admin(c);
    const q = validar(
      z.object({
        desde: fecha.optional(),
        hasta: fecha.optional(),
        usuario_id: z.coerce.number().int().optional(),
        entidad: z.string().optional(),
        accion: z.string().optional(),
        q: z.string().optional(),
        pagina: z.coerce.number().int().min(1).optional(),
      }),
      c.req.query(),
    );
    return c.json(consultarAuditoria(ctx, q));
  });

  return r;
}
