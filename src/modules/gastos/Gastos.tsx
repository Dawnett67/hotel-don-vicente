import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { NOMBRE_FORMA_PAGO, type FormaPago } from '../../../shared/tipos';
import { api, consulta, mensajeDe } from '../../api';
import { useConfig, useRefrescar } from '../../datos';
import { Icono } from '../../design/Icono';
import {
  Aviso,
  Boton,
  Campo,
  CampoTexto,
  Cargando,
  Dialogo,
  Entrada,
  EntradaMonto,
  Etiqueta,
  Interruptor,
  Panel,
  Pestanas,
  Segmentos,
  Selector,
  Vacio,
  useAvisar,
  useConfirmar,
} from '../../design/ui';
import { exportarPdf } from '../../escritorio';
import { fecha as fechaNumerica, fechaCorta, gs, hoy, mesLargo, nombreMesCorto, num } from '../../formato';
import { Pagina, useCaja } from '../../layout/Shell';
import { ICONO_FORMA_PAGO } from '../caja/EditorPagos';
import './gas.css';

interface Gasto {
  id: number;
  fecha: string;
  categoria_id: number;
  categoria: string;
  monto: number;
  descripcion: string;
  proveedor: string | null;
  forma_pago: FormaPago;
  de_caja: number;
  movimiento_id: number | null;
  usuario: string;
  anulado: number;
  anulado_motivo: string | null;
  anulado_por_nombre: string | null;
}

interface Categoria {
  id: number;
  nombre: string;
  activo: number;
}

interface Resumen {
  mes: string;
  mes_anterior: string;
  total: number;
  total_anterior: number;
  cantidad: number;
  variacion_pct: number | null;
  categorias: { categoria_id: number; categoria: string; total: number; cantidad: number; anterior: number; porcentaje: number; variacion_pct: number | null }[];
  ultimos_meses: { mes: string; total: number }[];
}

const FORMAS: FormaPago[] = ['efectivo', 'transferencia', 'qr', 'tarjeta'];

const mesActual = () => hoy().slice(0, 7);

function sumarMes(mes: string, cuantos: number): string {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) + cuantos;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

function ultimoDia(mes: string): string {
  const [a, m] = mes.split('-').map(Number);
  return `${mes}-${String(new Date(a, m, 0).getDate()).padStart(2, '0')}`;
}

/** 'diciembre de 2026' → 'Diciembre de 2026' */
const mesTitulo = (mes: string) => mesLargo(mes).replace(/^./, (l) => l.toUpperCase());

