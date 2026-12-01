import { Hono } from 'hono';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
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

const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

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

  // Interfaz compilada. Se sirve desde disco sin depender de la carpeta de trabajo del proceso.
  if (o.estaticos && existsSync(join(o.estaticos, 'index.html'))) {
    const raiz = o.estaticos;
    const indice = readFileSync(join(raiz, 'index.html'), 'utf8');
    app.get('*', (c) => {
      const pedido = normalize(decodeURIComponent(new URL(c.req.url).pathname)).replace(/^([/\\])+/, '');
      const archivo = join(raiz, pedido);
      const dentro = archivo === raiz || archivo.startsWith(raiz + sep);
      if (pedido && dentro && existsSync(archivo) && statSync(archivo).isFile()) {
        const tipo = TIPOS[extname(archivo).toLowerCase()] ?? 'application/octet-stream';
        // los archivos de /assets llevan una huella en el nombre: se pueden guardar en caché sin riesgo
        const cache = pedido.startsWith('assets') ? 'public, max-age=31536000, immutable' : 'no-cache';
        return c.body(readFileSync(archivo), 200, { 'Content-Type': tipo, 'Cache-Control': cache });
      }
      return c.html(indice);
    });
  }

  return app;
}
