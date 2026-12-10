/** Tipos compartidos entre el servidor y la interfaz. */

export type Rol = 'admin' | 'recepcionista';

export interface Usuario {
  id: number;
  usuario: string;
  nombre: string;
  rol: Rol;
  activo: number;
}

export type FormaPago = 'efectivo' | 'transferencia' | 'qr' | 'tarjeta';
export const FORMAS_PAGO: FormaPago[] = ['efectivo', 'transferencia', 'qr', 'tarjeta'];
export const NOMBRE_FORMA_PAGO: Record<FormaPago, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  qr: 'QR',
  tarjeta: 'Tarjeta',
};

// ───────────────────────── Descuentos

/** 'porcentaje': valor entre 0 y 100 sobre el alojamiento. 'monto': guaraníes que se restan por noche. */
export type ModoDescuento = 'porcentaje' | 'monto';

export interface Descuento {
  modo: ModoDescuento;
  valor: number;
}

interface ColumnasDescuento {
  descuento_modo?: string | null;
  descuento_pct?: number | null;
  descuento_monto?: number | null;
}

/** Descuento guardado en una fila (tipo de cliente o estadía). Devuelve null si no descuenta nada. */
export function descuentoDe(fila: ColumnasDescuento | null | undefined): Descuento | null {
  if (!fila) return null;
  const modo: ModoDescuento = fila.descuento_modo === 'monto' ? 'monto' : 'porcentaje';
  const valor = modo === 'monto' ? (fila.descuento_monto ?? 0) : (fila.descuento_pct ?? 0);
  return valor > 0 ? { modo, valor } : null;
}

/** '10 %' o 'Gs. 20.000 por noche'. */
export function textoDescuento(d: Descuento | null | undefined): string {
  if (!d || !(d.valor > 0)) return 'Sin descuento';
  return d.modo === 'monto' ? `Gs. ${Math.round(d.valor).toLocaleString('es-PY')} por noche` : `${String(d.valor).replace('.', ',')} %`;
}

export type EstadoHabitacion = 'libre' | 'ocupada' | 'reservada' | 'limpieza' | 'fuera_servicio';
export const NOMBRE_ESTADO: Record<EstadoHabitacion, string> = {
  libre: 'Libre',
  ocupada: 'Ocupada',
  reservada: 'Reservada',
  limpieza: 'En limpieza',
  fuera_servicio: 'Fuera de servicio',
};

export type ConceptoCargo =
  | 'alojamiento'
  | 'persona_adicional'
  | 'desayuno'
  | 'hora_extra'
  | 'dia_adicional'
  | 'consumo'
  | 'dano'
  | 'ajuste';

export const NOMBRE_CONCEPTO: Record<ConceptoCargo, string> = {
  alojamiento: 'Alojamiento',
  persona_adicional: 'Personas adicionales',
  desayuno: 'Desayunos',
  hora_extra: 'Horas extra',
  dia_adicional: 'Día adicional',
  consumo: 'Consumos',
  dano: 'Daños y pérdidas',
  ajuste: 'Ajustes',
};

export type ConceptoMovimiento =
  | 'cobro_estadia'
  | 'sena'
  | 'vuelto'
  | 'devolucion'
  | 'gasto'
  | 'retiro'
  | 'aporte'
  | 'otro';

export const NOMBRE_CONCEPTO_MOVIMIENTO: Record<ConceptoMovimiento, string> = {
  cobro_estadia: 'Cobro de estadía',
  sena: 'Seña de reserva',
  vuelto: 'Vuelto',
  devolucion: 'Devolución',
  gasto: 'Gasto',
  retiro: 'Retiro para el banco',
  aporte: 'Ingreso a caja',
  otro: 'Otro',
};

// ───────────────────────── Configuración (tabla `config`, una clave por objeto)

export interface ConfigHotel {
  nombre: string;
  razon_social: string;
  ruc: string;
  direccion: string;
  ciudad: string;
  telefono: string;
  email: string;
  pie_ticket: string;
  /** Imagen como data URL. Vacío usa el logo incluido en el sistema. */
  logo: string;
}

export interface ConfigNegocio {
  /** Hora límite de salida sin recargo, 'HH:MM'. */
  hora_checkout: string;
  /** Guaraníes por cada hora extra. */
  recargo_hora_extra: number;
  /** Desde esta hora se cobra un día adicional en lugar de horas extra, 'HH:MM'. */
  hora_corte_dia: string;
  /** Los menores de esta edad no pagan. */
  edad_nino_sin_costo: number;
  /** Si los niños sin costo cuentan para la capacidad máxima de la habitación. */
  ninos_cuentan_capacidad: boolean;
  /** Guaraníes por persona y por día. */
  precio_desayuno: number;
  /** Porcentaje de IVA incluido en el alojamiento. */
  iva_alojamiento: number;
}

export interface ConfigImpresion {
  impresora_ticket: string;
  ancho_mm: 80 | 58;
  copias: number;
  impresora_a4: string;
  formato: 'ticket' | 'a4';
}

export interface ConfigFacturacion {
  proveedor: 'interno' | 'simulador' | 'http';
  url: string;
  api_key: string;
  timbrado: string;
  timbrado_vigencia: string;
  establecimiento: string;
  punto_expedicion: string;
  siguiente_numero: number;
  siguiente_interno: number;
}

export interface ConfigRespaldo {
  carpeta_secundaria: string;
  conservar: number;
  ultimo: string;
}

export interface Config {
  hotel: ConfigHotel;
  negocio: ConfigNegocio;
  impresion: ConfigImpresion;
  facturacion: ConfigFacturacion;
  respaldo: ConfigRespaldo;
}

export const CONFIG_INICIAL: Config = {
  hotel: {
    nombre: 'Hotel Don Vicente',
    razon_social: 'Hotel Don Vicente',
    ruc: '',
    direccion: '',
    ciudad: '',
    telefono: '',
    email: '',
    pie_ticket: 'Gracias por su visita',
    logo: '',
  },
  negocio: {
    hora_checkout: '10:00',
    recargo_hora_extra: 10000,
    hora_corte_dia: '17:00',
    edad_nino_sin_costo: 5,
    ninos_cuentan_capacidad: false,
    precio_desayuno: 25000,
    iva_alojamiento: 10,
  },
  impresion: { impresora_ticket: '', ancho_mm: 80, copias: 1, impresora_a4: '', formato: 'ticket' },
  facturacion: {
    proveedor: 'interno',
    url: '',
    api_key: '',
    timbrado: '',
    timbrado_vigencia: '',
    establecimiento: '001',
    punto_expedicion: '001',
    siguiente_numero: 1,
    siguiente_interno: 1,
  },
  respaldo: { carpeta_secundaria: '', conservar: 30, ultimo: '' },
};
