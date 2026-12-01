import { describe, expect, it } from 'vitest';
import { nochesCobradas, recargoSalida, type ReglasSalida } from './salida';

const reglas: ReglasSalida = { hora_checkout: '10:00', hora_corte_dia: '17:00', recargo_hora_extra: 10000 };
const entrada = '2026-12-01T14:00:00';

describe('recargo por horario de salida (requisitos, sección 4.1)', () => {
  it('09:45 no tiene recargo', () => {
    expect(recargoSalida(entrada, '2026-12-03T09:45:00', reglas)).toEqual({ tipo: 'ninguno' });
  });

  it('10:20 cobra 1 hora: 10.000 Gs', () => {
    expect(recargoSalida(entrada, '2026-12-03T10:20:00', reglas)).toEqual({
      tipo: 'horas_extra',
      horas: 1,
      minutos_pasados: 20,
      monto: 10000,
    });
  });

  it('12:05 son 2 h 05 min, se redondea a 3 horas: 30.000 Gs', () => {
    expect(recargoSalida(entrada, '2026-12-03T12:05:00', reglas)).toMatchObject({ horas: 3, monto: 30000 });
  });

  it('16:30 son 6 h 30 min, se redondea a 7 horas: 70.000 Gs', () => {
    expect(recargoSalida(entrada, '2026-12-03T16:30:00', reglas)).toMatchObject({ horas: 7, monto: 70000 });
  });

  it('17:10 pasó el corte: un día adicional en lugar de horas extra', () => {
    expect(recargoSalida(entrada, '2026-12-03T17:10:00', reglas)).toEqual({ tipo: 'dia_adicional' });
  });

  describe('bordes exactos', () => {
    it('10:00 en punto no tiene recargo', () => {
      expect(recargoSalida(entrada, '2026-12-03T10:00:00', reglas).tipo).toBe('ninguno');
    });
    it('10:00 con segundos sigue sin recargo', () => {
      expect(recargoSalida(entrada, '2026-12-03T10:00:59', reglas).tipo).toBe('ninguno');
    });
    it('10:01 ya cobra una hora', () => {
      expect(recargoSalida(entrada, '2026-12-03T10:01:00', reglas)).toMatchObject({ horas: 1, monto: 10000 });
    });
    it('11:00 en punto es exactamente una hora', () => {
      expect(recargoSalida(entrada, '2026-12-03T11:00:00', reglas)).toMatchObject({ horas: 1 });
    });
    it('11:01 pasa a dos horas', () => {
      expect(recargoSalida(entrada, '2026-12-03T11:01:00', reglas)).toMatchObject({ horas: 2 });
    });
    it('17:00 en punto todavía son horas extra (7 horas)', () => {
      expect(recargoSalida(entrada, '2026-12-03T17:00:00', reglas)).toMatchObject({ tipo: 'horas_extra', horas: 7 });
    });
    it('17:01 ya es día adicional', () => {
      expect(recargoSalida(entrada, '2026-12-03T17:01:00', reglas).tipo).toBe('dia_adicional');
    });
  });

  it('usa los valores de configuración y no los iniciales', () => {
    const otras: ReglasSalida = { hora_checkout: '11:30', hora_corte_dia: '15:00', recargo_hora_extra: 15000 };
    expect(recargoSalida(entrada, '2026-12-03T11:30:00', otras).tipo).toBe('ninguno');
    expect(recargoSalida(entrada, '2026-12-03T12:00:00', otras)).toMatchObject({ horas: 1, monto: 15000 });
    expect(recargoSalida(entrada, '2026-12-03T14:31:00', otras)).toMatchObject({ horas: 4, monto: 60000 });
    expect(recargoSalida(entrada, '2026-12-03T15:01:00', otras).tipo).toBe('dia_adicional');
  });

  it('si sale el mismo día en que entró no hay recargo', () => {
    expect(recargoSalida('2026-12-01T08:00:00', '2026-12-01T18:30:00', reglas).tipo).toBe('ninguno');
  });
});

describe('noches cobradas', () => {
  it('una noche por fecha, desde la entrada hasta el día anterior a la salida', () => {
    expect(nochesCobradas('2026-12-01T14:00:00', '2026-12-04T09:00:00')).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ]);
  });
  it('mínimo una noche aunque salga el mismo día', () => {
    expect(nochesCobradas('2026-12-01T08:00:00', '2026-12-01T16:00:00')).toEqual(['2026-12-01']);
  });
  it('cruza el fin de mes y de año', () => {
    expect(nochesCobradas('2026-12-30T20:00:00', '2027-01-02T09:00:00')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
  });
  it('acepta la salida como fecha sin hora', () => {
    expect(nochesCobradas('2026-12-01T14:00:00', '2026-12-03')).toEqual(['2026-12-01', '2026-12-02']);
  });
});
