import { useMemo, useState, type ReactNode } from 'react';
import { CajonCheckin } from '../estadias/CajonCheckin';
import { CajonReserva, type InicialReserva } from './CajonReserva';
import type { Reserva } from './comun';
import { DetalleReserva, DialogoCancelar, DialogoSena } from './DialogosReserva';

type Abierto =
  | { tipo: 'nueva'; inicial: InicialReserva }
  | { tipo: 'editar'; id: number }
  | { tipo: 'ver'; id: number }
  | { tipo: 'sena'; reserva: Reserva }
  | { tipo: 'cancelar'; reserva: Reserva }
  | { tipo: 'checkin'; reservaId: number; habitacionId?: number };

type ReservaMinima = Pick<Reserva, 'id' | 'habitacion_id'>;

export interface GestorReservas {
  nueva: (inicial?: InicialReserva) => void;
  ver: (id: number) => void;
  editar: (id: number) => void;
  sena: (r: Reserva) => void;
  cancelar: (r: Reserva) => void;
  checkin: (r: ReservaMinima) => void;
  /** Paneles y diálogos abiertos. Va una sola vez en la pantalla que usa el gestor. */
  elementos: ReactNode;
}

/**
 * Todas las ventanas de una reserva (alta, edición, ficha, seña, cancelación y check-in) detrás de una sola interfaz,
 * para que la lista y el calendario se comporten igual.
 */
export function useGestorReservas(): GestorReservas {
  const [abierto, setAbierto] = useState<Abierto | null>(null);

  const acciones = useMemo(
    () => ({
      nueva: (inicial: InicialReserva = {}) => setAbierto({ tipo: 'nueva', inicial }),
      ver: (id: number) => setAbierto({ tipo: 'ver', id }),
      editar: (id: number) => setAbierto({ tipo: 'editar', id }),
      sena: (reserva: Reserva) => setAbierto({ tipo: 'sena', reserva }),
      cancelar: (reserva: Reserva) => setAbierto({ tipo: 'cancelar', reserva }),
      checkin: (r: ReservaMinima) => setAbierto({ tipo: 'checkin', reservaId: r.id, habitacionId: r.habitacion_id ?? undefined }),
    }),
    [],
  );

  const cerrar = () => setAbierto(null);
  let elementos: ReactNode = null;
  if (abierto?.tipo === 'nueva') elementos = <CajonReserva inicial={abierto.inicial} alCerrar={cerrar} />;
  else if (abierto?.tipo === 'editar') elementos = <CajonReserva reservaId={abierto.id} alCerrar={cerrar} />;
  else if (abierto?.tipo === 'ver') {
    elementos = (
      <DetalleReserva
        reservaId={abierto.id}
        alCerrar={cerrar}
        alEditar={(r) => acciones.editar(r.id)}
        alSena={acciones.sena}
        alCancelar={acciones.cancelar}
        alCheckin={acciones.checkin}
      />
    );
  } else if (abierto?.tipo === 'sena') elementos = <DialogoSena reserva={abierto.reserva} alCerrar={cerrar} />;
  else if (abierto?.tipo === 'cancelar') elementos = <DialogoCancelar reserva={abierto.reserva} alCerrar={cerrar} />;
  else if (abierto?.tipo === 'checkin') elementos = <CajonCheckin reservaId={abierto.reservaId} habitacionId={abierto.habitacionId} alCerrar={cerrar} />;

  return { ...acciones, elementos };
}
