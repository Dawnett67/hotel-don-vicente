import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { NOMBRE_ESTADO, type EstadoHabitacion } from '../../../shared/tipos';
import { api } from '../../api';
import { Icono, type NombreIcono } from '../../design/Icono';
import { Aviso, Boton, Cargando, Etiqueta, Panel, Segmentos, Selector } from '../../design/ui';
import { fechaCorta, fechaLarga, gs, num, personas } from '../../formato';
import { Pagina } from '../../layout/Shell';
import { CajonCheckin } from '../estadias/CajonCheckin';
import { CajonHabitacion } from './CajonHabitacion';
import { DialogoCotizaciones } from './DialogoCotizaciones';
import './tablero.css';

export const ICONO_ESTADO: Record<EstadoHabitacion, NombreIcono> = {
  libre: 'check-circulo',
  ocupada: 'cama',
  reservada: 'reserva',
  limpieza: 'limpieza',
  fuera_servicio: 'herramienta',
};

export interface HabitacionTablero {
  id: number;
  numero: string;
  piso: string | null;
  tipo_id: number;
  tipo: string;
  capacidad_max: number;
  camas: string | null;
  estado: 'libre' | 'limpieza' | 'fuera_servicio';
  estado_nota: string | null;
  estado_visible: EstadoHabitacion;
  estadia: { id: number; titular: string; personas: number; entrada: string; salida_prevista: string; sale_hoy: boolean; saldo: number } | null;
  reserva: { id: number; cliente: string; personas: number; fecha_entrada: string; fecha_salida: string } | null;
  proxima_reserva: { id: number; fecha_entrada: string } | null;
}

export interface DatosTablero {
  fecha: string;
  habitaciones: HabitacionTablero[];
  conteo: Record<EstadoHabitacion, number>;
  ocupacion: { ocupadas: number; total: number; porcentaje: number; personas: number };
  llegadas: {
    id: number;
    cliente: string;
    telefono: string | null;
    tipo: string;
    habitacion_id: number | null;
    habitacion: string | null;
    personas: number;
    fecha_entrada: string;
    fecha_salida: string;
    sena: number;
    no_deseado: number;
    atrasada: boolean;
  }[];
  salidas: { estadia_id: number; habitacion: string; titular: string; saldo: number; salida_prevista: string }[];
  cumpleanos: { id: number; nombre: string; apellido: string; telefono: string | null; fecha: string; es_hoy: boolean; cumple: number; alojado: boolean }[];
  cumpleanos_semana: number;
  contrasenas_iniciales: string[];
  cotizaciones: { moneda: string; nombre: string; valor: number | null; fecha: string | null; al_dia: boolean }[];
}

export function useTablero() {
  return useQuery({ queryKey: ['tablero'], queryFn: () => api.get<DatosTablero>('/tablero'), refetchInterval: 60_000 });
}

function Celda({ h, alAbrir }: { h: HabitacionTablero; alAbrir: () => void }) {
  const estado = h.estado_visible;
  return (
    <button type="button" className={`hab ${estado}`} onClick={alAbrir} aria-label={`Habitación ${h.numero}, ${NOMBRE_ESTADO[estado]}`}>
      <div className="hab-arriba">
        <span className="hab-numero">{h.numero}</span>
        <span className="hab-tipo">{h.tipo}</span>
      </div>
      <div className="hab-medio">
        {estado === 'ocupada' && h.estadia && (
          <>
            <div className="hab-nombre cortar">{h.estadia.titular}</div>
            <div className="hab-detalle">
              {personas(h.estadia.personas)} · {h.estadia.sale_hoy ? 'sale hoy' : `sale ${fechaCorta(h.estadia.salida_prevista)}`}
            </div>
          </>
        )}
        {estado === 'reservada' && h.reserva && (
          <>
            <div className="hab-nombre cortar">{h.reserva.cliente}</div>
            <div className="hab-detalle">
              {personas(h.reserva.personas)} · hasta {fechaCorta(h.reserva.fecha_salida)}
            </div>
          </>
        )}
        {(estado === 'limpieza' || estado === 'fuera_servicio') && <div className="hab-detalle">{h.estado_nota ?? (estado === 'limpieza' ? 'Pendiente de limpieza' : 'Sin motivo cargado')}</div>}
        {estado === 'libre' && (
          <div className="hab-detalle">
            {h.camas}
            {h.proxima_reserva && <div>Reservada desde {fechaCorta(h.proxima_reserva.fecha_entrada)}</div>}
          </div>
        )}
      </div>
      <div className="hab-abajo">
        <span className="hab-estado">
          <Icono nombre={ICONO_ESTADO[estado]} tam={14} grosor={1.9} />
          {NOMBRE_ESTADO[estado]}
        </span>
        {estado === 'ocupada' && h.estadia && h.estadia.saldo > 0 && <span className="num suave">Saldo {num(h.estadia.saldo)}</span>}
        {estado === 'libre' && <span className="tenue">hasta {h.capacidad_max}</span>}
      </div>
    </button>
  );
}

