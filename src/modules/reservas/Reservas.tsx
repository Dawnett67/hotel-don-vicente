import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { api, consulta, mensajeDe } from '../../api';
import { Icono } from '../../design/Icono';
import { Aviso, Boton, Cargando, Entrada, Etiqueta, Segmentos, Vacio } from '../../design/ui';
import { diasEntre, fechaCorta, hoy, noches, nombreCompleto, num, personas, plural, sumarDias } from '../../formato';
import { Pagina } from '../../layout/Shell';
import { admiteCheckin, estadoDe, EtiquetaReserva, type Reserva } from './comun';
import { useGestorReservas } from './gestor';
import './reservas.css';

type Filtro = 'pendientes' | 'hoy' | 'todas' | 'canceladas';

function useRetardo<T>(valor: T, ms = 250): T {
  const [retrasado, setRetrasado] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setRetrasado(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return retrasado;
}

/** RF-19 y RF-20: listado de reservas con sus señas y saldos, y las acciones sobre cada una. */
export function Reservas() {
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();
  const gestor = useGestorReservas();
  const { nueva, ver } = gestor;
  const fechaHoy = hoy();

  const [filtro, setFiltro] = useState<Filtro>('pendientes');
  const [texto, setTexto] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const q = useRetardo(texto);

  // Otras pantallas abren aquí una reserva nueva o una existente por la dirección
  useEffect(() => {
    const idVer = Number(params.get('ver'));
    if (params.get('nueva')) {
      nueva({
        habitacionId: Number(params.get('habitacion')) || undefined,
        clienteId: Number(params.get('cliente')) || undefined,
        entrada: params.get('entrada') ?? undefined,
        salida: params.get('salida') ?? undefined,
      });
    } else if (idVer > 0) {
      ver(idVer);
    } else {
      return;
    }
    setParams({}, { replace: true });
  }, [params, setParams, nueva, ver]);

  const cambiarFiltro = (f: Filtro) => {
    setFiltro(f);
    // el historial se acota a un período para no traer años de reservas
    const historial = f === 'todas' || f === 'canceladas';
    setDesde(historial ? sumarDias(fechaHoy, -30) : '');
    setHasta(historial ? sumarDias(fechaHoy, 60) : '');
  };

  const filtros =
    filtro === 'hoy'
      ? { estado: 'pendiente', desde: fechaHoy, hasta: fechaHoy, q }
      : { estado: filtro === 'pendientes' ? 'pendiente' : 'todas', desde: desde ? sumarDias(desde, -1) : '', hasta, q };

  const lista = useQuery({
    queryKey: ['reservas', filtros],
    queryFn: () => api.get<Reserva[]>(`/reservas${consulta(filtros)}`),
    placeholderData: (previo) => previo,
  });

  const filas = useMemo(() => {
    const datos = lista.data ?? [];
    if (filtro === 'canceladas') return datos.filter((r) => r.estado === 'cancelada' || r.estado === 'no_show').reverse();
    if (filtro === 'todas') return [...datos].reverse();
    return datos;
  }, [lista.data, filtro]);

  const totales = useMemo(
    () => ({
      total: filas.reduce((s, r) => s + r.monto_estimado, 0),
      sena: filas.reduce((s, r) => s + r.sena, 0),
      saldo: filas.reduce((s, r) => s + r.saldo, 0),
    }),
    [filas],
  );
  const conTotales = (filtro === 'pendientes' || filtro === 'hoy') && filas.length > 1;
  const conPeriodo = filtro !== 'hoy';

  return (
    <Pagina
      titulo="Reservas"
      subtitulo="Reservas con sus señas y el saldo que queda al llegar"
      acciones={
        <>
          <Boton icono="calendario" onClick={() => navegar('/calendario')}>
            Ver calendario
          </Boton>
          <Boton variante="primario" icono="mas" onClick={() => nueva()}>
            Nueva reserva
          </Boton>
        </>
      }
    >
      <div className="barra-herramientas">
        <Segmentos<Filtro>
          valor={filtro}
          alCambiar={cambiarFiltro}
          opciones={[
            { valor: 'pendientes', rotulo: 'Pendientes' },
            { valor: 'hoy', rotulo: 'Llegan hoy' },
            { valor: 'todas', rotulo: 'Todas' },
            { valor: 'canceladas', rotulo: 'Canceladas' },
          ]}
        />
        <div className="fila res-filtros">
          {conPeriodo && (
            <>
              <label className="fila res-periodo">
                <span className="rotulo">Desde</span>
                <Entrada type="date" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} aria-label="Desde" />
              </label>
              <label className="fila res-periodo">
                <span className="rotulo">Hasta</span>
                <Entrada type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} aria-label="Hasta" />
              </label>
              {(desde || hasta) && filtro === 'pendientes' && (
                <Boton
                  variante="fantasma"
                  soloIcono
                  icono="x"
                  title="Quitar el período"
                  onClick={() => {
                    setDesde('');
                    setHasta('');
                  }}
                />
              )}
            </>
          )}
          <div className="con-prefijo icono res-busqueda">
            <span className="prefijo">
              <Icono nombre="buscar" tam={16} />
            </span>
            <input className="entrada" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar por cliente, cédula o teléfono" aria-label="Buscar reserva" />
          </div>
        </div>
      </div>

      {lista.isLoading ? (
        <Cargando />
      ) : lista.isError ? (
        <Aviso tono="error">{mensajeDe(lista.error)}</Aviso>
      ) : filas.length === 0 ? (
        <div className="panel">
          <Vacio
            icono="reserva"
            titulo={texto ? 'Ninguna reserva coincide con la búsqueda' : filtro === 'hoy' ? 'No hay llegadas pendientes para hoy' : 'No hay reservas en esta vista'}
            accion={
              <Boton variante="primario" icono="mas" onClick={() => nueva()}>
                Nueva reserva
              </Boton>
            }
          >
            {filtro === 'pendientes' && !texto ? 'Las reservas nuevas aparecen aquí y en el calendario.' : undefined}
          </Vacio>
        </div>
      ) : (
        <div className="panel res-panel">
          <table className="tabla">
            <thead>
              <tr>
                <th>Entrada y salida</th>
                <th>Cliente</th>
                <th>Habitación</th>
                <th className="num res-monto">Total</th>
                <th className="num res-monto">Seña</th>
                <th className="num res-monto">Saldo</th>
                <th>Estado</th>
                <th className="acciones">
                  <span className="solo-lectores">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filas.map((r) => {
                const estado = estadoDe(r, fechaHoy);
                const pendiente = r.estado === 'pendiente';
                return (
                  <tr key={r.id} className="clic" onClick={() => ver(r.id)}>
                    <td className="res-fechas">
                      <div className="res-tramo">
                        <span>{fechaCorta(r.fecha_entrada)}</span>
                        <Icono nombre="flecha-der" tam={13} />
                        <span>{fechaCorta(r.fecha_salida)}</span>
                      </div>
                      <div className="res-sub">{noches(diasEntre(r.fecha_entrada, r.fecha_salida))}</div>
                    </td>
                    <td className="res-celda-cliente">
                      <div className="res-cliente">
                        <span className="res-nombre cortar">{nombreCompleto(r)}</span>
                        {!!r.no_deseado && (
                          <Etiqueta tono="rojo" icono="bloqueo">
                            No deseado
                          </Etiqueta>
                        )}
                      </div>
                      <div className="res-sub cortar">{[r.documento && `C.I. ${r.documento}`, r.telefono].filter(Boolean).join(' · ') || 'Sin datos de contacto'}</div>
                    </td>
                    <td>
                      <div className="res-habitacion">
                        <span className={`res-chapa ${r.habitacion ? '' : 'sin'}`} title={r.habitacion ? undefined : 'Habitación sin asignar'}>
                          {r.habitacion ?? '—'}
                        </span>
                        <div className="res-tipo-celda">
                          <div>{r.tipo}</div>
                          <div className="res-sub">
                            {personas(r.personas)}
                            {r.ninos > 0 && ` + ${plural(r.ninos, 'niño', 'niños')}`}
                            {!r.habitacion && ' · sin asignar'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="num res-monto">{num(r.monto_estimado)}</td>
                    <td className="num res-monto">{r.sena > 0 ? num(r.sena) : <span className="tenue">—</span>}</td>
                    <td className="num res-monto res-saldo">{pendiente ? num(r.saldo) : <span className="tenue">—</span>}</td>
                    <td>
                      <EtiquetaReserva estado={estado} />
                    </td>
                    <td className="acciones" onClick={(e) => e.stopPropagation()}>
                      <div className="res-acciones">
                        {admiteCheckin(r, fechaHoy) && (
                          <Boton tam="s" variante="suave" icono="entrar" onClick={() => gestor.checkin(r)}>
                            Check-in
                          </Boton>
                        )}
                        {r.estado === 'checkin' && r.estadia_id && (
                          <Boton tam="s" icono="cama" onClick={() => navegar(`/estadias/${r.estadia_id}`)}>
                            Estadía
                          </Boton>
                        )}
                        {pendiente && (
                          <span className="res-rapidas">
                            <Boton tam="s" variante="fantasma" soloIcono icono="editar" title="Editar la reserva" onClick={() => gestor.editar(r.id)} />
                            <Boton tam="s" variante="fantasma" soloIcono icono="dinero" title="Agregar seña" onClick={() => gestor.sena(r)} />
                            <Boton tam="s" variante="fantasma" soloIcono icono="x-circulo" title="Cancelar la reserva" onClick={() => gestor.cancelar(r)} />
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {conTotales && (
              <tfoot>
                <tr>
                  <td colSpan={3}>{filas.length} reservas</td>
                  <td className="num res-monto">{num(totales.total)}</td>
                  <td className="num res-monto">{num(totales.sena)}</td>
                  <td className="num res-monto">{num(totales.saldo)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {!lista.isLoading && filas.length > 0 && !conTotales && (
        <p className="tenue res-pie">
          {filas.length === 1 ? '1 reserva' : `${filas.length} reservas`}
          {(lista.data?.length ?? 0) >= 400 && ' · se muestran las primeras 400; acote el período para ver el resto'}
        </p>
      )}
      <p className="tenue res-pie">Montos en guaraníes. El total se calcula con la tarifa vigente al reservar.</p>

      {gestor.elementos}
    </Pagina>
  );
}
