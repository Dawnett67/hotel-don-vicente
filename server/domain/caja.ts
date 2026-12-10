import type { FormaPago } from '../../shared/tipos';

export interface MovimientoCaja {
  tipo: 'ingreso' | 'egreso';
  forma_pago: FormaPago;
  moneda: string;
  /** Monto en la moneda del movimiento. */
  monto: number;
  /** Equivalente en guaraníes con la cotización usada. */
  monto_gs: number;
  /** 'retiro' es dinero que sale del cajón para depositarlo en el banco: no es un gasto. */
  concepto?: string;
}

export const MONEDA_BASE = 'PYG';

/** RF-35: equivalente en guaraníes de un monto en otra moneda. */
export function aGuaranies(monto: number, cotizacion: number): number {
  return Math.round(monto * cotizacion);
}

export function calcularVuelto(recibidoGs: number, aplicarGs: number): number {
  return Math.max(0, recibidoGs - aplicarGs);
}

export interface EfectivoMoneda {
  moneda: string;
  inicial: number;
  ingresos: number;
  egresos: number;
  esperado: number;
}

export interface Arqueo {
  /** Efectivo que debería haber en el cajón, por moneda. */
  efectivo: EfectivoMoneda[];
  /** Ingresos del turno por forma de pago, en guaraníes. */
  por_forma_pago: Record<FormaPago, number>;
  ingresos_gs: number;
  /** Vueltos, devoluciones, gastos y otros pagos. No incluye los retiros para el banco. */
  egresos_gs: number;
  /** Retiros para depósito bancario: bajan el efectivo del cajón pero no el resultado del turno. */
  retiros_gs: number;
  /** Ingresos menos egresos. Un retiro para el banco no lo modifica. */
  neto_gs: number;
}

const redondear = (n: number) => Math.round(n * 100) / 100;

/** RF-34: lo que el sistema espera encontrar al cerrar la caja. */
export function arqueoCaja(iniciales: Record<string, number>, movimientos: MovimientoCaja[]): Arqueo {
  const efectivo = new Map<string, EfectivoMoneda>();
  const moneda = (codigo: string) => {
    let e = efectivo.get(codigo);
    if (!e) {
      e = { moneda: codigo, inicial: 0, ingresos: 0, egresos: 0, esperado: 0 };
      efectivo.set(codigo, e);
    }
    return e;
  };
  moneda(MONEDA_BASE);
  for (const [codigo, monto] of Object.entries(iniciales)) moneda(codigo).inicial = monto;

  const por_forma_pago: Record<FormaPago, number> = { efectivo: 0, transferencia: 0, qr: 0, tarjeta: 0 };
  let ingresos_gs = 0;
  let egresos_gs = 0;
  let retiros_gs = 0;

  for (const m of movimientos) {
    if (m.tipo === 'ingreso') {
      ingresos_gs += m.monto_gs;
      por_forma_pago[m.forma_pago] += m.monto_gs;
      if (m.forma_pago === 'efectivo') moneda(m.moneda).ingresos += m.monto;
    } else {
      if (m.concepto === 'retiro') retiros_gs += m.monto_gs;
      else egresos_gs += m.monto_gs;
      if (m.forma_pago === 'efectivo') moneda(m.moneda).egresos += m.monto;
    }
  }

  const lista = [...efectivo.values()]
    .map((e) => ({
      ...e,
      ingresos: redondear(e.ingresos),
      egresos: redondear(e.egresos),
      esperado: redondear(e.inicial + e.ingresos - e.egresos),
    }))
    .sort((a, b) => Number(b.moneda === MONEDA_BASE) - Number(a.moneda === MONEDA_BASE) || a.moneda.localeCompare(b.moneda));

  return { efectivo: lista, por_forma_pago, ingresos_gs, egresos_gs, retiros_gs, neto_gs: ingresos_gs - egresos_gs };
}
