import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { BaseDatos } from '../db/conexion';
import { fechaLocal, isoLocal } from '../nucleo/reloj';

export interface ArchivoRespaldo {
  archivo: string;
  fecha: string;
  bytes: number;
}

export interface OpcionesRespaldo {
  ahora?: Date;
  /** Cantidad de copias que se conservan. Las más viejas se eliminan. */
  conservar?: number;
  /** Segunda carpeta (disco externo o carpeta sincronizada con la nube). */
  secundaria?: string;
  /** Respaldo a pedido: lleva la hora en el nombre para no pisar el automático del día. */
  manual?: boolean;
}

const PATRON = /^hotel-\d{4}-\d{2}-\d{2}(-\d{4})?\.db$/;

/** Copias existentes, de la más nueva a la más vieja. */
export function listarRespaldos(carpeta: string): ArchivoRespaldo[] {
  if (!existsSync(carpeta)) return [];
  return readdirSync(carpeta)
    .filter((nombre) => PATRON.test(nombre))
    .map((nombre) => {
      const datos = statSync(join(carpeta, nombre));
      return { archivo: nombre, fecha: isoLocal(datos.mtime), bytes: datos.size };
    })
    .sort((a, b) => b.archivo.localeCompare(a.archivo));
}

/** RNF-05: copia consistente de la base a `carpeta`, con rotación y copia secundaria opcional. */
export function respaldar(db: BaseDatos, carpeta: string, o: OpcionesRespaldo = {}): { archivo: string; aviso?: string } {
  const ahora = o.ahora ?? new Date();
  mkdirSync(carpeta, { recursive: true });
  const hora = isoLocal(ahora).slice(11, 16).replace(':', '');
  const nombre = `hotel-${fechaLocal(ahora)}${o.manual ? `-${hora}` : ''}.db`;
  const archivo = join(carpeta, nombre);
  if (existsSync(archivo)) unlinkSync(archivo);
  db.respaldar(archivo);

  let aviso: string | undefined;
  if (o.secundaria) {
    try {
      mkdirSync(o.secundaria, { recursive: true });
      copyFileSync(archivo, join(o.secundaria, nombre));
    } catch (e) {
      aviso = `No se pudo copiar a la carpeta secundaria (${e instanceof Error ? e.message : e}). El respaldo local sí se hizo.`;
    }
  }

  const conservar = Math.max(1, o.conservar ?? 30);
  for (const viejo of listarRespaldos(carpeta).slice(conservar)) unlinkSync(join(carpeta, viejo.archivo));
  return { archivo, aviso };
}

/** Hace el respaldo automático si todavía no hay uno de hoy. Devuelve null si ya estaba hecho. */
export function respaldoDiario(db: BaseDatos, carpeta: string, o: OpcionesRespaldo = {}): { archivo: string; aviso?: string } | null {
  const hoy = fechaLocal(o.ahora ?? new Date());
  if (existsSync(join(carpeta, `hotel-${hoy}.db`))) return null;
  return respaldar(db, carpeta, { ...o, manual: false });
}
