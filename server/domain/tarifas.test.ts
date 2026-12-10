import { describe, expect, it } from 'vitest';
import { adicionalNoche, aplicarDescuento, precioNoche, type Tarifario } from './tarifas';
import { ErrorDominio } from './errores';

const DOBLE = 1;
const TRIPLE = 2;
const SIN_TARIFA = 9;
const SEMANA_SANTA = 10;

const tarifario: Tarifario = {
  temporadas: [
    { id: SEMANA_SANTA, nombre: 'Semana Santa', fecha_inicio: '2027-03-21', fecha_fin: '2027-03-28', activo: 1 },
    { id: 11, nombre: 'Inactiva', fecha_inicio: '2026-12-01', fecha_fin: '2026-12-31', activo: 0 },
    { id: 12, nombre: 'Solo triple', fecha_inicio: '2027-07-01', fecha_fin: '2027-07-15', activo: 1 },
  ],
  tarifas: [
    { tipo_id: DOBLE, temporada_id: null, personas: 1, precio: 150000 },
    { tipo_id: DOBLE, temporada_id: null, personas: 2, precio: 200000 },
    { tipo_id: TRIPLE, temporada_id: null, personas: 3, precio: 330000 },
    { tipo_id: TRIPLE, temporada_id: null, personas: 4, precio: 390000 },
    { tipo_id: DOBLE, temporada_id: SEMANA_SANTA, personas: 2, precio: 260000 },
    { tipo_id: DOBLE, temporada_id: 11, personas: 2, precio: 999999 },
    { tipo_id: TRIPLE, temporada_id: 12, personas: 3, precio: 400000 },
  ],
  adicionales: [
    { tipo_id: DOBLE, temporada_id: null, precio: 50000 },
    { tipo_id: TRIPLE, temporada_id: null, precio: 60000 },
    { tipo_id: DOBLE, temporada_id: SEMANA_SANTA, precio: 70000 },
  ],
};

describe('tarifa por tipo de habitación y cantidad de personas (RF-09)', () => {
  it('usa la fila exacta de personas', () => {
    expect(precioNoche(tarifario, DOBLE, 1, '2026-12-05').precio).toBe(150000);
    expect(precioNoche(tarifario, DOBLE, 2, '2026-12-05').precio).toBe(200000);
  });

  it('si hay más personas que filas, suma el recargo por persona adicional', () => {
    // triple: 4 personas = 390.000; 6 personas = 390.000 + 2 × 60.000
    expect(precioNoche(tarifario, TRIPLE, 6, '2026-12-05')).toMatchObject({ precio: 510000, personas_tarifa: 4 });
  });

  it('si hay menos personas que la fila más baja, cobra la fila más baja', () => {
    expect(precioNoche(tarifario, TRIPLE, 2, '2026-12-05')).toMatchObject({ precio: 330000, personas_tarifa: 3 });
  });

  it('avisa si el tipo no tiene tarifa cargada', () => {
    expect(() => precioNoche(tarifario, SIN_TARIFA, 2, '2026-12-05')).toThrow(ErrorDominio);
  });
});

describe('temporadas (RF-10)', () => {
  it('la tarifa de temporada reemplaza a la base dentro de las fechas, bordes incluidos', () => {
    expect(precioNoche(tarifario, DOBLE, 2, '2027-03-21')).toMatchObject({ precio: 260000, temporada: 'Semana Santa' });
    expect(precioNoche(tarifario, DOBLE, 2, '2027-03-28').precio).toBe(260000);
  });

  it('fuera de las fechas vuelve a la base', () => {
    expect(precioNoche(tarifario, DOBLE, 2, '2027-03-20')).toMatchObject({ precio: 200000, temporada: null });
    expect(precioNoche(tarifario, DOBLE, 2, '2027-03-29').precio).toBe(200000);
  });

  it('una temporada inactiva no se aplica', () => {
    expect(precioNoche(tarifario, DOBLE, 2, '2026-12-10').precio).toBe(200000);
  });

  it('si la temporada no tiene tarifa para ese tipo, usa la base', () => {
    expect(precioNoche(tarifario, DOBLE, 2, '2027-07-05')).toMatchObject({ precio: 200000, temporada: null });
    expect(precioNoche(tarifario, TRIPLE, 3, '2027-07-05').precio).toBe(400000);
  });

  it('en temporada, las personas que faltan en la lista usan el adicional de temporada', () => {
    // doble en Semana Santa: solo hay fila de 2 personas (260.000) + 1 adicional de temporada (70.000)
    expect(precioNoche(tarifario, DOBLE, 3, '2027-03-25').precio).toBe(330000);
  });
});

describe('recargo por persona adicional', () => {
  it('es el del tipo de habitación', () => {
    expect(adicionalNoche(tarifario, DOBLE, '2026-12-05')).toBe(50000);
    expect(adicionalNoche(tarifario, TRIPLE, '2026-12-05')).toBe(60000);
  });
  it('en temporada usa el de temporada si existe, si no el base', () => {
    expect(adicionalNoche(tarifario, DOBLE, '2027-03-25')).toBe(70000);
    expect(adicionalNoche(tarifario, TRIPLE, '2027-07-05')).toBe(60000);
  });
  it('es cero si el tipo no tiene recargo cargado', () => {
    expect(adicionalNoche(tarifario, SIN_TARIFA, '2026-12-05')).toBe(0);
  });
});

describe('descuento (RF-12)', () => {
  it('por porcentaje: aplica el porcentaje y redondea al guaraní', () => {
    expect(aplicarDescuento(200000, { modo: 'porcentaje', valor: 10 })).toBe(180000);
    expect(aplicarDescuento(155555, { modo: 'porcentaje', valor: 15 })).toBe(132222);
  });
  it('por monto: resta un monto fijo por noche', () => {
    expect(aplicarDescuento(200000, { modo: 'monto', valor: 20000 })).toBe(180000);
    expect(aplicarDescuento(150000, { modo: 'monto', valor: 35000 })).toBe(115000);
  });
  it('un descuento por monto mayor que la tarifa deja la noche en cero, nunca negativa', () => {
    expect(aplicarDescuento(120000, { modo: 'monto', valor: 150000 })).toBe(0);
  });
  it('sin descuento deja el monto igual', () => {
    expect(aplicarDescuento(200000, null)).toBe(200000);
    expect(aplicarDescuento(200000, { modo: 'porcentaje', valor: 0 })).toBe(200000);
    expect(aplicarDescuento(200000, { modo: 'monto', valor: 0 })).toBe(200000);
  });
});
