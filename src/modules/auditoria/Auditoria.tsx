import { useQuery } from '@tanstack/react-query';
import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, consulta, mensajeDe } from '../../api';
import { Icono } from '../../design/Icono';
import { Aviso, Boton, Cargando, Entrada, Etiqueta, Segmentos, Selector, Vacio } from '../../design/ui';
import { fecha, fechaCorta, fechaHora, hora, hoy, num, sumarDias } from '../../formato';
import { Pagina } from '../../layout/Shell';
import './aud.css';

interface Fila {
  id: number;
  fecha: string;
  usuario: string | null;
  turno: string | null;
  accion: string;
  entidad: string;
  entidad_id: string | null;
  descripcion: string | null;
  valor_anterior: unknown;
  valor_nuevo: unknown;
  motivo: string | null;
}

interface Respuesta {
  filas: Fila[];
  total: number;
  pagina: number;
  paginas: number;
  por_pagina: number;
}

interface Filtros {
  entidades: string[];
  acciones: string[];
  usuarios: { id: number; nombre: string }[];
}

const ENTIDAD: Record<string, string> = {
  articulo: 'Artículo de inventario',
  caja: 'Caja',
  cargo: 'Cargo de la cuenta',
  categoria_gasto: 'Categoría de gasto',
  cliente: 'Cliente',
  comprobante: 'Comprobante',
  config: 'Configuración',
  cotizacion: 'Cotización',
  estadia: 'Estadía',
  gasto: 'Gasto',
  habitacion: 'Habitación',
  moneda: 'Moneda',
  movimiento: 'Movimiento de caja',
  movimiento_stock: 'Movimiento de stock',
  objeto: 'Objeto entregable',
  producto: 'Producto',
  reserva: 'Reserva',
  sesion: 'Sesión',
  tarifa: 'Tarifa',
  temporada: 'Temporada',
  tipo_cliente: 'Tipo de cliente',
  tipo_habitacion: 'Tipo de habitación',
  turno: 'Turno',
  usuario: 'Usuario',
  vehiculo: 'Vehículo',
};

type Tono = 'verde' | 'ambar' | 'azul' | 'rojo' | 'gris';

const ACCION: Record<string, [string, Tono]> = {
  crear: ['Alta', 'verde'],
  editar: ['Edición', 'azul'],
  anular: ['Anulación', 'rojo'],
  ajustar_monto: ['Ajuste de monto', 'ambar'],
  ingresar: ['Inicio de sesión', 'gris'],
  salir: ['Cierre de sesión', 'gris'],
  abrir: ['Apertura', 'verde'],
  cerrar: ['Cierre', 'gris'],
  checkin: ['Check-in', 'verde'],
  checkout: ['Check-out', 'gris'],
  cambiar_estado: ['Cambio de estado', 'azul'],
  cambiar_habitacion: ['Cambio de habitación', 'azul'],
  agregar_huesped: ['Ingreso de huésped', 'verde'],
  retirar_huesped: ['Retiro de huésped', 'gris'],
  desayunos: ['Desayunos', 'azul'],
  marcar_no_deseado: ['Marca de no deseado', 'rojo'],
  quitar_no_deseado: ['Quita de no deseado', 'azul'],
  enviar: ['Envío', 'gris'],
};

