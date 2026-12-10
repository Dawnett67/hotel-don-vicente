import { Hono } from 'hono';
import { z } from 'zod';
import { catalogo } from '../nucleo/catalogo';
import { ctxDe, idDe, leer, validar, type Ctx, type Entorno } from '../nucleo/contexto';
import { invalido, noEncontrado } from '../nucleo/errores';
import { cargarTarifario, cotizarEstadia } from '../services/tarifas';

const texto = (mensaje = 'Campo requerido') => z.string().trim().min(1, mensaje);
const opcional = z.string().trim().nullish().transform((v) => v || null);
const guaranies = z.number().int('Debe ser un número entero').min(0, 'No puede ser negativo');
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use el formato HH:MM');

function capacidadCoherente(datos: Record<string, unknown>) {
  const min = Number(datos.capacidad_min);
  const max = Number(datos.capacidad_max);
  if (max < min) throw invalido('La capacidad máxima no puede ser menor que la mínima');
}

export function rutasCatalogos() {
  const r = new Hono<Entorno>();

  // RF-06: tipos de habitación
  r.route(
    '/tipos-habitacion',
    catalogo({
      tabla: 'tipos_habitacion',
      entidad: 'tipo_habitacion',
      etiqueta: 'El tipo de habitación',
      orden: 'orden, nombre',
      esquema: z.object({
        nombre: texto('Ingrese el nombre del tipo'),
        capacidad_min: z.number().int().min(1),
        capacidad_max: z.number().int().min(1),
        descripcion: opcional,
        orden: z.number().int().default(0),
        activo: z.boolean().default(true),
      }),
      validar: (_ctx, datos) => capacidadCoherente(datos),
    }),
  );

  // RF-05, RF-07: habitaciones
  r.get('/habitaciones', (c) => {
    const { db } = ctxDe(c);
    return c.json(
      db.all(
        `SELECT h.*, t.nombre AS tipo FROM habitaciones h JOIN tipos_habitacion t ON t.id = h.tipo_id
         ORDER BY h.orden, h.numero`,
      ),
    );
  });
  r.route(
    '/habitaciones',
    catalogo({
      tabla: 'habitaciones',
      entidad: 'habitacion',
      etiqueta: 'La habitación',
      orden: 'orden, numero',
      esquema: z.object({
        numero: texto('Ingrese el número de habitación'),
        tipo_id: z.number().int(),
        piso: opcional,
        capacidad_min: z.number().int().min(1),
        capacidad_max: z.number().int().min(1),
        camas: opcional,
        orden: z.number().int().default(0),
        activo: z.boolean().default(true),
      }),
      validar: (ctx, datos, id) => {
        capacidadCoherente(datos);
        if (!ctx.db.get('SELECT 1 FROM tipos_habitacion WHERE id = ?', Number(datos.tipo_id))) {
          throw invalido('Elija un tipo de habitación');
        }
        if (id && datos.activo === false) {
          const ocupada = ctx.db.get("SELECT 1 FROM estadias WHERE habitacion_id = ? AND estado = 'activa'", id);
          if (ocupada) throw invalido('No se puede dar de baja una habitación ocupada');
        }
        if (id) {
          const alojadas = ctx.db.get<{ n: number }>(
            `SELECT COUNT(*) AS n FROM estadia_huespedes eh JOIN estadias e ON e.id = eh.estadia_id
             WHERE e.habitacion_id = ? AND e.estado = 'activa' AND eh.anulado = 0 AND eh.hasta IS NULL`,
            id,
          )!.n;
          if (alojadas > Number(datos.capacidad_max)) {
            throw invalido(`La habitación tiene ${alojadas} personas alojadas: la capacidad máxima no puede ser menor.`);
          }
        }
      },
      // Una reserva hecha para esta habitación la sigue si cambia de tipo; así la disponibilidad por tipo no se descuadra.
      alEditar: (ctx, antes, despues) => {
        if (antes.tipo_id !== despues.tipo_id) {
          ctx.db.run("UPDATE reservas SET tipo_id = ? WHERE habitacion_id = ? AND estado = 'pendiente'", Number(despues.tipo_id), Number(despues.id));
        }
      },
    }),
  );

  // RF-10: temporadas
  r.route(
    '/temporadas',
    catalogo({
      tabla: 'temporadas',
      entidad: 'temporada',
      etiqueta: 'La temporada',
      orden: 'fecha_inicio',
      esquema: z.object({
        nombre: texto('Ingrese el nombre de la temporada'),
        fecha_inicio: fecha,
        fecha_fin: fecha,
        activo: z.boolean().default(true),
      }),
      validar: (_ctx, datos) => {
        if (String(datos.fecha_fin) < String(datos.fecha_inicio)) {
          throw invalido('La fecha de fin no puede ser anterior a la de inicio');
        }
      },
    }),
  );

  // RF-12: tipos de cliente
  r.route(
    '/tipos-cliente',
    catalogo({
      tabla: 'tipos_cliente',
      entidad: 'tipo_cliente',
      etiqueta: 'El tipo de cliente',
      orden: 'activo DESC, nombre',
      esquema: z.object({
        nombre: texto('Ingrese el nombre'),
        descuento_modo: z.enum(['porcentaje', 'monto']).default('porcentaje'),
        descuento_pct: z.number().min(0).max(100, 'El porcentaje no puede superar el 100 %').default(0),
        descuento_monto: guaranies.default(0),
        activo: z.boolean().default(true),
      }),
    }),
  );

  // RF-31: productos
  r.route(
    '/productos',
    catalogo({
      tabla: 'productos',
      entidad: 'producto',
      etiqueta: 'El producto',
      orden: 'categoria, orden, nombre',
      esquema: z.object({
        nombre: texto('Ingrese el nombre del producto'),
        categoria: texto('Ingrese la categoría'),
        precio: guaranies,
        iva: z.union([z.literal(0), z.literal(5), z.literal(10)]).default(10),
        articulo_id: z.number().int().nullish().transform((v) => v ?? null),
        orden: z.number().int().default(0),
        activo: z.boolean().default(true),
      }),
    }),
  );

  // RF-26: objetos que se entregan al huésped
  r.route(
    '/objetos',
    catalogo({
      tabla: 'objetos_catalogo',
      entidad: 'objeto',
      etiqueta: 'El objeto',
      orden: 'nombre',
      esquema: z.object({ nombre: texto('Ingrese el nombre'), activo: z.boolean().default(true) }),
    }),
  );

  // RF-42: categorías de gasto
  r.route(
    '/categorias-gasto',
    catalogo({
      tabla: 'categorias_gasto',
      entidad: 'categoria_gasto',
      etiqueta: 'La categoría',
      orden: 'nombre',
      esquema: z.object({ nombre: texto('Ingrese el nombre'), activo: z.boolean().default(true) }),
    }),
  );

  // RF-03: turnos
  r.route(
    '/turnos',
    catalogo({
      tabla: 'turnos_config',
      entidad: 'turno',
      etiqueta: 'El turno',
      orden: 'orden, hora_inicio',
      esquema: z.object({
        nombre: texto('Ingrese el nombre del turno'),
        hora_inicio: hora,
        hora_fin: hora,
        orden: z.number().int().default(0),
        activo: z.boolean().default(true),
      }),
    }),
  );

  // ───────────── RF-09 a RF-11: tarifas
  r.get('/tarifas', (c) => c.json(cargarTarifario(ctxDe(c).db)));

  r.put('/tarifas', async (c) => {
    const ctx = ctxDe(c);
    ctx.exigirAdmin();
    const datos = await leer(
      c,
      z.object({
        tipo_id: z.number().int(),
        temporada_id: z.number().int().nullable(),
        filas: z.array(z.object({ personas: z.number().int().min(1), precio: guaranies })),
        adicional: guaranies.nullable(),
      }),
    );
    guardarTarifas(ctx, datos);
    return c.json(cargarTarifario(ctx.db));
  });

  // Cotización de una estadía antes de reservar o hacer el check-in
  r.get('/tarifas/cotizar', (c) => {
    const ctx = ctxDe(c);
    const q = validar(
      z.object({
        tipo_id: z.coerce.number().int(),
        personas: z.coerce.number().int().min(1),
        desde: fecha,
        hasta: fecha,
        descuento_modo: z.enum(['porcentaje', 'monto']).default('porcentaje'),
        descuento_valor: z.coerce.number().min(0).default(0),
        desayunos: z.coerce.number().int().min(0).default(0),
      }),
      c.req.query(),
    );
    const { descuento_modo, descuento_valor, ...resto } = q;
    return c.json(cotizarEstadia(ctx, { ...resto, descuento: descuento_valor > 0 ? { modo: descuento_modo, valor: descuento_valor } : null }));
  });

  r.get('/tipos-habitacion/:id', (c) => {
    const fila = ctxDe(c).db.get('SELECT * FROM tipos_habitacion WHERE id = ?', idDe(c));
    if (!fila) throw noEncontrado('El tipo de habitación');
    return c.json(fila);
  });

  return r;
}

