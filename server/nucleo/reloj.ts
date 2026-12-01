/** El sistema trabaja con la hora local de la PC del hotel, guardada como texto ISO sin zona. */
export interface Reloj {
  ahora(): Date;
}

export const relojSistema: Reloj = { ahora: () => new Date() };

/** Reloj fijo para pruebas: `relojFijo('2026-12-01T10:30:00')`. */
export function relojFijo(iso: string): Reloj & { poner(iso: string): void } {
  let actual = deIso(iso);
  return {
    ahora: () => new Date(actual.getTime()),
    poner(nuevo: string) {
      actual = deIso(nuevo);
    },
  };
}

const dd = (n: number) => String(n).padStart(2, '0');

/** 'AAAA-MM-DD' en hora local. */
export function fechaLocal(d: Date): string {
  return `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}`;
}

/** 'AAAA-MM-DDTHH:MM:SS' en hora local. */
export function isoLocal(d: Date): string {
  return `${fechaLocal(d)}T${dd(d.getHours())}:${dd(d.getMinutes())}:${dd(d.getSeconds())}`;
}

/** Interpreta 'AAAA-MM-DD' o 'AAAA-MM-DDTHH:MM[:SS]' como hora local. */
export function deIso(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(iso);
  if (!m) throw new Error(`Fecha inválida: ${iso}`);
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
}
