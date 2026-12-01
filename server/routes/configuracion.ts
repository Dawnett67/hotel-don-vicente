import { Hono } from 'hono';
import { z } from 'zod';
import type { Config, Usuario } from '../../shared/tipos';
import { ctxDe, guardarConfig, idDe, leer, leerConfig, type Ctx, type Entorno } from '../nucleo/contexto';
import { conflicto, invalido, noEncontrado } from '../nucleo/errores';
import { hashPassword } from '../nucleo/password';
import { cotizacionVigente } from '../services/monedas';

const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use el formato HH:MM');
const guaranies = z.number().int('Debe ser un número entero').min(0, 'No puede ser negativo');

const ESQUEMAS = {
  hotel: z.object({
    nombre: z.string().trim().min(1, 'Ingrese el nombre del hotel'),
    razon_social: z.string().trim(),
    ruc: z.string().trim(),
    direccion: z.string().trim(),
    ciudad: z.string().trim(),
    telefono: z.string().trim(),
    email: z.string().trim(),
    pie_ticket: z.string(),
    logo: z.string().max(600_000, 'La imagen es demasiado grande. Use un archivo de menos de 400 KB.'),
  }),
  negocio: z
    .object({
      hora_checkout: hora,
      recargo_hora_extra: guaranies,
      hora_corte_dia: hora,
      edad_nino_sin_costo: z.number().int().min(0).max(18),
      ninos_cuentan_capacidad: z.boolean(),
      precio_desayuno: guaranies,
      iva_alojamiento: z.union([z.literal(0), z.literal(5), z.literal(10)]),
    })
    .refine((n) => n.hora_corte_dia > n.hora_checkout, {
      message: 'La hora de corte a día completo debe ser posterior a la hora de check-out',
      path: ['hora_corte_dia'],
    }),
  impresion: z.object({
    impresora_ticket: z.string(),
    ancho_mm: z.union([z.literal(80), z.literal(58)]),
    copias: z.number().int().min(1).max(5),
    impresora_a4: z.string(),
    formato: z.enum(['ticket', 'a4']),
  }),
  facturacion: z.object({
    proveedor: z.enum(['interno', 'simulador', 'http']),
    url: z.string().trim(),
    api_key: z.string().trim(),
    timbrado: z.string().trim(),
    timbrado_vigencia: z.string().trim(),
    establecimiento: z.string().trim().regex(/^\d{3}$/, 'Deben ser 3 dígitos'),
    punto_expedicion: z.string().trim().regex(/^\d{3}$/, 'Deben ser 3 dígitos'),
    siguiente_numero: z.number().int().min(1),
    siguiente_interno: z.number().int().min(1),
  }),
  respaldo: z.object({
    carpeta_secundaria: z.string().trim(),
    conservar: z.number().int().min(3).max(365),
    ultimo: z.string(),
  }),
} satisfies { [K in keyof Config]: z.ZodType<Config[K]> };

const CLAVES = Object.keys(ESQUEMAS) as (keyof Config)[];

function todaLaConfig(ctx: Ctx): Config {
  const config = Object.fromEntries(CLAVES.map((k) => [k, leerConfig(ctx.db, k)])) as unknown as Config;
  // la clave del proveedor de facturación solo la ve el administrador
  if (!ctx.esAdmin) config.facturacion = { ...config.facturacion, api_key: '' };
  return config;
}

