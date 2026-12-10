import type { ConceptoMovimiento, FormaPago } from '../../../shared/tipos';

export interface MovimientoCaja {
  id: number;
  caja_id: number;
  fecha: string;
  tipo: 'ingreso' | 'egreso';
  concepto: ConceptoMovimiento;
  forma_pago: FormaPago;
  moneda: string;
  monto: number;
  cotizacion: number;
  monto_gs: number;
  descripcion: string | null;
  referencia: string | null;
  estadia_id: number | null;
  reserva_id: number | null;
  usuario: string;
  habitacion: string | null;
  anulado: number;
  anulado_motivo: string | null;
}

export interface EfectivoMoneda {
  moneda: string;
  inicial: number;
  ingresos: number;
  egresos: number;
  esperado: number;
}

export interface ArqueoGuardado {
  moneda: string;
  inicial: number;
  esperado: number | null;
  contado: number | null;
  diferencia: number | null;
  cotizacion: number | null;
}

export interface DetalleCaja {
  caja: {
    id: number;
    turno_id: number | null;
    turno_nombre: string;
    usuario_id: number;
    usuario: string;
    abierta_en: string;
    cerrada_en: string | null;
    cerrada_por_nombre: string | null;
    observaciones: string | null;
  };
  movimientos: MovimientoCaja[];
  arqueo: {
    efectivo: EfectivoMoneda[];
    por_forma_pago: Record<FormaPago, number>;
    ingresos_gs: number;
    /** Vueltos, devoluciones, gastos y otros pagos. Sin los retiros para el banco. */
    egresos_gs: number;
    /** Retiros para depósito bancario. */
    retiros_gs: number;
    neto_gs: number;
  };
  arqueos: ArqueoGuardado[];
}

export interface EstadoCaja {
  abierta: DetalleCaja | null;
  turno_sugerido: { id: number; nombre: string } | null;
  ultima: { id: number; turno_nombre: string; cerrada_en: string; usuario: string; contado: number | null } | null;
}

export interface FilaCierre {
  id: number;
  turno_nombre: string;
  usuario: string;
  abierta_en: string;
  cerrada_en: string | null;
  inicial: number;
  ingresos: number;
  egresos: number;
  /** Retiros para depósito bancario, aparte de los egresos. */
  retiros: number;
  efectivo: number;
  transferencia: number;
  qr: number;
  tarjeta: number;
  esperado: number | null;
  contado: number | null;
  diferencia: number | null;
}

/** Texto y tono de una diferencia de arqueo: lo contado menos lo esperado. */
export function lecturaDiferencia(diferencia: number): { texto: string; tono: 'verde' | 'rojo' | 'ambar' } {
  if (diferencia === 0) return { texto: 'Sin diferencia', tono: 'verde' };
  return diferencia < 0 ? { texto: 'Faltante', tono: 'rojo' } : { texto: 'Sobrante', tono: 'ambar' };
}

export interface Retiro {
  id: number;
  caja_id: number;
  fecha: string;
  moneda: string;
  monto: number;
  monto_gs: number;
  /** Banco o cuenta de destino. */
  descripcion: string | null;
  /** Número de boleta de depósito. */
  referencia: string | null;
  usuario: string;
  turno_nombre: string;
  anulado: number;
  anulado_motivo: string | null;
}
