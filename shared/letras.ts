/** Convierte un monto entero a letras en español, como lo pide el renglón "total a pagar" de la factura. */

const UNIDADES = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'];
const DIEZ_A_VEINTINUEVE = [
  'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve',
  'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve',
];
const DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

/** 1 a 999. Con `apocope`, "uno" pasa a "un" porque le sigue "mil" o "millones". */
function hastaMil(n: number, apocope: boolean): string {
  if (n === 100) return 'cien';
  const partes: string[] = [];
  const centena = Math.floor(n / 100);
  const resto = n % 100;
  if (centena) partes.push(CENTENAS[centena]);
  if (resto >= 10 && resto < 30) {
    partes.push(apocope && resto === 21 ? 'veintiún' : DIEZ_A_VEINTINUEVE[resto - 10]);
  } else {
    const decena = Math.floor(resto / 10);
    const unidad = resto % 10;
    const palabraUnidad = unidad === 1 && apocope ? 'un' : UNIDADES[unidad];
    if (decena) partes.push(unidad ? `${DECENAS[decena]} y ${palabraUnidad}` : DECENAS[decena]);
    else if (unidad) partes.push(palabraUnidad);
  }
  return partes.join(' ');
}

/** 1 a 999.999. */
function hastaMillon(n: number, apocope: boolean): string {
  const miles = Math.floor(n / 1000);
  const resto = n % 1000;
  const partes: string[] = [];
  if (miles === 1) partes.push('mil');
  else if (miles > 1) partes.push(`${hastaMil(miles, true)} mil`);
  if (resto) partes.push(hastaMil(resto, apocope));
  return partes.join(' ');
}

export function numeroALetras(monto: number): string {
  const n = Math.round(monto);
  if (n < 0) throw new Error('El monto en letras no admite valores negativos');
  if (n === 0) return 'cero';
  const millones = Math.floor(n / 1_000_000);
  const resto = n % 1_000_000;
  const partes: string[] = [];
  if (millones === 1) partes.push('un millón');
  else if (millones > 1) partes.push(`${hastaMillon(millones, true)} millones`);
  if (resto) partes.push(hastaMillon(resto, false));
  return partes.join(' ');
}

/** 'Guaraníes trescientos cuarenta y cinco mil', listo para copiar a la factura. */
export function guaraniesEnLetras(monto: number): string {
  return `Guaraníes ${numeroALetras(monto)}`;
}
