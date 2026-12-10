import { describe, expect, it } from 'vitest';
import { calcularCargos, reconciliarCargos, resumenCuenta, type DatosEstadia, type ReglasCuenta } from './cuenta';
import type { Tarifario } from './tarifas';

const DOBLE = 1;
const TRIPLE = 2;

const tarifario: Tarifario = {
  temporadas: [{ id: 10, nombre: 'Fiestas', fecha_inicio: '2026-12-24', fecha_fin: '2027-01-01', activo: 1 }],
  tarifas: [
    { tipo_id: DOBLE, temporada_id: null, personas: 1, precio: 150000 },
    { tipo_id: DOBLE, temporada_id: null, personas: 2, precio: 200000 },
    { tipo_id: TRIPLE, temporada_id: null, personas: 3, precio: 330000 },
    { tipo_id: DOBLE, temporada_id: 10, personas: 2, precio: 250000 },
  ],
  adicionales: [
    { tipo_id: DOBLE, temporada_id: null, precio: 50000 },
    { tipo_id: TRIPLE, temporada_id: null, precio: 60000 },
  ],
};

const reglas: ReglasCuenta = {
  hora_checkout: '10:00',
  hora_corte_dia: '17:00',
  recargo_hora_extra: 10000,
  edad_nino_sin_costo: 5,
  precio_desayuno: 25000,
};

const adulto = (cliente_id: number, desde = '2026-12-01T14:00:00') => ({
  cliente_id,
  fecha_nacimiento: '1985-05-05',
  desde,
  hasta: null,
});

function estadia(cambios: Partial<DatosEstadia> = {}): DatosEstadia {
  return {
    entrada: '2026-12-01T14:00:00',
    fin: '2026-12-03',
    salida: null,
    personas_base: 2,
    descuento: null,
    huespedes: [adulto(1), adulto(2)],
    habitaciones: [
      { habitacion_id: 5, numero: '105', tipo_id: DOBLE, tipo_nombre: 'Doble', desde: '2026-12-01T14:00:00', hasta: null },
    ],
    desayunos: [],
    ...cambios,
  };
}

const porClave = (cargos: { clave: string; monto: number }[]) => Object.fromEntries(cargos.map((c) => [c.clave, c.monto]));

describe('cargos de alojamiento', () => {
  it('genera una línea por noche con la tarifa del tipo y las personas', () => {
    const cargos = calcularCargos(estadia(), tarifario, reglas);
    expect(porClave(cargos)).toEqual({ 'aloj:2026-12-01': 200000, 'aloj:2026-12-02': 200000 });
    expect(cargos[0]).toMatchObject({ concepto: 'alojamiento', fecha: '2026-12-01', habitacion_id: 5, cantidad: 1 });
    expect(cargos[0].descripcion).toContain('105');
  });

  it('aplica la tarifa de temporada solo en las noches que caen dentro', () => {
    const cargos = calcularCargos(
      estadia({ entrada: '2026-12-23T14:00:00', fin: '2026-12-25', huespedes: [adulto(1, '2026-12-23T14:00:00'), adulto(2, '2026-12-23T14:00:00')] }),
      tarifario,
      reglas,
    );
    expect(porClave(cargos)).toEqual({ 'aloj:2026-12-23': 200000, 'aloj:2026-12-24': 250000 });
  });

  it('los niños sin costo no suman a la tarifa', () => {
    const nino = { cliente_id: 3, fecha_nacimiento: '2023-06-01', desde: '2026-12-01T14:00:00', hasta: null };
    const cargos = calcularCargos(estadia({ huespedes: [adulto(1), adulto(2), nino] }), tarifario, reglas);
    expect(porClave(cargos)).toEqual({ 'aloj:2026-12-01': 200000, 'aloj:2026-12-02': 200000 });
  });

  it('con descuento por tipo de cliente rebaja el alojamiento', () => {
    const cargos = calcularCargos(estadia({ descuento: { modo: 'porcentaje', valor: 10 } }), tarifario, reglas);
    expect(porClave(cargos)).toEqual({ 'aloj:2026-12-01': 180000, 'aloj:2026-12-02': 180000 });
  });
});

describe('descuento por monto fijo por noche', () => {
  const vendedor = { modo: 'monto' as const, valor: 20000 };

  it('rebaja el monto en cada noche de alojamiento', () => {
    const cargos = calcularCargos(estadia({ descuento: vendedor }), tarifario, reglas);
    expect(porClave(cargos)).toEqual({ 'aloj:2026-12-01': 180000, 'aloj:2026-12-02': 180000 });
  });

  it('se descuenta una vez por noche: no se repite en las personas adicionales', () => {
    const cargos = calcularCargos(estadia({ descuento: vendedor, huespedes: [adulto(1), adulto(2), adulto(3)] }), tarifario, reglas);
    expect(porClave(cargos)).toEqual({
      'aloj:2026-12-01': 180000,
      'adic:2026-12-01': 50000,
      'aloj:2026-12-02': 180000,
      'adic:2026-12-02': 50000,
    });
  });

  it('el día adicional por salida tardía también lleva el descuento, una sola vez', () => {
    const cargos = calcularCargos(estadia({ salida: '2026-12-03T18:00:00', descuento: vendedor, huespedes: [adulto(1), adulto(2), adulto(3)] }), tarifario, reglas);
    // (200.000 − 20.000) + 50.000 de la persona adicional
    expect(cargos.find((c) => c.concepto === 'dia_adicional')!.monto).toBe(230000);
  });

  it('cambiar el descuento cambia la firma de la noche, para que se recalcule', () => {
    const sin = calcularCargos(estadia(), tarifario, reglas)[0];
    const con = calcularCargos(estadia({ descuento: vendedor }), tarifario, reglas)[0];
    const otro = calcularCargos(estadia({ descuento: { modo: 'porcentaje', valor: 20000 / 2000 } }), tarifario, reglas)[0];
    expect(new Set([sin.firma, con.firma, otro.firma]).size).toBe(3);
  });
});

