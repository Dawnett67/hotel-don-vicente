/** Servidor de desarrollo: API en el puerto 4317 con la base en ./datos/hotel.db. */
import { serve } from '@hono/node-server';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { crearApp } from './app';
import { abrirBase } from './db/conexion';
import { sembrar } from './db/semilla';

const ruta = resolve(process.env.HOTEL_DB ?? 'datos/hotel.db');
mkdirSync(dirname(ruta), { recursive: true });
const db = abrirBase(ruta);
if (sembrar(db)) console.log('Base nueva: se cargaron los datos de ejemplo');

const puerto = Number(process.env.PORT ?? 4317);
serve({ fetch: crearApp({ db, estaticos: resolve('dist/web') }).fetch, port: puerto, hostname: '127.0.0.1' }, () => {
  console.log(`API en http://127.0.0.1:${puerto}  ·  base: ${ruta}`);
});
