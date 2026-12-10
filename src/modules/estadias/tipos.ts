import type { ConceptoCargo, Descuento, FormaPago, ModoDescuento } from '../../../shared/tipos';

export interface Cargo {
  id: number;
  concepto: ConceptoCargo;
  clave: string | null;
  fecha: string;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  monto_calculado: number;
  monto_final: number;
  ajustado: number;
  ajuste_motivo: string | null;
  ajuste_por_nombre: string | null;
  pagado_movimiento_id: number | null;
}

export interface Pago {
  id: number;
  fecha: string;
  tipo: 'ingreso' | 'egreso';
  concepto: string;
  forma_pago: FormaPago;
  moneda: string;
  monto: number;
  cotizacion: number;
  monto_gs: number;
  referencia: string | null;
  usuario: string;
  es_sena: number;
}

export interface Resumen {
  por_concepto: Partial<Record<ConceptoCargo, number>>;
  total_calculado: number;
  total: number;
  diferencia: number;
  sena: number;
  pagado: number;
  saldo: number;
}

export interface Huesped {
  id: number;
  cliente_id: number;
  es_titular: number;
  desde: string;
  hasta: string | null;
  nombre: string;
  apellido: string;
  documento: string | null;
  fecha_nacimiento: string | null;
  paga: boolean;
  adicional: boolean;
}

export interface ObjetoEntregado {
  id: number;
  objeto: string;
  cantidad: number;
  entregado_en: string;
  devuelto_cantidad: number;
  devuelto_en: string | null;
  observacion: string | null;
}

export interface DetalleEstadia {
  estadia: {
    id: number;
    reserva_id: number | null;
    habitacion_id: number;
    titular_id: number;
    entrada: string;
    salida_prevista: string;
    salida: string | null;
    personas_base: number;
    descuento_pct: number;
    descuento_modo: ModoDescuento;
    descuento_monto: number;
    descuento_tipo_id: number | null;
    descuento_motivo: string | null;
    observaciones: string | null;
    estado: 'activa' | 'finalizada' | 'anulada';
    anulado_motivo: string | null;
  };
  habitacion: { id: number; numero: string; capacidad_max: number; camas: string | null; piso: string | null; tipo_id: number; tipo: string };
  titular: { id: number; nombre: string; apellido: string; documento: string | null; telefono: string | null; ruc: string | null; razon_social: string | null; no_deseado: number; tipo_cliente: string | null };
  vehiculo: { id: number; chapa: string; modelo: string | null; color: string | null } | null;
  huespedes: Huesped[];
  tramos: { id: number; desde: string; hasta: string | null; motivo: string | null; numero: string; tipo: string; usuario: string | null }[];
  desayunos: { fecha: string; cantidad: number }[];
  objetos: ObjetoEntregado[];
  comprobantes: { id: number; tipo: string; numero: string; fecha: string; total: number; estado: string; cdc: string | null }[];
  personas: { total: number; pagan: number };
  /** Descuento vigente de la estadía, ya resuelto. */
  descuento: Descuento | null;
  precio_desayuno: number;
  cargos: Cargo[];
  pagos: Pago[];
  resumen: Resumen;
}

export interface VistaSalida {
  salida: string;
  cuenta: { cargos: Cargo[]; pagos: Pago[]; resumen: Resumen };
  objetos_pendientes: { id: number; objeto: string; cantidad: number; devuelto_cantidad: number }[];
  recargo: Cargo | null;
}
