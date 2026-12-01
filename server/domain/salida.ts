import { minutosDe, minutosDelDia, rangoFechas, soloFecha } from './fechas';

/** Parámetros de Configuración que gobiernan el recargo de salida. */
export interface ReglasSalida {
  hora_checkout: string;
  hora_corte_dia: string;
  recargo_hora_extra: number;
}

export type RecargoSalida =
  | { tipo: 'ninguno' }
  | { tipo: 'horas_extra'; horas: number; minutos_pasados: number; monto: number }
  | { tipo: 'dia_adicional' };

/**
 * Recargo según la hora de salida (requisitos, sección 4.1).
 *  - hasta la hora de check-out: sin recargo
 *  - después y hasta la hora de corte: horas pasadas, redondeadas hacia arriba
 *  - después de la hora de corte: un día adicional (lo valoriza la cuenta con la tarifa vigente)
 * Si sale el mismo día en que entró no hay recargo: ya paga esa noche.
 */
export function recargoSalida(entrada: string, salida: string, reglas: ReglasSalida): RecargoSalida {
  if (soloFecha(salida) <= soloFecha(entrada)) return { tipo: 'ninguno' };
  const minuto = minutosDelDia(salida);
  const checkout = minutosDe(reglas.hora_checkout);
  const corte = minutosDe(reglas.hora_corte_dia);
  if (minuto <= checkout) return { tipo: 'ninguno' };
  if (minuto > corte) return { tipo: 'dia_adicional' };
  const pasados = minuto - checkout;
  const horas = Math.ceil(pasados / 60);
  return { tipo: 'horas_extra', horas, minutos_pasados: pasados, monto: horas * reglas.recargo_hora_extra };
}

/** Fechas de las noches que se cobran: de la entrada al día anterior a la salida, mínimo una. */
export function nochesCobradas(entrada: string, salida: string): string[] {
  const noches = rangoFechas(entrada, salida);
  return noches.length > 0 ? noches : [soloFecha(entrada)];
}
