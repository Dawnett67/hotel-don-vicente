import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, consulta, ErrorApi, mensajeDe } from '../../api';
import { useConfig, useRefrescar, useTiposCliente } from '../../datos';
import { Icono } from '../../design/Icono';
import { Area, Aviso, Boton, Cajon, Campo, CampoTexto, Cargando, Entrada, Etiqueta, Interruptor, Selector, useAvisar, useConfirmar } from '../../design/ui';
import { textoDescuento } from '../../../shared/tipos';
import { diasEntre, edad, fechaCorta, gs, hoy, noches, nombreCompleto, personas, sumarDias } from '../../formato';
import type { ClienteResumen } from '../clientes/DialogoCliente';
import { AvisoNoDeseado, BuscadorCliente, FichaCliente } from '../clientes/SelectorCliente';
import { useTablero } from '../tablero/Tablero';
import { descuentoElegido, descuentoParaEnviar, descuentosDisponibles, eleccionValida, SelectorDescuento, SIN_DESCUENTO, type EleccionDescuento } from './SelectorDescuento';

interface Props {
  habitacionId?: number;
  reservaId?: number;
  alCerrar: () => void;
}

interface Vehiculo {
  id: number;
  chapa: string;
  modelo: string | null;
  color: string | null;
}

/** RF-21, RF-22 y RNF-04: check-in en un solo panel, directo o desde una reserva. */
export function CajonCheckin({ habitacionId, reservaId, alCerrar }: Props) {
  const navegar = useNavigate();
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const confirmar = useConfirmar();
  const tablero = useTablero();
  const config = useConfig();
  const reserva = useQuery({ queryKey: ['reserva', reservaId], queryFn: () => api.get(`/reservas/${reservaId}`), enabled: !!reservaId });

  const [habitacion, setHabitacion] = useState<number | ''>(habitacionId ?? '');
  const [titular, setTitular] = useState<ClienteResumen | null>(null);
  const [acompanantes, setAcompanantes] = useState<ClienteResumen[]>([]);
  const [salida, setSalida] = useState(sumarDias(hoy(), 1));
  const [desayuno, setDesayuno] = useState(false);
  const [vehiculo, setVehiculo] = useState<number | ''>('');
  const [nuevoVehiculo, setNuevoVehiculo] = useState<{ chapa: string; modelo: string; color: string } | null>(null);
  const [observaciones, setObservaciones] = useState('');
  const [descuento, setDescuento] = useState<EleccionDescuento>(SIN_DESCUENTO);
  const tiposCliente = useTiposCliente();
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  // La reserva trae al titular, la habitación y las fechas ya definidas
  useEffect(() => {
    const r = reserva.data;
    if (!r) return;
    api.get(`/clientes/${r.cliente_id}`).then((c) => setTitular(c.cliente));
    if (r.habitacion_id) setHabitacion(r.habitacion_id);
    if (r.fecha_salida > hoy()) setSalida(r.fecha_salida);
    setDesayuno(!!r.con_desayuno);
    if (r.observaciones) setObservaciones(r.observaciones);
  }, [reserva.data]);

  const ficha = useQuery({ queryKey: ['clientes', titular?.id, 'ficha'], queryFn: () => api.get(`/clientes/${titular!.id}`), enabled: !!titular });
  useEffect(() => {
    const tipoId: number | null = ficha.data?.cliente?.tipo_cliente_id ?? null;
    const propio = descuentosDisponibles(tiposCliente.data).find((t) => t.id === tipoId);
    setDescuento(propio ? { clase: 'tipo', tipo_id: propio.id } : SIN_DESCUENTO);
  }, [ficha.data?.cliente?.id, tiposCliente.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const frecuentes = useQuery({
    queryKey: ['clientes', titular?.id, 'acompanantes'],
    queryFn: () => api.get<ClienteResumen[]>(`/clientes/${titular!.id}/acompanantes`),
    enabled: !!titular,
  });
  const vehiculos = useQuery({
    queryKey: ['clientes', titular?.id, 'vehiculos'],
    queryFn: () => api.get<Vehiculo[]>(`/clientes/${titular!.id}/vehiculos`),
    enabled: !!titular,
  });
  useEffect(() => {
    if (vehiculos.data?.length === 1 && vehiculo === '') setVehiculo(vehiculos.data[0].id);
  }, [vehiculos.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const habitaciones = tablero.data?.habitaciones ?? [];
  const elegida = habitaciones.find((h) => h.id === habitacion);
  const tipoReserva = reserva.data?.tipo_id as number | undefined;
  const disponibles = habitaciones.filter(
    (h) => h.id === habitacion || h.estado_visible === 'libre' || (h.estado_visible === 'reservada' && h.reserva?.id === reservaId),
  );

  const negocio = config.data?.negocio;
  const huespedes = useMemo(() => (titular ? [titular, ...acompanantes] : acompanantes), [titular, acompanantes]);
  const pagan = negocio ? huespedes.filter((h) => (edad(h.fecha_nacimiento) ?? 99) >= negocio.edad_nino_sin_costo).length : huespedes.length;
  const ocupan = negocio?.ninos_cuentan_capacidad ? huespedes.length : pagan;
  const excedido = !!elegida && ocupan > elegida.capacidad_max;
  const cantidadNoches = Math.max(1, diasEntre(hoy(), salida));

  const aplicado = descuentoElegido(descuento, tiposCliente.data);
  const estimacion = useQuery({
    queryKey: ['cotizar', elegida?.tipo_id, pagan, salida, aplicado?.modo, aplicado?.valor, desayuno],
    queryFn: () =>
      api.get(
        `/tarifas/cotizar${consulta({
          tipo_id: elegida!.tipo_id,
          personas: Math.max(1, pagan),
          desde: hoy(),
          hasta: salida,
          descuento_modo: aplicado?.modo,
          descuento_valor: aplicado?.valor,
          desayunos: desayuno ? Math.max(1, pagan) : 0,
        })}`,
      ),
    enabled: !!elegida && salida > hoy(),
    retry: false,
  });

  const enviar = async (confirmarNoDeseado = false) => {
    if (!titular || !habitacion) return;
    setError('');
    setGuardando(true);
    try {
      let vehiculoId = vehiculo || null;
      if (nuevoVehiculo?.chapa.trim()) {
        vehiculoId = (await api.post(`/clientes/${titular.id}/vehiculos`, nuevoVehiculo)).id;
      }
      const r = await api.post('/estadias', {
        reserva_id: reservaId ?? null,
        habitacion_id: habitacion,
        titular_id: titular.id,
        acompanantes: acompanantes.map((a) => a.id),
        vehiculo_id: vehiculoId,
        salida_prevista: salida,
        desayuno,
        observaciones,
        confirmar_no_deseado: confirmarNoDeseado,
        descuento: descuentoParaEnviar(descuento),
      });
      await refrescar();
      avisar.exito(`Check-in registrado en la habitación ${elegida?.numero}`);
      alCerrar();
      navegar(`/estadias/${r.id}`);
    } catch (e) {
      setGuardando(false);
      if (e instanceof ErrorApi && e.datos?.alerta === 'no_deseado') {
        const r = await confirmar({
          titulo: 'Cliente no deseado',
          mensaje: e.message,
          confirmar: 'Registrar de todos modos',
          peligro: true,
        });
        if (r.ok) await enviar(true);
        return;
      }
      setError(mensajeDe(e));
    }
  };

  const sugeridos = (frecuentes.data ?? []).filter((f) => !acompanantes.some((a) => a.id === f.id));
  const cargando = tablero.isLoading || config.isLoading || (!!reservaId && reserva.isLoading);

  return (
    <Cajon
      titulo={reservaId ? 'Check-in de reserva' : 'Check-in'}
      descripcion={elegida ? `Habitación ${elegida.numero} · ${elegida.tipo} · hasta ${personas(elegida.capacidad_max)}` : 'Elija la habitación y registre a los huéspedes'}
      ancho="ancho"
      alCerrar={alCerrar}
      alEnviar={() => enviar()}
      pie={
        <>
          {/* El monto queda siempre a la vista, junto al botón: el detalle de arriba puede quedar fuera de la pantalla */}
          {elegida && titular && salida > hoy() && estimacion.data && !estimacion.isError && (
            <div className="pie-total">
              <span>Estimado a cobrar</span>
              <strong className="num">{gs(estimacion.data.total - (reserva.data?.sena ?? 0))}</strong>
            </div>
          )}
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="entrar" ocupado={guardando} disabled={!titular || !habitacion || excedido || salida <= hoy() || !eleccionValida(descuento)}>
            Confirmar check-in
          </Boton>
        </>
      }
    >
      {cargando ? (
        <Cargando />
      ) : (
        <div className="columna" style={{ gap: 22 }}>
          {reserva.data && (
            <Aviso tono="info" icono="reserva">
              <strong>
                Reserva del {fechaCorta(reserva.data.fecha_entrada)} al {fechaCorta(reserva.data.fecha_salida)}
              </strong>
              <div>
                {reserva.data.tipo} · {personas(reserva.data.personas + reserva.data.ninos)}
                {reserva.data.sena > 0 ? ` · seña pagada ${gs(reserva.data.sena)}, se descuenta de la cuenta` : ' · sin seña'}
              </div>
            </Aviso>
          )}

          <section className="columna">
            <span className="seccion-titulo">Habitación y fechas</span>
            <div className="rejilla-2">
              <Campo rotulo="Habitación">
                {(id) => (
                  <Selector id={id} value={habitacion} onChange={(e) => setHabitacion(e.target.value ? Number(e.target.value) : '')}>
                    <option value="">Elegir habitación libre</option>
                    {disponibles
                      .filter((h) => !tipoReserva || h.tipo_id === tipoReserva || h.id === habitacion)
                      .map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.numero} · {h.tipo} · hasta {h.capacidad_max}
                        </option>
                      ))}
                    {tipoReserva &&
                      disponibles
                        .filter((h) => h.tipo_id !== tipoReserva && h.id !== habitacion)
                        .map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.numero} · {h.tipo} (otro tipo)
                          </option>
                        ))}
                  </Selector>
                )}
              </Campo>
              <Campo rotulo="Salida prevista" ayuda={salida > hoy() ? noches(cantidadNoches) : undefined} error={salida <= hoy() ? 'Debe ser posterior a hoy' : undefined}>
                {(id) => <Entrada id={id} type="date" min={sumarDias(hoy(), 1)} value={salida} onChange={(e) => setSalida(e.target.value)} />}
              </Campo>
            </div>
          </section>

          <section className="columna">
            <span className="seccion-titulo">Titular</span>
            {titular ? (
              <>
                <FichaCliente cliente={titular} alQuitar={reservaId ? undefined : () => { setTitular(null); setAcompanantes([]); setVehiculo(''); }} rotuloQuitar="Cambiar" />
                <AvisoNoDeseado cliente={titular} />
              </>
            ) : (
              <BuscadorCliente alElegir={setTitular} autoFocus={!reservaId} />
            )}
          </section>

          {titular && (
            <section className="columna">
              <div className="fila-entre">
                <span className="seccion-titulo">Acompañantes</span>
                {elegida && (
                  <Etiqueta tono={excedido ? 'rojo' : 'gris'} icono="clientes">
                    {ocupan} de {elegida.capacidad_max}
                  </Etiqueta>
                )}
              </div>
              {acompanantes.map((a) => (
                <div key={a.id} className="columna" style={{ gap: 6 }}>
                  <FichaCliente cliente={a} edadLimite={negocio?.edad_nino_sin_costo} alQuitar={() => setAcompanantes((l) => l.filter((x) => x.id !== a.id))} />
                  <AvisoNoDeseado cliente={a} />
                </div>
              ))}
              {sugeridos.length > 0 && (
                <div className="fila" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <span className="tenue" style={{ fontSize: 'var(--t-12)' }}>
                    Se alojaron antes con {titular.nombre}:
                  </span>
                  {sugeridos.map((f) => (
                    <Boton key={f.id} tam="s" icono="mas" onClick={() => setAcompanantes((l) => [...l, f])}>
                      {nombreCompleto(f)}
                    </Boton>
                  ))}
                </div>
              )}
              <BuscadorCliente
                breve
                placeholder="Agregar acompañante o niño"
                excluir={huespedes.map((h) => h.id)}
                alElegir={(c) => setAcompanantes((l) => [...l, c])}
              />
              {excedido && (
                <Aviso tono="error">
                  La habitación {elegida!.numero} admite hasta {personas(elegida!.capacidad_max)}. Quite un acompañante o elija una habitación más grande.
                </Aviso>
              )}
              {negocio && huespedes.length > pagan && (
                <span className="tenue" style={{ fontSize: 'var(--t-12)' }}>
                  Los menores de {negocio.edad_nino_sin_costo} años no pagan{negocio.ninos_cuentan_capacidad ? '' : ' ni cuentan para la capacidad'}.
                </span>
              )}
            </section>
          )}

          {titular && (
            <section className="columna">
              <span className="seccion-titulo">Vehículo y servicios</span>
              {nuevoVehiculo ? (
                <div className="rejilla-3" style={{ alignItems: 'end' }}>
                  <CampoTexto rotulo="Número de chapa" valor={nuevoVehiculo.chapa} alCambiar={(v) => setNuevoVehiculo({ ...nuevoVehiculo, chapa: v.toUpperCase() })} autoFocus />
                  <CampoTexto rotulo="Modelo" valor={nuevoVehiculo.modelo} alCambiar={(v) => setNuevoVehiculo({ ...nuevoVehiculo, modelo: v })} />
                  <div className="fila" style={{ alignItems: 'end' }}>
                    <CampoTexto rotulo="Color" valor={nuevoVehiculo.color} alCambiar={(v) => setNuevoVehiculo({ ...nuevoVehiculo, color: v })} className="crece" />
                    <Boton soloIcono icono="x" title="No registrar vehículo nuevo" onClick={() => setNuevoVehiculo(null)} />
                  </div>
                </div>
              ) : (
                <div className="fila" style={{ alignItems: 'end' }}>
                  <Campo rotulo="Vehículo" className="crece">
                    {(id) => (
                      <Selector id={id} value={vehiculo} onChange={(e) => setVehiculo(e.target.value ? Number(e.target.value) : '')}>
                        <option value="">Sin vehículo</option>
                        {(vehiculos.data ?? []).map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.chapa}
                            {v.modelo ? ` · ${v.modelo}` : ''}
                            {v.color ? ` · ${v.color}` : ''}
                          </option>
                        ))}
                      </Selector>
                    )}
                  </Campo>
                  <Boton icono="auto" onClick={() => setNuevoVehiculo({ chapa: '', modelo: '', color: '' })}>
                    Otro vehículo
                  </Boton>
                </div>
              )}
              <SelectorDescuento valor={descuento} alCambiar={setDescuento} />
              <Interruptor activo={desayuno} alCambiar={setDesayuno}>
                Con desayuno todos los días{negocio ? ` (${gs(negocio.precio_desayuno)} por persona)` : ''}
              </Interruptor>
              <Campo rotulo="Observaciones">{(id) => <Area id={id} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} style={{ minHeight: 56 }} />}</Campo>
            </section>
          )}

          {elegida && titular && salida > hoy() && (
            <section className="panel" style={{ background: 'var(--fondo)' }}>
              <div className="panel-cuerpo">
                {estimacion.isError ? (
                  <Aviso tono="alerta">{mensajeDe(estimacion.error)}</Aviso>
                ) : estimacion.data ? (
                  <dl className="datos">
                    <dt>
                      Alojamiento · {noches(estimacion.data.noches.length)} · {personas(Math.max(1, pagan))}
                    </dt>
                    <dd className="num">{gs(estimacion.data.alojamiento)}</dd>
                    {aplicado && (
                      <>
                        <dt>Descuento incluido</dt>
                        <dd>{textoDescuento(aplicado)}</dd>
                      </>
                    )}
                    {estimacion.data.desayunos > 0 && (
                      <>
                        <dt>Desayunos</dt>
                        <dd className="num">{gs(estimacion.data.desayunos)}</dd>
                      </>
                    )}
                    {reserva.data?.sena > 0 && (
                      <>
                        <dt>Seña de la reserva</dt>
                        <dd className="num">− {gs(reserva.data.sena)}</dd>
                      </>
                    )}
                  </dl>
                ) : (
                  <span className="tenue fila">
                    <Icono nombre="reloj" tam={15} /> Calculando la tarifa…
                  </span>
                )}
              </div>
            </section>
          )}

          {error && <Aviso tono="error">{error}</Aviso>}
        </div>
      )}
    </Cajon>
  );
}
