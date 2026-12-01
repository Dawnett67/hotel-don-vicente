import { describe, expect, it } from 'vitest';
import { contarPersonas, edadEn, paga, presentesEnNoche, validarCapacidad } from './personas';

describe('edad en una fecha', () => {
  it('cuenta años cumplidos', () => {
    expect(edadEn('2021-12-02', '2026-12-01')).toBe(4);
    expect(edadEn('2021-12-01', '2026-12-01')).toBe(5);
    expect(edadEn('1990-06-15', '2026-12-01')).toBe(36);
  });
  it('nacido un 29 de febrero cumple el 1 de marzo en años no bisiestos', () => {
    expect(edadEn('2020-02-29', '2025-02-28')).toBe(4);
    expect(edadEn('2020-02-29', '2025-03-01')).toBe(5);
  });
});

describe('niños sin costo (menores de la edad límite)', () => {
  it('un niño de 4 años no paga', () => {
    expect(paga('2022-03-10', '2026-12-01', 5)).toBe(false);
  });
  it('el día que cumple 5 años empieza a pagar', () => {
    expect(paga('2021-12-01', '2026-11-30', 5)).toBe(false);
    expect(paga('2021-12-01', '2026-12-01', 5)).toBe(true);
  });
  it('sin fecha de nacimiento registrada se cobra como adulto', () => {
    expect(paga(null, '2026-12-01', 5)).toBe(true);
  });
  it('la edad límite sale de la configuración', () => {
    expect(paga('2019-01-01', '2026-12-01', 8)).toBe(false);
    expect(paga('2019-01-01', '2026-12-01', 5)).toBe(true);
  });
});

describe('huéspedes presentes en una noche', () => {
  const huespedes = [
    { cliente_id: 1, fecha_nacimiento: '1985-01-01', desde: '2026-12-01T14:00:00', hasta: null },
    { cliente_id: 2, fecha_nacimiento: '1987-01-01', desde: '2026-12-02T19:00:00', hasta: null },
    { cliente_id: 3, fecha_nacimiento: '1990-01-01', desde: '2026-12-01T14:00:00', hasta: '2026-12-03T08:00:00' },
  ];
  it('cuenta desde el día en que ingresa', () => {
    expect(presentesEnNoche(huespedes, '2026-12-01').map((h) => h.cliente_id)).toEqual([1, 3]);
    expect(presentesEnNoche(huespedes, '2026-12-02').map((h) => h.cliente_id)).toEqual([1, 2, 3]);
  });
  it('quien se retira no cuenta la noche del día en que se va', () => {
    expect(presentesEnNoche(huespedes, '2026-12-03').map((h) => h.cliente_id)).toEqual([1, 2]);
  });
});

describe('conteo de personas', () => {
  it('separa quienes pagan de los niños sin costo', () => {
    const grupo = [
      { fecha_nacimiento: '1985-01-01' },
      { fecha_nacimiento: '1987-01-01' },
      { fecha_nacimiento: '2023-05-01' },
      { fecha_nacimiento: null },
    ];
    expect(contarPersonas(grupo, '2026-12-01', 5)).toEqual({ total: 4, pagan: 3, ninos: 1 });
  });
});

describe('capacidad máxima de la habitación (RF-07)', () => {
  it('permite hasta el máximo', () => {
    expect(validarCapacidad({ total: 2, pagan: 2, ninos: 0 }, 2, false)).toEqual({ ok: true });
  });
  it('bloquea por encima del máximo', () => {
    const r = validarCapacidad({ total: 3, pagan: 3, ninos: 0 }, 2, false);
    expect(r.ok).toBe(false);
    expect(r.mensaje).toContain('2');
  });
  it('por defecto los niños sin costo no cuentan para el máximo', () => {
    expect(validarCapacidad({ total: 3, pagan: 2, ninos: 1 }, 2, false).ok).toBe(true);
  });
  it('si la configuración lo indica, los niños sí cuentan', () => {
    expect(validarCapacidad({ total: 3, pagan: 2, ninos: 1 }, 2, true).ok).toBe(false);
  });
  it('exige al menos una persona', () => {
    expect(validarCapacidad({ total: 0, pagan: 0, ninos: 0 }, 2, false).ok).toBe(false);
  });
});
