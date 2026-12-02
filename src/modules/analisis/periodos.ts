import { fecha, mesLargo } from '../../formato';

export type Atajo = 'este_mes' | 'mes_anterior' | 'este_anio' | 'anio_anterior' | 'personalizado';

export interface Rango {
  desde: string;
  hasta: string;
}

const dd = (n: number) => String(n).padStart(2, '0');

function mes(anio: number, indice: number): Rango {
  // `indice` puede ser -1 (diciembre del año anterior) o 12: Date lo normaliza
  const primero = new Date(anio, indice, 1);
  const ultimo = new Date(anio, indice + 1, 0);
  const iso = (d: Date) => `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}`;
  return { desde: iso(primero), hasta: iso(ultimo) };
}

export function rangoDe(atajo: Exclude<Atajo, 'personalizado'>, hoy: string): Rango {
  const anio = Number(hoy.slice(0, 4));
  const indiceMes = Number(hoy.slice(5, 7)) - 1;
  if (atajo === 'este_mes') return mes(anio, indiceMes);
  if (atajo === 'mes_anterior') return mes(anio, indiceMes - 1);
  if (atajo === 'este_anio') return { desde: `${anio}-01-01`, hasta: `${anio}-12-31` };
  return { desde: `${anio - 1}-01-01`, hasta: `${anio - 1}-12-31` };
}

const ATAJOS = ['este_mes', 'mes_anterior', 'este_anio', 'anio_anterior'] as const;

/** Qué atajo corresponde a un rango, para marcarlo en los filtros. */
export function atajoDe(r: Rango, hoy: string): Atajo {
  return ATAJOS.find((a) => {
    const rango = rangoDe(a, hoy);
    return rango.desde === r.desde && rango.hasta === r.hasta;
  }) ?? 'personalizado';
}

const esMesCompleto = (r: Rango) => r.desde.slice(0, 7) === r.hasta.slice(0, 7) && r.desde.slice(8) === '01' && mes(Number(r.desde.slice(0, 4)), Number(r.desde.slice(5, 7)) - 1).hasta === r.hasta;
const esAnioCompleto = (r: Rango) => r.desde.slice(0, 4) === r.hasta.slice(0, 4) && r.desde.slice(5) === '01-01' && r.hasta.slice(5) === '12-31';

/** 'noviembre de 2026', 'año 2026' o 'del 03/11/2026 al 10/11/2026'. */
export function rotuloPeriodo(r: Rango): string {
  if (esAnioCompleto(r)) return `año ${r.desde.slice(0, 4)}`;
  if (esMesCompleto(r)) return mesLargo(r.desde.slice(0, 7));
  if (r.desde === r.hasta) return `el ${fecha(r.desde)}`;
  return `del ${fecha(r.desde)} al ${fecha(r.hasta)}`;
}

export const validaFecha = (texto: string | null): texto is string => !!texto && /^\d{4}-\d{2}-\d{2}$/.test(texto);
