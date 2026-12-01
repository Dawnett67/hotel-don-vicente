/**
 * Servidor sin ventana: sirve la interfaz compilada y la API en un puerto.
 * Se usa para probar la versión compilada en un navegador (`npm start`).
 */
import { serve } from '@hono/node-server';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { crearApp } from './app';
import { abrirBase } from './db/conexion';
import { sembrar } from './db/semilla';

const ruta = resolve(process.env.HOTEL_DB ?? 'datos/hotel.db');
mkdirSync(dirname(ruta), { recursive: true });
const db = abrirBase(ruta);
sembrar(db);

const puerto = Number(process.env.PORT ?? 4317);
const estaticos = process.env.HOTEL_WEB ? resolve(process.env.HOTEL_WEB) : join(__dirname, '..', 'web');
serve({ fetch: crearApp({ db, estaticos }).fetch, port: puerto, hostname: '127.0.0.1' }, () => {
  console.log(`Hotel Don Vicente en http://127.0.0.1:${puerto}  ·  base: ${ruta}`);
});
