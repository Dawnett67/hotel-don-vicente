import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { NOMBRE_FORMA_PAGO, type FormaPago } from '../../../shared/tipos';
import { api, mensajeDe } from '../../api';
import { useMonedas, useRefrescar } from '../../datos';
import { Icono } from '../../design/Icono';
import { Area, Aviso, Boton, Campo, Cargando, EntradaMonto, Pestanas, Segmentos, Selector, Vacio, useAvisar, useConfirmar } from '../../design/ui';
import { fechaHora, gs, hora, monto as formatoMonto, num } from '../../formato';
import { Pagina, useCaja } from '../../layout/Shell';
import { useSesion } from '../../sesion';
import { CajaCierres } from './CajaCierres';
import { CajaRetiros } from './CajaRetiros';
import { DialogoCierre, DialogoCierreHecho, DialogoMovimiento, DialogoRetiroBanco } from './DialogosCaja';
import { ICONO_FORMA_PAGO } from './EditorPagos';
import { TablaMovimientos } from './TablaMovimientos';
import type { DetalleCaja, EstadoCaja, MovimientoCaja } from './tiposCaja';
import './caja.css';

type Pestana = 'turno' | 'retiros' | 'cierres';
type Filtro = 'todos' | 'ingreso' | 'egreso';

interface Turno {
  id: number;
  nombre: string;
  hora_inicio: string;
  hora_fin: string;
}

/** RF-32 a RF-36: caja del turno y reporte de cierres. */
export function Caja() {
  const consulta = useCaja();
  const estado = consulta.data as EstadoCaja | undefined;
  const [pestana, setPestana] = useState<Pestana>('turno');
  const [movimiento, setMovimiento] = useState<'ingreso' | 'egreso' | null>(null);
  const [retirando, setRetirando] = useState(false);
  const [cerrando, setCerrando] = useState(false);
  const [cerrada, setCerrada] = useState<DetalleCaja | null>(null);

  const abierta = estado?.abierta ?? null;

  return (
    <Pagina
      titulo="Caja"
      subtitulo={
        !estado
          ? undefined
          : abierta
            ? `Turno ${abierta.caja.turno_nombre} · abierta el ${fechaHora(abierta.caja.abierta_en)} por ${abierta.caja.usuario}`
            : 'No hay caja abierta'
      }
      acciones={
        abierta &&
        pestana === 'turno' && (
          <>
            <Boton icono="mas" onClick={() => setMovimiento('ingreso')}>
              Ingreso a caja
            </Boton>
            <Boton icono="menos" onClick={() => setMovimiento('egreso')}>
              Egreso
            </Boton>
            <Boton icono="banco" onClick={() => setRetirando(true)}>
              Retiro para el banco
            </Boton>
            <Boton variante="primario" icono="candado" onClick={() => setCerrando(true)}>
              Cerrar caja
            </Boton>
          </>
        )
      }
    >
      <div className="caja-pestanas">
        <Pestanas<Pestana>
          valor={pestana}
          alCambiar={setPestana}
          opciones={[
            { valor: 'turno', rotulo: 'Turno actual', icono: 'caja' },
            { valor: 'retiros', rotulo: 'Retiros al banco', icono: 'banco' },
            { valor: 'cierres', rotulo: 'Cierres', icono: 'historial' },
          ]}
        />
      </div>

      {pestana === 'cierres' ? (
        <CajaCierres />
      ) : pestana === 'retiros' ? (
        <CajaRetiros />
      ) : consulta.isLoading ? (
        <Cargando />
      ) : consulta.error || !estado ? (
        <Aviso tono="error">No se pudo cargar el estado de la caja.</Aviso>
      ) : abierta ? (
        <TurnoAbierto detalle={abierta} />
      ) : (
        <Apertura estado={estado} />
      )}

      {movimiento && <DialogoMovimiento tipo={movimiento} alCerrar={() => setMovimiento(null)} />}
      {retirando && abierta && <DialogoRetiroBanco detalle={abierta} alCerrar={() => setRetirando(false)} />}
      {cerrando && abierta && (
        <DialogoCierre
          detalle={abierta}
          alCerrar={() => setCerrando(false)}
          alCerrarCaja={(resultado) => {
            setCerrando(false);
            setCerrada(resultado);
          }}
        />
      )}
      {cerrada && <DialogoCierreHecho resultado={cerrada} alCerrar={() => setCerrada(null)} />}
    </Pagina>
  );
}

// ───────────────────────── Apertura (RF-32)