/** 21620800 → '21,6 M' · 792000 → '792 mil' */
function compacto(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString('es-PY', { maximumFractionDigits: 1 })} M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)} mil`;
  return String(n);
}

function useCategorias() {
  return useQuery({ queryKey: ['categorias-gasto'], queryFn: () => api.get<Categoria[]>('/categorias-gasto'), staleTime: 60_000 });
}

function NavegadorMes({ mes, alCambiar }: { mes: string; alCambiar: (m: string) => void }) {
  const actual = mesActual();
  return (
    <div className="gas-mes">
      <Boton variante="fantasma" soloIcono icono="chevron-izq" title="Mes anterior" onClick={() => alCambiar(sumarMes(mes, -1))} />
      <span className="gas-mes-nombre">{mesTitulo(mes)}</span>
      <Boton variante="fantasma" soloIcono icono="chevron-der" title="Mes siguiente" disabled={mes >= actual} onClick={() => alCambiar(sumarMes(mes, 1))} />
      {mes !== actual && (
        <Boton tam="s" variante="fantasma" onClick={() => alCambiar(actual)}>
          Volver a este mes
        </Boton>
      )}
    </div>
  );
}

/**
 * Variación contra el mes anterior. En gastos, subir es lo desfavorable:
 * por eso la suba va en ámbar y la baja en verde, siempre con signo e icono.
 */
function Variacion({ pct }: { pct: number | null }) {
  if (pct == null) return <span className="tenue">Sin gasto antes</span>;
  if (pct === 0) return <Etiqueta>Igual</Etiqueta>;
  return (
    <Etiqueta tono={pct > 0 ? 'ambar' : 'verde'} icono={pct > 0 ? 'chevron-arriba' : 'chevron-abajo'}>
      {pct > 0 ? '+' : '−'}
      {Math.abs(pct)} %
    </Etiqueta>
  );
}

/** RF-42 y RF-43: registro de gastos y reporte mensual por categoría. */
export function Gastos() {
  const [pestana, setPestana] = useState<'lista' | 'reporte'>('lista');
  const [mes, setMes] = useState(mesActual());
  const [editando, setEditando] = useState<Gasto | 'nuevo' | null>(null);

  return (
    <Pagina
      titulo="Gastos"
      subtitulo="Gastos del hotel por fecha y categoría"
      acciones={
        <span className="no-imprimir">
          <Boton variante="primario" icono="mas" onClick={() => setEditando('nuevo')}>
            Registrar gasto
          </Boton>
        </span>
      }
    >
      <div className="gas-pestanas no-imprimir">
        <Pestanas
          valor={pestana}
          alCambiar={setPestana}
          opciones={[
            { valor: 'lista', rotulo: 'Gastos', icono: 'lista' },
            { valor: 'reporte', rotulo: 'Reporte mensual', icono: 'analisis' },
          ]}
        />
      </div>
      {pestana === 'lista' ? <Lista mes={mes} alCambiarMes={setMes} alEditar={setEditando} /> : <Reporte mes={mes} alCambiarMes={setMes} />}
      {editando && <DialogoGasto gasto={editando === 'nuevo' ? null : editando} alCerrar={() => setEditando(null)} />}
    </Pagina>
  );
}

// ───────────────────────── Lista del mes

function Lista({ mes, alCambiarMes, alEditar }: { mes: string; alCambiarMes: (m: string) => void; alEditar: (g: Gasto | 'nuevo') => void }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const confirmar = useConfirmar();
  const categorias = useCategorias();
  const [categoria, setCategoria] = useState('');
  const [verAnulados, setVerAnulados] = useState(false);
  const [avisoCaja, setAvisoCaja] = useState('');
  const gastos = useQuery({
    queryKey: ['gastos', mes, categoria],
    queryFn: () => api.get<Gasto[]>(`/gastos${consulta({ desde: `${mes}-01`, hasta: ultimoDia(mes), categoria_id: categoria })}`),
    placeholderData: (previo) => previo,
  });

  const todos = gastos.data ?? [];
  const vigentes = todos.filter((g) => !g.anulado);
  const anulados = todos.length - vigentes.length;
  const visibles = verAnulados ? todos : vigentes;
  const total = vigentes.reduce((s, g) => s + g.monto, 0);

  const anular = async (g: Gasto) => {
    const r = await confirmar({
      titulo: 'Anular gasto',
      mensaje: (
        <>
          {g.descripcion} · {gs(g.monto)} del {fechaNumerica(g.fecha)}. El gasto queda guardado como anulado y deja de contar en los reportes.
          {!!g.de_caja && ' Si la caja en la que se pagó sigue abierta, también se anula su egreso.'}
        </>
      ),
      conMotivo: true,
      confirmar: 'Anular gasto',
      peligro: true,
    });
    if (!r.ok) return;
    try {
      const respuesta = await api.post<{ aviso: string | null }>(`/gastos/${g.id}/anular`, { motivo: r.motivo });
      await refrescar();
      if (respuesta.aviso) setAvisoCaja(respuesta.aviso);
      else avisar.exito('Gasto anulado');
    } catch (e) {
      avisar.error(mensajeDe(e));
    }
  };

  return (
    <>
      <div className="barra-herramientas">
        <NavegadorMes mes={mes} alCambiar={alCambiarMes} />
        <div className="gas-filtros">
          {anulados > 0 && (
            <Interruptor activo={verAnulados} alCambiar={setVerAnulados}>
              Mostrar anulados ({anulados})
            </Interruptor>
          )}
          <Selector value={categoria} onChange={(e) => setCategoria(e.target.value)} style={{ width: 210 }} aria-label="Categoría">
            <option value="">Todas las categorías</option>
            {(categorias.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </Selector>
        </div>
      </div>

      <section className="panel">
        {gastos.isLoading ? (
          <Cargando />
        ) : gastos.error ? (
          <div className="panel-cuerpo">
            <Aviso tono="error">{mensajeDe(gastos.error)}</Aviso>
          </div>
        ) : visibles.length === 0 ? (
          <Vacio
            icono="gastos"
            titulo={`Sin gastos en ${mesLargo(mes)}`}
            accion={
              <Boton variante="primario" icono="mas" onClick={() => alEditar('nuevo')}>
                Registrar gasto
              </Boton>
            }
          >
            {categoria ? 'No hay gastos de esa categoría en el mes.' : 'Todavía no se registró ningún gasto en este mes.'}
          </Vacio>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Categoría</th>
                <th>Descripción</th>
                <th>Forma de pago</th>
                <th>Registró</th>
                <th className="num">Monto</th>
                <th className="acciones">
                  <span className="solo-lectores">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((g) => (
                <tr key={g.id} className={g.anulado ? 'gas-anulado' : ''}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fechaCorta(g.fecha)}</td>
                  <td>{g.categoria}</td>
                  <td>
                    <div className="gas-descripcion">{g.descripcion}</div>
                    {g.proveedor && <div className="gas-sub">{g.proveedor}</div>}
                    {!!g.anulado && (
                      <div className="gas-sub">
                        Anulado{g.anulado_por_nombre ? ` por ${g.anulado_por_nombre}` : ''}: {g.anulado_motivo}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className="gas-pago">
                      <Icono nombre={ICONO_FORMA_PAGO[g.forma_pago]} tam={16} className="suave" />
                      {NOMBRE_FORMA_PAGO[g.forma_pago]}
                      {!!g.de_caja && <Etiqueta contorno>De la caja</Etiqueta>}
                    </span>
                  </td>
                  <td className="suave">{g.usuario}</td>
                  <td className="num gas-monto">{num(g.monto)}</td>
                  <td className="acciones">
                    {g.anulado ? (
                      <Etiqueta tono="rojo">Anulado</Etiqueta>
                    ) : (
                      <>
                        <Boton tam="s" icono="editar" onClick={() => alEditar(g)}>
                          Editar
                        </Boton>{' '}
                        <Boton variante="fantasma" tam="s" soloIcono icono="x-circulo" title="Anular gasto" onClick={() => anular(g)} />
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={5}>
                  Total de {mesLargo(mes)} · {vigentes.length === 1 ? '1 gasto' : `${vigentes.length} gastos`}
                </td>
                <td className="num">{gs(total)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        )}
      </section>

      {avisoCaja && (
        <Dialogo
          titulo="Gasto anulado"
          alCerrar={() => setAvisoCaja('')}
          pie={
            <Boton variante="primario" icono="check" onClick={() => setAvisoCaja('')}>
              Entendido
            </Boton>
          }
        >
          <Aviso tono="alerta">{avisoCaja}</Aviso>
        </Dialogo>
      )}
    </>
  );
}

// ───────────────────────── Reporte mensual por categoría (RF-43)

function Reporte({ mes, alCambiarMes }: { mes: string; alCambiarMes: (m: string) => void }) {
  const config = useConfig();
  const resumen = useQuery({
    queryKey: ['gastos', 'resumen', mes],
    queryFn: () => api.get<Resumen>(`/gastos/resumen${consulta({ mes })}`),
    placeholderData: (previo) => previo,
  });
  const r = resumen.data;

  if (resumen.isLoading) return <Cargando />;
  if (resumen.error || !r) return <Aviso tono="error">{mensajeDe(resumen.error)}</Aviso>;

  const maximo = Math.max(1, ...r.categorias.flatMap((c) => [c.total, c.anterior]));
  const maximoMes = Math.max(1, ...r.ultimos_meses.map((m) => m.total));
  const diferencia = r.total - r.total_anterior;

  return (
    <>
      <div className="solo-impresion gas-titulo-impresion">
        <h2>Reporte mensual de gastos · {mesLargo(mes)}</h2>
        <p className="suave">{config.data?.hotel.nombre}</p>
      </div>

      <div className="barra-herramientas no-imprimir">
        <NavegadorMes mes={mes} alCambiar={alCambiarMes} />
        <Boton icono="descargar" onClick={() => exportarPdf(`Gastos ${mesLargo(mes)}`)}>
          Exportar PDF
        </Boton>
      </div>

      <section className="panel gas-cifras">
        <div className="cifras">
          <div className="cifra">
            <div className="rotulo">Total de {mesLargo(mes)}</div>
            <div className="valor">
              <small style={{ marginLeft: 0, marginRight: 4 }}>Gs.</small>
              {num(r.total)}
            </div>
            <div className="nota">{r.cantidad === 1 ? '1 gasto registrado' : `${r.cantidad} gastos registrados`}</div>
          </div>
          <div className="cifra">
            <div className="rotulo">Mes anterior</div>
            <div className="valor">
              <small style={{ marginLeft: 0, marginRight: 4 }}>Gs.</small>
              {num(r.total_anterior)}
            </div>
            <div className="nota">{mesLargo(r.mes_anterior)}</div>
          </div>
          <div className="cifra">
            <div className="rotulo">Diferencia</div>
            <div className="valor">
              {r.total_anterior === 0 && r.total === 0 ? (
                '—'
              ) : (
                <>
                  <small style={{ marginLeft: 0, marginRight: 4 }}>Gs.</small>
                  {diferencia > 0 ? '+' : diferencia < 0 ? '−' : ''}
                  {num(Math.abs(diferencia))}
                </>
              )}
            </div>
            <div className="nota fila" style={{ gap: 6 }}>
              <Variacion pct={r.variacion_pct} />
              {r.variacion_pct != null && <span>contra {mesLargo(r.mes_anterior)}</span>}
            </div>
          </div>
          <div className="cifra">
            <div className="rotulo">Mayor categoría</div>
            <div className="valor" style={{ fontSize: 22 }}>
              {r.categorias[0]?.total ? r.categorias[0].categoria : '—'}
            </div>
            <div className="nota">{r.categorias[0]?.total ? `${r.categorias[0].porcentaje} % del total del mes` : 'sin gastos en el mes'}</div>
          </div>
        </div>
      </section>

      <div className="gas-reporte">
        <Panel
          titulo="Por categoría"
          icono="gastos"
          sinRelleno
          acciones={
            <div className="gas-leyenda">
              <span>
                <i className="gas-muestra" />
                {mesTitulo(mes)}
              </span>
              <span>
                <i className="gas-muestra gas-previo" />
                {mesTitulo(r.mes_anterior)}
              </span>
            </div>
          }
        >
          {r.categorias.length === 0 ? (
            <Vacio icono="gastos" titulo={`Sin gastos en ${mesLargo(mes)}`}>
              Tampoco hubo gastos en {mesLargo(r.mes_anterior)}.
            </Vacio>
          ) : (
            <>
              <ul className="gas-categorias">
                {r.categorias.map((c) => (
                  <li
                    className="gas-categoria"
                    key={c.categoria_id}
                    title={`${c.categoria}: ${gs(c.total)} en ${mesLargo(mes)} · ${gs(c.anterior)} en ${mesLargo(r.mes_anterior)}`}
                  >
                    <div>
                      <div className="gas-categoria-nombre">{c.categoria}</div>
                      <div className="gas-sub">{c.cantidad === 1 ? '1 gasto' : `${c.cantidad} gastos`}</div>
                    </div>
                    <div className="gas-barras" aria-hidden="true">
                      <div className={`gas-barra ${c.total === 0 ? 'gas-cero' : ''}`} style={{ width: `${(c.total / maximo) * 100}%` }} />
                      <div className={`gas-barra gas-previo ${c.anterior === 0 ? 'gas-cero' : ''}`} style={{ width: `${(c.anterior / maximo) * 100}%` }} />
                    </div>
                    <div className="gas-valor">
                      <strong>{gs(c.total)}</strong>
                      <span>{c.porcentaje} % del total</span>
                    </div>
                    <div className="gas-comparacion">
                      <Variacion pct={c.variacion_pct} />
                      <span>antes {num(c.anterior)}</span>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="gas-total-fila">
                <span>Total</span>
                <span />
                <span className="num derecha">{gs(r.total)}</span>
                <span className="num derecha suave">antes {num(r.total_anterior)}</span>
              </div>
            </>
          )}
        </Panel>

        <Panel titulo="Últimos seis meses" icono="tendencia" sinRelleno>
          <div className="gas-meses">
            {r.ultimos_meses.map((m) => {
              const actual = m.mes === mes;
              return (
                <button
                  key={m.mes}
                  type="button"
                  className={`gas-columna ${actual ? 'gas-actual' : ''}`}
                  title={`${mesLargo(m.mes)}: ${gs(m.total)}`}
                  aria-label={`${mesLargo(m.mes)}: ${gs(m.total)}`}
                  onClick={() => alCambiarMes(m.mes)}
                >
                  <i style={{ height: `${(m.total / maximoMes) * 100}%` }} />
                </button>
              );
            })}
          </div>
          <div className="gas-meses-rotulos">
            {r.ultimos_meses.map((m) => (
              <span key={m.mes} className={m.mes === mes ? 'gas-actual' : ''}>
                {nombreMesCorto(Number(m.mes.slice(5)))}
                <small>{m.total > 0 ? compacto(m.total) : '—'}</small>
              </span>
            ))}
          </div>
        </Panel>
      </div>
    </>
  );
}

// ───────────────────────── Alta y edición

function DialogoGasto({ gasto, alCerrar }: { gasto: Gasto | null; alCerrar: () => void }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const categorias = useCategorias();
  const caja = useCaja();
  const cajaAbierta = caja.data?.abierta?.caja;
  const [fecha, setFecha] = useState(gasto?.fecha ?? hoy());
  const [categoria, setCategoria] = useState(gasto ? String(gasto.categoria_id) : '');
  const [monto, setMonto] = useState<number | null>(gasto?.monto ?? null);
  const [descripcion, setDescripcion] = useState(gasto?.descripcion ?? '');
  const [proveedor, setProveedor] = useState(gasto?.proveedor ?? '');
  const [forma, setForma] = useState<FormaPago>(gasto?.forma_pago ?? 'efectivo');
  const [deCaja, setDeCaja] = useState(false);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState('');

  const fijo = !!gasto?.de_caja;
  const puedeDeCaja = !gasto && forma === 'efectivo' && fecha === hoy() && !!cajaAbierta;
  const opciones = (categorias.data ?? []).filter((c) => c.activo || c.id === gasto?.categoria_id);

  const guardar = async () => {
    setError('');
    setGuardando(true);
    const cuerpo = { fecha, categoria_id: Number(categoria), monto, descripcion, proveedor: proveedor || null, forma_pago: forma };
    try {
      let avisoServidor: string | null = null;
      if (gasto) {
        avisoServidor = (await api.put<{ aviso: string | null }>(`/gastos/${gasto.id}`, cuerpo)).aviso;
      } else {
        await api.post('/gastos', { ...cuerpo, de_caja: deCaja && puedeDeCaja });
      }
      await refrescar();
      if (avisoServidor) {
        // La caja de ese turno ya se cerró: hay que decirlo antes de cerrar el diálogo.
        setAviso(avisoServidor);
        setGuardando(false);
        return;
      }
      avisar.exito(gasto ? 'Gasto actualizado' : 'Gasto registrado');
      alCerrar();
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  if (aviso) {
    return (
      <Dialogo
        titulo="Gasto actualizado"
        alCerrar={alCerrar}
        pie={
          <Boton variante="primario" icono="check" onClick={alCerrar}>
            Entendido
          </Boton>
        }
      >
        <Aviso tono="alerta">{aviso}</Aviso>
      </Dialogo>
    );
  }

  return (
    <Dialogo
      titulo={gasto ? 'Editar gasto' : 'Registrar gasto'}
      ancho="ancho"
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={guardando} disabled={!categoria || !monto || !descripcion.trim() || !fecha}>
            {gasto ? 'Guardar cambios' : 'Registrar gasto'}
          </Boton>
        </>
      }
    >
      <div className="rejilla-2">
        {fijo && (
          <Aviso tono="info" className="ocupa-todo">
            Este gasto se pagó con efectivo de la caja. Si corrige el monto, también se corrige el egreso de la caja mientras ese turno siga abierto.
          </Aviso>
        )}
        <CampoTexto rotulo="Descripción" valor={descripcion} alCambiar={setDescripcion} autoFocus className="ocupa-todo" placeholder="Qué se pagó" />
        <Campo rotulo="Categoría">
          {(id) => (
            <Selector id={id} value={categoria} onChange={(e) => setCategoria(e.target.value)}>
              <option value="">Elegir categoría</option>
              {opciones.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </Selector>
          )}
        </Campo>
        <Campo rotulo="Monto">
          <EntradaMonto valor={monto} alCambiar={setMonto} placeholder="0" />
        </Campo>
        <Campo rotulo="Fecha">{(id) => <Entrada id={id} type="date" max={hoy()} value={fecha} onChange={(e) => setFecha(e.target.value)} />}</Campo>
        <CampoTexto rotulo="Proveedor (opcional)" valor={proveedor} alCambiar={setProveedor} />
        <Campo rotulo="Forma de pago" className="ocupa-todo">
          {fijo ? (
            <span className="gas-pago" style={{ height: 'var(--alto-control)' }}>
              <Icono nombre="dinero" tam={16} className="suave" />
              Efectivo <Etiqueta contorno>De la caja</Etiqueta>
            </span>
          ) : (
            <div>
              <Segmentos<FormaPago> valor={forma} alCambiar={setForma} opciones={FORMAS.map((f) => ({ valor: f, rotulo: NOMBRE_FORMA_PAGO[f], icono: ICONO_FORMA_PAGO[f] }))} />
            </div>
          )}
        </Campo>
        {!gasto && forma === 'efectivo' && (
          <div className="ocupa-todo columna" style={{ gap: 6 }}>
            <Interruptor activo={deCaja && puedeDeCaja} alCambiar={setDeCaja} disabled={!puedeDeCaja}>
              Se pagó con efectivo de la caja del turno
            </Interruptor>
            <span className="gas-sub">
              {!cajaAbierta
                ? 'No hay caja abierta: el gasto se registra sin mover la caja.'
                : fecha !== hoy()
                  ? 'Solo un gasto con fecha de hoy puede salir de la caja abierta.'
                  : `Queda como egreso en la caja abierta (${cajaAbierta.turno_nombre}), para que el arqueo cierre.`}
            </span>
          </div>
        )}
        {error && (
          <Aviso tono="error" className="ocupa-todo">
            {error}
          </Aviso>
        )}
      </div>
    </Dialogo>
  );
}
