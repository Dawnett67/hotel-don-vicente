import { descuentoDe, textoDescuento } from '../../../shared/tipos';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, consulta, ErrorApi, mensajeDe } from '../../api';
import { useConfig, useMonedas, useRefrescar } from '../../datos';
import { enEscritorio, imprimir } from '../../escritorio';
import { Icono } from '../../design/Icono';
import { Area, Aviso, Boton, Cajon, Campo, Cargando, Casilla, Contador, Entrada, Interruptor, useAvisar, useConfirmar } from '../../design/ui';
import { diasEntre, fechaCorta, gs, hoy, noches as textoNoches, num, personas as textoPersonas, sumarDias } from '../../formato';
import { useCaja } from '../../layout/Shell';
import { EditorPagos, lineaVacia, pagosParaEnviar, totalPagos, type LineaPago } from '../caja/EditorPagos';
import type { ClienteResumen } from '../clientes/DialogoCliente';
import { AvisoNoDeseado, BuscadorCliente, FichaCliente } from '../clientes/SelectorCliente';
import type { Reserva } from './comun';
import './reservas.css';

export interface InicialReserva {
  habitacionId?: number;
  clienteId?: number;
  entrada?: string;
  salida?: string;
}

interface Props {
  /** Reserva a editar. Sin ella, crea una nueva. */
  reservaId?: number;
  inicial?: InicialReserva;
  alCerrar: () => void;
  alGuardar?: (reserva: Reserva) => void;
}

interface Disponibilidad {
  desde: string;
  hasta: string;
  tipos: {
    id: number;
    nombre: string;
    capacidad_min: number;
    capacidad_max: number;
    total: number;
    disponibles: number;
    habitaciones: { id: number; numero: string; capacidad_max: number }[];
  }[];
}

interface Cotizacion {
  noches: { fecha: string; precio: number; temporada: string | null }[];
  alojamiento: number;
  desayunos: number;
  total: number;
}

interface HabitacionCatalogo {
  id: number;
  numero: string;
  tipo_id: number;
  capacidad_max: number;
}

