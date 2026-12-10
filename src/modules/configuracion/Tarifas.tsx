import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
// Regla pura: el precio que se muestra en gris sale del mismo cálculo que usa la cuenta.
import { precioNoche, type Tarifario as TarifarioDominio } from '../../../server/domain/tarifas';
import { descuentoDe, textoDescuento, type ModoDescuento } from '../../../shared/tipos';
import { api, mensajeDe } from '../../api';
import { useConfig, useRefrescar, useTiposHabitacion, type TipoCliente, type TipoHabitacion } from '../../datos';
import { Aviso, Boton, Campo, CampoTexto, Cargando, Entrada, EntradaMonto, Etiqueta, Segmentos, Selector, useAvisar, useConfirmar } from '../../design/ui';
import { diasEntre, fecha, gs, hoy } from '../../formato';
import { Catalogo, Seccion } from './comunes';

interface Temporada {
  id: number;
  nombre: string;
  fecha_inicio: string;
  fecha_fin: string;
  activo: number;
}

interface Tarifario {
  temporadas: Temporada[];
  tarifas: { tipo_id: number; temporada_id: number | null; personas: number; precio: number }[];
  adicionales: { tipo_id: number; temporada_id: number | null; precio: number }[];
}

function useTarifario() {
  return useQuery({ queryKey: ['tarifas'], queryFn: () => api.get<Tarifario>('/tarifas') });
}

interface FilaBorrador {
  celdas: Record<number, number | null>;
  adicional: number | null;
}
type Borrador = Record<number, FilaBorrador>;

function armarBorrador(t: Tarifario, tipos: TipoHabitacion[], temporadaId: number | null, maximo: number): Borrador {
  const borrador: Borrador = {};
  for (const tipo of tipos) {
    const celdas: Record<number, number | null> = {};
    for (let p = 1; p <= maximo; p++) {
      celdas[p] = t.tarifas.find((f) => f.tipo_id === tipo.id && (f.temporada_id ?? null) === temporadaId && f.personas === p)?.precio ?? null;
    }
    borrador[tipo.id] = {
      celdas,
      adicional: t.adicionales.find((a) => a.tipo_id === tipo.id && (a.temporada_id ?? null) === temporadaId)?.precio ?? null,
    };
  }
  return borrador;
}

const redondear = (monto: number) => Math.round(monto / 1000) * 1000;
const miles = new Intl.NumberFormat('es-PY');
const FECHA_EJEMPLO = '2000-01-01';

function filasDe(b: Borrador, tipos: TipoHabitacion[], temporada_id: number | null) {
  return tipos.flatMap((t) =>
    Object.entries(b[t.id]?.celdas ?? {})
      .filter(([p, precio]) => precio != null && Number(p) <= t.capacidad_max)
      .map(([p, precio]) => ({ tipo_id: t.id, temporada_id, personas: Number(p), precio: precio as number })),
  );
}

function adicionalesDe(b: Borrador, tipos: TipoHabitacion[], temporada_id: number | null) {
  return tipos.filter((t) => b[t.id]?.adicional != null).map((t) => ({ tipo_id: t.id, temporada_id, precio: b[t.id].adicional as number }));
}

