import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { z } from 'zod';
import type { BaseDatos } from '../db/conexion';
import type { Usuario } from '../../shared/tipos';
import { Ctx, ctxDe, leer, type Entorno } from '../nucleo/contexto';
import { invalido, noAutenticado, prohibido } from '../nucleo/errores';
import { hashPassword, nuevoToken, verificarPassword } from '../nucleo/password';
import { isoLocal, type Reloj } from '../nucleo/reloj';

const HORAS_SESION = 16;

function tokenDe(cabecera: string | undefined): string | undefined {
  if (!cabecera?.startsWith('Bearer ')) return undefined;
  return cabecera.slice(7).trim() || undefined;
}

/** Carga el usuario de la sesión y deja el contexto listo. Rechaza sin sesión vigente. */
export function autenticar(db: BaseDatos, reloj: Reloj): MiddlewareHandler<Entorno> {
  return async (c, next) => {
    const token = tokenDe(c.req.header('Authorization'));
    if (!token) throw noAutenticado();
    const usuario = db.get<Usuario>(
      `SELECT u.id, u.usuario, u.nombre, u.rol, u.activo
       FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
       WHERE s.token = ? AND s.expira_en > ? AND u.activo = 1`,
      token,
      isoLocal(reloj.ahora()),
    );
    if (!usuario) throw noAutenticado('La sesión venció. Inicie sesión de nuevo.');
    c.set('ctx', new Ctx(db, reloj, usuario));
    await next();
  };
}

export const soloAdmin: MiddlewareHandler<Entorno> = async (c, next) => {
  if (ctxDe(c).usuario.rol !== 'admin') throw prohibido();
  await next();
};

/** Permite lectura a cualquier usuario y exige administrador para modificar. */
export const escrituraAdmin: MiddlewareHandler<Entorno> = async (c, next) => {
  if (c.req.method !== 'GET' && ctxDe(c).usuario.rol !== 'admin') throw prohibido();
  await next();
};

export function rutasAcceso(db: BaseDatos, reloj: Reloj) {
  const r = new Hono<Entorno>();

  r.post('/login', async (c) => {
    const cuerpo = await c.req.json().catch(() => ({}));
    const datos = z.object({ usuario: z.string().min(1), password: z.string().min(1) }).safeParse(cuerpo);
    if (!datos.success) throw invalido('Ingrese usuario y contraseña');
    const fila = db.get<Usuario & { password_hash: string }>(
      'SELECT id, usuario, nombre, rol, activo, password_hash FROM usuarios WHERE usuario = ?',
      datos.data.usuario.trim(),
    );
    if (!fila || !fila.activo || !verificarPassword(datos.data.password, fila.password_hash)) {
      throw noAutenticado('Usuario o contraseña incorrectos');
    }
    const ahora = reloj.ahora();
    const token = nuevoToken();
    const expira = new Date(ahora.getTime() + HORAS_SESION * 3600_000);
    db.run('DELETE FROM sesiones WHERE expira_en <= ?', isoLocal(ahora));
    db.run(
      'INSERT INTO sesiones (token, usuario_id, creado_en, expira_en) VALUES (?, ?, ?, ?)',
      token,
      fila.id,
      isoLocal(ahora),
      isoLocal(expira),
    );
    const { password_hash: _omitido, ...usuario } = fila;
    new Ctx(db, reloj, usuario).auditar({ accion: 'ingresar', entidad: 'sesion', descripcion: 'Inicio de sesión' });
    return c.json({ token, usuario });
  });

  r.use('*', autenticar(db, reloj));

  r.get('/yo', (c) => {
    const ctx = ctxDe(c);
    return c.json({ usuario: ctx.usuario, caja: ctx.caja() ?? null });
  });

  r.post('/logout', (c) => {
    const token = tokenDe(c.req.header('Authorization'));
    if (token) db.run('DELETE FROM sesiones WHERE token = ?', token);
    ctxDe(c).auditar({ accion: 'salir', entidad: 'sesion', descripcion: 'Cierre de sesión' });
    return c.json({ ok: true });
  });

  r.post('/password', async (c) => {
    const ctx = ctxDe(c);
    const { actual, nueva } = await leer(
      c,
      z.object({ actual: z.string().min(1), nueva: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres') }),
    );
    const fila = db.get<{ password_hash: string }>('SELECT password_hash FROM usuarios WHERE id = ?', ctx.usuario.id);
    if (!fila || !verificarPassword(actual, fila.password_hash)) throw invalido('La contraseña actual no es correcta');
    db.run('UPDATE usuarios SET password_hash = ? WHERE id = ?', hashPassword(nueva), ctx.usuario.id);
    ctx.auditar({ accion: 'editar', entidad: 'usuario', entidad_id: ctx.usuario.id, descripcion: 'Cambio de contraseña' });
    return c.json({ ok: true });
  });

  return r;
}
