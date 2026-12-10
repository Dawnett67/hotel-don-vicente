import { Hono } from 'hono';
import type { ZodObject, ZodRawShape } from 'zod';
import type { Param } from '../db/conexion';
import { ctxDe, idDe, leer, type Ctx, type Entorno } from './contexto';
import { conflicto, noEncontrado } from './errores';

interface OpcionesCatalogo<S extends ZodRawShape> {
  tabla: string;
  /** Nombre para auditoría, en singular: 'tipo_habitacion'. */
  entidad: string;
  /** Nombre para mensajes: 'El tipo de habitación'. */
  etiqueta: string;
  esquema: ZodObject<S>;
  orden: string;
  /** Validaciones de negocio antes de guardar. `id` viene definido al editar. */
  validar?: (ctx: Ctx, datos: Record<string, unknown>, id?: number) => void;
  /** Ajustes que dependen del cambio, dentro de la misma transacción que la edición. */
  alEditar?: (ctx: Ctx, antes: Record<string, unknown>, despues: Record<string, unknown>) => void;
  /** Quién puede modificar. Por defecto solo el administrador. */
  escritura?: 'admin' | 'todos';
}

/**
 * Rutas estándar para un catálogo simple: listar, crear y editar.
 * No hay borrado: los registros se desactivan con `activo = 0` (RNF-06).
 */
export function catalogo<S extends ZodRawShape>(o: OpcionesCatalogo<S>) {
  const r = new Hono<Entorno>();
  const puedeEscribir = (ctx: Ctx) => {
    if ((o.escritura ?? 'admin') === 'admin') ctx.exigirAdmin();
  };

  r.get('/', (c) => {
    const { db } = ctxDe(c);
    const soloActivos = c.req.query('activos') === '1';
    const filtro = soloActivos ? 'WHERE activo = 1' : '';
    return c.json(db.all(`SELECT * FROM ${o.tabla} ${filtro} ORDER BY ${o.orden}`));
  });

  r.post('/', async (c) => {
    const ctx = ctxDe(c);
    puedeEscribir(ctx);
    const datos = (await leer(c, o.esquema)) as Record<string, unknown>;
    o.validar?.(ctx, datos);
    const id = guardar(() => ctx.db.insertar(o.tabla, datos as Record<string, Param>), o.etiqueta);
    ctx.auditar({ accion: 'crear', entidad: o.entidad, entidad_id: id, despues: datos });
    return c.json(ctx.db.get(`SELECT * FROM ${o.tabla} WHERE id = ?`, id), 201);
  });

  r.put('/:id', async (c) => {
    const ctx = ctxDe(c);
    puedeEscribir(ctx);
    const id = idDe(c);
    const antes = ctx.db.get(`SELECT * FROM ${o.tabla} WHERE id = ?`, id);
    if (!antes) throw noEncontrado(o.etiqueta);
    const datos = (await leer(c, o.esquema.partial())) as Record<string, unknown>;
    o.validar?.(ctx, { ...antes, ...datos }, id);
    const despues = guardar(
      () =>
        ctx.db.tx(() => {
          ctx.db.actualizar(o.tabla, id, datos as Record<string, Param>);
          const fila = ctx.db.get<Record<string, unknown>>(`SELECT * FROM ${o.tabla} WHERE id = ?`, id)!;
          o.alEditar?.(ctx, antes as Record<string, unknown>, fila);
          ctx.auditar({ accion: 'editar', entidad: o.entidad, entidad_id: id, antes, despues: fila });
          return fila;
        }),
      o.etiqueta,
    );
    return c.json(despues);
  });

  return r;
}

function guardar<T>(fn: () => T, etiqueta: string): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof Error && /UNIQUE constraint failed/.test(e.message)) {
      throw conflicto(`${etiqueta} ya existe con ese nombre o número`);
    }
    throw e;
  }
}
