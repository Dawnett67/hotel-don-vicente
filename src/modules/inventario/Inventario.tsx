import { useQuery } from '@tanstack/react-query';
import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api, mensajeDe } from '../../api';
import { useRefrescar } from '../../datos';
import { Icono, type NombreIcono } from '../../design/Icono';
import {
  Aviso,
  Boton,
  Cajon,
  Campo,
  CampoTexto,
  Cargando,
  Dialogo,
  Entrada,
  EntradaMonto,
  Etiqueta,
  Interruptor,
  Segmentos,
  Vacio,
  useAvisar,
  useConfirmar,
} from '../../design/ui';
import { fechaCorta, fechaHoraCorta, gs, num } from '../../formato';
import { Pagina } from '../../layout/Shell';
import './inv.css';

interface Articulo {
  id: number;
  nombre: string;
  categoria: string;
  unidad: string;
  stock_minimo: number;
  activo: number;
  stock: number;
  bajo_minimo: boolean;
  producto: string | null;
  ultimo_costo: number | null;
  ultimo_movimiento: string | null;
}

interface Movimiento {
  id: number;
  tipo: 'entrada' | 'salida' | 'ajuste';
  cantidad: number;
  costo_unitario: number | null;
  motivo: string | null;
  fecha: string;
  cargo_id: number | null;
  anulado: number;
  anulado_motivo: string | null;
  usuario: string | null;
  anulado_por: string | null;
  estadia_id: number | null;
  habitacion: string | null;
}

type TipoMovimiento = Movimiento['tipo'];

const CATEGORIAS = ['Frigobar', 'Amenities', 'Limpieza', 'Blancos', 'Otros'];
const UNIDADES = ['unidad', 'rollo', 'litro', 'paquete', 'caja', 'kg', 'bidón'];
const MOTIVOS_SALIDA = ['Uso de la semana en habitaciones', 'Reposición de frigobares', 'Uso interno', 'Producto vencido', 'Roto o dañado', 'Cortesía de la casa'];

const ICONO_CATEGORIA: Record<string, NombreIcono> = { Frigobar: 'botella', Limpieza: 'limpieza', Amenities: 'cama' };

const cantidad = (n: number) => new Intl.NumberFormat('es-PY', { maximumFractionDigits: 3 }).format(n);

/** 'unidad' → 'unidades', 'rollo' → 'rollos'. Las abreviaturas (kg, ml) quedan igual. */
function unidades(n: number, unidad: string): string {
  if (n === 1 || !/[aeiouáéíóú]/i.test(unidad)) return unidad;
  return /[aeiouáéíóú]$/i.test(unidad) ? `${unidad}s` : `${unidad.replace(/ó(?=n$)/, 'o')}es`;
}

const conUnidad = (n: number, unidad: string) => `${cantidad(n)} ${unidades(n, unidad)}`;

function Estado({ a }: { a: Articulo }) {
  if (!a.activo) return <Etiqueta>Dado de baja</Etiqueta>;
  if (a.stock <= 0)
    return (
      <Etiqueta tono="rojo" icono="x-circulo">
        Sin stock
      </Etiqueta>
    );
  if (a.bajo_minimo)
    return (
      <Etiqueta tono="ambar" icono="alerta">
        Reponer
      </Etiqueta>
    );
  return <span className="inv-en-orden">En orden</span>;
}

function useArticulos() {
  return useQuery({ queryKey: ['articulos'], queryFn: () => api.get<Articulo[]>('/articulos') });
}

