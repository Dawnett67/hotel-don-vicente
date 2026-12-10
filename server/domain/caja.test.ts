import { describe, expect, it } from 'vitest';
import { aGuaranies, arqueoCaja, calcularVuelto, type MovimientoCaja } from './caja';

const mov = (m: Partial<MovimientoCaja>): MovimientoCaja => ({
  tipo: 'ingreso',
  forma_pago: 'efectivo',
  moneda: 'PYG',
  monto: 0,
  monto_gs: 0,
  ...m,
});

describe('conversión de moneda extranjera (RF-35)', () => {
  it('multiplica por la cotización del día y redondea al guaraní', () => {
    expect(aGuaranies(100, 7300)).toBe(730000);
    expect(aGuaranies(35.5, 7300)).toBe(259150);
    expect(aGuaranies(10.33, 1300)).toBe(13429);
  });
  it('la moneda base no se convierte', () => {
    expect(aGuaranies(250000, 1)).toBe(250000);
  });
});

describe('vuelto', () => {
  it('es lo recibido menos lo que se aplica a la cuenta', () => {
    expect(calcularVuelto(730000, 500000)).toBe(230000);
  });
  it('nunca es negativo', () => {
    expect(calcularVuelto(100000, 500000)).toBe(0);
  });
});

describe('arqueo de caja (RF-34)', () => {
  const movimientos: MovimientoCaja[] = [
    mov({ monto: 300000, monto_gs: 300000 }),
    mov({ forma_pago: 'transferencia', monto: 200000, monto_gs: 200000 }),
    mov({ forma_pago: 'qr', monto: 80000, monto_gs: 80000 }),
    mov({ forma_pago: 'tarjeta', monto: 150000, monto_gs: 150000 }),
    mov({ moneda: 'USD', monto: 100, monto_gs: 730000 }),
    mov({ tipo: 'egreso', monto: 230000, monto_gs: 230000 }),
    mov({ tipo: 'egreso', monto: 45000, monto_gs: 45000 }),
  ];
  const r = arqueoCaja({ PYG: 500000 }, movimientos);

  it('el efectivo esperado en guaraníes es inicial + ingresos − egresos en efectivo', () => {
    const pyg = r.efectivo.find((e) => e.moneda === 'PYG')!;
    expect(pyg).toEqual({ moneda: 'PYG', inicial: 500000, ingresos: 300000, egresos: 275000, esperado: 525000 });
  });

  it('cada moneda extranjera en efectivo tiene su propio esperado', () => {
    expect(r.efectivo.find((e) => e.moneda === 'USD')).toEqual({
      moneda: 'USD',
      inicial: 0,
      ingresos: 100,
      egresos: 0,
      esperado: 100,
    });
  });

  it('totaliza los ingresos por forma de pago en guaraníes', () => {
    expect(r.por_forma_pago).toEqual({ efectivo: 1030000, transferencia: 200000, qr: 80000, tarjeta: 150000 });
  });

  it('informa ingresos, egresos y neto del turno', () => {
    expect(r.ingresos_gs).toBe(1460000);
    expect(r.egresos_gs).toBe(275000);
    expect(r.neto_gs).toBe(1185000);
  });

  it('una caja sin movimientos espera el monto inicial', () => {
    expect(arqueoCaja({ PYG: 200000 }, []).efectivo).toEqual([
      { moneda: 'PYG', inicial: 200000, ingresos: 0, egresos: 0, esperado: 200000 },
    ]);
  });

  it('la moneda base aparece primero', () => {
    expect(r.efectivo.map((e) => e.moneda)).toEqual(['PYG', 'USD']);
  });
});

describe('retiro de caja para depósito bancario', () => {
  const movimientos: MovimientoCaja[] = [
    mov({ monto: 900000, monto_gs: 900000 }),
    mov({ tipo: 'egreso', concepto: 'vuelto', monto: 50000, monto_gs: 50000 }),
    mov({ tipo: 'egreso', concepto: 'gasto', monto: 80000, monto_gs: 80000 }),
    mov({ tipo: 'egreso', concepto: 'retiro', monto: 600000, monto_gs: 600000 }),
  ];
  const r = arqueoCaja({ PYG: 200000 }, movimientos);

  it('el dinero retirado ya no está en el cajón: baja el efectivo esperado', () => {
    expect(r.efectivo[0]).toMatchObject({ inicial: 200000, ingresos: 900000, egresos: 730000, esperado: 370000 });
  });

  it('se informa aparte y no cuenta como egreso del turno', () => {
    expect(r.retiros_gs).toBe(600000);
    expect(r.egresos_gs).toBe(130000);
  });

  it('no resta del resultado del turno: el dinero cambió de lugar, no se gastó', () => {
    expect(r.neto_gs).toBe(770000);
  });

  it('sin retiros informa cero', () => {
    expect(arqueoCaja({ PYG: 0 }, [mov({ monto: 100, monto_gs: 100 })]).retiros_gs).toBe(0);
  });
});
