import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { NOMBRE_FORMA_PAGO, type FormaPago } from '../../../shared/tipos';
import { api, mensajeDe } from '../../api';
import { useMonedas, useRefrescar } from '../../datos';
import { enEscritorio, imprimir } from '../../escritorio';
import { Area, Aviso, Boton, Cajon, Campo, Cargando, Casilla, Dialogo, EntradaMonto, Interruptor, Segmentos, useAvisar } from '../../design/ui';
import { diasEntre, fecha, fechaCorta, fechaHoraCorta, gs, hoy, monto, noches, nombreCompleto, personas } from '../../formato';
import { useCaja } from '../../layout/Shell';
import { EditorPagos, ICONO_FORMA_PAGO, lineaVacia, pagosParaEnviar, totalPagos, type LineaPago } from '../caja/EditorPagos';
import { admiteCheckin, estadoDe, EtiquetaReserva, type Reserva } from './comun';
import './reservas.css';

const FORMAS: FormaPago[] = ['efectivo', 'transferencia', 'qr', 'tarjeta'];

function AvisoSinCaja({ para }: { para: string }) {
  return (
    <Aviso tono="alerta">
      <strong>No hay caja abierta.</strong>
      <div>
        Para {para} <Link to="/caja">abra la caja del turno</Link>.
      </div>
    </Aviso>
  );
}

// ───────────────────────── Detalle

interface PropsDetalle {
  reservaId: number;
  alCerrar: () => void;
  alEditar: (r: Reserva) => void;
  alSena: (r: Reserva) => void;
  alCancelar: (r: Reserva) => void;
  alCheckin: (r: Reserva) => void;
}

