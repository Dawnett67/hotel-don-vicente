import { useQuery } from '@tanstack/react-query';
import { useMemo, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { NOMBRE_ESTADO, type EstadoHabitacion } from '../../../shared/tipos';
import { api, consulta, mensajeDe } from '../../api';
import { Icono } from '../../design/Icono';
import { Aviso, Boton, Cargando, Entrada, Segmentos } from '../../design/ui';
import { diaCorto, diaDelMes, diasEntre, esFinDeSemana, fecha, fechaCorta, hoy, iniciales, nombreMes, nombreMesCorto, personas, rangoFechas, sumarDias } from '../../formato';
import { Pagina } from '../../layout/Shell';
import { ICONO_ESTADO } from '../tablero/Tablero';
import { useGestorReservas } from './gestor';
import './reservas.css';

interface HabitacionCalendario {
  id: number;
  numero: string;
  tipo_id: number;
  tipo: string;
  piso: string | null;
  capacidad_max: number;
  estado_visible: EstadoHabitacion;
}

interface Barra {
  clase: 'estadia' | 'reserva';
  id: number;
  habitacion_id: number | null;
  tipo_id: number | null;
  desde: string;
  hasta: string;
  titulo: string;
  personas: number;
  estado: string;
}

interface DatosCalendario {
  desde: string;
  hasta: string;
  hoy: string;
  habitaciones: HabitacionCalendario[];
  barras: Barra[];
  ocupacion: { fecha: string; ocupadas: number; total: number; porcentaje: number; personas: number }[];
}

type Dias = '14' | '21' | '30';

const DIAS_ANTES_DE_HOY = 2;
const ALTO_BARRA = 30;

/** Reparte barras que se superponen en renglones, para la fila de reservas sin habitación. */
function enRenglones(barras: Barra[]): { barra: Barra; renglon: number }[] {
  const finPorRenglon: string[] = [];
  return [...barras]
    .sort((a, b) => a.desde.localeCompare(b.desde) || a.id - b.id)
    .map((barra) => {
      let renglon = finPorRenglon.findIndex((fin) => fin <= barra.desde);
      if (renglon === -1) renglon = finPorRenglon.length;
      finPorRenglon[renglon] = barra.hasta;
      return { barra, renglon };
    });
}

/** RF-21a, RF-21b y RF-21c: reservas y estadías por habitación, con el estado de cada una y la ocupación de cada día. */
export function Calendario() {
  const navegar = useNavigate();
  const gestor = useGestorReservas();
  const [dias, setDias] = useState<Dias>('21');
  const [desde, setDesde] = useState(() => sumarDias(hoy(), -DIAS_ANTES_DE_HOY));
  const cantidad = Number(dias);

  const cal = useQuery({
    queryKey: ['calendario', desde, cantidad],
    queryFn: () => api.get<DatosCalendario>(`/calendario${consulta({ desde, dias: cantidad })}`),
    placeholderData: (previo) => previo,
    refetchInterval: 60_000,
  });
  const datos = cal.data;

  const fechas = useMemo(() => (datos ? rangoFechas(datos.desde, datos.hasta) : []), [datos]);
  const meses = useMemo(() => {
    const grupos: { clave: string; rotulo: string; dias: number }[] = [];
    for (const f of fechas) {
      const clave = f.slice(0, 7);
      const ultimo = grupos[grupos.length - 1];
      if (ultimo?.clave === clave) ultimo.dias++;
      else grupos.push({ clave, rotulo: `${nombreMes(Number(f.slice(5, 7)))} ${f.slice(0, 4)}`, dias: 1 });
    }
    return grupos;
  }, [fechas]);

  const plantas = useMemo(() => {
    const grupos = new Map<string, HabitacionCalendario[]>();
    for (const h of datos?.habitaciones ?? []) {
      const clave = h.piso ?? 'Habitaciones';
      grupos.set(clave, [...(grupos.get(clave) ?? []), h]);
    }
    return [...grupos.entries()];
  }, [datos]);

  const barrasPorHabitacion = useMemo(() => {
    const mapa = new Map<number, Barra[]>();
    for (const b of datos?.barras ?? []) {
      if (b.habitacion_id == null) continue;
      mapa.set(b.habitacion_id, [...(mapa.get(b.habitacion_id) ?? []), b]);
    }
    return mapa;
  }, [datos]);

  const sinAsignar = useMemo(() => {
    const porTipo = new Map<number, Barra[]>();
    for (const b of datos?.barras ?? []) {
      if (b.habitacion_id != null || b.tipo_id == null) continue;
      porTipo.set(b.tipo_id, [...(porTipo.get(b.tipo_id) ?? []), b]);
    }
    const nombres = new Map((datos?.habitaciones ?? []).map((h) => [h.tipo_id, h.tipo]));
    return [...porTipo.entries()].map(([tipoId, barras]) => {
      const colocadas = enRenglones(barras);
      return { tipoId, tipo: nombres.get(tipoId) ?? 'Otro tipo', colocadas, renglones: Math.max(...colocadas.map((c) => c.renglon)) + 1 };
    });
  }, [datos]);

  if (cal.isLoading) return <Cargando />;
  if (cal.isError || !datos) {
    return (
      <Pagina titulo="Calendario">
        <Aviso tono="error">{mensajeDe(cal.error)}</Aviso>
      </Pagina>
    );
  }

  const fechaHoy = datos.hoy;
  const ultimo = sumarDias(datos.hasta, -1);
  const mismoMes = datos.desde.slice(0, 7) === ultimo.slice(0, 7);
  const periodo = mismoMes
    ? `${diaDelMes(datos.desde)} al ${diaDelMes(ultimo)} de ${nombreMes(Number(ultimo.slice(5, 7)))} de ${ultimo.slice(0, 4)}`
    : `${diaDelMes(datos.desde)} de ${nombreMesCorto(Number(datos.desde.slice(5, 7)))} al ${diaDelMes(ultimo)} de ${nombreMesCorto(Number(ultimo.slice(5, 7)))} de ${ultimo.slice(0, 4)}`;

  const claseDia = (f: string) => `${f === fechaHoy ? 'cal-hoy' : ''} ${esFinDeSemana(f) ? 'cal-finde' : ''}`;

  // Una estadía va del mediodía del día de entrada al mediodía del día de salida:
  // así, cuando uno sale y otro entra el mismo día, las dos barras se encuentran en el medio de la celda.
  const posicion = (b: Barra, renglon = 0): { estilo: CSSProperties; cortaIzq: boolean; cortaDer: boolean } => {
    const inicio = diasEntre(datos.desde, b.desde) + 0.5;
    const fin = diasEntre(datos.desde, b.hasta) + 0.5;
    const cortaIzq = inicio < 0;
    const cortaDer = fin > cantidad;
    const izquierda = (Math.max(0, inicio) / cantidad) * 100;
    const derecha = (Math.min(cantidad, fin) / cantidad) * 100;
    return {
      estilo: { left: `calc(${izquierda}% + 2px)`, width: `calc(${derecha - izquierda}% - 4px)`, top: 5 + renglon * ALTO_BARRA },
      cortaIzq,
      cortaDer,
    };
  };

  const dibujarBarra = (b: Barra, renglon = 0) => {
    const { estilo, cortaIzq, cortaDer } = posicion(b, renglon);
    const tipo = b.clase === 'reserva' ? 'reserva' : b.estado === 'finalizada' ? 'finalizada' : 'activa';
    const descripcion = `${b.titulo} · ${personas(b.personas)} · ${fechaCorta(b.desde)} → ${fechaCorta(b.hasta)} · ${
      tipo === 'reserva' ? 'reserva' : tipo === 'finalizada' ? 'estadía finalizada' : 'estadía en curso'
    }`;
    return (
      <button
        key={`${b.clase}-${b.id}-${b.desde}`}
        type="button"
        className={`cal-barra cal-barra-${tipo} ${cortaIzq ? 'cal-corta-izq' : ''} ${cortaDer ? 'cal-corta-der' : ''}`}
        style={estilo}
        title={descripcion}
        aria-label={descripcion}
        onClick={() => (b.clase === 'estadia' ? navegar(`/estadias/${b.id}`) : gestor.ver(b.id))}
      >
        <span className="cal-barra-nombre">{b.titulo}</span>
        <span className="cal-barra-iniciales">{iniciales(b.titulo)}</span>
        <span className="cal-barra-personas num">{b.personas}</span>
      </button>
    );
  };

  const estiloPista = { '--cal-dias': cantidad } as CSSProperties;

  return (
    <Pagina
      titulo="Calendario"
      subtitulo="Reservas y estadías por habitación, con la ocupación de cada día"
      acciones={
        <>
          <Boton icono="lista" onClick={() => navegar('/reservas')}>
            Lista de reservas
          </Boton>
          <Boton variante="primario" icono="mas" onClick={() => gestor.nueva()}>
            Nueva reserva
          </Boton>
        </>
      }
    >
      <div className="barra-herramientas">
        <div className="fila">
          <Boton soloIcono icono="chevron-izq" title="Semana anterior" onClick={() => setDesde(sumarDias(desde, -7))} />
          <Boton onClick={() => setDesde(sumarDias(hoy(), -DIAS_ANTES_DE_HOY))}>Hoy</Boton>
          <Boton soloIcono icono="chevron-der" title="Semana siguiente" onClick={() => setDesde(sumarDias(desde, 7))} />
          <span className="cal-periodo">{periodo}</span>
          {cal.isFetching && <span className="rueda" style={{ width: 14, height: 14 }} />}
        </div>
        <div className="fila">
          <label className="fila cal-ir">
            <span className="rotulo">Ir a</span>
            <Entrada type="date" value={desde} onChange={(e) => e.target.value && setDesde(e.target.value)} aria-label="Ir a una fecha" />
          </label>
          <Segmentos<Dias>
            valor={dias}
            alCambiar={setDias}
            opciones={[
              { valor: '14', rotulo: '14 días' },
              { valor: '21', rotulo: '21 días' },
              { valor: '30', rotulo: '30 días' },
            ]}
          />
        </div>
      </div>

      <div className="panel cal-panel">
        <div className="cal-marco">
          <div className="cal" style={{ ...estiloPista, minWidth: `calc(var(--cal-rotulo) + ${cantidad * 40}px)` }}>
            <div className="cal-fijo">
              <div className="cal-fila cal-fila-meses">
                <div className="cal-rotulo" />
                <div className="cal-pista">
                  {meses.map((m) => (
                    <div key={m.clave} className="cal-mes" style={{ gridColumn: `span ${m.dias}` }}>
                      <span>{m.dias >= 3 ? m.rotulo : ''}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="cal-fila cal-fila-dias">
                <div className="cal-rotulo cal-rotulo-cabecera">Habitación</div>
                <div className="cal-pista">
                  {fechas.map((f) => (
                    <div key={f} className={`cal-dia ${claseDia(f)}`} title={fecha(f)}>
                      <span className="cal-dia-semana">{diaCorto(f)}</span>
                      <span className="cal-dia-numero">{diaDelMes(f)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="cal-fila cal-fila-ocupacion">
                <div className="cal-rotulo cal-rotulo-ocupacion">
                  <span>Ocupación</span>
                  <span className="cal-rotulo-detalle">
                    <Icono nombre="clientes" tam={12} /> personas alojadas
                  </span>
                </div>
                <div className="cal-pista">
                  {datos.ocupacion.map((o) => (
                    <div
                      key={o.fecha}
                      className={`cal-ocupacion ${claseDia(o.fecha)}`}
                      title={`${fechaCorta(o.fecha)}: ${o.ocupadas} de ${o.total} habitaciones · ${personas(o.personas)}`}
                    >
                      <span className="cal-ocupacion-pct num">
                        {o.porcentaje}
                        <small>%</small>
                      </span>
                      <span className="cal-ocupacion-medidor">
                        <span style={{ width: `${Math.min(100, o.porcentaje)}%` }} />
                      </span>
                      <span className="cal-ocupacion-personas num">{o.personas}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {sinAsignar.length > 0 && (
              <>
                <div className="cal-grupo">
                  <span>Reservas sin habitación asignada</span>
                </div>
                {sinAsignar.map((s) => (
                  <div key={s.tipoId} className="cal-fila" style={{ minHeight: s.renglones * ALTO_BARRA + 10 }}>
                    <div className="cal-rotulo cal-hab">
                      <div className="cal-hab-datos">
                        <span className="cal-hab-tipo-solo">{s.tipo}</span>
                        <span className="cal-estado reservada">
                          <Icono nombre="reserva" tam={12} grosor={1.9} />
                          {s.colocadas.length === 1 ? '1 reserva por tipo' : `${s.colocadas.length} reservas por tipo`}
                        </span>
                      </div>
                    </div>
                    <div className="cal-pista">
                      {fechas.map((f) => (
                        <div key={f} className={`cal-celda ${claseDia(f)}`} />
                      ))}
                      {s.colocadas.map(({ barra, renglon }) => dibujarBarra(barra, renglon))}
                    </div>
                  </div>
                ))}
              </>
            )}

            {plantas.map(([planta, habitaciones]) => (
              <div key={planta}>
                <div className="cal-grupo">
                  <span>{planta}</span>
                </div>
                {habitaciones.map((h) => (
                  <div key={h.id} className="cal-fila">
                    <div className="cal-rotulo cal-hab">
                      <span className="cal-hab-numero">{h.numero}</span>
                      <div className="cal-hab-datos">
                        <span className="cal-hab-tipo cortar">{h.tipo}</span>
                        <span className={`cal-estado ${h.estado_visible}`}>
                          <Icono nombre={ICONO_ESTADO[h.estado_visible]} tam={12} grosor={1.9} />
                          {NOMBRE_ESTADO[h.estado_visible]}
                        </span>
                      </div>
                    </div>
                    <div className="cal-pista">
                      {fechas.map((f) => (
                        <button
                          key={f}
                          type="button"
                          className={`cal-celda cal-celda-libre ${claseDia(f)}`}
                          disabled={f < fechaHoy || h.estado_visible === 'fuera_servicio'}
                          aria-label={`Reservar la habitación ${h.numero} desde el ${fecha(f)}`}
                          onClick={() => gestor.nueva({ habitacionId: h.id, entrada: f })}
                        />
                      ))}
                      {(barrasPorHabitacion.get(h.id) ?? []).map((b) => dibujarBarra(b))}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
        <footer className="cal-leyenda">
          <span>
            <i className="cal-muestra cal-barra-activa" /> Estadía en curso
          </span>
          <span>
            <i className="cal-muestra cal-barra-finalizada" /> Estadía finalizada
          </span>
          <span>
            <i className="cal-muestra cal-barra-reserva" /> Reserva
          </span>
          <span className="cal-leyenda-ayuda">Haga clic en un día libre para reservar esa habitación.</span>
        </footer>
      </div>

      {gestor.elementos}
    </Pagina>
  );
}