function Apertura({ estado }: { estado: EstadoCaja }) {
  const { usuario } = useSesion();
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const turnos = useQuery({ queryKey: ['turnos', 'activos'], queryFn: () => api.get<Turno[]>('/turnos?activos=1') });
  const extranjeras = (useMonedas().data ?? []).filter((m) => m.activa && !m.es_base);
  const [turno, setTurno] = useState<number | ''>(estado.turno_sugerido?.id ?? '');
  const [inicial, setInicial] = useState<number | null>(null);
  const [otras, setOtras] = useState<Record<string, number | null>>({});
  const [conOtras, setConOtras] = useState(false);
  const [observaciones, setObservaciones] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (turno === '' && estado.turno_sugerido) setTurno(estado.turno_sugerido.id);
  }, [estado.turno_sugerido]); // eslint-disable-line react-hooks/exhaustive-deps

  const abrir = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setGuardando(true);
    try {
      const iniciales: Record<string, number> = { PYG: inicial ?? 0 };
      if (conOtras) for (const [codigo, valor] of Object.entries(otras)) if (valor) iniciales[codigo] = valor;
      await api.post('/caja/abrir', { turno_id: turno || null, iniciales, observaciones });
      await refrescar();
      avisar.exito('Caja abierta');
    } catch (err) {
      setError(mensajeDe(err));
      setGuardando(false);
    }
  };

  const { ultima } = estado;

  return (
    <div className="caja-apertura">
      <form className="panel" onSubmit={abrir}>
        <header className="panel-cabecera">
          <h3>
            <Icono nombre="caja" tam={17} className="suave" />
            Abrir la caja del turno
          </h3>
        </header>
        <div className="panel-cuerpo columna" style={{ gap: 16 }}>
          <p className="suave">Los cobros, las señas y los egresos del turno se registran en esta caja hasta que se cierre.</p>
          <div className="rejilla-2">
            <Campo rotulo="Turno" ayuda={estado.turno_sugerido ? `Por la hora corresponde el turno ${estado.turno_sugerido.nombre}` : undefined}>
              {(id) => (
                <Selector id={id} value={turno} onChange={(e) => setTurno(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">Sin turno</option>
                  {(turnos.data ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nombre} · {t.hora_inicio} a {t.hora_fin}
                    </option>
                  ))}
                </Selector>
              )}
            </Campo>
            <Campo rotulo="Recepcionista responsable">{(id) => <input id={id} className="entrada" value={usuario?.nombre ?? ''} disabled readOnly />}</Campo>
          </div>

          <Campo rotulo="Monto inicial en guaraníes" ayuda="El efectivo que hay en el cajón al empezar el turno.">
            {(id) => (
              <div className="caja-inicial">
                <EntradaMonto id={id} autoFocus valor={inicial} alCambiar={setInicial} placeholder="0" />
                {ultima?.contado != null && (
                  <Boton tam="s" variante="fantasma" icono="historial" onClick={() => setInicial(ultima.contado)}>
                    Usar lo contado en el último cierre ({num(ultima.contado)})
                  </Boton>
                )}
              </div>
            )}
          </Campo>

          {extranjeras.length > 0 &&
            (conOtras ? (
              <div className="columna" style={{ gap: 10 }}>
                <div className="fila-entre">
                  <span className="rotulo">Efectivo inicial en otras monedas</span>
                  <Boton tam="s" variante="fantasma" icono="x" onClick={() => { setConOtras(false); setOtras({}); }}>
                    Quitar
                  </Boton>
                </div>
                <div className="rejilla-3">
                  {extranjeras.map((m) => (
                    <Campo key={m.codigo} rotulo={m.nombre}>
                      {(id) => (
                        <EntradaMonto id={id} valor={otras[m.codigo] ?? null} alCambiar={(v) => setOtras((o) => ({ ...o, [m.codigo]: v }))} prefijo={m.simbolo} decimales={m.decimales} placeholder="0" />
                      )}
                    </Campo>
                  ))}
                </div>
              </div>
            ) : (
              <div>
                <Boton tam="s" variante="fantasma" icono="moneda" onClick={() => setConOtras(true)}>
                  Hay efectivo en otra moneda
                </Boton>
              </div>
            ))}

          <Campo rotulo="Observaciones">{(id) => <Area id={id} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} placeholder="Opcional" style={{ minHeight: 52 }} />}</Campo>
          {error && <Aviso tono="error">{error}</Aviso>}
          <div>
            <Boton type="submit" variante="primario" tam="l" icono="llave" ocupado={guardando}>
              Abrir caja
            </Boton>
          </div>
        </div>
      </form>

      <aside className="panel">
        <header className="panel-cabecera">
          <h3>
            <Icono nombre="historial" tam={17} className="suave" />
            Último cierre
          </h3>
        </header>
        <div className="panel-cuerpo">
          {ultima ? (
            <dl className="datos">
              <dt>Turno</dt>
              <dd>{ultima.turno_nombre}</dd>
              <dt>Recepcionista</dt>
              <dd>{ultima.usuario}</dd>
              <dt>Cerrada</dt>
              <dd>{fechaHora(ultima.cerrada_en)}</dd>
              <dt>Efectivo contado</dt>
              <dd className="num">{gs(ultima.contado)}</dd>
            </dl>
          ) : (
            <span className="tenue">Todavía no se cerró ninguna caja.</span>
          )}
        </div>
      </aside>
    </div>
  );
}

// ───────────────────────── Turno abierto (RF-33)