describe('personas adicionales durante la estadía (RF-23)', () => {
  it('cobra el adicional por noche desde el día en que ingresa', () => {
    const cargos = calcularCargos(estadia({ huespedes: [adulto(1), adulto(2), adulto(3, '2026-12-02T19:00:00')] }), tarifario, reglas);
    expect(porClave(cargos)).toEqual({
      'aloj:2026-12-01': 200000,
      'aloj:2026-12-02': 200000,
      'adic:2026-12-02': 50000,
    });
    const adicional = cargos.find((c) => c.clave === 'adic:2026-12-02')!;
    expect(adicional).toMatchObject({ concepto: 'persona_adicional', cantidad: 1, precio_unitario: 50000 });
  });

  it('dos personas adicionales pagan dos recargos', () => {
    const cargos = calcularCargos(
      estadia({ huespedes: [adulto(1), adulto(2), adulto(3), adulto(4)] }),
      tarifario,
      reglas,
    );
    expect(porClave(cargos)['adic:2026-12-01']).toBe(100000);
  });

  it('si una persona se retira, las noches siguientes bajan de tarifa', () => {
    const seVa = { ...adulto(2), hasta: '2026-12-02T09:00:00' };
    const cargos = calcularCargos(estadia({ huespedes: [adulto(1), seVa] }), tarifario, reglas);
    expect(porClave(cargos)).toEqual({ 'aloj:2026-12-01': 200000, 'aloj:2026-12-02': 150000 });
  });
});

describe('cambio de habitación (RF-24)', () => {
  it('desde el día del cambio cobra la tarifa de la habitación nueva', () => {
    const cargos = calcularCargos(
      estadia({
        personas_base: 3,
        huespedes: [adulto(1), adulto(2), adulto(3)],
        fin: '2026-12-04',
        habitaciones: [
          { habitacion_id: 5, numero: '105', tipo_id: DOBLE, tipo_nombre: 'Doble', desde: '2026-12-01T14:00:00', hasta: '2026-12-02T11:00:00' },
          { habitacion_id: 12, numero: '112', tipo_id: TRIPLE, tipo_nombre: 'Triple', desde: '2026-12-02T11:00:00', hasta: null },
        ],
      }),
      tarifario,
      reglas,
    );
    // noche 1 en la doble: 2 personas (200.000) + 1 adicional (50.000) = 250.000 como tarifa de 3
    expect(porClave(cargos)).toEqual({
      'aloj:2026-12-01': 250000,
      'aloj:2026-12-02': 330000,
      'aloj:2026-12-03': 330000,
    });
    expect(cargos.map((c) => c.habitacion_id)).toEqual([5, 12, 12]);
  });
});

describe('desayunos (RF-25)', () => {
  it('cobra solo los días marcados, por la cantidad de personas marcada', () => {
    const cargos = calcularCargos(
      estadia({
        desayunos: [
          { fecha: '2026-12-02', cantidad: 2 },
          { fecha: '2026-12-03', cantidad: 0 },
        ],
      }),
      tarifario,
      reglas,
    );
    const desayuno = cargos.find((c) => c.concepto === 'desayuno')!;
    expect(desayuno).toMatchObject({ clave: 'desa:2026-12-02', cantidad: 2, precio_unitario: 25000, monto: 50000 });
    expect(cargos.filter((c) => c.concepto === 'desayuno')).toHaveLength(1);
  });

  it('el descuento de cliente no se aplica al desayuno', () => {
    const cargos = calcularCargos(estadia({ descuento: { modo: 'porcentaje', valor: 10 }, desayunos: [{ fecha: '2026-12-02', cantidad: 2 }] }), tarifario, reglas);
    expect(porClave(cargos)['desa:2026-12-02']).toBe(50000);
  });
});

