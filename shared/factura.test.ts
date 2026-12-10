import { describe, expect, it } from 'vitest';
import { datosFactura } from './factura';

describe('datos para copiar a la factura física', () => {
  const items = [
    { descripcion: 'Alojamiento · Doble', cantidad: 2, precio_unitario: 200_000, monto: 400_000, iva: 10 },
    { descripcion: 'Cerveza lata', cantidad: 3, precio_unitario: 10_000, monto: 30_000, iva: 10 },
    { descripcion: 'Agua mineral', cantidad: 2, precio_unitario: 5_250, monto: 10_500, iva: 5 },
    { descripcion: 'Propina voluntaria', cantidad: 1, precio_unitario: 7_000, monto: 7_000, iva: 0 },
  ];

  it('pone cada valor de venta en la columna de su tasa', () => {
    const { renglones } = datosFactura(items);
    expect(renglones[0]).toMatchObject({ cantidad: 2, precio_unitario: 200_000, gravado_10: 400_000, gravado_5: null, exentas: null });
    expect(renglones[2]).toMatchObject({ gravado_5: 10_500, gravado_10: null, exentas: null });
    expect(renglones[3]).toMatchObject({ exentas: 7_000, gravado_5: null, gravado_10: null });
  });

  it('suma los subtotales por columna y el total a pagar', () => {
    const f = datosFactura(items);
    expect(f.subtotal_10).toBe(430_000);
    expect(f.subtotal_5).toBe(10_500);
    expect(f.subtotal_exentas).toBe(7_000);
    expect(f.total).toBe(447_500);
  });

  it('liquida el IVA incluido en el precio: la onceava parte al 10 % y la veintiunava al 5 %', () => {
    const f = datosFactura(items);
    expect(f.iva_10).toBe(39_091); // 430.000 / 11 = 39.090,9
    expect(f.iva_5).toBe(500); // 10.500 / 21
    expect(f.iva_total).toBe(39_591);
  });

  it('escribe el total en letras', () => {
    expect(datosFactura(items).total_en_letras).toBe('Guaraníes cuatrocientos cuarenta y siete mil quinientos');
  });

  it('un ajuste a favor del cliente resta en su columna', () => {
    const f = datosFactura([
      { descripcion: 'Alojamiento', cantidad: 1, precio_unitario: 220_000, monto: 220_000, iva: 10 },
      { descripcion: 'Ajuste · cortesía', cantidad: 1, precio_unitario: -20_000, monto: -20_000, iva: 10 },
    ]);
    expect(f.subtotal_10).toBe(200_000);
    expect(f.iva_10).toBe(18_182);
    expect(f.total).toBe(200_000);
  });

  it('sin líneas, todo queda en cero', () => {
    const f = datosFactura([]);
    expect(f).toMatchObject({ total: 0, iva_total: 0, subtotal_10: 0, total_en_letras: 'Guaraníes cero' });
  });
});