const CAMPO: Record<string, string> = {
  monto_calculado: 'Monto calculado',
  monto_final: 'Monto final cobrado',
  monto: 'Monto',
  monto_gs: 'Monto en guaraníes',
  fecha_nacimiento: 'Fecha de nacimiento',
  fecha_entrada: 'Fecha de entrada',
  fecha_salida: 'Fecha de salida',
  salida_prevista: 'Salida prevista',
  hora_checkout: 'Hora de check-out',
  hora_corte_dia: 'Corte a día completo',
  recargo_hora_extra: 'Recargo por hora extra',
  edad_nino_sin_costo: 'Edad de niños sin costo',
  ninos_cuentan_capacidad: 'Los niños cuentan para la capacidad',
  precio_desayuno: 'Precio del desayuno',
  iva_alojamiento: 'IVA del alojamiento',
  stock_minimo: 'Stock mínimo',
  stock_inicial: 'Stock inicial',
  stock_anterior: 'Stock anterior',
  stock_nuevo: 'Stock nuevo',
  costo_unitario: 'Costo unitario',
  forma_pago: 'Forma de pago',
  de_caja: 'Pagado de la caja',
  no_deseado: 'Cliente no deseado',
  tipo_cliente_id: 'Tipo de cliente',
  categoria_id: 'Categoría',
  habitacion_id: 'Habitación',
  cliente_id: 'Cliente',
  reserva_id: 'Reserva',
  estadia_id: 'Estadía',
  razon_social: 'Razón social',
  ruc: 'RUC',
  pie_ticket: 'Pie del ticket',
  capacidad_min: 'Capacidad mínima',
  capacidad_max: 'Capacidad máxima',
  descuento_pct: 'Descuento (%)',
  con_desayuno: 'Con desayuno',
  objetos_sin_devolver: 'Objetos sin devolver',
  ninos: 'Niños',
  telefono: 'Teléfono',
  descripcion: 'Descripción',
  categoria: 'Categoría',
  habitacion: 'Habitación',
  huespedes: 'Huéspedes',
  articulo: 'Artículo',
};

const ES_MONTO = /monto|precio|recargo|total|saldo|sena|costo|inicial|esperado|contado|devuelto|adicional|^valor$/;
const ES_SI_NO = new Set(['activo', 'activa', 'anulado', 'no_deseado', 'de_caja', 'ajustado', 'con_desayuno', 'es_base', 'ninos_cuentan_capacidad', 'desayuno']);

const rotuloCampo = (clave: string) => CAMPO[clave] ?? clave.replace(/_/g, ' ').replace(/^./, (l) => l.toUpperCase());

function texto(clave: string, valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return '—';
  if (typeof valor === 'boolean') return valor ? 'Sí' : 'No';
  if (typeof valor === 'number') {
    if (ES_SI_NO.has(clave) && (valor === 0 || valor === 1)) return valor ? 'Sí' : 'No';
    return ES_MONTO.test(clave) ? num(valor) : String(valor).replace('.', ',');
  }
  if (typeof valor === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(valor)) return fechaHora(valor);
    if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) return fecha(valor);
    return valor;
  }
  if (Array.isArray(valor)) {
    if (valor.length === 0) return '—';
    if (valor.every((v) => v === null || typeof v !== 'object')) return valor.map((v) => texto(clave, v)).join(', ');
    return valor.map((v) => texto(clave, v)).join(' · ');
  }
  // objeto: una sola línea "campo: valor"
  return Object.entries(valor as Record<string, unknown>)
    .map(([k, v]) => `${rotuloCampo(k).toLowerCase()}: ${v !== null && typeof v === 'object' ? JSON.stringify(v) : texto(k, v)}`)
    .join(' · ');
}

const esObjeto = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const comoObjeto = (v: unknown): Record<string, unknown> | null => (v === null || v === undefined ? null : esObjeto(v) ? v : { valor: v });

const ENLACE: Record<string, (id: string) => { a: string; rotulo: string }> = {
  estadia: (id) => ({ a: `/estadias/${id}`, rotulo: 'Abrir la estadía' }),
  cliente: (id) => ({ a: `/clientes/${id}`, rotulo: 'Abrir la ficha del cliente' }),
  reserva: (id) => ({ a: `/reservas?ver=${id}`, rotulo: 'Abrir la reserva' }),
};

