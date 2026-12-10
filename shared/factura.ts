import { guaraniesEnLetras } from './letras';

/** Una línea del comprobante: el monto ya incluye el IVA, como se factura en Paraguay. */
export interface ItemFactura {
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  monto: number;
  /** Tasa del IVA: 0 (exento), 5 o 10. */
  iva: number;
}

/** Un renglón tal como va en la factura preimpresa: el valor de venta cae en una sola columna. */
export interface RenglonFactura {
  cantidad: number;
  descripcion: string;
  precio_unitario: number;
  exentas: number | null;
  gravado_5: number | null;
  gravado_10: number | null;
}

export interface DatosFactura {
  renglones: RenglonFactura[];
  subtotal_exentas: number;
  subtotal_5: number;
  subtotal_10: number;
  total: number;
  total_en_letras: string;
  iva_5: number;
  iva_10: number;
  iva_total: number;
}

/**
 * Arma todo lo que se copia a la factura física: cada valor en su columna (exentas, 5 %, 10 %),
 * los subtotales, el total en números y en letras, y la liquidación del IVA.
 * Como los precios incluyen el impuesto, el IVA del 10 % es la onceava parte y el del 5 % la veintiunava.
 */
export function datosFactura(items: ItemFactura[]): DatosFactura {
  const renglones = items.map<RenglonFactura>((i) => ({
    cantidad: i.cantidad,
    descripcion: i.descripcion,
    precio_unitario: i.precio_unitario,
    exentas: i.iva !== 5 && i.iva !== 10 ? i.monto : null,
    gravado_5: i.iva === 5 ? i.monto : null,
    gravado_10: i.iva === 10 ? i.monto : null,
  }));
  const suma = (columna: 'exentas' | 'gravado_5' | 'gravado_10') => renglones.reduce((s, r) => s + (r[columna] ?? 0), 0);
  const subtotal_exentas = suma('exentas');
  const subtotal_5 = suma('gravado_5');
  const subtotal_10 = suma('gravado_10');
  const total = subtotal_exentas + subtotal_5 + subtotal_10;
  const iva_5 = Math.round(subtotal_5 / 21);
  const iva_10 = Math.round(subtotal_10 / 11);
  return {
    renglones,
    subtotal_exentas,
    subtotal_5,
    subtotal_10,
    total,
    total_en_letras: total >= 0 ? guaraniesEnLetras(total) : '',
    iva_5,
    iva_10,
    iva_total: iva_5 + iva_10,
  };
}
