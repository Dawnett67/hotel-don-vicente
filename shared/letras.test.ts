import { describe, expect, it } from 'vitest';
import { numeroALetras } from './letras';

describe('monto en letras para la factura', () => {
  const casos: [number, string][] = [
    [0, 'cero'],
    [1, 'uno'],
    [15, 'quince'],
    [16, 'dieciséis'],
    [21, 'veintiuno'],
    [22, 'veintidós'],
    [30, 'treinta'],
    [45, 'cuarenta y cinco'],
    [100, 'cien'],
    [101, 'ciento uno'],
    [500, 'quinientos'],
    [999, 'novecientos noventa y nueve'],
    [1000, 'mil'],
    [1001, 'mil uno'],
    [2000, 'dos mil'],
    [21000, 'veintiún mil'],
    [31000, 'treinta y un mil'],
    [101000, 'ciento un mil'],
    [150000, 'ciento cincuenta mil'],
    [345000, 'trescientos cuarenta y cinco mil'],
    [640000, 'seiscientos cuarenta mil'],
    [1000000, 'un millón'],
    [1250500, 'un millón doscientos cincuenta mil quinientos'],
    [2500000, 'dos millones quinientos mil'],
    [21000000, 'veintiún millones'],
    [100000000, 'cien millones'],
    [999999999, 'novecientos noventa y nueve millones novecientos noventa y nueve mil novecientos noventa y nueve'],
  ];
  for (const [numero, letras] of casos) {
    it(`${numero.toLocaleString('es-PY')} → ${letras}`, () => expect(numeroALetras(numero)).toBe(letras));
  }

  it('redondea los decimales y rechaza negativos', () => {
    expect(numeroALetras(1999.6)).toBe('dos mil');
    expect(() => numeroALetras(-5)).toThrow();
  });
});