/** Valor anterior y valor nuevo, campo por campo, con lo que cambió arriba y resaltado. */
function Detalle({ fila }: { fila: Fila }) {
  const [verIguales, setVerIguales] = useState(false);
  const antes = comoObjeto(fila.valor_anterior);
  const despues = comoObjeto(fila.valor_nuevo);
  const comparar = !!antes && !!despues;
  const claves = [...new Set([...Object.keys(antes ?? {}), ...Object.keys(despues ?? {})])];
  const cambio = (k: string) => JSON.stringify(antes?.[k] ?? null) !== JSON.stringify(despues?.[k] ?? null);
  const cambiadas = comparar ? claves.filter(cambio) : claves;
  const iguales = comparar ? claves.filter((k) => !cambio(k)) : [];
  const enlace = fila.entidad_id && /^\d+$/.test(fila.entidad_id) ? ENLACE[fila.entidad]?.(fila.entidad_id) : undefined;

  return (
    <>
      <table className="aud-diff">
        <thead>
          <tr>
            <th>Campo</th>
            {comparar ? (
              <>
                <th>Valor anterior</th>
                <th>Valor nuevo</th>
              </>
            ) : (
              <th>{antes ? 'Valor al momento de la acción' : 'Valor registrado'}</th>
            )}
          </tr>
        </thead>
        <tbody>
          {comparar && cambiadas.length === 0 && (
            <tr>
              <td colSpan={3} className="tenue">
                Los datos guardados no cambiaron.
              </td>
            </tr>
          )}
          {cambiadas.map((k) => (
            <tr key={k} className={comparar ? 'aud-cambio' : ''}>
              <td className="aud-campo">
                {rotuloCampo(k)}
                {comparar && <span className="aud-marca">Cambió</span>}
              </td>
              {comparar ? (
                <>
                  <td className="aud-antes num">{texto(k, antes![k])}</td>
                  <td className="aud-despues num">{texto(k, despues![k])}</td>
                </>
              ) : (
                <td className="num">{texto(k, (antes ?? despues)![k])}</td>
              )}
            </tr>
          ))}
          {verIguales &&
            iguales.map((k) => (
              <tr key={k} className="aud-igual">
                <td className="aud-campo">{rotuloCampo(k)}</td>
                <td className="num">{texto(k, antes![k])}</td>
                <td className="num">{texto(k, despues![k])}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {(iguales.length > 0 || enlace) && (
        <div className="aud-pie-detalle">
          {iguales.length > 0 && (
            <Boton tam="s" variante="fantasma" icono={verIguales ? 'chevron-arriba' : 'chevron-abajo'} onClick={() => setVerIguales(!verIguales)}>
              {verIguales ? 'Ocultar' : 'Mostrar'} {iguales.length === 1 ? '1 campo sin cambios' : `${iguales.length} campos sin cambios`}
            </Boton>
          )}
          {enlace && (
            <Link to={enlace.a} className="btn btn-s btn-fantasma">
              <Icono nombre="externo" tam={15} />
              {enlace.rotulo}
            </Link>
          )}
        </div>
      )}
    </>
  );
}

type Rango = 'hoy' | '7' | '30' | 'otro';

function useRetardo<T>(valor: T, ms = 300): T {
  const [retrasado, setRetrasado] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setRetrasado(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return retrasado;
}

/** RNF-01: quién hizo qué, cuándo, en qué turno, con el valor anterior y el nuevo. */
export function Auditoria() {
  const [rango, setRango] = useState<Rango>('7');
  const [desde, setDesde] = useState(sumarDias(hoy(), -6));
  const [hasta, setHasta] = useState(hoy());
  const [usuario, setUsuario] = useState('');
  const [entidad, setEntidad] = useState('');
  const [accion, setAccion] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [pagina, setPagina] = useState(1);
  const [abiertas, setAbiertas] = useState<Set<number>>(new Set());
  const q = useRetardo(busqueda);

  const filtros = useQuery({ queryKey: ['auditoria', 'filtros'], queryFn: () => api.get<Filtros>('/auditoria/filtros'), staleTime: 60_000 });
  const registro = useQuery({
    queryKey: ['auditoria', desde, hasta, usuario, entidad, accion, q, pagina],
    queryFn: () => api.get<Respuesta>(`/auditoria${consulta({ desde, hasta, usuario_id: usuario, entidad, accion, q, pagina })}`),
    placeholderData: (previo) => previo,
  });

  // cualquier cambio de filtro vuelve a la primera página
  useEffect(() => setPagina(1), [desde, hasta, usuario, entidad, accion, q]);

  const elegirRango = (r: Rango) => {
    setRango(r);
    if (r === 'otro') return;
    setHasta(hoy());
    setDesde(r === 'hoy' ? hoy() : sumarDias(hoy(), r === '7' ? -6 : -29));
  };
  const conFiltros = !!usuario || !!entidad || !!accion || !!busqueda;
  const limpiar = () => {
    setUsuario('');
    setEntidad('');
    setAccion('');
    setBusqueda('');
  };
  const alternar = (id: number) =>
    setAbiertas((previas) => {
      const nuevas = new Set(previas);
      if (!nuevas.delete(id)) nuevas.add(id);
      return nuevas;
    });

  const r = registro.data;
  const primera = r ? (r.pagina - 1) * r.por_pagina + 1 : 0;

  return (
    <Pagina titulo="Auditoría" subtitulo="Registro de altas, ediciones, cambios de monto y anulaciones, con usuario, turno, fecha y hora">
      <div className="aud-filtros">
        <Segmentos<Rango>
          valor={rango}
          alCambiar={elegirRango}
          opciones={[
            { valor: 'hoy', rotulo: 'Hoy' },
            { valor: '7', rotulo: '7 días' },
            { valor: '30', rotulo: '30 días' },
            { valor: 'otro', rotulo: 'Otro rango' },
          ]}
        />
        <span className="aud-rango">
          <Entrada
            type="date"
            value={desde}
            max={hasta}
            aria-label="Desde"
            onChange={(e) => {
              setDesde(e.target.value);
              setRango('otro');
            }}
          />
          a
          <Entrada
            type="date"
            value={hasta}
            min={desde}
            max={hoy()}
            aria-label="Hasta"
            onChange={(e) => {
              setHasta(e.target.value);
              setRango('otro');
            }}
          />
        </span>
        <Selector value={usuario} onChange={(e) => setUsuario(e.target.value)} aria-label="Usuario">
          <option value="">Todos los usuarios</option>
          {(filtros.data?.usuarios ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.nombre}
            </option>
          ))}
        </Selector>
        <Selector value={entidad} onChange={(e) => setEntidad(e.target.value)} aria-label="Qué se modificó">
          <option value="">Todo el sistema</option>
          {(filtros.data?.entidades ?? [])
            .map((e) => [e, ENTIDAD[e] ?? rotuloCampo(e)])
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([valor, rotulo]) => (
              <option key={valor} value={valor}>
                {rotulo}
              </option>
            ))}
        </Selector>
        <Selector value={accion} onChange={(e) => setAccion(e.target.value)} aria-label="Acción">
          <option value="">Todas las acciones</option>
          {(filtros.data?.acciones ?? [])
            .map((a) => [a, ACCION[a]?.[0] ?? rotuloCampo(a)])
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([valor, rotulo]) => (
              <option key={valor} value={valor}>
                {rotulo}
              </option>
            ))}
        </Selector>
        <div className="con-prefijo icono aud-buscar">
          <span className="prefijo">
            <Icono nombre="buscar" tam={16} />
          </span>
          <Entrada value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar en descripción, motivo o valores" aria-label="Buscar" />
        </div>
        {conFiltros && (
          <Boton variante="fantasma" icono="x" onClick={limpiar}>
            Limpiar
          </Boton>
        )}
      </div>

      <section className="panel">
        {registro.isLoading ? (
          <Cargando />
        ) : registro.error || !r ? (
          <div className="panel-cuerpo">
            <Aviso tono="error">{mensajeDe(registro.error)}</Aviso>
          </div>
        ) : r.filas.length === 0 ? (
          <Vacio icono="auditoria" titulo="Sin registros para ese filtro">
            Amplíe el rango de fechas o quite algún filtro.
          </Vacio>
        ) : (
          <>
            <table className="tabla aud-tabla" style={{ opacity: registro.isPlaceholderData ? 0.6 : 1 }}>
              <thead>
                <tr>
                  <th className="aud-flecha">
                    <span className="solo-lectores">Ver detalle</span>
                  </th>
                  <th>Fecha y hora</th>
                  <th>Usuario</th>
                  <th>Turno</th>
                  <th>Acción</th>
                  <th>Sobre</th>
                  <th>Descripción</th>
                </tr>
              </thead>
              <tbody>
                {r.filas.map((f) => {
                  const conDetalle = f.valor_anterior != null || f.valor_nuevo != null;
                  const abierta = conDetalle && abiertas.has(f.id);
                  const [nombreAccion, tono] = ACCION[f.accion] ?? [rotuloCampo(f.accion), 'gris' as Tono];
                  return (
                    <Fragment key={f.id}>
                      <tr className={`aud-fila ${conDetalle ? 'clic' : ''} ${abierta ? 'aud-abierta' : ''}`} onClick={conDetalle ? () => alternar(f.id) : undefined}>
                        <td className="aud-flecha">
                          {conDetalle && (
                            <button
                              type="button"
                              className="btn btn-fantasma btn-s btn-icono"
                              aria-expanded={abierta}
                              aria-label={abierta ? 'Ocultar valores' : 'Ver valor anterior y nuevo'}
                              onClick={(e) => {
                                e.stopPropagation();
                                alternar(f.id);
                              }}
                            >
                              <Icono nombre="chevron-der" tam={15} />
                            </button>
                          )}
                        </td>
                        <td className="aud-fecha">
                          {hora(f.fecha)}
                          <small>{fechaCorta(f.fecha)}</small>
                        </td>
                        <td>{f.usuario ?? <span className="tenue">Sistema</span>}</td>
                        <td>{f.turno ?? <span className="tenue">Sin caja abierta</span>}</td>
                        <td>
                          <Etiqueta tono={tono}>{nombreAccion}</Etiqueta>
                        </td>
                        <td className="aud-entidad">
                          {ENTIDAD[f.entidad] ?? rotuloCampo(f.entidad)}
                          {f.entidad_id && <div className="aud-sub">{/^\d+$/.test(f.entidad_id) ? `N.º ${f.entidad_id}` : f.entidad_id}</div>}
                        </td>
                        <td className="aud-descripcion">
                          {f.descripcion ?? <span className="tenue">—</span>}
                          {f.motivo && (
                            <div className="aud-motivo">
                              <b>Motivo:</b> {f.motivo}
                            </div>
                          )}
                        </td>
                      </tr>
                      {abierta && (
                        <tr className="aud-detalle">
                          <td colSpan={7}>
                            <Detalle fila={f} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            <div className="aud-paginas">
              <span>
                {num(primera)} a {num(primera + r.filas.length - 1)} de {num(r.total)} {r.total === 1 ? 'registro' : 'registros'}
              </span>
              <div className="fila">
                <Boton tam="s" icono="chevron-izq" disabled={r.pagina <= 1} onClick={() => setPagina(r.pagina - 1)}>
                  Anterior
                </Boton>
                <span>
                  Página {num(r.pagina)} de {num(r.paginas)}
                </span>
                <Boton tam="s" icono="chevron-der" disabled={r.pagina >= r.paginas} onClick={() => setPagina(r.pagina + 1)}>
                  Siguiente
                </Boton>
              </div>
            </div>
          </>
        )}
      </section>
    </Pagina>
  );
}