/** RF-19 y RF-20: alta y edición de una reserva, con la disponibilidad a la vista mientras se eligen las fechas. */
export function CajonReserva({ reservaId, inicial, alCerrar, alGuardar }: Props) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const confirmar = useConfirmar();
  const config = useConfig();
  const monedas = useMonedas();
  const caja = useCaja();
  const editando = !!reservaId;

  const entradaInicial = inicial?.entrada && inicial.entrada >= hoy() ? inicial.entrada : hoy();
  const [cliente, setCliente] = useState<ClienteResumen | null>(null);
  const [entrada, setEntrada] = useState(entradaInicial);
  const [salida, setSalida] = useState(inicial?.salida && inicial.salida > entradaInicial ? inicial.salida : sumarDias(entradaInicial, 1));
  const [tipoId, setTipoId] = useState<number | null>(null);
  const [habitacionId, setHabitacionId] = useState<number | null>(inicial?.habitacionId ?? null);
  const [personas, setPersonas] = useState(1);
  const [ninos, setNinos] = useState(0);
  const [desayuno, setDesayuno] = useState(false);
  const [observaciones, setObservaciones] = useState('');
  const [cobrarSena, setCobrarSena] = useState(false);
  const [pagos, setPagos] = useState<LineaPago[]>([lineaVacia()]);
  const [imprimirSena, setImprimirSena] = useState(enEscritorio);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const reserva = useQuery({ queryKey: ['reserva', reservaId], queryFn: () => api.get<Reserva>(`/reservas/${reservaId}`), enabled: editando });
  const catalogo = useQuery({ queryKey: ['habitaciones'], queryFn: () => api.get<HabitacionCatalogo[]>('/habitaciones'), staleTime: 60_000 });

  // Al editar se parte de lo guardado
  useEffect(() => {
    const r = reserva.data;
    if (!r) return;
    setEntrada(r.fecha_entrada);
    setSalida(r.fecha_salida);
    setTipoId(r.tipo_id);
    setHabitacionId(r.habitacion_id);
    setPersonas(r.personas);
    setNinos(r.ninos);
    setDesayuno(!!r.con_desayuno);
    setObservaciones(r.observaciones ?? '');
    api.get(`/clientes/${r.cliente_id}`).then((c) => setCliente(c.cliente));
  }, [reserva.data]);

  // Una reserva nueva puede venir con el cliente o la habitación ya elegidos
  useEffect(() => {
    if (editando || !inicial?.clienteId) return;
    api
      .get(`/clientes/${inicial.clienteId}`)
      .then((c) => setCliente(c.cliente))
      .catch(() => {});
  }, [editando, inicial?.clienteId]);
  useEffect(() => {
    if (editando || tipoId != null || habitacionId == null) return;
    const h = catalogo.data?.find((x) => x.id === habitacionId);
    if (h) setTipoId(h.tipo_id);
  }, [catalogo.data, editando, habitacionId, tipoId]);

  const fechasValidas = salida > entrada && (editando || entrada >= hoy());
  const disponibilidad = useQuery({
    queryKey: ['disponibilidad', entrada, salida, reservaId ?? null],
    queryFn: () => api.get<Disponibilidad>(`/disponibilidad${consulta({ desde: entrada, hasta: salida, ignorar_reserva: reservaId })}`),
    enabled: fechasValidas,
    placeholderData: (previo) => previo,
  });

  const tipos = disponibilidad.data?.tipos ?? [];
  const tipo = tipos.find((t) => t.id === tipoId) ?? null;
  const habitacion = catalogo.data?.find((h) => h.id === habitacionId) ?? null;
  const habitacionLibre = habitacionId == null || !tipo || tipo.habitaciones.some((h) => h.id === habitacionId);
  const sinCupo = !!tipo && tipo.disponibles <= 0;

  const negocio = config.data?.negocio;
  const capacidad = habitacion?.capacidad_max ?? tipo?.capacidad_max ?? 6;
  const ocupan = personas + (negocio?.ninos_cuentan_capacidad ? ninos : 0);
  const excedido = !!tipo && ocupan > capacidad;
  const cantidadNoches = Math.max(0, diasEntre(entrada, salida));

  const ficha = useQuery({
    queryKey: ['clientes', cliente?.id, 'ficha'],
    queryFn: () => api.get(`/clientes/${cliente!.id}`),
    enabled: !!cliente,
    staleTime: 30_000,
  });
  const descuento = descuentoDe(ficha.data?.cliente);
  const claveDescuento = descuento ? `${descuento.modo}:${descuento.valor}` : '';

  const estimacion = useQuery({
    queryKey: ['cotizar', tipoId, personas, entrada, salida, claveDescuento, desayuno],
    queryFn: () =>
      api.get<Cotizacion>(
        `/tarifas/cotizar${consulta({ tipo_id: tipoId, personas, desde: entrada, hasta: salida, descuento_modo: descuento?.modo, descuento_valor: descuento?.valor, desayunos: desayuno ? personas : 0 })}`,
      ),
    enabled: !!tipoId && salida > entrada,
    retry: false,
    placeholderData: (previo) => previo,
  });
  const temporadas = [...new Set((estimacion.data?.noches ?? []).map((n) => n.temporada).filter(Boolean))] as string[];

  const cajaAbierta = !!caja.data?.abierta;
  const senaGs = cobrarSena ? totalPagos(pagos, monedas.data ?? []) : 0;
  const senaPrevia = reserva.data?.sena ?? 0;

  const elegirTipo = (id: number) => {
    if (id === tipoId) return;
    setTipoId(id);
    setHabitacionId(null);
    const nuevo = tipos.find((t) => t.id === id);
    if (nuevo) setPersonas((p) => Math.min(Math.max(p, 1), nuevo.capacidad_max));
  };

  const cambiarEntrada = (valor: string) => {
    setEntrada(valor);
    // conserva la cantidad de noches al mover la entrada
    if (valor && valor >= salida) setSalida(sumarDias(valor, Math.max(1, cantidadNoches)));
  };

  const enviar = async (confirmarNoDeseado = false) => {
    if (!cliente || !tipoId) return;
    setError('');
    setGuardando(true);
    const datos = {
      tipo_id: tipoId,
      habitacion_id: habitacionId,
      fecha_entrada: entrada,
      fecha_salida: salida,
      personas,
      ninos,
      con_desayuno: desayuno,
      observaciones,
    };
    try {
      const guardada = editando
        ? await api.put<Reserva>(`/reservas/${reservaId}`, datos)
        : await api.post<Reserva>('/reservas', {
            ...datos,
            cliente_id: cliente.id,
            confirmar_no_deseado: confirmarNoDeseado,
            sena: cobrarSena ? pagosParaEnviar(pagos) : undefined,
          });
      await refrescar();
      avisar.exito(editando ? 'Reserva actualizada' : `Reserva registrada para el ${fechaCorta(entrada)}`);
      if (!editando && cobrarSena && senaGs > 0 && imprimirSena) {
        imprimir(`/imprimir/sena/${guardada.id}`).catch((e) => avisar.error(mensajeDe(e)));
      }
      alGuardar?.(guardada);
      alCerrar();
    } catch (e) {
      setGuardando(false);
      if (e instanceof ErrorApi && e.datos?.alerta === 'no_deseado') {
        const r = await confirmar({
          titulo: 'Cliente no deseado',
          mensaje: e.message,
          confirmar: 'Reservar de todos modos',
          peligro: true,
        });
        if (r.ok) await enviar(true);
        return;
      }
      setError(mensajeDe(e));
    }
  };

  const cargando = config.isLoading || catalogo.isLoading || (editando && (reserva.isLoading || !cliente));
  const senaIncompleta = cobrarSena && (!cajaAbierta || senaGs <= 0);
  const bloqueado = !cliente || !tipoId || !fechasValidas || !habitacionLibre || sinCupo || excedido || senaIncompleta;

  return (
    <Cajon
      titulo={editando ? 'Editar reserva' : 'Nueva reserva'}
      descripcion={
        fechasValidas
          ? `Del ${fechaCorta(entrada)} al ${fechaCorta(salida)} · ${textoNoches(cantidadNoches)}`
          : 'Elija las fechas para ver la disponibilidad'
      }
      ancho="ancho"
      alCerrar={alCerrar}
      alEnviar={() => enviar()}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={guardando} disabled={bloqueado}>
            {editando ? 'Guardar cambios' : cobrarSena && senaGs > 0 ? 'Reservar y cobrar la seña' : 'Confirmar reserva'}
          </Boton>
        </>
      }
    >
      {cargando ? (
        <Cargando />
      ) : (
        <div className="columna" style={{ gap: 22 }}>
          <section className="columna">
            <span className="seccion-titulo">Cliente</span>
            {cliente ? (
              <>
                <FichaCliente cliente={cliente} alQuitar={editando ? undefined : () => setCliente(null)} rotuloQuitar="Cambiar" />
                <AvisoNoDeseado cliente={cliente} />
                {descuento && (
                  <span className="tenue" style={{ fontSize: 'var(--t-12)' }}>
                    Por su tipo de cliente tiene un descuento sobre el alojamiento: {textoDescuento(descuento)}.
                  </span>
                )}
              </>
            ) : (
              <BuscadorCliente alElegir={setCliente} autoFocus={!inicial?.habitacionId} />
            )}
          </section>

          <section className="columna">
            <span className="seccion-titulo">Fechas</span>
            <div className="rejilla-2">
              <Campo rotulo="Entrada" error={!editando && entrada < hoy() ? 'No puede ser anterior a hoy' : undefined}>
                {(id) => <Entrada id={id} type="date" min={editando ? undefined : hoy()} value={entrada} onChange={(e) => cambiarEntrada(e.target.value)} />}
              </Campo>
              <Campo
                rotulo="Salida"
                ayuda={salida > entrada ? textoNoches(cantidadNoches) : undefined}
                error={salida <= entrada ? 'Debe ser posterior a la entrada' : undefined}
              >
                {(id) => <Entrada id={id} type="date" min={sumarDias(entrada, 1)} value={salida} onChange={(e) => setSalida(e.target.value)} />}
              </Campo>
            </div>
          </section>

          <section className="columna">
            <div className="fila-entre">
              <span className="seccion-titulo">Tipo de habitación</span>
              {disponibilidad.isFetching && <span className="tenue res-nota">Consultando disponibilidad…</span>}
            </div>
            {!fechasValidas ? (
              <Aviso>Corrija las fechas para consultar la disponibilidad.</Aviso>
            ) : disponibilidad.isError ? (
              <Aviso tono="error">{mensajeDe(disponibilidad.error)}</Aviso>
            ) : (
              <>
                <div className="res-tipos" role="radiogroup" aria-label="Tipo de habitación">
                  {tipos.map((t) => {
                    const agotado = t.disponibles <= 0;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="radio"
                        aria-checked={t.id === tipoId}
                        className={`res-tipo ${t.id === tipoId ? 'elegido' : ''} ${agotado ? 'agotado' : ''}`}
                        disabled={agotado && t.id !== tipoId}
                        onClick={() => elegirTipo(t.id)}
                      >
                        <span className="res-tipo-nombre">{t.nombre}</span>
                        <span className="res-tipo-detalle">hasta {textoPersonas(t.capacidad_max)}</span>
                        <span className={`res-tipo-cupo ${agotado ? 'sin' : ''}`}>
                          {agotado ? 'Sin disponibilidad' : `${t.disponibles} de ${t.total} ${t.disponibles === 1 ? 'libre' : 'libres'}`}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {tipo && (
                  <Campo rotulo="Habitación" ayuda="Puede dejarla sin asignar y elegirla el día del check-in.">
                    <div className="res-habs" role="radiogroup" aria-label="Habitación">
                      <button type="button" role="radio" aria-checked={habitacionId == null} className={`res-hab ${habitacionId == null ? 'elegida' : ''}`} onClick={() => setHabitacionId(null)}>
                        Sin asignar
                      </button>
                      {tipo.habitaciones.map((h) => (
                        <button
                          key={h.id}
                          type="button"
                          role="radio"
                          aria-checked={h.id === habitacionId}
                          className={`res-hab num ${h.id === habitacionId ? 'elegida' : ''}`}
                          onClick={() => setHabitacionId(h.id)}
                        >
                          {h.numero}
                        </button>
                      ))}
                      {!habitacionLibre && habitacion && (
                        <button type="button" role="radio" aria-checked className="res-hab num elegida ocupada" onClick={() => setHabitacionId(null)}>
                          {habitacion.numero}
                        </button>
                      )}
                    </div>
                  </Campo>
                )}
                {!habitacionLibre && habitacion && (
                  <Aviso tono="error">
                    La habitación {habitacion.numero} no está disponible en esas fechas. Elija otra o deje la reserva sin habitación asignada.
                  </Aviso>
                )}
                {sinCupo && habitacionLibre && <Aviso tono="error">No quedan habitaciones {tipo!.nombre} disponibles en esas fechas.</Aviso>}
              </>
            )}
          </section>

          <section className="columna">
            <span className="seccion-titulo">Huéspedes y servicios</span>
            <div className="rejilla-2">
              <Campo rotulo="Personas que pagan" error={excedido ? `Admite hasta ${textoPersonas(capacidad)}` : undefined}>
                <div>
                  <Contador valor={personas} alCambiar={setPersonas} min={1} max={Math.max(1, capacidad - (negocio?.ninos_cuentan_capacidad ? ninos : 0))} />
                </div>
              </Campo>
              <Campo
                rotulo="Niños sin costo"
                ayuda={negocio ? `Menores de ${negocio.edad_nino_sin_costo} años${negocio.ninos_cuentan_capacidad ? '; cuentan para la capacidad' : ''}` : undefined}
              >
                <div>
                  <Contador valor={ninos} alCambiar={setNinos} min={0} max={6} />
                </div>
              </Campo>
            </div>
            <Interruptor activo={desayuno} alCambiar={setDesayuno}>
              Con desayuno todos los días{negocio ? ` (${gs(negocio.precio_desayuno)} por persona)` : ''}
            </Interruptor>
            <Campo rotulo="Observaciones">
              {(id) => (
                <Area
                  id={id}
                  value={observaciones}
                  onChange={(e) => setObservaciones(e.target.value)}
                  placeholder="Hora estimada de llegada, pedidos especiales…"
                  style={{ minHeight: 56 }}
                />
              )}
            </Campo>
          </section>

          {!editando && (
            <section className="columna">
              <span className="seccion-titulo">Seña</span>
              <Interruptor activo={cobrarSena} alCambiar={setCobrarSena}>
                Cobrar una seña ahora
              </Interruptor>
              {cobrarSena &&
                (cajaAbierta ? (
                  <>
                    <EditorPagos pagos={pagos} alCambiar={setPagos} />
                    <Casilla marcada={imprimirSena} alCambiar={setImprimirSena}>
                      Imprimir el comprobante de seña
                    </Casilla>
                  </>
                ) : (
                  <Aviso tono="alerta">
                    <strong>No hay caja abierta.</strong>
                    <div>
                      Para cobrar la seña <Link to="/caja">abra la caja del turno</Link>, o guarde la reserva sin seña y cóbrela después.
                    </div>
                  </Aviso>
                ))}
            </section>
          )}

          {tipo && salida > entrada && (
            <section className="panel" style={{ background: 'var(--fondo)' }}>
              <div className="panel-cuerpo">
                {estimacion.isError ? (
                  <Aviso tono="alerta">{mensajeDe(estimacion.error)}</Aviso>
                ) : estimacion.data ? (
                  <>
                    <dl className="datos">
                      <dt>
                        Alojamiento · {tipo.nombre} · {textoNoches(estimacion.data.noches.length)} · {textoPersonas(personas)}
                      </dt>
                      <dd className="num">{gs(estimacion.data.alojamiento)}</dd>
                      {estimacion.data.desayunos > 0 && (
                        <>
                          <dt>Desayunos</dt>
                          <dd className="num">{gs(estimacion.data.desayunos)}</dd>
                        </>
                      )}
                      <dt style={{ fontWeight: 650, color: 'var(--tinta)' }}>Total estimado</dt>
                      <dd className="num" style={{ fontSize: 'var(--t-16)', fontWeight: 700 }}>
                        {gs(estimacion.data.total)}
                      </dd>
                      {senaPrevia + senaGs > 0 && (
                        <>
                          <dt>Seña</dt>
                          <dd className="num">− {gs(senaPrevia + senaGs)}</dd>
                          <dt>Saldo al llegar</dt>
                          <dd className="num">{gs(estimacion.data.total - senaPrevia - senaGs)}</dd>
                        </>
                      )}
                    </dl>
                    {temporadas.length > 0 && (
                      <div className="tenue res-nota" style={{ marginTop: 8 }}>
                        Incluye tarifa de temporada: {temporadas.join(', ')}.
                      </div>
                    )}
                  </>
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
