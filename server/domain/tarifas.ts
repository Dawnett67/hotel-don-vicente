import type { Descuento } from '../../shared/tipos';
import { ErrorDominio } from './errores';

export interface Temporada {
  id: number;
  nombre: string;
  fecha_inicio: string;
  fecha_fin: string;
  activo: number | boolean;
}

export interface FilaTarifa {
  tipo_id: number;
  temporada_id: number | null;
  personas: number;
  precio: number;
}

export interface FilaAdicional {
  tipo_id: number;
  temporada_id: number | null;
  precio: number;
}

/** Todo lo cargado en Configuración › Tarifas. */
export interface Tarifario {
  temporadas: Temporada[];
  tarifas: FilaTarifa[];
  adicionales: FilaAdicional[];
}

export interface PrecioNoche {
  precio: number;
  /** Fila de personas que se usó como base del cálculo. */
  personas_tarifa: number;
  temporada_id: number | null;
  temporada: string | null;
}

function filasDe(t: Tarifario, tipoId: number, temporadaId: number | null): FilaTarifa[] {
  return t.tarifas
    .filter((f) => f.tipo_id === tipoId && (f.temporada_id ?? null) === temporadaId)
    .sort((a, b) => a.personas - b.personas);
}

/** Temporada activa que contiene la fecha y tiene tarifa para ese tipo. Si hay varias gana la más corta. */
export function temporadaDe(t: Tarifario, tipoId: number, fecha: string): Temporada | null {
  const candidatas = t.temporadas
    .filter((s) => s.activo && s.fecha_inicio <= fecha && fecha <= s.fecha_fin)
    .filter((s) => filasDe(t, tipoId, s.id).length > 0)
    .sort((a, b) => duracion(a) - duracion(b));
  return candidatas[0] ?? null;
}

const duracion = (s: Temporada) => Date.parse(s.fecha_fin) - Date.parse(s.fecha_inicio);

/** Recargo por persona adicional del tipo: el de la temporada vigente si existe, si no el base. */
export function adicionalNoche(t: Tarifario, tipoId: number, fecha: string): number {
  const temporada = temporadaDe(t, tipoId, fecha);
  const buscar = (temporadaId: number | null) =>
    t.adicionales.find((a) => a.tipo_id === tipoId && (a.temporada_id ?? null) === temporadaId);
  return (temporada && buscar(temporada.id))?.precio ?? buscar(null)?.precio ?? 0;
}

/**
 * Precio de una noche para un tipo de habitación, una cantidad de personas que pagan y una fecha.
 * La temporada reemplaza a la base. Sin fila exacta de personas se toma la inferior más cercana
 * y se suma el recargo por cada persona de diferencia; por debajo de la lista se cobra la fila más baja.
 */
export function precioNoche(t: Tarifario, tipoId: number, personas: number, fecha: string): PrecioNoche {
  const temporada = temporadaDe(t, tipoId, fecha);
  const filas = filasDe(t, tipoId, temporada?.id ?? null);
  if (filas.length === 0) {
    throw new ErrorDominio('El tipo de habitación no tiene tarifa cargada. Cárguela en Configuración › Tarifas.');
  }
  const cantidad = Math.max(1, personas);
  const inferiores = filas.filter((f) => f.personas <= cantidad);
  const base = inferiores.length > 0 ? inferiores[inferiores.length - 1] : filas[0];
  const faltan = Math.max(0, cantidad - base.personas);
  const precio = base.precio + faltan * adicionalNoche(t, tipoId, fecha);
  return {
    precio,
    personas_tarifa: base.personas,
    temporada_id: temporada?.id ?? null,
    temporada: temporada?.nombre ?? null,
  };
}

/**
 * Aplica un descuento al precio de una noche: un porcentaje, o un monto fijo en guaraníes.
 * El resultado nunca es negativo.
 */
export function aplicarDescuento(monto: number, descuento: Descuento | null | undefined): number {
  if (!descuento || !(descuento.valor > 0)) return monto;
  if (descuento.modo === 'monto') return Math.max(0, monto - Math.round(descuento.valor));
  return Math.max(0, Math.round(monto * (1 - descuento.valor / 100)));
}
