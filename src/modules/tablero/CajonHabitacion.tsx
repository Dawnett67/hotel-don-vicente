import { useState } from 'react';
import { useNavigate } from 'react-router';
import { NOMBRE_ESTADO } from '../../../shared/tipos';
import { api, mensajeDe } from '../../api';
import { useRefrescar } from '../../datos';
import { Aviso, Boton, Cajon, Etiqueta, useAvisar, useConfirmar } from '../../design/ui';
import { fechaCorta, fechaHoraCorta, gs, personas } from '../../formato';
import { useSesion } from '../../sesion';
import { DialogoHabitacion } from '../configuracion/Habitaciones';
import { ICONO_ESTADO, type HabitacionTablero } from './Tablero';

const TONO = { libre: 'verde', ocupada: 'bordo', reservada: 'ambar', limpieza: 'azul', fuera_servicio: 'gris' } as const;

interface Props {
  habitacion: HabitacionTablero;
  alCerrar: () => void;
  alCheckin: (reservaId?: number) => void;
}

/** Panel de una habitación: muestra lo que pasa en ella y las acciones que corresponden a su estado. */
export function CajonHabitacion({ habitacion: h, alCerrar, alCheckin }: Props) {
  const navegar = useNavigate();
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const confirmar = useConfirmar();
  const { esAdmin } = useSesion();
  const [editando, setEditando] = useState(false);
  const estado = h.estado_visible;

  const cambiarEstado = async (nuevo: 'libre' | 'limpieza' | 'fuera_servicio') => {
    let nota: string | null = null;
    if (nuevo === 'fuera_servicio') {
      const r = await confirmar({
        titulo: `Sacar de servicio la habitación ${h.numero}`,
        mensaje: 'No se podrá asignar ni reservar hasta que vuelva a habilitarla.',
        conMotivo: 'Motivo (por ejemplo: aire acondicionado en reparación)',
        confirmar: 'Sacar de servicio',
      });
      if (!r.ok) return;
      nota = r.motivo;
    }
    try {
      await api.put(`/habitaciones/${h.id}/estado`, { estado: nuevo, nota });
      await refrescar();
      avisar.exito(nuevo === 'libre' ? `Habitación ${h.numero} lista` : `Habitación ${h.numero}: ${NOMBRE_ESTADO[nuevo].toLowerCase()}`);
      alCerrar();
    } catch (e) {
      avisar.error(mensajeDe(e));
    }
  };

  return (
    <Cajon
      titulo={`Habitación ${h.numero}`}
      descripcion={`${h.tipo} · ${h.camas ?? ''} · hasta ${personas(h.capacidad_max)}${h.piso ? ` · ${h.piso}` : ''}`}
      alCerrar={alCerrar}
    >
      <div className="columna" style={{ gap: 18 }}>
        <div>
          <Etiqueta tono={TONO[estado]} icono={ICONO_ESTADO[estado]}>
            {NOMBRE_ESTADO[estado]}
          </Etiqueta>
        </div>

        {estado === 'ocupada' && h.estadia && (
          <>
            <dl className="datos">
              <dt>Titular</dt>
              <dd>{h.estadia.titular}</dd>
              <dt>Personas</dt>
              <dd>{h.estadia.personas}</dd>
              <dt>Entrada</dt>
              <dd>{fechaHoraCorta(h.estadia.entrada)}</dd>
              <dt>Salida prevista</dt>
              <dd>{fechaCorta(h.estadia.salida_prevista)}</dd>
              <dt>Vehículo</dt>
              <dd>
                {h.estadia.vehiculo ?? (
                  <Boton tam="s" icono="auto" onClick={() => navegar(`/estadias/${h.estadia!.id}?vehiculo=1`)}>
                    Cargar vehículo
                  </Boton>
                )}
              </dd>
              <dt>Saldo de la cuenta</dt>
              <dd className="num">{gs(h.estadia.saldo)}</dd>
            </dl>
            {h.estadia.sale_hoy && <Aviso tono="alerta">La salida prevista es hoy.</Aviso>}
            <div className="columna" style={{ gap: 8 }}>
              <Boton variante="primario" icono="factura" bloque onClick={() => navegar(`/estadias/${h.estadia!.id}`)}>
                Abrir estadía y cuenta
              </Boton>
              <div className="rejilla-2" style={{ gap: 8 }}>
                <Boton icono="botella" onClick={() => navegar(`/estadias/${h.estadia!.id}?consumo=1`)}>
                  Cargar consumo
                </Boton>
                <Boton icono="salir" onClick={() => navegar(`/estadias/${h.estadia!.id}?salida=1`)}>
                  Check-out
                </Boton>
              </div>
            </div>
          </>
        )}

        {estado === 'reservada' && h.reserva && (
          <>
            <dl className="datos">
              <dt>Reserva de</dt>
              <dd>{h.reserva.cliente}</dd>
              <dt>Personas</dt>
              <dd>{h.reserva.personas}</dd>
              <dt>Entrada</dt>
              <dd>{fechaCorta(h.reserva.fecha_entrada)}</dd>
              <dt>Salida</dt>
              <dd>{fechaCorta(h.reserva.fecha_salida)}</dd>
            </dl>
            <div className="columna" style={{ gap: 8 }}>
              <Boton variante="primario" icono="entrar" bloque onClick={() => alCheckin(h.reserva!.id)}>
                Check-in de la reserva
              </Boton>
              <Boton icono="reserva" bloque onClick={() => navegar(`/reservas?ver=${h.reserva!.id}`)}>
                Ver reserva
              </Boton>
            </div>
          </>
        )}

        {estado === 'libre' && (
          <>
            {h.proxima_reserva && <Aviso tono="info">Tiene una reserva desde el {fechaCorta(h.proxima_reserva.fecha_entrada)}.</Aviso>}
            <div className="columna" style={{ gap: 8 }}>
              <Boton variante="primario" icono="entrar" bloque onClick={() => alCheckin()}>
                Check-in
              </Boton>
              <Boton icono="reserva" bloque onClick={() => navegar(`/reservas?nueva=1&habitacion=${h.id}`)}>
                Reservar esta habitación
              </Boton>
            </div>
          </>
        )}

        {estado === 'limpieza' && (
          <>
            {h.estado_nota && <Aviso>{h.estado_nota}</Aviso>}
            {h.reserva && <Aviso tono="alerta">Reservada para {h.reserva.cliente}, que llega hoy.</Aviso>}
            <Boton variante="primario" icono="check" bloque onClick={() => cambiarEstado('libre')}>
              Marcar como lista
            </Boton>
          </>
        )}

        {estado === 'fuera_servicio' && (
          <>
            <Aviso icono="herramienta">{h.estado_nota ?? 'Sin motivo cargado'}</Aviso>
            <Boton variante="primario" icono="check" bloque onClick={() => cambiarEstado('libre')}>
              Volver a habilitar
            </Boton>
          </>
        )}

        {(estado === 'libre' || estado === 'limpieza' || estado === 'reservada') && (
          <div className="columna" style={{ gap: 8 }}>
            <hr className="separador" />
            <span className="seccion-titulo">Cambiar estado</span>
            <div className="fila">
              {h.estado !== 'limpieza' && (
                <Boton icono="limpieza" onClick={() => cambiarEstado('limpieza')}>
                  En limpieza
                </Boton>
              )}
              <Boton icono="herramienta" onClick={() => cambiarEstado('fuera_servicio')}>
                Fuera de servicio
              </Boton>
            </div>
          </div>
        )}
        {esAdmin && (
          <div className="columna" style={{ gap: 8 }}>
            <hr className="separador" />
            <span className="seccion-titulo">Datos de la habitación</span>
            <div>
              <Boton icono="editar" onClick={() => setEditando(true)}>
                Editar número y tipo
              </Boton>
            </div>
          </div>
        )}
      </div>
      {editando && <DialogoHabitacion habitacionId={h.id} ocupada={estado === 'ocupada'} alCerrar={() => setEditando(false)} />}
    </Cajon>
  );
}
