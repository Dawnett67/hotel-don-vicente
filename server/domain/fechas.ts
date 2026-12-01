/** Utilidades de fecha sobre texto ISO local. No usan zona horaria ni el reloj. */

const dd = (n: number) => String(n).padStart(2, '0');

/** 'AAAA-MM-DD' de una fecha o fecha-hora ISO. */
export function soloFecha(iso: string): string {
  return iso.slice(0, 10);
}

/** Minutos desde la medianoche de una fecha-hora ISO; los segundos se descartan. */
export function minutosDelDia(iso: string): number {
  const hora = iso.length > 10 ? iso.slice(11, 16) : '00:00';
  return minutosDe(hora);
}

/** Minutos de una hora 'HH:MM'. */
export function minutosDe(hora: string): number {
  const [h, m] = hora.split(':').map(Number);
  return h * 60 + (m || 0);
}

function aUtc(fecha: string): number {
  const [a, m, d] = fecha.slice(0, 10).split('-').map(Number);
  return Date.UTC(a, m - 1, d);
}

function deUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${dd(d.getUTCMonth() + 1)}-${dd(d.getUTCDate())}`;
}

const DIA = 86_400_000;

export function sumarDias(fecha: string, dias: number): string {
  return deUtc(aUtc(fecha) + dias * DIA);
}

/** Días de `desde` a `hasta` (positivo si `hasta` es posterior). */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((aUtc(hasta) - aUtc(desde)) / DIA);
}

/** Fechas desde `desde` inclusive hasta `hasta` exclusive. */
export function rangoFechas(desde: string, hasta: string): string[] {
  const fechas: string[] = [];
  for (let f = soloFecha(desde); f < soloFecha(hasta); f = sumarDias(f, 1)) fechas.push(f);
  return fechas;
}

/** 0 = domingo … 6 = sábado. */
export function diaSemana(fecha: string): number {
  return new Date(aUtc(fecha)).getUTCDay();
}

export function primerDiaMes(fecha: string): string {
  return `${fecha.slice(0, 7)}-01`;
}

export function sumarMeses(fecha: string, meses: number): string {
  const [a, m] = fecha.split('-').map(Number);
  const total = a * 12 + (m - 1) + meses;
  return `${Math.floor(total / 12)}-${dd((total % 12) + 1)}-01`;
}