function guardarTarifas(
  ctx: Ctx,
  d: { tipo_id: number; temporada_id: number | null; filas: { personas: number; precio: number }[]; adicional: number | null },
) {
  const { db } = ctx;
  if (!db.get('SELECT 1 FROM tipos_habitacion WHERE id = ?', d.tipo_id)) throw noEncontrado('El tipo de habitación');
  if (d.temporada_id != null && !db.get('SELECT 1 FROM temporadas WHERE id = ?', d.temporada_id)) {
    throw noEncontrado('La temporada');
  }
  const repetidas = new Set(d.filas.map((f) => f.personas)).size !== d.filas.length;
  if (repetidas) throw invalido('Hay más de una fila para la misma cantidad de personas');

  const filtro = 'tipo_id = ? AND IFNULL(temporada_id, 0) = ?';
  const clave = [d.tipo_id, d.temporada_id ?? 0] as const;
  db.tx(() => {
    const antes = {
      filas: db.all(`SELECT personas, precio FROM tarifas WHERE ${filtro} ORDER BY personas`, ...clave),
      adicional: db.get<{ precio: number }>(`SELECT precio FROM tarifas_adicional WHERE ${filtro}`, ...clave)?.precio ?? null,
    };
    db.run(`DELETE FROM tarifas WHERE ${filtro}`, ...clave);
    db.run(`DELETE FROM tarifas_adicional WHERE ${filtro}`, ...clave);
    for (const f of d.filas) {
      db.insertar('tarifas', { tipo_id: d.tipo_id, temporada_id: d.temporada_id, personas: f.personas, precio: f.precio });
    }
    if (d.adicional != null) {
      db.insertar('tarifas_adicional', { tipo_id: d.tipo_id, temporada_id: d.temporada_id, precio: d.adicional });
    }
    ctx.auditar({
      accion: 'editar',
      entidad: 'tarifa',
      entidad_id: `tipo ${d.tipo_id}${d.temporada_id ? ` temporada ${d.temporada_id}` : ''}`,
      antes,
      despues: { filas: d.filas, adicional: d.adicional },
    });
  });
}