export function rutasConfiguracion() {
  const r = new Hono<Entorno>();

  // ───────────── RF-01, RF-02: datos del hotel y parámetros
  r.get('/config', (c) => c.json(todaLaConfig(ctxDe(c))));

  r.put('/config/:clave', async (c) => {
    const ctx = ctxDe(c);
    ctx.exigirAdmin();
    const clave = c.req.param('clave') as keyof Config;
    if (!CLAVES.includes(clave)) throw noEncontrado('La sección de configuración');
    const antes = leerConfig(ctx.db, clave);
    const valor = await leer(c, ESQUEMAS[clave] as z.ZodType<Config[typeof clave]>);
    guardarConfig(ctx.db, clave, valor);
    const ocultar = (v: unknown) =>
      clave === 'hotel' ? { ...(v as object), logo: '(imagen)' } : clave === 'facturacion' ? { ...(v as object), api_key: '(oculta)' } : v;
    ctx.auditar({ accion: 'editar', entidad: 'config', entidad_id: clave, antes: ocultar(antes), despues: ocultar(valor) });
    return c.json(valor);
  });

  // ───────────── RF-04: monedas y cotización del día
  r.get('/monedas', (c) => {
    const ctx = ctxDe(c);
    const hoy = ctx.hoy();
    const monedas = ctx.db.all<{ codigo: string; es_base: number }>('SELECT * FROM monedas ORDER BY orden');
    return c.json(
      monedas.map((m) => {
        const cot = m.es_base ? null : cotizacionVigente(ctx.db, m.codigo, hoy);
        return {
          ...m,
          cotizacion: m.es_base ? 1 : (cot?.valor ?? null),
          cotizacion_fecha: cot?.fecha ?? null,
          cotizacion_al_dia: m.es_base ? true : cot?.fecha === hoy,
        };
      }),
    );
  });

  r.put('/monedas/:codigo', async (c) => {
    const ctx = ctxDe(c);
    ctx.exigirAdmin();
    const codigo = c.req.param('codigo');
    const antes = ctx.db.get<{ es_base: number }>('SELECT * FROM monedas WHERE codigo = ?', codigo);
    if (!antes) throw noEncontrado('La moneda');
    const datos = await leer(
      c,
      z.object({ nombre: z.string().trim().min(1), simbolo: z.string().trim().min(1), activa: z.boolean() }).partial(),
    );
    if (antes.es_base && datos.activa === false) throw invalido('La moneda base no se puede desactivar');
    ctx.db.actualizar('monedas', codigo, datos, 'codigo');
    const despues = ctx.db.get('SELECT * FROM monedas WHERE codigo = ?', codigo);
    ctx.auditar({ accion: 'editar', entidad: 'moneda', entidad_id: codigo, antes, despues });
    return c.json(despues);
  });

  r.post('/monedas', async (c) => {
    const ctx = ctxDe(c);
    ctx.exigirAdmin();
    const datos = await leer(
      c,
      z.object({
        codigo: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use el código de 3 letras, por ejemplo EUR'),
        nombre: z.string().trim().min(1),
        simbolo: z.string().trim().min(1),
        decimales: z.number().int().min(0).max(2).default(2),
      }),
    );
    if (ctx.db.get('SELECT 1 FROM monedas WHERE codigo = ?', datos.codigo)) throw conflicto('Esa moneda ya existe');
    const orden = (ctx.db.get<{ n: number }>('SELECT COALESCE(MAX(orden), 0) + 1 AS n FROM monedas')?.n ?? 1) as number;
    ctx.db.insertar('monedas', { ...datos, orden });
    ctx.auditar({ accion: 'crear', entidad: 'moneda', entidad_id: datos.codigo, despues: datos });
    return c.json(ctx.db.get('SELECT * FROM monedas WHERE codigo = ?', datos.codigo), 201);
  });

  r.get('/cotizaciones', (c) => {
    const { db } = ctxDe(c);
    return c.json(
      db.all(
        `SELECT c.*, u.nombre AS usuario FROM cotizaciones c LEFT JOIN usuarios u ON u.id = c.usuario_id
         ORDER BY c.fecha DESC, c.moneda LIMIT 120`,
      ),
    );
  });

  // La cotización del día la puede cargar recepción: la necesita para cobrar. Queda auditada.
  r.post('/cotizaciones', async (c) => {
    const ctx = ctxDe(c);
    const datos = await leer(
      c,
      z.object({
        moneda: z.string(),
        valor: z.number().positive('La cotización debe ser mayor a cero'),
        fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }),
    );
    const moneda = ctx.db.get<{ es_base: number }>('SELECT es_base FROM monedas WHERE codigo = ?', datos.moneda);
    if (!moneda) throw noEncontrado('La moneda');
    if (moneda.es_base) throw invalido('La moneda base no lleva cotización');
    const fecha = datos.fecha ?? ctx.hoy();
    const antes = ctx.db.get('SELECT valor FROM cotizaciones WHERE moneda = ? AND fecha = ?', datos.moneda, fecha);
    ctx.db.run(
      `INSERT INTO cotizaciones (moneda, fecha, valor, usuario_id, creado_en) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(moneda, fecha) DO UPDATE SET valor = excluded.valor, usuario_id = excluded.usuario_id, creado_en = excluded.creado_en`,
      datos.moneda,
      fecha,
      datos.valor,
      ctx.usuario.id,
      ctx.ahora(),
    );
    ctx.auditar({
      accion: antes ? 'editar' : 'crear',
      entidad: 'cotizacion',
      entidad_id: `${datos.moneda} ${fecha}`,
      antes,
      despues: { valor: datos.valor },
    });
    return c.json({ moneda: datos.moneda, fecha, valor: datos.valor });
  });

  // ───────────── Usuarios (RNF-02)
  const COLUMNAS = 'id, usuario, nombre, rol, activo, creado_en';

  r.get('/usuarios', (c) => {
    const ctx = ctxDe(c);
    ctx.exigirAdmin();
    return c.json(ctx.db.all(`SELECT ${COLUMNAS} FROM usuarios ORDER BY activo DESC, nombre`));
  });

  const password = z.string().min(6, 'La contraseña debe tener al menos 6 caracteres');

  r.post('/usuarios', async (c) => {
    const ctx = ctxDe(c);
    ctx.exigirAdmin();
    const datos = await leer(
      c,
      z.object({
        usuario: z.string().trim().min(3, 'El usuario debe tener al menos 3 caracteres').regex(/^[\w.-]+$/, 'Solo letras, números, punto y guion'),
        nombre: z.string().trim().min(1, 'Ingrese el nombre'),
        rol: z.enum(['admin', 'recepcionista']),
        password,
      }),
    );
    if (ctx.db.get('SELECT 1 FROM usuarios WHERE usuario = ?', datos.usuario)) throw conflicto('Ya existe un usuario con ese nombre');
    const id = ctx.db.insertar('usuarios', {
      usuario: datos.usuario,
      nombre: datos.nombre,
      rol: datos.rol,
      password_hash: hashPassword(datos.password),
      creado_en: ctx.ahora(),
    });
    ctx.auditar({ accion: 'crear', entidad: 'usuario', entidad_id: id, despues: { usuario: datos.usuario, nombre: datos.nombre, rol: datos.rol } });
    return c.json(ctx.db.get(`SELECT ${COLUMNAS} FROM usuarios WHERE id = ?`, id), 201);
  });

  r.put('/usuarios/:id', async (c) => {
    const ctx = ctxDe(c);
    ctx.exigirAdmin();
    const id = idDe(c);
    const antes = ctx.db.get<Usuario>(`SELECT ${COLUMNAS} FROM usuarios WHERE id = ?`, id);
    if (!antes) throw noEncontrado('El usuario');
    const datos = await leer(
      c,
      z.object({ nombre: z.string().trim().min(1), rol: z.enum(['admin', 'recepcionista']), activo: z.boolean(), password }).partial(),
    );
    const quedaAdmin = (datos.rol ?? antes.rol) === 'admin' && (datos.activo ?? !!antes.activo);
    if (antes.rol === 'admin' && !quedaAdmin) {
      const otros = ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1 AND id <> ?", id);
      if (!otros || otros.n === 0) throw invalido('Debe quedar al menos un administrador activo');
    }
    if (id === ctx.usuario.id && datos.activo === false) throw invalido('No puede desactivar su propio usuario');
    const { password: nueva, ...resto } = datos;
    ctx.db.actualizar('usuarios', id, { ...resto, ...(nueva ? { password_hash: hashPassword(nueva) } : {}) });
    if (datos.activo === false) ctx.db.run('DELETE FROM sesiones WHERE usuario_id = ?', id);
    const despues = ctx.db.get(`SELECT ${COLUMNAS} FROM usuarios WHERE id = ?`, id);
    ctx.auditar({
      accion: 'editar',
      entidad: 'usuario',
      entidad_id: id,
      antes,
      despues,
      descripcion: nueva ? 'Incluye cambio de contraseña' : undefined,
    });
    return c.json(despues);
  });

  return r;
}
