import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { BaseDatos } from './db/conexion';
import { ErrorDominio } from './domain/errores';
import type { Entorno } from './nucleo/contexto';
import { ErrorApp } from './nucleo/errores';
import { relojSistema, type Reloj } from './nucleo/reloj';
import { autenticar, rutasAcceso } from './routes/auth';
import { rutasConfiguracion } from './routes/configuracion';
import { rutasCatalogos } from './routes/catalogos';
import { rutasAdministracion } from './routes/administracion';
import { rutasOperacion } from './routes/operacion';
import { rutasReportes } from './routes/reportes';

export interface OpcionesApp {
  db: BaseDatos;
  reloj?: Reloj;
  /** Carpeta con la interfaz compilada. Si se indica, el servidor también sirve la aplicación web. */
  estaticos?: string;
  /** Rutas adicionales que agrega el proceso de escritorio (respaldo, impresoras). */
  extender?: (api: Hono<Entorno>) => void;
}

export function crearApp(o: OpcionesApp) {
  const reloj = o.reloj ?? relojSistema;
  const app = new Hono<Entorno>();

  app.onError((err, c) => {
    if (err instanceof ErrorApp) {
      return c.json({ error: { codigo: err.codigo, mensaje: err.message, datos: err.datos } }, err.status);
    }
    if (err instanceof ErrorDominio) {
      return c.json({ error: { codigo: 'regla', mensaje: err.message } }, 400);
    }
    if (err instanceof Error && /constraint failed/i.test(err.message)) {
      return c.json({ error: { codigo: 'conflicto', mensaje: 'El dato ya existe o está en uso por otro registro' } }, 409);
    }
    console.error(err);
    return c.json({ error: { codigo: 'interno', mensaje: 'Ocurrió un error inesperado. Intente de nuevo.' } }, 500);
  });

  app.get('/api/salud', (c) => c.json({ ok: true }));
  app.route('/api/acceso', rutasAcceso(o.db, reloj));

  const api = new Hono<Entorno>();
  api.use('*', autenticar(o.db, reloj));
  api.route('/', rutasConfiguracion());
  api.route('/', rutasCatalogos());
  api.route('/', rutasOperacion());
  api.route('/', rutasAdministracion());
  api.route('/', rutasReportes());
  o.extender?.(api);
  app.route('/api', api);

  app.all('/api/*', (c) => c.json({ error: { codigo: 'no_encontrado', mensaje: 'Ruta inexistente' } }, 404));

  if (o.estaticos && existsSync(o.estaticos)) {
    const raiz = relative(process.cwd(), o.estaticos) || '.';
    app.use('/*', serveStatic({ root: raiz }));
    const indice = readFileSync(join(o.estaticos, 'index.html'), 'utf8');
    app.get('*', (c) => c.html(indice));
  }

  return app;
}