describe('recargo al salir (RF-28)', () => {
  it('salida a las 12:05 agrega 3 horas extra', () => {
    const cargos = calcularCargos(estadia({ salida: '2026-12-03T12:05:00' }), tarifario, reglas);
    const extra = cargos.find((c) => c.concepto === 'hora_extra')!;
    expect(extra).toMatchObject({ clave: 'hextra', fecha: '2026-12-03', cantidad: 3, precio_unitario: 10000, monto: 30000 });
    expect(cargos.filter((c) => c.concepto === 'alojamiento')).toHaveLength(2);
  });

  it('salida a las 17:10 agrega un día adicional con la tarifa de ese día, no horas extra', () => {
    const cargos = calcularCargos(estadia({ salida: '2026-12-03T17:10:00' }), tarifario, reglas);
    expect(cargos.find((c) => c.concepto === 'hora_extra')).toBeUndefined();
    expect(cargos.find((c) => c.concepto === 'dia_adicional')).toMatchObject({
      clave: 'diaextra',
      fecha: '2026-12-03',
      monto: 200000,
    });
  });

  it('el día adicional incluye a las personas adicionales y el descuento', () => {
    const cargos = calcularCargos(
      estadia({ salida: '2026-12-03T18:00:00', descuento: { modo: 'porcentaje', valor: 10 }, huespedes: [adulto(1), adulto(2), adulto(3)] }),
      tarifario,
      reglas,
    );
    // (200.000 + 50.000) con 10 % de descuento
    expect(cargos.find((c) => c.concepto === 'dia_adicional')!.monto).toBe(225000);
  });

  it('salida antes de las 10:00 no agrega nada', () => {
    const cargos = calcularCargos(estadia({ salida: '2026-12-03T09:30:00' }), tarifario, reglas);
    expect(cargos.map((c) => c.concepto)).toEqual(['alojamiento', 'alojamiento']);
  });
});

describe('reconciliar con los cargos ya guardados', () => {
  const calculados = calcularCargos(estadia(), tarifario, reglas);

  it('inserta lo que falta', () => {
    const r = reconciliarCargos([], calculados);
    expect(r.insertar.map((c) => c.clave)).toEqual(['aloj:2026-12-01', 'aloj:2026-12-02']);
    expect(r.actualizar).toEqual([]);
    expect(r.anular).toEqual([]);
  });

  it('no toca una noche ya registrada si no cambiaron sus datos, aunque la tarifa sea otra', () => {
    const guardados = calculados.map((c, i) => ({ id: i + 1, clave: c.clave, firma: c.firma, monto_calculado: 180000 }));
    const r = reconciliarCargos(guardados, calculados);
    expect(r).toEqual({ insertar: [], actualizar: [], anular: [] });
  });

  it('recalcula la noche cuando cambian las personas o la habitación', () => {
    const guardados = calculados.map((c, i) => ({ id: i + 1, clave: c.clave, firma: c.firma, monto_calculado: c.monto }));
    const conTres = calcularCargos(estadia({ personas_base: 3, huespedes: [adulto(1), adulto(2), adulto(3)] }), tarifario, reglas);
    const r = reconciliarCargos(guardados, conTres);
    expect(r.actualizar.map((a) => [a.id, a.cargo.monto])).toEqual([
      [1, 250000],
      [2, 250000],
    ]);
  });

  it('anula las líneas automáticas que ya no corresponden', () => {
    const guardados = calculados.map((c, i) => ({ id: i + 1, clave: c.clave, firma: c.firma, monto_calculado: c.monto }));
    const unaNoche = calcularCargos(estadia({ fin: '2026-12-02' }), tarifario, reglas);
    expect(reconciliarCargos(guardados, unaNoche).anular).toEqual([2]);
  });
});

describe('resumen de la cuenta (RF-37)', () => {
  const cargos = [
    { concepto: 'alojamiento' as const, monto_calculado: 400000, monto_final: 380000 },
    { concepto: 'persona_adicional' as const, monto_calculado: 50000, monto_final: 50000 },
    { concepto: 'desayuno' as const, monto_calculado: 50000, monto_final: 50000 },
    { concepto: 'hora_extra' as const, monto_calculado: 30000, monto_final: 30000 },
    { concepto: 'consumo' as const, monto_calculado: 26000, monto_final: 26000 },
    { concepto: 'dano' as const, monto_calculado: 40000, monto_final: 40000 },
  ];
  const pagos = [
    { tipo: 'ingreso' as const, monto_gs: 100000, es_sena: true },
    { tipo: 'ingreso' as const, monto_gs: 200000, es_sena: false },
    { tipo: 'egreso' as const, monto_gs: 20000, es_sena: false },
  ];

  it('totaliza por concepto con el monto final', () => {
    const r = resumenCuenta(cargos, pagos);
    expect(r.por_concepto).toMatchObject({
      alojamiento: 380000,
      persona_adicional: 50000,
      desayuno: 50000,
      hora_extra: 30000,
      consumo: 26000,
      dano: 40000,
    });
    expect(r.total).toBe(576000);
  });

  it('informa la diferencia entre lo calculado y lo cobrado', () => {
    const r = resumenCuenta(cargos, pagos);
    expect(r.total_calculado).toBe(596000);
    expect(r.diferencia).toBe(-20000);
  });

  it('descuenta la seña y los pagos; un vuelto o devolución resta de lo pagado', () => {
    const r = resumenCuenta(cargos, pagos);
    expect(r.sena).toBe(100000);
    expect(r.pagado).toBe(180000);
    expect(r.saldo).toBe(296000);
  });
});
