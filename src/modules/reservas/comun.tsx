import type { FormaPago } from '../../../shared/tipos';
import type { NombreIcono } from '../../design/Icono';
import { Etiqueta } from '../../design/ui';

export interface PagoReserva {
  id: number;
  fecha: string;
  tipo: 'ingreso' | 'egreso';
  concepto: string;
  forma_pago: FormaPago;
  moneda: string;
  monto: number;
  monto_gs: number;
  referencia: string | null;
  usuario: string;
}

export interface Reserva {
  id: number;
  cliente_id: number;
  tipo_id: number;
  habitacion_id: number | null;
  fecha_entrada: string;
  fecha_salida: string;
  personas: number;
  ninos: number;
  con_desayuno: number;
  monto_estimado: number;
  observaciones: string | null;
  estado: 'pendiente' | 'checkin' | 'cancelada' | 'no_show';
  estadia_id: number | null;
  creado_en: string;
  creado_por_nombre: string | null;
  cancelada_en: string | null;
  cancelada_motivo: string | null;
  nombre: string;
  apellido: string;
  documento: string | null;
  telefono: string | null;
  no_deseado: number;
  no_deseado_motivo: string | null;
  tipo: string;
  habitacion: string | null;
  sena: number;
  saldo: number;
  pagos?: PagoReserva[];
}

/** Estado que se muestra: el guardado más lo que se deduce de las fechas. */
export type EstadoReserva = 'pendiente' | 'llega_hoy' | 'atrasada' | 'vencida' | 'checkin' | 'cancelada' | 'no_show';

export function estadoDe(r: Pick<Reserva, 'estado' | 'fecha_entrada' | 'fecha_salida'>, hoy: string): EstadoReserva {
  if (r.estado !== 'pendiente') return r.estado;
  if (r.fecha_salida <= hoy) return 'vencida';
  if (r.fecha_entrada < hoy) return 'atrasada';
  if (r.fecha_entrada === hoy) return 'llega_hoy';
  return 'pendiente';
}

const PRESENTACION: Record<EstadoReserva, { rotulo: string; tono: 'verde' | 'ambar' | 'azul' | 'bordo' | 'rojo' | 'gris'; icono: NombreIcono }> = {
  pendiente: { rotulo: 'Pendiente', tono: 'ambar', icono: 'reserva' },
  llega_hoy: { rotulo: 'Llega hoy', tono: 'azul', icono: 'entrar' },
  atrasada: { rotulo: 'Atrasada', tono: 'rojo', icono: 'reloj' },
  vencida: { rotulo: 'Vencida', tono: 'rojo', icono: 'alerta' },
  checkin: { rotulo: 'Con check-in', tono: 'verde', icono: 'check' },
  cancelada: { rotulo: 'Cancelada', tono: 'gris', icono: 'x-circulo' },
  no_show: { rotulo: 'No se presentó', tono: 'gris', icono: 'bloqueo' },
};

export function EtiquetaReserva({ estado }: { estado: EstadoReserva }) {
  const p = PRESENTACION[estado];
  return (
    <Etiqueta tono={p.tono} icono={p.icono}>
      {p.rotulo}
    </Etiqueta>
  );
}

/** Puede recibir al huésped: la entrada ya llegó y la reserva no venció. */
export function admiteCheckin(r: Pick<Reserva, 'estado' | 'fecha_entrada' | 'fecha_salida'>, hoy: string): boolean {
  return r.estado === 'pendiente' && r.fecha_entrada <= hoy && r.fecha_salida > hoy;
}