type Filtro = 'todas' | EstadoHabitacion;

export function Tablero() {
  const { data, isLoading, error } = useTablero();
  const navegar = useNavigate();
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [tipo, setTipo] = useState('');
  const [abierta, setAbierta] = useState<number | null>(null);
  const [checkin, setCheckin] = useState<{ habitacionId?: number; reservaId?: number } | null>(null);
  const [cotizando, setCotizando] = useState(false);

  const tipos = useMemo(() => [...new Map((data?.habitaciones ?? []).map((h) => [h.tipo_id, h.tipo])).entries()], [data]);
  const plantas = useMemo(() => {
    const visibles = (data?.habitaciones ?? []).filter((h) => (filtro === 'todas' || h.estado_visible === filtro) && (!tipo || String(h.tipo_id) === tipo));
    const grupos = new Map<string, HabitacionTablero[]>();
    for (const h of visibles) {
      const clave = h.piso ?? 'Habitaciones';
      grupos.set(clave, [...(grupos.get(clave) ?? []), h]);
    }
    return [...grupos.entries()];
  }, [data, filtro, tipo]);

  if (isLoading) return <Cargando />;
  if (error || !data) return <Pagina titulo="Tablero"><Aviso tono="error">No se pudo cargar el tablero.</Aviso></Pagina>;

  const { conteo, ocupacion } = data;
  const seleccionada = data.habitaciones.find((h) => h.id === abierta) ?? null;
  const sinCotizar = data.cotizaciones.filter((c) => !c.al_dia);

  return (
    <Pagina
      titulo="Tablero"
      subtitulo={fechaLarga(data.fecha).replace(/^./, (l) => l.toUpperCase())}
      acciones={
        <>
          <Boton icono="reserva" onClick={() => navegar('/reservas?nueva=1')}>
            Nueva reserva
          </Boton>
          <Boton variante="primario" icono="entrar" onClick={() => setCheckin({})}>
            Check-in
          </Boton>
        </>
      }
    >
      {data.contrasenas_iniciales.length > 0 && (
        <Aviso tono="alerta" icono="candado" className="tab-aviso">
          <strong>
            {data.contrasenas_iniciales.length === 1
              ? `El usuario ${data.contrasenas_iniciales[0]} todavía usa la contraseña inicial.`
              : `Los usuarios ${data.contrasenas_iniciales.join(' y ')} todavía usan la contraseña inicial.`}
          </strong>{' '}
          Cualquiera que la conozca puede entrar. <Link to="/configuracion/usuarios">Cambiarla en Configuración › Usuarios</Link>
        </Aviso>
      )}

      <section className="panel" style={{ marginBottom: 18 }}>
        <div className="cifras">
          <div className="cifra">
            <div className="rotulo">Ocupación</div>
            <div className="valor">
              {ocupacion.porcentaje}
              <small>%</small>
            </div>
            <div className="barra-progreso" style={{ margin: '7px 0 5px' }}>
              <span style={{ width: `${ocupacion.porcentaje}%` }} />
            </div>
            <div className="nota">
              {ocupacion.ocupadas} de {ocupacion.total} habitaciones
            </div>
          </div>
          <div className="cifra">
            <div className="rotulo">Personas alojadas</div>
            <div className="valor">{ocupacion.personas}</div>
            <div className="nota">en {ocupacion.ocupadas === 1 ? '1 habitación' : `${ocupacion.ocupadas} habitaciones`}</div>
          </div>
          <div className="cifra">
            <div className="rotulo">Llegadas pendientes</div>
            <div className="valor">{data.llegadas.length}</div>
            <div className="nota">reservas para hoy</div>
          </div>
          <div className="cifra">
            <div className="rotulo">Salidas de hoy</div>
            <div className="valor">{data.salidas.length}</div>
            <div className="nota">estadías que terminan hoy</div>
          </div>
          <div className="cifra">
            <div className="rotulo">Habitaciones libres</div>
            <div className="valor">{conteo.libre}</div>
            <div className="nota">
              {conteo.limpieza} en limpieza · {conteo.fuera_servicio} fuera de servicio
            </div>
          </div>
        </div>
      </section>

      <div className="tablero">
        <div>
          <div className="barra-herramientas">
            <Segmentos<Filtro>
              valor={filtro}
              alCambiar={setFiltro}
              opciones={[
                { valor: 'todas', rotulo: 'Todas', cuenta: data.habitaciones.length },
                { valor: 'libre', rotulo: 'Libres', cuenta: conteo.libre },
                { valor: 'ocupada', rotulo: 'Ocupadas', cuenta: conteo.ocupada },
                { valor: 'reservada', rotulo: 'Reservadas', cuenta: conteo.reservada },
                { valor: 'limpieza', rotulo: 'En limpieza', cuenta: conteo.limpieza },
                { valor: 'fuera_servicio', rotulo: 'Fuera de servicio', cuenta: conteo.fuera_servicio },
              ]}
            />
            <Selector value={tipo} onChange={(e) => setTipo(e.target.value)} style={{ width: 190 }} aria-label="Tipo de habitación">
              <option value="">Todos los tipos</option>
              {tipos.map(([id, nombre]) => (
                <option key={id} value={id}>
                  {nombre}
                </option>
              ))}
            </Selector>
          </div>

          {plantas.length === 0 && <div className="panel panel-vacio">No hay habitaciones con ese filtro.</div>}
          {plantas.map(([planta, habitaciones]) => (
            <section className="planta" key={planta}>
              <div className="planta-titulo">
                <span className="seccion-titulo">{planta}</span>
                <span className="tenue">{habitaciones.length === 1 ? '1 habitación' : `${habitaciones.length} habitaciones`}</span>
              </div>
              <div className="habitaciones">
                {habitaciones.map((h) => (
                  <Celda key={h.id} h={h} alAbrir={() => setAbierta(h.id)} />
                ))}
              </div>
            </section>
          ))}
        </div>

        <aside className="hoy">
          {sinCotizar.length > 0 && (
            <Aviso tono="alerta">
              <strong>Falta la cotización de hoy</strong>
              <div>Se usa la última cargada hasta que la actualice.</div>
            </Aviso>
          )}

          <Panel titulo="Llegadas" icono="entrar" sinRelleno acciones={<span className="tenue num">{data.llegadas.length}</span>}>
            {data.llegadas.length === 0 ? (
              <div className="panel-vacio">No hay reservas pendientes para hoy.</div>
            ) : (
              <ul className="lista-hoy">
                {data.llegadas.map((l) => (
                  <li key={l.id}>
                    <span className="chapa-hab">{l.habitacion ?? '—'}</span>
                    <div className="crece">
                      <div className="principal-linea cortar">{l.cliente}</div>
                      <div className="secundaria">
                        {l.tipo} · {personas(l.personas)}
                        {l.sena > 0 && ` · seña ${num(l.sena)}`}
                      </div>
                      {(l.atrasada || !!l.no_deseado) && (
                        <div className="fila" style={{ marginTop: 4, gap: 5 }}>
                          {l.atrasada && <Etiqueta tono="ambar">Debía llegar {fechaCorta(l.fecha_entrada)}</Etiqueta>}
                          {!!l.no_deseado && (
                            <Etiqueta tono="rojo" icono="bloqueo">
                              No deseado
                            </Etiqueta>
                          )}
                        </div>
                      )}
                    </div>
                    <Boton tam="s" variante="suave" icono="entrar" onClick={() => setCheckin({ reservaId: l.id, habitacionId: l.habitacion_id ?? undefined })}>
                      Check-in
                    </Boton>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel titulo="Salidas" icono="salir" sinRelleno acciones={<span className="tenue num">{data.salidas.length}</span>}>
            {data.salidas.length === 0 ? (
              <div className="panel-vacio">Ninguna estadía termina hoy.</div>
            ) : (
              <ul className="lista-hoy">
                {data.salidas.map((s) => (
                  <li key={s.estadia_id}>
                    <span className="chapa-hab">{s.habitacion}</span>
                    <div className="crece">
                      <div className="principal-linea cortar">{s.titular}</div>
                      <div className="secundaria num">{s.saldo > 0 ? `Saldo ${gs(s.saldo)}` : 'Cuenta al día'}</div>
                    </div>
                    <Boton tam="s" icono="salir" onClick={() => navegar(`/estadias/${s.estadia_id}?salida=1`)}>
                      Check-out
                    </Boton>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            titulo="Cumpleaños"
            icono="torta"
            sinRelleno
            acciones={
              data.cumpleanos_semana > 0 && (
                <Boton tam="s" variante="fantasma" onClick={() => navegar('/clientes?cumpleanos=1')}>
                  Ver la semana ({data.cumpleanos_semana})
                </Boton>
              )
            }
          >
            {data.cumpleanos.length === 0 ? (
              <div className="panel-vacio">Hoy no cumple años ningún cliente.</div>
            ) : (
              <ul className="lista-hoy">
                {data.cumpleanos.map((c) => (
                  <li key={c.id}>
                    <div className="crece">
                      <div className="principal-linea cortar">
                        {c.nombre} {c.apellido}
                      </div>
                      <div className="secundaria">
                        {c.es_hoy ? 'Hoy' : fechaCorta(c.fecha)} · cumple {c.cumple}
                        {c.telefono && ` · ${c.telefono}`}
                      </div>
                    </div>
                    {c.alojado && <Etiqueta tono="bordo">Alojado</Etiqueta>}
                    {c.es_hoy && !c.alojado && <Etiqueta tono="ambar">Hoy</Etiqueta>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            titulo="Cotización"
            icono="moneda"
            sinRelleno
            acciones={
              <Boton tam="s" variante="fantasma" icono="editar" onClick={() => setCotizando(true)}>
                Actualizar
              </Boton>
            }
          >
            <div className="cotizaciones">
              {data.cotizaciones.map((c) => (
                <div key={c.moneda}>
                  <div className="rotulo">{c.nombre}</div>
                  <div className="valor">{c.valor == null ? '—' : num(c.valor)}</div>
                  <div className="tenue" style={{ fontSize: 'var(--t-12)' }}>
                    {c.al_dia ? 'de hoy' : c.fecha ? fechaCorta(c.fecha) : 'sin cargar'}
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </aside>
      </div>

      {seleccionada && (
        <CajonHabitacion
          habitacion={seleccionada}
          alCerrar={() => setAbierta(null)}
          alCheckin={(reservaId) => {
            setAbierta(null);
            setCheckin({ habitacionId: seleccionada.id, reservaId });
          }}
        />
      )}
      {checkin && <CajonCheckin habitacionId={checkin.habitacionId} reservaId={checkin.reservaId} alCerrar={() => setCheckin(null)} />}
      {cotizando && <DialogoCotizaciones alCerrar={() => setCotizando(false)} />}
    </Pagina>
  );
}
