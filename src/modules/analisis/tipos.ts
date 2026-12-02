/** Respuestas de /reportes/* (ver server/services/analisis.ts). */

export interface Cifras {
  desde: string;
  hasta: string;
  dias: number;
  dias_transcurridos: number;
  habitaciones: number;
  clientes: number;
  huespedes: number;
  estadias: number;
  noches: number;
  ocupacion: number;
  ingresos: number;
  gastos: number;
  resultado: number;
  cobrado: number;
  tarifa_media: number;
}

export interface Desglose {
  nombre: string;
  monto: number;
  anterior: number;
  anio_anterior: number;
}

export interface Resumen {
  en_curso: boolean;
  periodo: Cifras;
  anterior: Cifras;
  anio_anterior: Cifras;
  por_concepto: (Desglose & { concepto: string })[];
  por_forma_pago: (Desglose & { forma_pago: string })[];
  gastos_por_categoria: { categoria: string; monto: number }[];
}

export interface MesSerie {
  mes: number;
  estadias: number;
  noches: number;
  ocupacion: number;
  ingresos: number;
  gastos: number;
  resultado: number;
  futuro: boolean;
}

export interface TotalSerie {
  estadias: number;
  noches: number;
  ingresos: number;
  gastos: number;
  resultado: number;
}

export interface Serie {
  anio: number;
  meses: MesSerie[];
  anterior: MesSerie[];
  total: TotalSerie;
  total_anterior: TotalSerie;
}

export interface Temporada {
  id: number;
  nombre: string;
  fecha_inicio: string;
  fecha_fin: string;
  activo: number;
  futura: boolean;
  en_curso: boolean;
  dias: number;
  estadias: number;
  huespedes: number;
  noches: number;
  ocupacion: number;
  ingresos: number;
  ingreso_por_dia: number;
  ingreso_por_noche: number;
}

export interface Rankings {
  tipos: { tipo: string; noches: number; ingresos: number; estadias: number }[];
  clientes: { id: number; nombre: string; documento: string | null; estadias: number; noches: number; total: number }[];
  productos: { producto: string; cantidad: number; monto: number }[];
}