/** Ficha de una reserva con sus señas y las acciones que admite según su estado. */
export function DetalleReserva({ reservaId, alCerrar, alEditar, alSena, alCancelar, alCheckin }: PropsDetalle) {
  const navegar = useNavigate();
  const avisar = useAvisar();
  const consultaReserva = useQuery({ queryKey: ['reserva', reservaId], queryFn: () => api.get<Reserva>(`/reservas/${reservaId}`) });
  const r = consultaReserva.data;
  const estado = r ? estadoDe(r, hoy()) : null;
  const pendiente = r?.estado === 'pendiente';

  const imprimirSena = () => imprimir(`/imprimir/sena/${reservaId}`).catch((e) => avisar.error(mensajeDe(e)));

  return (
    <Cajon
      titulo={r ? `Reserva de ${nombreCompleto(r)}` : 'Reserva'}
      descripcion={r ? `Registrada el ${fechaHoraCorta(r.creado_en)}${r.creado_por_nombre ? ` por ${r.creado_por_nombre}` : ''}` : undefined}
      alCerrar={alCerrar}
      pie={
        r && (
          <>
            {pendiente && (
              <Boton variante="peligro" icono="x-circulo" onClick={() => alCancelar(r)} style={{ marginRight: 'auto' }}>
                Cancelar reserva
              </Boton>
            )}
            {pendiente && (
              <Boton icono="editar" onClick={() => alEditar(r)}>
                Editar
              </Boton>
            )}
            {admiteCheckin(r, hoy()) && (
              <Boton variante="primario" icono="entrar" onClick={() => alCheckin(r)}>
                Check-in
              </Boton>
            )}
            {r.estado === 'checkin' && r.estadia_id && (
              <Boton variante="primario" icono="cama" onClick={() => navegar(`/estadias/${r.estadia_id}`)}>
                Abrir estadía
              </Boton>
            )}
          </>
        )
      }
    >
      {consultaReserva.isLoading ? (
        <Cargando />
      ) : consultaReserva.isError || !r ? (
        <Aviso tono="error">No se pudo cargar la reserva.</Aviso>
      ) : (
        <div className="columna" style={{ gap: 18 }}>
          <div className="fila" style={{ flexWrap: 'wrap' }}>
            {estado && <EtiquetaReserva estado={estado} />}
            <span className="suave">
              {fechaCorta(r.fecha_entrada)} → {fechaCorta(r.fecha_salida)} · {noches(diasEntre(r.fecha_entrada, r.fecha_salida))}
            </span>
          </div>

          {!!r.no_deseado && (
            <Aviso tono="error" icono="bloqueo">
              <strong>{nombreCompleto(r)} está marcado como cliente no deseado.</strong>
              <div>{r.no_deseado_motivo ?? 'Sin motivo registrado.'}</div>
            </Aviso>
          )}
          {estado === 'vencida' && (
            <Aviso tono="alerta">La fecha de salida ya pasó y no se registró el check-in. Cancélela indicando si el cliente no se presentó.</Aviso>
          )}
          {estado === 'atrasada' && <Aviso tono="alerta">Debía llegar el {fechaCorta(r.fecha_entrada)} y todavía no se registró el check-in.</Aviso>}
          {(r.estado === 'cancelada' || r.estado === 'no_show') && (
            <Aviso icono="x-circulo">
              <strong>{r.estado === 'no_show' ? 'El cliente no se presentó' : 'Reserva cancelada'}</strong>
              <div>
                {r.cancelada_motivo}
                {r.cancelada_en && ` · ${fechaHoraCorta(r.cancelada_en)}`}
              </div>
            </Aviso>
          )}

          <dl className="datos">
            <dt>Cliente</dt>
            <dd>
              <Link to={`/clientes/${r.cliente_id}`}>{nombreCompleto(r)}</Link>
            </dd>
            {r.documento && (
              <>
                <dt>Cédula</dt>
                <dd className="num">{r.documento}</dd>
              </>
            )}
            {r.telefono && (
              <>
                <dt>Teléfono</dt>
                <dd className="num">{r.telefono}</dd>
              </>
            )}
            <dt>Entrada</dt>
            <dd>{fecha(r.fecha_entrada)}</dd>
            <dt>Salida</dt>
            <dd>{fecha(r.fecha_salida)}</dd>
            <dt>Habitación</dt>
            <dd>{r.habitacion ? `${r.habitacion} · ${r.tipo}` : `${r.tipo} · sin asignar`}</dd>
            <dt>Personas</dt>
            <dd>
              {personas(r.personas)}
              {r.ninos > 0 && ` y ${r.ninos === 1 ? '1 niño sin costo' : `${r.ninos} niños sin costo`}`}
            </dd>
            <dt>Desayuno</dt>
            <dd>{r.con_desayuno ? 'Incluido todos los días' : 'No'}</dd>
          </dl>

          {r.observaciones && (
            <div>
              <span className="rotulo">Observaciones</span>
              <p style={{ marginTop: 3, whiteSpace: 'pre-wrap' }}>{r.observaciones}</p>
            </div>
          )}

          <section className="panel" style={{ background: 'var(--fondo)' }}>
            <div className="panel-cuerpo">
              <dl className="datos">
                <dt>Total estimado</dt>
                <dd className="num">{gs(r.monto_estimado)}</dd>
                <dt>Seña recibida</dt>
                <dd className="num">{r.sena > 0 ? `− ${gs(r.sena)}` : gs(0)}</dd>
                <dt style={{ fontWeight: 650, color: 'var(--tinta)' }}>Saldo al llegar</dt>
                <dd className="num" style={{ fontSize: 'var(--t-16)', fontWeight: 700 }}>
                  {gs(r.saldo)}
                </dd>
              </dl>
            </div>
          </section>

          <section className="columna" style={{ gap: 8 }}>
            <div className="fila-entre">
              <span className="seccion-titulo">Señas y devoluciones</span>
              <div className="fila">
                {r.sena > 0 && (
                  <Boton tam="s" variante="fantasma" icono="imprimir" onClick={imprimirSena}>
                    Comprobante
                  </Boton>
                )}
                {pendiente && (
                  <Boton tam="s" icono="dinero" onClick={() => alSena(r)}>
                    Agregar seña
                  </Boton>
                )}
              </div>
            </div>
            {(r.pagos ?? []).length === 0 ? (
              <span className="tenue" style={{ fontSize: 'var(--t-13)' }}>
                Todavía no se recibió ninguna seña.
              </span>
            ) : (
              <div className="panel">
                <table className="tabla tabla-compacta">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Forma de pago</th>
                      <th className="num">Monto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.pagos!.map((p) => (
                      <tr key={p.id}>
                        <td>
                          {fechaHoraCorta(p.fecha)}
                          <div className="tenue res-nota">{p.usuario}</div>
                        </td>
                        <td>
                          {p.tipo === 'egreso' ? 'Devolución · ' : ''}
                          {NOMBRE_FORMA_PAGO[p.forma_pago]}
                          {p.referencia && <div className="tenue res-nota">{p.referencia}</div>}
                        </td>
                        <td className="num">
                          {p.tipo === 'egreso' ? '− ' : ''}
                          {gs(p.monto_gs)}
                          {p.moneda !== 'PYG' && <div className="tenue res-nota">{monto(p.monto, p.moneda)}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </Cajon>
  );
}

// ───────────────────────── Seña

/** RF-19: seña sobre una reserva ya registrada. Entra a la caja abierta del turno. */
export function DialogoSena({ reserva: r, alCerrar }: { reserva: Reserva; alCerrar: () => void }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const monedas = useMonedas();
  const caja = useCaja();
  const [pagos, setPagos] = useState<LineaPago[]>([lineaVacia()]);
  const [imprimirComprobante, setImprimirComprobante] = useState(enEscritorio);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const total = totalPagos(pagos, monedas.data ?? []);
  const cajaAbierta = !!caja.data?.abierta;

  const guardar = async () => {
    setError('');
    setGuardando(true);
    try {
      await api.post(`/reservas/${r.id}/sena`, { pagos: pagosParaEnviar(pagos) });
      await refrescar();
      avisar.exito(`Seña de ${gs(total)} registrada`);
      if (imprimirComprobante) imprimir(`/imprimir/sena/${r.id}`).catch((e) => avisar.error(mensajeDe(e)));
      alCerrar();
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo
      titulo="Agregar seña"
      descripcion={`${nombreCompleto(r)} · ${fechaCorta(r.fecha_entrada)} → ${fechaCorta(r.fecha_salida)}`}
      ancho="ancho"
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="dinero" ocupado={guardando} disabled={!cajaAbierta || total <= 0}>
            Registrar seña
          </Boton>
        </>
      }
    >
      <div className="columna" style={{ gap: 14 }}>
        <dl className="datos">
          <dt>Total estimado</dt>
          <dd className="num">{gs(r.monto_estimado)}</dd>
          <dt>Seña ya recibida</dt>
          <dd className="num">{gs(r.sena)}</dd>
          <dt>Saldo estimado</dt>
          <dd className="num">{gs(r.saldo)}</dd>
        </dl>
        {caja.isLoading ? null : cajaAbierta ? (
          <>
            <EditorPagos pagos={pagos} alCambiar={setPagos} />
            <Casilla marcada={imprimirComprobante} alCambiar={setImprimirComprobante}>
              Imprimir el comprobante de seña
            </Casilla>
            {total > r.saldo && r.saldo > 0 && <Aviso tono="alerta">La seña supera el saldo estimado. La diferencia queda a favor del huésped en el check-out.</Aviso>}
          </>
        ) : (
          <AvisoSinCaja para="cobrar la seña" />
        )}
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}

// ───────────────────────── Cancelación

type Devolucion = 'no' | 'todo' | 'parte';

/** Cancela con motivo. La seña se puede devolver, entera o en parte, como egreso de caja. */
export function DialogoCancelar({ reserva: r, alCerrar }: { reserva: Reserva; alCerrar: () => void }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const caja = useCaja();
  const vencida = estadoDe(r, hoy()) === 'vencida';
  const [motivo, setMotivo] = useState('');
  const [noSePresento, setNoSePresento] = useState(vencida);
  const [devolucion, setDevolucion] = useState<Devolucion>('no');
  const [parte, setParte] = useState<number | null>(null);
  const [forma, setForma] = useState<FormaPago>('efectivo');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const aDevolver = devolucion === 'todo' ? r.sena : devolucion === 'parte' ? (parte ?? 0) : 0;
  const montoInvalido = devolucion === 'parte' && (aDevolver <= 0 || aDevolver > r.sena);
  const faltaCaja = aDevolver > 0 && !caja.isLoading && !caja.data?.abierta;

  const guardar = async () => {
    setError('');
    setGuardando(true);
    try {
      await api.post(`/reservas/${r.id}/cancelar`, {
        motivo,
        no_show: noSePresento,
        devolver: aDevolver > 0 ? { monto: aDevolver, forma_pago: forma } : null,
      });
      await refrescar();
      avisar.exito(aDevolver > 0 ? `Reserva cancelada. Se devolvieron ${gs(aDevolver)}` : 'Reserva cancelada');
      alCerrar();
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo
      titulo="Cancelar reserva"
      descripcion={`${nombreCompleto(r)} · ${fechaCorta(r.fecha_entrada)} → ${fechaCorta(r.fecha_salida)} · ${r.habitacion ? `habitación ${r.habitacion}` : r.tipo}`}
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Volver</Boton>
          <Boton type="submit" variante="peligro" icono="x-circulo" ocupado={guardando} disabled={!motivo.trim() || montoInvalido || faltaCaja}>
            Cancelar la reserva
          </Boton>
        </>
      }
    >
      <div className="columna" style={{ gap: 16 }}>
        <Campo rotulo="Motivo" ayuda="Queda registrado en la reserva y en la auditoría.">
          {(id) => (
            <Area
              id={id}
              autoFocus
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Por ejemplo: el cliente avisó que no viaja"
              style={{ minHeight: 64 }}
            />
          )}
        </Campo>
        <Interruptor activo={noSePresento} alCambiar={setNoSePresento}>
          El cliente no se presentó
        </Interruptor>

        {r.sena > 0 && (
          <section className="columna" style={{ gap: 10 }}>
            <hr className="separador" />
            <div className="fila-entre">
              <span className="seccion-titulo">Seña recibida</span>
              <strong className="num">{gs(r.sena)}</strong>
            </div>
            <div>
              <Segmentos<Devolucion>
                valor={devolucion}
                alCambiar={setDevolucion}
                opciones={[
                  { valor: 'no', rotulo: 'No devolver' },
                  { valor: 'todo', rotulo: 'Devolver todo' },
                  { valor: 'parte', rotulo: 'Devolver una parte' },
                ]}
              />
            </div>
            {devolucion === 'parte' && (
              <Campo rotulo="Monto a devolver" error={(parte ?? 0) > r.sena ? 'No puede superar la seña recibida' : undefined}>
                <div style={{ maxWidth: 220 }}>
                  <EntradaMonto valor={parte} alCambiar={setParte} autoFocus aria-label="Monto a devolver" />
                </div>
              </Campo>
            )}
            {devolucion !== 'no' && (
              <Campo rotulo="Se devuelve por">
                <div>
                  <Segmentos<FormaPago>
                    valor={forma}
                    alCambiar={setForma}
                    opciones={FORMAS.map((f) => ({ valor: f, rotulo: NOMBRE_FORMA_PAGO[f], icono: ICONO_FORMA_PAGO[f] }))}
                  />
                </div>
              </Campo>
            )}
            {devolucion === 'no' && (
              <span className="tenue res-nota">La seña queda como ingreso del hotel.</span>
            )}
            {aDevolver > 0 && !faltaCaja && (
              <span className="tenue res-nota">
                Se registra un egreso de {gs(aDevolver)} en la caja abierta{aDevolver < r.sena ? `; el hotel conserva ${gs(r.sena - aDevolver)}` : ''}.
              </span>
            )}
            {faltaCaja && <AvisoSinCaja para="devolver la seña" />}
          </section>
        )}
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}
