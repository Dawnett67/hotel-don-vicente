import type { EstadoHabitacion } from '../../shared/tipos';
import { rangoFechas } from './fechas';

/** Dos rangos [desde, hasta) se solapan si comparten al menos una noche. */
export function seSolapan(desdeA: string, hastaA: string, desdeB: string, hastaB: string): boolean {
  return desdeA < hastaB && desdeB < hastaA;
}

/** RF-08: estado visible, de mayor a menor prioridad. */
export function estadoHabitacion(h: {
  estado: 'libre' | 'limpieza' | 'fuera_servicio';
  ocupada: boolean;
  reservada: boolean;
}): EstadoHabitacion {
  if (h.estado === 'fuera_servicio') return 'fuera_servicio';
  if (h.ocupada) return 'ocupada';
  if (h.estado === 'limpieza') return 'limpieza';
  if (h.reservada) return 'reservada';
  return 'libre';
}

export interface HabitacionBase {
  id: number;
  tipo_id: number;
  estado: 'libre' | 'limpieza' | 'fuera_servicio';
}

/** Una estadía activa o una reserva pendiente, vista como bloqueo de fechas [desde, hasta). */
export interface Ocupacion {
  clase: 'estadia' | 'reserva';
  id: number;
  habitacion_id: number | null;
  tipo_id: number;
  desde: string;
  hasta: string;
  personas: number;
}

type Ignorar = { clase: 'estadia' | 'reserva'; id: number };

const enServicio = (h: HabitacionBase) => h.estado !== 'fuera_servicio';

function vigentes(ocupaciones: Ocupacion[], desde: string, hasta: string, ignorar?: Ignorar): Ocupacion[] {
  return ocupaciones.filter(
    (o) => seSolapan(o.desde, o.hasta, desde, hasta) && !(ignorar && o.clase === ignorar.clase && o.id === ignorar.id),
  );
}

/** RF-20: habitaciones sin estadía ni reserva asignada entre las fechas, y en servicio. */
export function habitacionesLibres<H extends HabitacionBase>(
  habitaciones: H[],
  ocupaciones: Ocupacion[],
  desde: string,
  hasta: string,
  ignorar?: Ignorar,
): H[] {
  const tomadas = new Set(vigentes(ocupaciones, desde, hasta, ignorar).map((o) => o.habitacion_id));
  return habitaciones.filter((h) => enServicio(h) && !tomadas.has(h.id));
}

/** Habitaciones que se pueden ofrecer por tipo: libres menos las reservas sin habitación asignada. */
export function cuposPorTipo(
  habitaciones: HabitacionBase[],
  ocupaciones: Ocupacion[],
  desde: string,
  hasta: string,
  ignorar?: Ignorar,
): Record<number, number> {
  const cupos: Record<number, number> = {};
  for (const h of habitaciones) if (enServicio(h)) cupos[h.tipo_id] ??= 0;
  for (const h of habitacionesLibres(habitaciones, ocupaciones, desde, hasta, ignorar)) cupos[h.tipo_id]++;
  for (const o of vigentes(ocupaciones, desde, hasta, ignorar)) {
    if (o.habitacion_id == null && cupos[o.tipo_id] != null) cupos[o.tipo_id] = Math.max(0, cupos[o.tipo_id] - 1);
  }
  return cupos;
}

export interface OcupacionDia {
  fecha: string;
  ocupadas: number;
  total: number;
  porcentaje: number;
  personas: number;
}

/** RF-21c: habitaciones ocupadas sobre el total en servicio y personas alojadas, por día. */
export function ocupacionPorDia(
  habitaciones: HabitacionBase[],
  ocupaciones: Ocupacion[],
  desde: string,
  hasta: string,
): OcupacionDia[] {
  const total = habitaciones.filter(enServicio).length;
  return rangoFechas(desde, hasta).map((fecha) => {
    const delDia = ocupaciones.filter((o) => o.desde <= fecha && fecha < o.hasta);
    const ocupadas = delDia.length;
    return {
      fecha,
      ocupadas,
      total,
      porcentaje: total > 0 ? Math.round((ocupadas / total) * 100) : 0,
      personas: delDia.reduce((s, o) => s + o.personas, 0),
    };
  });
}
