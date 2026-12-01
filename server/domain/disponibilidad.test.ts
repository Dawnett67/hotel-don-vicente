import { describe, expect, it } from 'vitest';
import {
  estadoHabitacion,
  habitacionesLibres,
  cuposPorTipo,
  ocupacionPorDia,
  seSolapan,
  type Ocupacion,
} from './disponibilidad';

describe('superposición de rangos de fechas (salida exclusiva)', () => {
  it('se solapan si comparten al menos una noche', () => {
    expect(seSolapan('2026-12-01', '2026-12-03', '2026-12-02', '2026-12-05')).toBe(true);
  });
  it('quien sale el día en que otro entra no se solapa', () => {
    expect(seSolapan('2026-12-01', '2026-12-03', '2026-12-03', '2026-12-05')).toBe(false);
  });
});

describe('estado visible de la habitación (RF-08)', () => {
  const base = { estado: 'libre' as const, ocupada: false, reservada: false };
  it('libre por defecto', () => expect(estadoHabitacion(base)).toBe('libre'));
  it('ocupada si tiene una estadía activa', () => expect(estadoHabitacion({ ...base, ocupada: true })).toBe('ocupada'));
  it('reservada si tiene reserva vigente para hoy', () =>
    expect(estadoHabitacion({ ...base, reservada: true })).toBe('reservada'));
  it('en limpieza gana sobre reservada', () =>
    expect(estadoHabitacion({ ...base, estado: 'limpieza', reservada: true })).toBe('limpieza'));
  it('ocupada gana sobre limpieza', () =>
    expect(estadoHabitacion({ ...base, estado: 'limpieza', ocupada: true })).toBe('ocupada'));
  it('fuera de servicio gana sobre todo', () =>
    expect(estadoHabitacion({ estado: 'fuera_servicio', ocupada: true, reservada: true })).toBe('fuera_servicio'));
});

const habitaciones = [
  { id: 1, tipo_id: 1, estado: 'libre' as const },
  { id: 2, tipo_id: 1, estado: 'libre' as const },
  { id: 3, tipo_id: 1, estado: 'fuera_servicio' as const },
  { id: 4, tipo_id: 2, estado: 'limpieza' as const },
];

const ocupaciones: Ocupacion[] = [
  { clase: 'estadia', id: 100, habitacion_id: 1, tipo_id: 1, desde: '2026-12-01', hasta: '2026-12-04', personas: 2 },
  { clase: 'reserva', id: 200, habitacion_id: 2, tipo_id: 1, desde: '2026-12-05', hasta: '2026-12-07', personas: 2 },
  { clase: 'reserva', id: 201, habitacion_id: null, tipo_id: 2, desde: '2026-12-02', hasta: '2026-12-03', personas: 3 },
];

describe('habitaciones libres entre dos fechas (RF-20)', () => {
  it('excluye las ocupadas, las reservadas con habitación asignada y las fuera de servicio', () => {
    expect(habitacionesLibres(habitaciones, ocupaciones, '2026-12-02', '2026-12-03').map((h) => h.id)).toEqual([2, 4]);
    expect(habitacionesLibres(habitaciones, ocupaciones, '2026-12-05', '2026-12-06').map((h) => h.id)).toEqual([1, 4]);
  });
  it('una habitación en limpieza sigue disponible para fechas futuras', () => {
    expect(habitacionesLibres(habitaciones, ocupaciones, '2026-12-10', '2026-12-11').map((h) => h.id)).toEqual([1, 2, 4]);
  });
  it('puede ignorar una reserva o estadía propia al reprogramarla', () => {
    const libres = habitacionesLibres(habitaciones, ocupaciones, '2026-12-05', '2026-12-06', { clase: 'reserva', id: 200 });
    expect(libres.map((h) => h.id)).toEqual([1, 2, 4]);
  });
});

describe('cupos por tipo', () => {
  it('las reservas sin habitación asignada descuentan un cupo de su tipo', () => {
    expect(cuposPorTipo(habitaciones, ocupaciones, '2026-12-02', '2026-12-03')).toEqual({ 1: 1, 2: 0 });
  });
  it('sin superposición quedan todas las habitaciones en servicio', () => {
    expect(cuposPorTipo(habitaciones, ocupaciones, '2026-12-10', '2026-12-12')).toEqual({ 1: 2, 2: 1 });
  });
});

describe('ocupación del hotel por día (RF-21c)', () => {
  it('cuenta habitaciones ocupadas sobre el total en servicio y las personas alojadas', () => {
    const dias = ocupacionPorDia(habitaciones, ocupaciones, '2026-12-02', '2026-12-04');
    expect(dias).toEqual([
      { fecha: '2026-12-02', ocupadas: 2, total: 3, porcentaje: 67, personas: 5 },
      { fecha: '2026-12-03', ocupadas: 1, total: 3, porcentaje: 33, personas: 2 },
    ]);
  });
});
