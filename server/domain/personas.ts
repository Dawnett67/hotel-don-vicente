import { soloFecha } from './fechas';

/** Años cumplidos en `fecha`. */
export function edadEn(fechaNacimiento: string, fecha: string): number {
  const [an, mn, dn] = fechaNacimiento.slice(0, 10).split('-').map(Number);
  const [a, m, d] = fecha.slice(0, 10).split('-').map(Number);
  const cumplio = m > mn || (m === mn && d >= dn);
  return a - an - (cumplio ? 0 : 1);
}

/** Paga quien tiene la edad límite o más. Sin fecha de nacimiento se cobra como adulto. */
export function paga(fechaNacimiento: string | null | undefined, fecha: string, edadLimite: number): boolean {
  if (!fechaNacimiento) return true;
  return edadEn(fechaNacimiento, fecha) >= edadLimite;
}

export interface Presencia {
  desde: string;
  hasta: string | null;
}

/** Huéspedes que duermen la noche de `fecha`: ya ingresaron y no se retiraron ese día o antes. */
export function presentesEnNoche<T extends Presencia>(huespedes: T[], fecha: string): T[] {
  return huespedes.filter((h) => soloFecha(h.desde) <= fecha && (h.hasta == null || soloFecha(h.hasta) > fecha));
}

export interface Conteo {
  total: number;
  pagan: number;
  ninos: number;
}

export function contarPersonas(
  personas: { fecha_nacimiento: string | null | undefined }[],
  fecha: string,
  edadLimite: number,
): Conteo {
  const pagan = personas.filter((p) => paga(p.fecha_nacimiento, fecha, edadLimite)).length;
  return { total: personas.length, pagan, ninos: personas.length - pagan };
}

/** RF-07: no se puede registrar más personas que el máximo de la habitación. */
export function validarCapacidad(
  conteo: Conteo,
  capacidadMaxima: number,
  ninosCuentan: boolean,
): { ok: boolean; mensaje?: string } {
  const ocupan = ninosCuentan ? conteo.total : conteo.pagan;
  if (conteo.total < 1) return { ok: false, mensaje: 'Registre al menos un huésped' };
  if (ocupan > capacidadMaxima) {
    const plural = capacidadMaxima === 1 ? 'persona' : 'personas';
    return {
      ok: false,
      mensaje: `La habitación admite hasta ${capacidadMaxima} ${plural} y se intenta registrar ${ocupan}`,
    };
  }
  return { ok: true };
}