function TurnoAbierto({ detalle }: { detalle: DetalleCaja }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const confirmar = useConfirmar();
  const monedas = useMonedas().data ?? [];
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const { arqueo, movimientos } = detalle;
  const base = arqueo.efectivo.find((e) => e.moneda === 'PYG');
  const vigentes = movimientos.filter((m) => !m.anulado);
  const visibles = filtro === 'todos' ? movimientos : movimientos.filter((m) => m.tipo === filtro);
  const cruzaDia = movimientos.some((m) => m.fecha.slice(0, 10) !== detalle.caja.abierta_en.slice(0, 10));
  const nombreMoneda = (codigo: string) => monedas.find((m) => m.codigo === codigo)?.nombre ?? codigo;

  const anular = async (m: MovimientoCaja) => {
    const r = await confirmar({
      titulo: 'Anular movimiento',
      mensaje: (
        <>
          {m.tipo === 'ingreso' ? 'Ingreso' : 'Egreso'} de <strong>{gs(m.monto_gs)}</strong> de las {hora(m.fecha)}. Deja de contar en la caja y queda guardado con su motivo.
          {m.estadia_id && ' El saldo de la estadía vuelve a quedar pendiente.'}
        </>
      ),
      conMotivo: 'Motivo de la anulación',
      confirmar: 'Anular movimiento',
      peligro: true,
    });
    if (!r.ok) return;
    try {
      await api.post(`/caja/movimientos/${m.id}/anular`, { motivo: r.motivo });
      await refrescar();
      avisar.exito('Movimiento anulado');
    } catch (e) {
      avisar.error(mensajeDe(e));
    }
  };

  return (
    <>
      <section className="panel caja-resumen">
        <div className="cifras caja-cifras">
          <div className="cifra">
            <div className="rotulo">Efectivo esperado en caja</div>
            <div className="valor">{num(base?.esperado ?? 0)}</div>
            <div className="nota">guaraníes · inicial {num(base?.inicial ?? 0)}</div>
          </div>
          {(Object.keys(NOMBRE_FORMA_PAGO) as FormaPago[]).map((f) => (
            <div className="cifra" key={f}>
              <div className="rotulo">
                <Icono nombre={ICONO_FORMA_PAGO[f]} tam={15} />
                {NOMBRE_FORMA_PAGO[f]}
              </div>
              <div className="valor">{num(arqueo.por_forma_pago[f])}</div>
              <div className="nota">ingresos del turno</div>
            </div>
          ))}
          <div className="cifra">
            <div className="rotulo">Egresos</div>
            <div className="valor">{num(arqueo.egresos_gs)}</div>
            <div className="nota">vueltos, gastos y pagos</div>
          </div>
          <div className="cifra">
            <div className="rotulo">
              <Icono nombre="banco" tam={15} />
              Al banco
            </div>
            <div className="valor">{num(arqueo.retiros_gs)}</div>
            <div className="nota">retirado · no resta de la ganancia</div>
          </div>
        </div>
      </section>

      {arqueo.efectivo.length > 1 && (
        <section className="panel caja-monedas">
          <header className="panel-cabecera">
            <h3>
              <Icono nombre="moneda" tam={17} className="suave" />
              Efectivo esperado por moneda
            </h3>
          </header>
          <table className="tabla tabla-compacta">
            <thead>
              <tr>
                <th>Moneda</th>
                <th className="num">Inicial</th>
                <th className="num">Ingresos</th>
                <th className="num">Egresos</th>
                <th className="num">Esperado</th>
              </tr>
            </thead>
            <tbody>
              {arqueo.efectivo.map((e) => (
                <tr key={e.moneda}>
                  <td style={{ fontWeight: 620 }}>{nombreMoneda(e.moneda)}</td>
                  <td className="num">{formatoMonto(e.inicial, e.moneda)}</td>
                  <td className="num">{formatoMonto(e.ingresos, e.moneda)}</td>
                  <td className="num">{formatoMonto(e.egresos, e.moneda)}</td>
                  <td className="num" style={{ fontWeight: 650 }}>
                    {formatoMonto(e.esperado, e.moneda)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <div className="barra-herramientas">
        <div className="fila" style={{ gap: 10 }}>
          <h3>Movimientos del turno</h3>
          <span className="tenue num">{vigentes.length}</span>
        </div>
        <Segmentos<Filtro>
          valor={filtro}
          alCambiar={setFiltro}
          opciones={[
            { valor: 'todos', rotulo: 'Todos', cuenta: movimientos.length },
            { valor: 'ingreso', rotulo: 'Ingresos', cuenta: movimientos.filter((m) => m.tipo === 'ingreso').length },
            { valor: 'egreso', rotulo: 'Egresos', cuenta: movimientos.filter((m) => m.tipo === 'egreso').length },
          ]}
        />
      </div>
      <section className="panel">
        {visibles.length === 0 ? (
          <Vacio icono="caja" titulo={movimientos.length === 0 ? 'Todavía no hay movimientos' : 'Sin movimientos de ese tipo'}>
            {movimientos.length === 0 ? 'Aquí aparecen los cobros, las señas, los vueltos y los egresos del turno.' : undefined}
          </Vacio>
        ) : (
          <TablaMovimientos movimientos={visibles} alAnular={anular} conFecha={cruzaDia} />
        )}
      </section>
    </>
  );
}
