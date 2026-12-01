/** Formatos de presentación: montos en guaraníes, fechas y horas en español. */

const miles = new Intl.NumberFormat('es-PY', { maximumFractionDigits: 0 });

/** 1250000 → '1.250.000' */
export function num(n: number | null | undefined): string {
  return n == null ? '—' : miles.format(Math.round(n));
}

/** 1250000 → 'Gs. 1.250.000' */
export function gs(n: number | null | undefined): string {
  return n == null ? '—' : `Gs. ${miles.format(Math.round(n))}`;
}

/** Monto en una moneda cualquiera: los guaraníes sin decimales, las demás con dos. */
export function monto(n: number, moneda: string): string {
  if (moneda === 'PYG') return gs(n);
  return `${moneda} ${new Intl.NumberFormat('es-PY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
}

function aFecha(iso: string): Date {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(a, m - 1, d);
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** '2026-12-01' → '01/12/2026' */
export function fecha(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

/** '2026-12-01' → 'mar 1 dic' */
export function fechaCorta(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = aFecha(iso);
  return `${DIAS_CORTOS[d.getDay()]} ${d.getDate()} ${MESES_CORTOS[d.getMonth()]}`;
}

/** '2026-12-01' → 'martes 1 de diciembre de 2026' */
export function fechaLarga(iso: string): string {
  const d = aFecha(iso);
  return `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;
}

/** '2026-12' → 'diciembre de 2026' */
export function mesLargo(iso: string): string {
  const [a, m] = iso.split('-').map(Number);
  return `${MESES[m - 1]} de ${a}`;
}

export const nombreMes = (m: number) => MESES[m - 1];
export const nombreMesCorto = (m: number) => MESES_CORTOS[m - 1];
export const diaCorto = (iso: string) => DIAS_CORTOS[aFecha(iso).getDay()];
export const diaDelMes = (iso: string) => aFecha(iso).getDate();
export const esFinDeSemana = (iso: string) => [0, 6].includes(aFecha(iso).getDay());

/** '2026-12-01T14:05:00' → '14:05' */
export function hora(iso: string | null | undefined): string {
  return iso && iso.length > 10 ? iso.slice(11, 16) : '—';
}

/** '2026-12-01T14:05:00' → '01/12/2026 14:05' */
export function fechaHora(iso: string | null | undefined): string {
  return iso ? `${fecha(iso)} ${hora(iso)}` : '—';
}

/** '2026-12-01T14:05:00' → 'mar 1 dic, 14:05' */
export function fechaHoraCorta(iso: string | null | undefined): string {
  return iso ? `${fechaCorta(iso)}, ${hora(iso)}` : '—';
}

const dd = (n: number) => String(n).padStart(2, '0');

export function hoy(): string {
  const d = new Date();
  return `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}`;
}

export function sumarDias(iso: string, dias: number): string {
  const d = aFecha(iso);
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}`;
}

export function diasEntre(desde: string, hasta: string): number {
  return Math.round((aFecha(hasta).getTime() - aFecha(desde).getTime()) / 86_400_000);
}

export function rangoFechas(desde: string, hasta: string): string[] {
  const fechas: string[] = [];
  for (let f = desde; f < hasta; f = sumarDias(f, 1)) fechas.push(f);
  return fechas;
}

/** Fecha y hora local para un campo `datetime-local`. */
export function ahoraLocal(): string {
  const d = new Date();
  return `${hoy()}T${dd(d.getHours())}:${dd(d.getMinutes())}`;
}

export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
export const personas = (n: number) => plural(n, 'persona', 'personas');
export const noches = (n: number) => plural(n, 'noche', 'noches');

export function nombreCompleto(c: { nombre: string; apellido?: string | null }): string {
  return `${c.nombre} ${c.apellido ?? ''}`.trim();
}

export function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

export function edad(nacimiento: string | null | undefined, en = hoy()): number | null {
  if (!nacimiento) return null;
  const [an, mn, dn] = nacimiento.split('-').map(Number);
  const [a, m, d] = en.split('-').map(Number);
  return a - an - (m > mn || (m === mn && d >= dn) ? 0 : 1);
}