/** RF-09 a RF-11: tarifa por tipo y cantidad de personas, recargo por persona adicional, temporadas y desayuno. */
export function Tarifas() {
  const tarifario = useTarifario();
  const tipos = useTiposHabitacion();
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const confirmar = useConfirmar();
  const [parametros, setParametros] = useSearchParams();
  const temporadaId = parametros.get('temporada') ? Number(parametros.get('temporada')) : null;
  const [borrador, setBorrador] = useState<Borrador>({});
  const [aumento, setAumento] = useState('25');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const activos = useMemo(() => (tipos.data ?? []).filter((t) => t.activo), [tipos.data]);
  const maximo = Math.max(1, ...activos.map((t) => t.capacidad_max));
  const original = useMemo(() => (tarifario.data ? armarBorrador(tarifario.data, activos, temporadaId, maximo) : {}), [tarifario.data, activos, temporadaId, maximo]);
  const base = useMemo(() => (tarifario.data ? armarBorrador(tarifario.data, activos, null, maximo) : {}), [tarifario.data, activos, maximo]);
  const huella = JSON.stringify(original);
  useEffect(() => {
    setBorrador(JSON.parse(huella));
    setError('');
  }, [huella]);

  const temporadas = tarifario.data?.temporadas ?? [];
  const temporada = temporadas.find((t) => t.id === temporadaId) ?? null;

  // Tarifario con lo que está en pantalla, para mostrar qué se cobraría en las celdas vacías
  const enPantalla = useMemo<TarifarioDominio>(
    () =>
      temporada
        ? {
            temporadas: [{ id: temporada.id, nombre: temporada.nombre, fecha_inicio: FECHA_EJEMPLO, fecha_fin: FECHA_EJEMPLO, activo: 1 }],
            tarifas: [...filasDe(base, activos, null), ...filasDe(borrador, activos, temporada.id)],
            adicionales: [...adicionalesDe(base, activos, null), ...adicionalesDe(borrador, activos, temporada.id)],
          }
        : { temporadas: [], tarifas: filasDe(borrador, activos, null), adicionales: adicionalesDe(borrador, activos, null) },
    [temporada, base, borrador, activos],
  );
  const seCobraria = (tipoId: number, personas: number): string => {
    try {
      return miles.format(precioNoche(enPantalla, tipoId, personas, FECHA_EJEMPLO).precio);
    } catch {
      return '';
    }
  };

  if (tarifario.isLoading || tipos.isLoading) return <Cargando />;
  if (!tarifario.data) return <Aviso tono="error">No se pudieron cargar las tarifas.</Aviso>;

  const cambiada = (tipoId: number) => JSON.stringify(borrador[tipoId]) !== JSON.stringify(original[tipoId]);
  const pendientes = activos.filter((t) => borrador[t.id] && cambiada(t.id));

  const cambiarCelda = (tipoId: number, personas: number, precio: number | null) =>
    setBorrador((b) => ({ ...b, [tipoId]: { ...b[tipoId], celdas: { ...b[tipoId].celdas, [personas]: precio } } }));
  const cambiarAdicional = (tipoId: number, precio: number | null) => setBorrador((b) => ({ ...b, [tipoId]: { ...b[tipoId], adicional: precio } }));

  const elegirTemporada = async (valor: string) => {
    if (pendientes.length > 0) {
      const r = await confirmar({
        titulo: 'Hay tarifas sin guardar',
        mensaje: 'Si cambia de tarifa ahora se pierden los precios que modificó y todavía no guardó.',
        confirmar: 'Descartar cambios',
        peligro: true,
      });
      if (!r.ok) return;
    }
    setParametros(valor ? { temporada: valor } : {}, { replace: true });
  };

  const copiarBase = () => {
    const factor = 1 + (Number(aumento.replace(',', '.')) || 0) / 100;
    const nuevo: Borrador = {};
    for (const tipo of activos) {
      const celdas: Record<number, number | null> = {};
      for (let p = 1; p <= maximo; p++) celdas[p] = base[tipo.id]?.celdas[p] != null ? redondear(base[tipo.id].celdas[p]! * factor) : null;
      nuevo[tipo.id] = { celdas, adicional: base[tipo.id]?.adicional != null ? redondear(base[tipo.id].adicional! * factor) : null };
    }
    setBorrador(nuevo);
  };

  const vaciar = (tipoId: number) =>
    setBorrador((b) => ({ ...b, [tipoId]: { celdas: Object.fromEntries(Object.keys(b[tipoId].celdas).map((p) => [p, null])), adicional: null } }));

  const guardar = async () => {
    setError('');
    setGuardando(true);
    try {
      for (const tipo of pendientes) {
        const fila = borrador[tipo.id];
        await api.put('/tarifas', {
          tipo_id: tipo.id,
          temporada_id: temporadaId,
          filas: Object.entries(fila.celdas)
            .filter(([p, precio]) => precio != null && Number(p) <= tipo.capacidad_max)
            .map(([p, precio]) => ({ personas: Number(p), precio })),
          adicional: fila.adicional,
        });
      }
      await refrescar();
      avisar.exito(temporada ? `Tarifas de ${temporada.nombre} guardadas` : 'Tarifa base guardada');
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Seccion
      titulo="Tarifas"
      descripcion="Precio por noche según el tipo de habitación y la cantidad de personas que pagan. Las noches ya registradas en una estadía conservan su precio."
      acciones={
        <>
          <Selector value={temporadaId ?? ''} onChange={(e) => elegirTemporada(e.target.value)} aria-label="Tarifa a editar" style={{ width: 236 }}>
            <option value="">Tarifa base</option>
            {temporadas.length > 0 && (
              <optgroup label="Temporadas">
                {temporadas.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                    {t.activo ? '' : ' (inactiva)'}
                  </option>
                ))}
              </optgroup>
            )}
          </Selector>
          <Boton variante="primario" icono="check" ocupado={guardando} disabled={pendientes.length === 0} onClick={guardar}>
            Guardar tarifas
          </Boton>
        </>
      }
    >
      {temporada && (
        <Aviso tono="info" icono="sol">
          <strong>
            {temporada.nombre} · del {fecha(temporada.fecha_inicio)} al {fecha(temporada.fecha_fin)}
          </strong>
          <div>En esas fechas esta tarifa reemplaza a la base. Un tipo sin precios propios sigue cobrando la tarifa base.</div>
          <div className="fila" style={{ marginTop: 10, flexWrap: 'wrap' }}>
            <span>Aumento sobre la base</span>
            <div className="con-prefijo" style={{ width: 92 }}>
              <span className="prefijo">%</span>
              <Entrada value={aumento} onChange={(e) => setAumento(e.target.value.replace(/[^\d,.-]/g, ''))} inputMode="decimal" className="entrada-num" aria-label="Porcentaje de aumento" />
            </div>
            <Boton icono="etiqueta" onClick={copiarBase}>
              Calcular desde la tarifa base
            </Boton>
          </div>
        </Aviso>
      )}

      <div className="panel">
        <div className="cfg-tarifas-desliza">
          <table className="tabla cfg-tarifas">
            <thead>
              <tr>
                <th>Tipo de habitación</th>
                {Array.from({ length: maximo }, (_, i) => (
                  <th key={i} className="num">
                    {i + 1} {i === 0 ? 'persona' : 'personas'}
                  </th>
                ))}
                <th className="num cfg-adicional">
                  Persona
                  <br />
                  adicional
                </th>
                {temporada && (
                  <th>
                    <span className="solo-lectores">Acciones</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {activos.map((tipo) => {
                const fila = borrador[tipo.id];
                if (!fila) return null;
                const sinPropia = !!temporada && Object.values(fila.celdas).every((v) => v == null) && fila.adicional == null;
                return (
                  <tr key={tipo.id} className={cambiada(tipo.id) ? 'cfg-cambiada' : ''}>
                    <td>
                      <div className="cfg-nombre">{tipo.nombre}</div>
                      <div className="cfg-sub">{sinPropia ? 'Usa la tarifa base' : `hasta ${tipo.capacidad_max} ${tipo.capacidad_max === 1 ? 'persona' : 'personas'}`}</div>
                    </td>
                    {Array.from({ length: maximo }, (_, i) => {
                      const p = i + 1;
                      if (p > tipo.capacidad_max)
                        return (
                          <td key={p} className="cfg-fuera" aria-hidden>
                            —
                          </td>
                        );
                      return (
                        <td key={p} className="num">
                          <EntradaMonto
                            prefijo={null}
                            valor={fila.celdas[p]}
                            alCambiar={(v) => cambiarCelda(tipo.id, p, v)}
                            placeholder={seCobraria(tipo.id, p)}
                            aria-label={`${tipo.nombre}, ${p} ${p === 1 ? 'persona' : 'personas'}`}
                          />
                        </td>
                      );
                    })}
                    <td className="num cfg-adicional">
                      <EntradaMonto
                        prefijo={null}
                        valor={fila.adicional}
                        alCambiar={(v) => cambiarAdicional(tipo.id, v)}
                        placeholder={temporada && base[tipo.id]?.adicional != null ? miles.format(base[tipo.id].adicional!) : ''}
                        aria-label={`${tipo.nombre}, recargo por persona adicional`}
                      />
                    </td>
                    {temporada && (
                      <td className="acciones">
                        <Boton tam="s" variante="fantasma" soloIcono icono="x" disabled={sinPropia} onClick={() => vaciar(tipo.id)} title={`Quitar los precios de temporada de ${tipo.nombre}: vuelve a la tarifa base`} />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {error && (
          <div className="panel-cuerpo">
            <Aviso tono="error">{error}</Aviso>
          </div>
        )}
      </div>

      <Aviso>
        Una celda vacía muestra en gris lo que se cobraría: el precio cargado más cercano hacia abajo más el recargo por cada persona de diferencia. El mismo recargo se cobra por noche cuando entra una
        persona más durante la estadía.
      </Aviso>

      <Desayuno />
    </Seccion>
  );
}

/** RF-11: costo de desayuno por persona y por día. Es uno de los parámetros de negocio. */
function Desayuno() {
  const config = useConfig();
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const [precio, setPrecio] = useState<number | null | undefined>(undefined);
  const [guardando, setGuardando] = useState(false);
  const negocio = config.data?.negocio;
  if (!negocio) return null;
  const valor = precio === undefined ? negocio.precio_desayuno : precio;

  const guardar = async () => {
    setGuardando(true);
    try {
      await api.put('/config/negocio', { ...negocio, precio_desayuno: valor ?? 0 });
      await refrescar();
      setPrecio(undefined);
      avisar.exito('Precio del desayuno guardado');
    } catch (e) {
      avisar.error(mensajeDe(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <section className="panel">
      <div className="panel-cuerpo fila-entre" style={{ flexWrap: 'wrap' }}>
        <div>
          <h3>Desayuno</h3>
          <p className="suave" style={{ fontSize: 'var(--t-13)', marginTop: 2 }}>
            Precio por persona y por día. Se cobra solo en los días marcados en la estadía. Hoy: {gs(negocio.precio_desayuno)}.
          </p>
        </div>
        <div className="fila">
          <div style={{ width: 170 }}>
            <EntradaMonto valor={valor} alCambiar={setPrecio} aria-label="Precio del desayuno por persona" />
          </div>
          <Boton icono="check" ocupado={guardando} disabled={valor == null || valor === negocio.precio_desayuno} onClick={guardar}>
            Guardar
          </Boton>
        </div>
      </div>
    </section>
  );
}

// ───────────────────────── RF-10: temporadas

interface ValoresTemporada {
  nombre: string;
  fecha_inicio: string;
  fecha_fin: string;
  activo: boolean;
}

export function Temporadas() {
  const tarifario = useTarifario();
  const navegar = useNavigate();
  const actual = hoy();
  const tiposCon = (id: number) => new Set((tarifario.data?.tarifas ?? []).filter((t) => t.temporada_id === id).map((t) => t.tipo_id)).size;

  return (
    <Catalogo<Temporada, ValoresTemporada>
      ruta="/temporadas"
      titulo="Temporadas"
      descripcion="Períodos con tarifa propia: Semana Santa, fiestas, eventos. Dentro de sus fechas la tarifa de temporada reemplaza a la base."
      rotuloNuevo="Nueva temporada"
      rotuloEditar="Editar temporada"
      iconoVacio="sol"
      nombreDe={(t) => t.nombre}
      columnas={[
        { titulo: 'Temporada', celda: (t) => <span className="cfg-nombre" style={{ whiteSpace: 'nowrap' }}>{t.nombre}</span> },
        { titulo: 'Desde', celda: (t) => <span className="num">{fecha(t.fecha_inicio)}</span> },
        { titulo: 'Hasta', celda: (t) => <span className="num">{fecha(t.fecha_fin)}</span> },
        { titulo: 'Duración', num: true, celda: (t) => `${diasEntre(t.fecha_inicio, t.fecha_fin) + 1} días` },
        {
          titulo: 'Situación',
          celda: (t) =>
            t.fecha_fin < actual ? <Etiqueta>Finalizada</Etiqueta> : t.fecha_inicio > actual ? <Etiqueta tono="azul">Próxima</Etiqueta> : <Etiqueta tono="bordo">En curso</Etiqueta>,
        },
        {
          titulo: 'Tarifa propia',
          celda: (t) => {
            const n = tiposCon(t.id);
            return n === 0 ? <Etiqueta tono="ambar">Sin cargar</Etiqueta> : `${n} ${n === 1 ? 'tipo' : 'tipos'}`;
          },
        },
      ]}
      accionesFila={(t) => (
        <Boton tam="s" variante="fantasma" icono="etiqueta" onClick={() => navegar(`/configuracion/tarifas?temporada=${t.id}`)}>
          Tarifas
        </Boton>
      )}
      vacio={() => ({ nombre: '', fecha_inicio: '', fecha_fin: '', activo: true })}
      deFila={(t) => ({ nombre: t.nombre, fecha_inicio: t.fecha_inicio, fecha_fin: t.fecha_fin, activo: !!t.activo })}
      aCuerpo={(v) => ({ ...v, nombre: v.nombre.trim() })}
      valido={(v) => !!v.nombre.trim() && !!v.fecha_inicio && !!v.fecha_fin && v.fecha_fin >= v.fecha_inicio}
      formulario={(v, cambiar) => (
        <>
          <CampoTexto rotulo="Nombre" valor={v.nombre} alCambiar={(nombre) => cambiar({ nombre })} autoFocus placeholder="Semana Santa" />
          <div className="rejilla-2">
            <CampoTexto rotulo="Primer día" type="date" valor={v.fecha_inicio} alCambiar={(fecha_inicio) => cambiar({ fecha_inicio })} />
            <CampoTexto
              rotulo="Último día"
              type="date"
              min={v.fecha_inicio || undefined}
              valor={v.fecha_fin}
              alCambiar={(fecha_fin) => cambiar({ fecha_fin })}
              error={v.fecha_inicio && v.fecha_fin && v.fecha_fin < v.fecha_inicio ? 'No puede ser anterior al primer día' : undefined}
            />
          </div>
          <Aviso>Después de guardar, cargue sus precios desde el botón Tarifas de la fila.</Aviso>
        </>
      )}
    />
  );
}

// ───────────────────────── RF-12: descuentos por tipo de cliente

interface ValoresTipoCliente {
  nombre: string;
  modo: ModoDescuento;
  porcentaje: string;
  monto: number | null;
  activo: boolean;
}

const aPorcentaje = (texto: string) => Number(texto.replace(',', '.'));

export function TiposCliente() {
  return (
    <Catalogo<TipoCliente, ValoresTipoCliente>
      ruta="/tipos-cliente"
      titulo="Descuentos"
      descripcion="Descuento sobre el alojamiento por tipo de cliente, por ejemplo vendedores. Puede ser un porcentaje o un monto fijo por noche. Recepción lo aplica en el check-in a cualquier cliente cuando hace falta; no alcanza a consumos ni daños."
      rotuloNuevo="Nuevo descuento"
      rotuloEditar="Editar descuento"
      iconoVacio="porcentaje"
      angosta
      nombreDe={(t) => t.nombre}
      columnas={[
        { titulo: 'Tipo de cliente', celda: (t) => <span className="cfg-nombre">{t.nombre}</span> },
        { titulo: 'Descuento sobre el alojamiento', num: true, celda: (t) => (descuentoDe(t) ? textoDescuento(descuentoDe(t)) : <span className="tenue">Sin descuento</span>) },
      ]}
      vacio={() => ({ nombre: '', modo: 'monto', porcentaje: '0', monto: null, activo: true })}
      deFila={(t) => ({ nombre: t.nombre, modo: t.descuento_modo, porcentaje: String(t.descuento_pct).replace('.', ','), monto: t.descuento_monto || null, activo: !!t.activo })}
      aCuerpo={(v) => ({
        nombre: v.nombre.trim(),
        descuento_modo: v.modo,
        descuento_pct: v.modo === 'porcentaje' ? aPorcentaje(v.porcentaje) || 0 : 0,
        descuento_monto: v.modo === 'monto' ? (v.monto ?? 0) : 0,
        activo: v.activo,
      })}
      valido={(v) => !!v.nombre.trim() && (v.modo === 'monto' ? (v.monto ?? 0) >= 0 : aPorcentaje(v.porcentaje) >= 0 && aPorcentaje(v.porcentaje) <= 100)}
      formulario={(v, cambiar) => (
        <>
          <CampoTexto rotulo="Tipo de cliente" valor={v.nombre} alCambiar={(nombre) => cambiar({ nombre })} autoFocus placeholder="Vendedor" />
          <div className="campo">
            <span className="rotulo">Cómo se descuenta</span>
            <Segmentos<ModoDescuento>
              valor={v.modo}
              alCambiar={(modo) => cambiar({ modo })}
              opciones={[
                { valor: 'monto', rotulo: 'Monto fijo por noche', icono: 'dinero' },
                { valor: 'porcentaje', rotulo: 'Porcentaje', icono: 'porcentaje' },
              ]}
            />
          </div>
          {v.modo === 'monto' ? (
            <Campo rotulo="Monto que se descuenta por noche" ayuda="Se resta de la tarifa de cada noche, una sola vez por habitación">
              {(id) => (
                <div style={{ width: 200 }}>
                  <EntradaMonto id={id} valor={v.monto} alCambiar={(monto) => cambiar({ monto })} placeholder="0" />
                </div>
              )}
            </Campo>
          ) : (
            <Campo rotulo="Porcentaje de descuento" ayuda="Entre 0 y 100, sobre el alojamiento y las personas adicionales" error={aPorcentaje(v.porcentaje) > 100 ? 'No puede superar el 100 %' : undefined}>
              {(id) => (
                <div className="con-prefijo" style={{ width: 140 }}>
                  <span className="prefijo">%</span>
                  <Entrada id={id} className="entrada-num" inputMode="decimal" value={v.porcentaje} onChange={(e) => cambiar({ porcentaje: e.target.value.replace(/[^\d,.]/g, '') })} />
                </div>
              )}
            </Campo>
          )}
        </>
      )}
    />
  );
}