/** RF-41: mercaderías de uso del hotel con entradas, salidas y stock. */
export function Inventario() {
  const consulta = useArticulos();
  const [categoria, setCategoria] = useState('todas');
  const [texto, setTexto] = useState('');
  const [soloReponer, setSoloReponer] = useState(false);
  const [verBajas, setVerBajas] = useState(false);
  const [editando, setEditando] = useState<Articulo | 'nuevo' | null>(null);
  const [moviendo, setMoviendo] = useState<{ id: number; tipo: TipoMovimiento } | null>(null);
  const [abierto, setAbierto] = useState<number | null>(null);

  const todos = consulta.data ?? [];
  const activos = todos.filter((a) => a.activo);
  const categorias = useMemo(() => [...new Set(todos.filter((a) => a.activo).map((a) => a.categoria))].sort(), [todos]);
  const porReponer = activos.filter((a) => a.bajo_minimo && a.stock > 0).length;
  const sinStock = activos.filter((a) => a.stock <= 0).length;
  const conCosto = activos.filter((a) => a.ultimo_costo != null);
  const valor = conCosto.reduce((s, a) => s + a.stock * (a.ultimo_costo ?? 0), 0);

  const visibles = todos.filter(
    (a) =>
      (verBajas || !!a.activo) &&
      (categoria === 'todas' || a.categoria === categoria) &&
      (!soloReponer || (!!a.activo && (a.bajo_minimo || a.stock <= 0))) &&
      (!texto.trim() || a.nombre.toLowerCase().includes(texto.trim().toLowerCase())),
  );
  const grupos = useMemo(() => {
    const mapa = new Map<string, Articulo[]>();
    for (const a of visibles) mapa.set(a.categoria, [...(mapa.get(a.categoria) ?? []), a]);
    return [...mapa.entries()];
  }, [visibles]);

  const seleccionado = todos.find((a) => a.id === abierto) ?? null;
  const enMovimiento = todos.find((a) => a.id === moviendo?.id) ?? null;

  if (consulta.isLoading) return <Cargando />;
  if (consulta.error) {
    return (
      <Pagina titulo="Inventario">
        <Aviso tono="error">{mensajeDe(consulta.error)}</Aviso>
      </Pagina>
    );
  }

  return (
    <Pagina
      titulo="Inventario"
      subtitulo="Mercaderías de uso del hotel: frigobar, amenities y limpieza"
      acciones={
        <Boton variante="primario" icono="mas" onClick={() => setEditando('nuevo')}>
          Nuevo artículo
        </Boton>
      }
    >
      <section className="panel inv-cifras">
        <div className="cifras">
          <div className="cifra">
            <div className="rotulo">Artículos</div>
            <div className="valor">{activos.length}</div>
            <div className="nota">en {categorias.length === 1 ? '1 categoría' : `${categorias.length} categorías`}</div>
          </div>
          <div className="cifra">
            <div className="rotulo">Para reponer</div>
            <div className="valor">{porReponer}</div>
            <div className="nota">en el mínimo o por debajo</div>
          </div>
          <div className="cifra">
            <div className="rotulo">Sin stock</div>
            <div className="valor">{sinStock}</div>
            <div className="nota">{sinStock === 0 ? 'ningún artículo agotado' : sinStock === 1 ? 'artículo agotado' : 'artículos agotados'}</div>
          </div>
          <div className="cifra">
            <div className="rotulo">Valor del stock</div>
            <div className="valor">
              {conCosto.length > 0 ? (
                <>
                  <small style={{ marginLeft: 0, marginRight: 4 }}>Gs.</small>
                  {num(valor)}
                </>
              ) : (
                '—'
              )}
            </div>
            <div className="nota">según el último costo de compra</div>
          </div>
        </div>
      </section>

      <div className="barra-herramientas">
        <Segmentos
          valor={categoria}
          alCambiar={setCategoria}
          opciones={[
            { valor: 'todas', rotulo: 'Todas', cuenta: activos.length },
            ...categorias.map((c) => ({ valor: c, rotulo: c, cuenta: activos.filter((a) => a.categoria === c).length })),
          ]}
        />
        <div className="inv-filtros">
          <Interruptor activo={soloReponer} alCambiar={setSoloReponer}>
            Solo para reponer
          </Interruptor>
          <Interruptor activo={verBajas} alCambiar={setVerBajas}>
            Ver dados de baja
          </Interruptor>
          <div className="con-prefijo icono inv-buscar">
            <span className="prefijo">
              <Icono nombre="buscar" tam={16} />
            </span>
            <Entrada value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar artículo" aria-label="Buscar artículo" />
          </div>
        </div>
      </div>

      <section className="panel">
        {visibles.length === 0 ? (
          <Vacio
            icono="inventario"
            titulo={todos.length === 0 ? 'Todavía no hay artículos' : 'Ningún artículo coincide con el filtro'}
            accion={
              todos.length === 0 ? (
                <Boton variante="primario" icono="mas" onClick={() => setEditando('nuevo')}>
                  Nuevo artículo
                </Boton>
              ) : undefined
            }
          >
            {todos.length === 0 ? 'Cargue los artículos de limpieza, amenities y frigobar para llevar su stock.' : 'Cambie la categoría o quite el filtro de reposición.'}
          </Vacio>
        ) : (
          <table className="tabla inv-tabla">
            <thead>
              <tr>
                <th>Artículo</th>
                <th className="num">Stock</th>
                <th className="num">Mínimo</th>
                <th>Estado</th>
                <th>Último movimiento</th>
                <th className="acciones">
                  <span className="solo-lectores">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {grupos.map(([nombre, articulos]) => (
                <Fragment key={nombre}>
                  <tr className="inv-grupo">
                    <td colSpan={6}>
                      <div className="inv-grupo-titulo">
                        <Icono nombre={ICONO_CATEGORIA[nombre] ?? 'inventario'} tam={15} className="suave" />
                        <span className="seccion-titulo">{nombre}</span>
                        <span className="tenue">{articulos.length === 1 ? '1 artículo' : `${articulos.length} artículos`}</span>
                      </div>
                    </td>
                  </tr>
                  {articulos.map((a) => (
                    <tr key={a.id} className={`clic ${a.activo ? '' : 'inactivo'}`} onClick={() => setAbierto(a.id)}>
                      <td>
                        <div className="inv-nombre">{a.nombre}</div>
                      </td>
                      <td className="num">
                        <span className={`inv-stock ${a.activo && a.stock <= 0 ? 'inv-cero' : a.activo && a.bajo_minimo ? 'inv-bajo' : ''}`}>{cantidad(a.stock)}</span>
                        <span className="inv-unidad">{unidades(a.stock, a.unidad)}</span>
                      </td>
                      <td className="num suave">{cantidad(a.stock_minimo)}</td>
                      <td>
                        <Estado a={a} />
                      </td>
                      <td className="suave">{a.ultimo_movimiento ? fechaCorta(a.ultimo_movimiento) : '—'}</td>
                      <td className="acciones" onClick={(e) => e.stopPropagation()}>
                        {!!a.activo && (
                          <div className="fila" style={{ justifyContent: 'flex-end', gap: 6 }}>
                            <Boton tam="s" icono="mas" onClick={() => setMoviendo({ id: a.id, tipo: 'entrada' })}>
                              Entrada
                            </Boton>
                            <Boton tam="s" icono="menos" disabled={a.stock <= 0} onClick={() => setMoviendo({ id: a.id, tipo: 'salida' })}>
                              Salida
                            </Boton>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {seleccionado && (
        <CajonArticulo
          articulo={seleccionado}
          alCerrar={() => setAbierto(null)}
          alMover={(tipo) => setMoviendo({ id: seleccionado.id, tipo })}
          alEditar={() => setEditando(seleccionado)}
        />
      )}
      {editando && <DialogoArticulo articulo={editando === 'nuevo' ? null : editando} categorias={categorias} alCerrar={() => setEditando(null)} />}
      {moviendo && enMovimiento && <DialogoMovimiento articulo={enMovimiento} tipoInicial={moviendo.tipo} alCerrar={() => setMoviendo(null)} />}
    </Pagina>
  );
}

// ───────────────────────── Panel lateral: ficha e historial

const NOMBRE_TIPO: Record<TipoMovimiento, string> = { entrada: 'Entrada', salida: 'Salida', ajuste: 'Ajuste' };

function CajonArticulo({ articulo: a, alCerrar, alMover, alEditar }: { articulo: Articulo; alCerrar: () => void; alMover: (t: TipoMovimiento) => void; alEditar: () => void }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const confirmar = useConfirmar();
  const movimientos = useQuery({
    queryKey: ['articulos', a.id, 'movimientos'],
    queryFn: () => api.get<Movimiento[]>(`/articulos/${a.id}/movimientos`),
  });

  const anular = async (m: Movimiento) => {
    const r = await confirmar({
      titulo: 'Anular movimiento',
      mensaje: `${NOMBRE_TIPO[m.tipo]} de ${conUnidad(Math.abs(m.cantidad), a.unidad)} del ${fechaHoraCorta(m.fecha)}. El movimiento queda guardado como anulado y deja de contar en el stock.`,
      conMotivo: true,
      confirmar: 'Anular movimiento',
      peligro: true,
    });
    if (!r.ok) return;
    try {
      await api.post(`/stock/movimientos/${m.id}/anular`, { motivo: r.motivo });
      await refrescar();
      avisar.exito('Movimiento anulado');
    } catch (e) {
      avisar.error(mensajeDe(e));
    }
  };

  return (
    <Cajon titulo={a.nombre} descripcion={`${a.categoria} · se mide por ${a.unidad}`} ancho="ancho" alCerrar={alCerrar}>
      <div className="columna" style={{ gap: 18 }}>
        <div className="inv-resumen">
          <div>
            <div className="rotulo">Stock actual</div>
            <div className="valor">
              {cantidad(a.stock)}
              <small>{unidades(a.stock, a.unidad)}</small>
            </div>
          </div>
          <div>
            <div className="rotulo">Stock mínimo</div>
            <div className="valor">{cantidad(a.stock_minimo)}</div>
          </div>
          <div>
            <div className="rotulo">Último costo</div>
            <div className="valor">
              {a.ultimo_costo != null ? (
                <>
                  <small style={{ marginLeft: 0, marginRight: 4 }}>Gs.</small>
                  {num(a.ultimo_costo)}
                </>
              ) : (
                '—'
              )}
            </div>
          </div>
        </div>

        {!a.activo ? (
          <Aviso>Este artículo está dado de baja. Para registrar movimientos vuelva a activarlo desde "Editar".</Aviso>
        ) : a.stock <= 0 ? (
          <Aviso tono="error">No queda stock de este artículo.</Aviso>
        ) : a.bajo_minimo ? (
          <Aviso tono="alerta">
            Quedan {conUnidad(a.stock, a.unidad)} y el mínimo es {cantidad(a.stock_minimo)}. Conviene reponer.
          </Aviso>
        ) : null}
        {a.producto && (
          <Aviso tono="info" icono="botella">
            Está ligado al producto <strong>{a.producto}</strong>: cada consumo cargado a un huésped lo descuenta solo.
          </Aviso>
        )}

        <div className="inv-acciones">
          {!!a.activo && (
            <>
              <Boton variante="primario" icono="mas" onClick={() => alMover('entrada')}>
                Registrar entrada
              </Boton>
              <Boton icono="menos" disabled={a.stock <= 0} onClick={() => alMover('salida')}>
                Registrar salida
              </Boton>
              <Boton icono="actualizar" onClick={() => alMover('ajuste')}>
                Ajustar por conteo
              </Boton>
            </>
          )}
          <Boton icono="editar" onClick={alEditar}>
            Editar
          </Boton>
        </div>

        <div className="columna" style={{ gap: 8 }}>
          <span className="seccion-titulo">Movimientos</span>
          {movimientos.isLoading ? (
            <Cargando />
          ) : movimientos.error ? (
            <Aviso tono="error">{mensajeDe(movimientos.error)}</Aviso>
          ) : (movimientos.data ?? []).length === 0 ? (
            <div className="panel">
              <Vacio icono="historial" titulo="Sin movimientos">
                Las entradas, salidas y ajustes de este artículo aparecerán aquí.
              </Vacio>
            </div>
          ) : (
            <div className="inv-movimientos">
              <table className="tabla tabla-compacta">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Movimiento</th>
                    <th className="num">Cantidad</th>
                    <th>Detalle</th>
                    <th className="acciones">
                      <span className="solo-lectores">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {movimientos.data!.map((m) => {
                    const signo = m.tipo === 'salida' || m.cantidad < 0 ? '−' : '+';
                    return (
                      <tr key={m.id} className={m.anulado ? 'inv-anulado' : ''}>
                        <td style={{ whiteSpace: 'nowrap' }}>{fechaHoraCorta(m.fecha)}</td>
                        <td>
                          {m.anulado ? (
                            <Etiqueta contorno>{NOMBRE_TIPO[m.tipo]} anulada</Etiqueta>
                          ) : (
                            <Etiqueta tono={m.tipo === 'entrada' ? 'verde' : m.tipo === 'ajuste' ? 'azul' : 'gris'} icono={m.tipo === 'entrada' ? 'mas' : m.tipo === 'salida' ? 'menos' : 'actualizar'}>
                              {NOMBRE_TIPO[m.tipo]}
                            </Etiqueta>
                          )}
                        </td>
                        <td className="num inv-cantidad">
                          {signo} {cantidad(Math.abs(m.cantidad))}
                        </td>
                        <td>
                          <div>
                            {m.motivo ?? '—'}
                            {m.habitacion && m.estadia_id && (
                              <>
                                {' · '}
                                <Link to={`/estadias/${m.estadia_id}`}>Hab. {m.habitacion}</Link>
                              </>
                            )}
                          </div>
                          <div className="inv-sub">
                            {m.usuario ?? 'Carga inicial del sistema'}
                            {m.costo_unitario != null && ` · costo ${gs(m.costo_unitario)} por ${a.unidad}`}
                          </div>
                          {!!m.anulado && (
                            <div className="inv-motivo-anulado">
                              Anulado{m.anulado_por ? ` por ${m.anulado_por}` : ''}: {m.anulado_motivo}
                            </div>
                          )}
                        </td>
                        <td className="acciones">
                          {!m.anulado && !m.cargo_id && <Boton variante="fantasma" tam="s" soloIcono icono="x-circulo" title="Anular movimiento" onClick={() => anular(m)} />}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Cajon>
  );
}

// ───────────────────────── Alta y edición

function DialogoArticulo({ articulo, categorias, alCerrar }: { articulo: Articulo | null; categorias: string[]; alCerrar: () => void }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const [nombre, setNombre] = useState(articulo?.nombre ?? '');
  const [categoria, setCategoria] = useState(articulo?.categoria ?? '');
  const [unidad, setUnidad] = useState(articulo?.unidad ?? 'unidad');
  const [minimo, setMinimo] = useState(String(articulo?.stock_minimo ?? ''));
  const [inicial, setInicial] = useState('');
  const [activo, setActivo] = useState(articulo ? !!articulo.activo : true);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const sugeridas = [...new Set([...categorias, ...CATEGORIAS])];

  const guardar = async () => {
    setError('');
    setGuardando(true);
    const cuerpo = { nombre, categoria, unidad, stock_minimo: Number(minimo.replace(',', '.')) || 0, activo };
    try {
      if (articulo) await api.put(`/articulos/${articulo.id}`, cuerpo);
      else await api.post('/articulos', { ...cuerpo, stock_inicial: Number(inicial.replace(',', '.')) || 0 });
      await refrescar();
      avisar.exito(articulo ? 'Artículo actualizado' : 'Artículo creado');
      alCerrar();
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo
      titulo={articulo ? 'Editar artículo' : 'Nuevo artículo'}
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={guardando} disabled={!nombre.trim() || !categoria.trim() || !unidad.trim()}>
            Guardar
          </Boton>
        </>
      }
    >
      <div className="rejilla-2">
        <CampoTexto rotulo="Nombre" valor={nombre} alCambiar={setNombre} autoFocus className="ocupa-todo" />
        <Campo rotulo="Categoría">
          {(id) => (
            <>
              <Entrada id={id} list="inv-categorias" value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="Limpieza, Amenities…" />
              <datalist id="inv-categorias">
                {sugeridas.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </>
          )}
        </Campo>
        <Campo rotulo="Unidad de medida">
          {(id) => (
            <>
              <Entrada id={id} list="inv-unidades" value={unidad} onChange={(e) => setUnidad(e.target.value)} />
              <datalist id="inv-unidades">
                {UNIDADES.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </>
          )}
        </Campo>
        <Campo rotulo="Stock mínimo" ayuda="Al llegar a esta cantidad se avisa que hay que reponer">
          {(id) => <Entrada id={id} type="number" min={0} step="any" className="entrada-num" value={minimo} onChange={(e) => setMinimo(e.target.value)} />}
        </Campo>
        {articulo ? (
          <Campo rotulo="Estado">
            <div style={{ height: 'var(--alto-control)', display: 'flex', alignItems: 'center' }}>
              <Interruptor activo={activo} alCambiar={setActivo}>
                {activo ? 'Activo' : 'Dado de baja'}
              </Interruptor>
            </div>
          </Campo>
        ) : (
          <Campo rotulo="Stock inicial" ayuda="Lo que hay hoy en depósito">
            {(id) => <Entrada id={id} type="number" min={0} step="any" className="entrada-num" value={inicial} onChange={(e) => setInicial(e.target.value)} />}
          </Campo>
        )}
        {articulo?.producto && (
          <Aviso tono="info" className="ocupa-todo">
            Ligado al producto {articulo.producto}. El vínculo se cambia en Configuración › Productos.
          </Aviso>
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

// ───────────────────────── Entrada, salida y ajuste

function DialogoMovimiento({ articulo: a, tipoInicial, alCerrar }: { articulo: Articulo; tipoInicial: TipoMovimiento; alCerrar: () => void }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const [tipo, setTipo] = useState<TipoMovimiento>(tipoInicial);
  const [valor, setValor] = useState('');
  const [costo, setCosto] = useState<number | null>(a.ultimo_costo);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const numero = valor.trim() === '' ? null : Number(valor.replace(',', '.'));
  const valido = numero != null && !Number.isNaN(numero);
  // En el ajuste se escribe lo que se contó; el sistema calcula la diferencia
  const diferencia = !valido ? 0 : tipo === 'entrada' ? numero! : tipo === 'salida' ? -numero! : Math.round((numero! - a.stock) * 1000) / 1000;
  const quedara = Math.round((a.stock + diferencia) * 1000) / 1000;
  const motivoFinal = motivo.trim() || (tipo === 'ajuste' ? 'Conteo físico' : '');
  const puede =
    valido &&
    (tipo === 'ajuste' ? numero! >= 0 && diferencia !== 0 : numero! > 0) &&
    quedara >= 0 &&
    (tipo === 'entrada' || !!motivoFinal);

  const guardar = async () => {
    if (!puede) return;
    setError('');
    setGuardando(true);
    try {
      await api.post(`/articulos/${a.id}/movimientos`, {
        tipo,
        cantidad: tipo === 'ajuste' ? diferencia : numero,
        costo_unitario: tipo === 'entrada' ? costo : null,
        motivo: motivoFinal || null,
      });
      await refrescar();
      avisar.exito(`${NOMBRE_TIPO[tipo]} registrada: ${a.nombre} queda en ${conUnidad(quedara, a.unidad)}`);
      alCerrar();
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo
      titulo={a.nombre}
      descripcion={`Stock actual: ${conUnidad(a.stock, a.unidad)}`}
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={guardando} disabled={!puede}>
            {tipo === 'entrada' ? 'Registrar entrada' : tipo === 'salida' ? 'Registrar salida' : 'Guardar ajuste'}
          </Boton>
        </>
      }
    >
      <div className="columna" style={{ gap: 14 }}>
        <Segmentos<TipoMovimiento>
          valor={tipo}
          alCambiar={(t) => {
            setTipo(t);
            setValor('');
            setError('');
          }}
          opciones={[
            { valor: 'entrada', rotulo: 'Entrada', icono: 'mas' },
            { valor: 'salida', rotulo: 'Salida', icono: 'menos' },
            { valor: 'ajuste', rotulo: 'Ajuste por conteo', icono: 'actualizar' },
          ]}
        />

        <div className="rejilla-2">
          <Campo
            rotulo={tipo === 'ajuste' ? `Cantidad contada (${unidades(2, a.unidad)})` : `Cantidad (${unidades(2, a.unidad)})`}
            ayuda={tipo === 'ajuste' ? 'Lo que hay realmente en depósito' : undefined}
            error={valido && quedara < 0 ? `Solo hay ${conUnidad(a.stock, a.unidad)}` : undefined}
          >
            {(id) => <Entrada id={id} type="number" min={0} step="any" autoFocus className="entrada-num" value={valor} onChange={(e) => setValor(e.target.value)} />}
          </Campo>
          {tipo === 'entrada' && (
            <Campo rotulo={`Costo por ${a.unidad}`} ayuda="Opcional. Sirve para valorizar el stock">
              <EntradaMonto valor={costo} alCambiar={setCosto} />
            </Campo>
          )}
        </div>

        <Campo rotulo={tipo === 'entrada' ? 'Detalle (opcional)' : 'Motivo'}>
          {(id) => (
            <>
              <Entrada
                id={id}
                list={tipo === 'salida' ? 'inv-motivos' : undefined}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder={tipo === 'entrada' ? 'Compra, proveedor o número de factura' : tipo === 'salida' ? 'Uso interno, vencido, roto…' : 'Conteo físico'}
              />
              <datalist id="inv-motivos">
                {MOTIVOS_SALIDA.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </>
          )}
        </Campo>

        <div className="inv-previa">
          <span className="suave">{tipo === 'ajuste' ? 'Diferencia con el sistema' : 'Stock después del movimiento'}</span>
          {tipo === 'ajuste' ? (
            <strong>{!valido ? '—' : diferencia === 0 ? 'Sin diferencia' : `${diferencia > 0 ? '+' : '−'} ${conUnidad(Math.abs(diferencia), a.unidad)}`}</strong>
          ) : (
            <span>
              {cantidad(a.stock)}
              <Icono nombre="flecha-der" tam={15} className="inv-flecha" />
              <strong>{valido ? conUnidad(quedara, a.unidad) : '—'}</strong>
            </span>
          )}
        </div>

        {a.producto && tipo === 'salida' && (
          <Aviso tono="info">Los consumos de huéspedes ya descuentan este artículo. Registre aquí solo otras salidas: vencidos, roturas o uso interno.</Aviso>
        )}
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}
