import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api, mensajeDe } from '../../api';
import { textoDescuento } from '../../../shared/tipos';
import { useMonedas, useProductos, useRefrescar, useTiposCliente } from '../../datos';
import { Area, Aviso, Boton, Campo, CampoTexto, Cargando, Contador, Dialogo, EntradaMonto, Segmentos, Selector, useAvisar } from '../../design/ui';
import { gs, personas } from '../../formato';
import { EditorPagos, lineaVacia, pagosCompletos, pagosParaEnviar, totalPagos, type LineaPago } from '../caja/EditorPagos';
import { useTablero } from '../tablero/Tablero';
import { descuentoElegido, descuentoParaEnviar, eleccionDeEstadia, eleccionValida, SelectorDescuento, type EleccionDescuento } from './SelectorDescuento';
import type { Cargo, DetalleEstadia } from './tipos';

/** Envía, refresca todo y cierra. Devuelve el estado para el botón y el aviso de error. */
function useEnvio(alTerminar: () => void, mensajeExito: string) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const enviar = async (accion: () => Promise<unknown>) => {
    setError('');
    setOcupado(true);
    try {
      await accion();
      await refrescar();
      avisar.exito(mensajeExito);
      alTerminar();
    } catch (e) {
      setError(mensajeDe(e));
      setOcupado(false);
    }
  };
  return { enviar, error, ocupado };
}

// ───────────────────────── RF-29, RF-30: consumos

export function DialogoConsumo({ estadiaId, habitacion, alCerrar }: { estadiaId: number; habitacion: string; alCerrar: () => void }) {
  const productos = useProductos();
  const monedas = useMonedas();
  const [cantidades, setCantidades] = useState<Record<number, number>>({});
  const [momento, setMomento] = useState<'pendiente' | 'ahora'>('pendiente');
  const [pagos, setPagos] = useState<LineaPago[]>([lineaVacia()]);
  const { enviar, error, ocupado } = useEnvio(alCerrar, 'Consumo cargado a la cuenta');

  const activos = (productos.data ?? []).filter((p) => p.activo);
  const categorias = useMemo(() => [...new Set(activos.map((p) => p.categoria))], [activos]);
  const total = activos.reduce((s, p) => s + (cantidades[p.id] ?? 0) * p.precio, 0);
  const items = activos.filter((p) => cantidades[p.id] > 0).map((p) => ({ producto_id: p.id, cantidad: cantidades[p.id] }));
  const cubierto = momento === 'pendiente' || pagosCompletos(pagos, monedas.data ?? [], total);

  const cambiarMomento = (m: 'pendiente' | 'ahora') => {
    setMomento(m);
    if (m === 'ahora') setPagos([lineaVacia(total)]);
  };

  return (
    <Dialogo
      titulo="Cargar consumo"
      descripcion={`Habitación ${habitacion}`}
      ancho="ancho"
      alCerrar={alCerrar}
      alEnviar={() => enviar(() => api.post(`/estadias/${estadiaId}/consumos`, { items, pagos: momento === 'ahora' ? pagosParaEnviar(pagos) : undefined }))}
      pie={
        <>
          <span className="crece num" style={{ fontWeight: 650 }}>
            Total {gs(total)}
          </span>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={ocupado} disabled={items.length === 0 || !cubierto}>
            {momento === 'ahora' ? 'Cobrar y cargar' : 'Cargar a la cuenta'}
          </Boton>
        </>
      }
    >
      {productos.isLoading ? (
        <Cargando />
      ) : (
        <div className="columna" style={{ gap: 18 }}>
          {categorias.map((categoria) => (
            <section key={categoria} className="columna" style={{ gap: 8 }}>
              <span className="seccion-titulo">{categoria}</span>
              <div className="est-productos">
                {activos
                  .filter((p) => p.categoria === categoria)
                  .map((p) => (
                    <div key={p.id} className={`est-producto ${cantidades[p.id] ? 'elegido' : ''}`}>
                      <div className="crece">
                        <div className="nombre">{p.nombre}</div>
                        <div className="precio num">{gs(p.precio)}</div>
                      </div>
                      <Contador valor={cantidades[p.id] ?? 0} alCambiar={(v) => setCantidades((c) => ({ ...c, [p.id]: v }))} />
                    </div>
                  ))}
              </div>
            </section>
          ))}
          {activos.length === 0 && <Aviso>No hay productos cargados. Se agregan en Configuración › Productos.</Aviso>}

          {items.length > 0 && (
            <section className="columna" style={{ gap: 10 }}>
              <Segmentos
                valor={momento}
                alCambiar={cambiarMomento}
                opciones={[
                  { valor: 'pendiente', rotulo: 'Queda pendiente para el check-out', icono: 'factura' },
                  { valor: 'ahora', rotulo: 'Se paga ahora', icono: 'dinero' },
                ]}
              />
              {momento === 'ahora' && <EditorPagos pagos={pagos} alCambiar={setPagos} aCobrar={total} rotuloTotal="Total del consumo" />}
            </section>
          )}
          {error && <Aviso tono="error">{error}</Aviso>}
        </div>
      )}
    </Dialogo>
  );
}

// ───────────────────────── RF-39: cobro parcial o total durante la estadía

export function DialogoCobro({ estadiaId, saldo, alCerrar }: { estadiaId: number; saldo: number; alCerrar: () => void }) {
  const monedas = useMonedas();
  const [pagos, setPagos] = useState<LineaPago[]>([lineaVacia(saldo)]);
  const { enviar, error, ocupado } = useEnvio(alCerrar, 'Pago registrado');
  const recibido = totalPagos(pagos, monedas.data ?? []);
  const efectivo = totalPagos(pagos.filter((p) => p.forma_pago === 'efectivo'), monedas.data ?? []);
  const valido = recibido > 0 && recibido - saldo <= efectivo;

  return (
    <Dialogo
      titulo="Registrar pago"
      descripcion="Puede cobrar una parte ahora y el resto en el check-out."
      ancho="ancho"
      alCerrar={alCerrar}
      alEnviar={() => enviar(() => api.post(`/estadias/${estadiaId}/pagos`, { pagos: pagosParaEnviar(pagos) }))}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={ocupado} disabled={!valido}>
            Registrar pago
          </Boton>
        </>
      }
    >
      <div className="columna">
        <EditorPagos pagos={pagos} alCambiar={setPagos} aCobrar={saldo} rotuloTotal="Saldo de la cuenta" />
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}

// ───────────────────────── RF-27: daños y pérdidas

export function DialogoDano({ estadiaId, alCerrar }: { estadiaId: number; alCerrar: () => void }) {
  const [descripcion, setDescripcion] = useState('');
  const [monto, setMonto] = useState<number | null>(null);
  const { enviar, error, ocupado } = useEnvio(alCerrar, 'Daño registrado en la cuenta');
  return (
    <Dialogo
      titulo="Registrar daño o pérdida"
      descripcion="Se suma a la cuenta y queda en el historial del cliente."
      alCerrar={alCerrar}
      alEnviar={() => enviar(() => api.post(`/estadias/${estadiaId}/danos`, { descripcion, monto }))}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={ocupado} disabled={!descripcion.trim() || !monto}>
            Registrar
          </Boton>
        </>
      }
    >
      <div className="columna">
        <CampoTexto rotulo="Descripción" valor={descripcion} alCambiar={setDescripcion} autoFocus placeholder="Por ejemplo: control remoto roto" />
        <Campo rotulo="Monto a cobrar">{() => <EntradaMonto valor={monto} alCambiar={setMonto} />}</Campo>
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}

// ───────────────────────── RF-38: ajuste de montos (administrador)

export function DialogoAjusteCargo({ cargo, alCerrar }: { cargo: Cargo; alCerrar: () => void }) {
  const [monto, setMonto] = useState<number | null>(cargo.monto_final);
  const [motivo, setMotivo] = useState(cargo.ajuste_motivo ?? '');
  const { enviar, error, ocupado } = useEnvio(alCerrar, 'Monto ajustado');
  return (
    <Dialogo
      titulo="Ajustar monto"
      descripcion={cargo.descripcion}
      alCerrar={alCerrar}
      alEnviar={() => enviar(() => api.put(`/cargos/${cargo.id}`, { monto_final: monto, motivo }))}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={ocupado} disabled={monto == null || !motivo.trim()}>
            Guardar ajuste
          </Boton>
        </>
      }
    >
      <div className="columna">
        <dl className="datos">
          <dt>Monto calculado por el sistema</dt>
          <dd className="num">{gs(cargo.monto_calculado)}</dd>
        </dl>
        <Campo rotulo="Monto final a cobrar">{() => <EntradaMonto valor={monto} alCambiar={setMonto} autoFocus />}</Campo>
        <Campo rotulo="Motivo" ayuda="Se guarda con su usuario y aparece en el historial del cliente.">
          {(id) => <Area id={id} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Descuento, cortesía, excepción…" />}
        </Campo>
        {monto != null && monto !== cargo.monto_calculado && (
          <Aviso tono="info">
            Diferencia de {gs(Math.abs(monto - cargo.monto_calculado))} {monto < cargo.monto_calculado ? 'a favor del huésped' : 'de recargo'}.
          </Aviso>
        )}
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}

export function DialogoAjusteGeneral({ estadiaId, alCerrar }: { estadiaId: number; alCerrar: () => void }) {
  const [tipo, setTipo] = useState<'descuento' | 'recargo'>('descuento');
  const [monto, setMonto] = useState<number | null>(null);
  const [motivo, setMotivo] = useState('');
  const { enviar, error, ocupado } = useEnvio(alCerrar, 'Ajuste agregado a la cuenta');
  return (
    <Dialogo
      titulo="Descuento o recargo"
      descripcion="Línea manual sobre el total de la cuenta."
      alCerrar={alCerrar}
      alEnviar={() => enviar(() => api.post(`/estadias/${estadiaId}/ajustes`, { monto: (monto ?? 0) * (tipo === 'descuento' ? -1 : 1), motivo }))}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={ocupado} disabled={!monto || !motivo.trim()}>
            Agregar
          </Boton>
        </>
      }
    >
      <div className="columna">
        <Segmentos
          valor={tipo}
          alCambiar={setTipo}
          opciones={[
            { valor: 'descuento', rotulo: 'Descuento', icono: 'menos' },
            { valor: 'recargo', rotulo: 'Recargo', icono: 'mas' },
          ]}
        />
        <Campo rotulo="Monto">{() => <EntradaMonto valor={monto} alCambiar={setMonto} autoFocus />}</Campo>
        <Campo rotulo="Motivo">{(id) => <Area id={id} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}</Campo>
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}

// ───────────────────────── RF-24: cambio de habitación

export function DialogoCambioHabitacion({ detalle, alCerrar }: { detalle: DetalleEstadia; alCerrar: () => void }) {
  const tablero = useTablero();
  const [habitacion, setHabitacion] = useState('');
  const [motivo, setMotivo] = useState('');
  const { enviar, error, ocupado } = useEnvio(alCerrar, 'Habitación cambiada');
  const libres = (tablero.data?.habitaciones ?? []).filter((h) => h.estado_visible === 'libre');
  const elegida = libres.find((h) => String(h.id) === habitacion);

  return (
    <Dialogo
      titulo="Cambiar de habitación"
      descripcion={`Ahora en la ${detalle.habitacion.numero} · ${detalle.habitacion.tipo}. El cambio queda en el historial de la estadía.`}
      alCerrar={alCerrar}
      alEnviar={() => enviar(() => api.post(`/estadias/${detalle.estadia.id}/habitacion`, { habitacion_id: Number(habitacion), motivo }))}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="cambiar" ocupado={ocupado} disabled={!habitacion}>
            Cambiar habitación
          </Boton>
        </>
      }
    >
      <div className="columna">
        <Campo rotulo="Habitación nueva">
          {(id) => (
            <Selector id={id} value={habitacion} onChange={(e) => setHabitacion(e.target.value)} autoFocus>
              <option value="">Elegir entre las libres</option>
              {libres.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.numero} · {h.tipo} · hasta {h.capacidad_max}
                </option>
              ))}
            </Selector>
          )}
        </Campo>
        {elegida && elegida.tipo_id !== detalle.habitacion.tipo_id && (
          <Aviso tono="info">
            Cambia el tipo de habitación a {elegida.tipo}. Desde esta noche se cobra la tarifa de ese tipo para {personas(detalle.personas.pagan)}.
          </Aviso>
        )}
        <CampoTexto rotulo="Motivo" valor={motivo} alCambiar={setMotivo} placeholder="Opcional" />
        <Aviso>La habitación {detalle.habitacion.numero} pasa a "En limpieza".</Aviso>
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}

// ───────────────────────── RF-26: objetos entregados

export function DialogoObjeto({ estadiaId, alCerrar }: { estadiaId: number; alCerrar: () => void }) {
  const catalogo = useQuery({ queryKey: ['objetos'], queryFn: () => api.get<{ id: number; nombre: string; activo: number }[]>('/objetos?activos=1') });
  const [objeto, setObjeto] = useState('');
  const [otro, setOtro] = useState('');
  const [cantidad, setCantidad] = useState(1);
  const { enviar, error, ocupado } = useEnvio(alCerrar, 'Entrega registrada');
  const nombre = objeto === '__otro' ? otro.trim() : objeto;

  return (
    <Dialogo
      titulo="Entregar objeto"
      descripcion="Se controla su devolución al hacer el check-out."
      alCerrar={alCerrar}
      alEnviar={() => enviar(() => api.post(`/estadias/${estadiaId}/objetos`, { objeto: nombre, cantidad }))}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={ocupado} disabled={!nombre}>
            Registrar entrega
          </Boton>
        </>
      }
    >
      <div className="columna">
        <Campo rotulo="Objeto">
          {(id) => (
            <Selector id={id} value={objeto} onChange={(e) => setObjeto(e.target.value)} autoFocus>
              <option value="">Elegir</option>
              {(catalogo.data ?? []).map((o) => (
                <option key={o.id} value={o.nombre}>
                  {o.nombre}
                </option>
              ))}
              <option value="__otro">Otro…</option>
            </Selector>
          )}
        </Campo>
        {objeto === '__otro' && <CampoTexto rotulo="Descripción" valor={otro} alCambiar={setOtro} autoFocus />}
        <Campo rotulo="Cantidad">{() => <Contador valor={cantidad} alCambiar={setCantidad} min={1} max={20} />}</Campo>
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}

// ───────────────────────── RF-15: vehículo de la estadía, cargado después del check-in

interface VehiculoHuesped {
  id: number;
  chapa: string;
  modelo: string | null;
  color: string | null;
  propietario: string;
  es_titular: number;
}

const NUEVO = 'nuevo';
const NINGUNO = 'ninguno';

export function DialogoVehiculo({ detalle, alCerrar }: { detalle: DetalleEstadia; alCerrar: () => void }) {
  const estadiaId = detalle.estadia.id;
  const actual = detalle.vehiculo;
  const registrados = useQuery({ queryKey: ['estadia', String(estadiaId), 'vehiculos'], queryFn: () => api.get<VehiculoHuesped[]>(`/estadias/${estadiaId}/vehiculos`) });
  // sin elegir todavía: se propone el que ya tiene la estadía, el primero registrado o la carga de uno nuevo
  const [elegido, setElegido] = useState<string | null>(null);
  const [chapa, setChapa] = useState('');
  const [modelo, setModelo] = useState('');
  const [color, setColor] = useState('');
  const { enviar, error, ocupado } = useEnvio(alCerrar, 'Vehículo de la estadía actualizado');

  // el vehículo que ya tiene la estadía se muestra siempre, aunque su dueño se haya retirado
  const cargados = registrados.data ?? [];
  const lista = actual && !cargados.some((v) => v.id === actual.id) ? [{ ...actual, propietario: '', es_titular: 1 }, ...cargados] : cargados;
  const eleccion = elegido ?? (actual ? String(actual.id) : lista.length > 0 ? String(lista[0].id) : NUEVO);
  const esNuevo = eleccion === NUEVO;
  const sinCambios = eleccion === (actual ? String(actual.id) : NINGUNO);
  const titular = `${detalle.titular.nombre} ${detalle.titular.apellido}`.trim();

  const guardar = () =>
    enviar(() => api.put(`/estadias/${estadiaId}/vehiculo`, esNuevo ? { chapa, modelo, color } : { vehiculo_id: eleccion === NINGUNO ? null : Number(eleccion) }));

  return (
    <Dialogo
      titulo={actual ? 'Cambiar vehículo' : 'Cargar vehículo'}
      descripcion={`Habitación ${detalle.habitacion.numero} · ${titular}`}
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={ocupado} disabled={registrados.isLoading || (esNuevo ? !chapa.trim() : sinCambios)}>
            Guardar vehículo
          </Boton>
        </>
      }
    >
      {registrados.isLoading ? (
        <Cargando />
      ) : (
        <div className="columna">
          {(lista.length > 0 || actual) && (
            <Campo rotulo="Vehículo">
              {(id) => (
                <Selector id={id} value={eleccion} onChange={(e) => setElegido(e.target.value)}>
                  {lista.map((v) => (
                    <option key={v.id} value={v.id}>
                      {[v.chapa, v.modelo, v.color].filter(Boolean).join(' · ')}
                      {v.es_titular ? '' : ` (de ${v.propietario})`}
                    </option>
                  ))}
                  <option value={NUEVO}>Otro vehículo…</option>
                  <option value={NINGUNO}>Sin vehículo</option>
                </Selector>
              )}
            </Campo>
          )}
          {esNuevo && (
            <>
              <CampoTexto rotulo="Número de chapa" valor={chapa} alCambiar={(v) => setChapa(v.toUpperCase())} autoFocus />
              <div className="rejilla-2">
                <CampoTexto rotulo="Modelo" valor={modelo} alCambiar={setModelo} />
                <CampoTexto rotulo="Color" valor={color} alCambiar={setColor} />
              </div>
              <span className="tenue" style={{ fontSize: 'var(--t-12)' }}>
                Queda guardado en la ficha de {titular} para sus próximas visitas.
              </span>
            </>
          )}
          {error && <Aviso tono="error">{error}</Aviso>}
        </div>
      )}
    </Dialogo>
  );
}

// ───────────────────────── RF-12: descuento de la estadía, para cualquier cliente

export function DialogoDescuento({ detalle, alCerrar }: { detalle: DetalleEstadia; alCerrar: () => void }) {
  const tipos = useTiposCliente();
  const [eleccion, setEleccion] = useState<EleccionDescuento>(() => eleccionDeEstadia(detalle.estadia, detalle.descuento));
  const { enviar, error, ocupado } = useEnvio(alCerrar, 'Descuento actualizado. La cuenta se recalculó.');
  const nuevo = descuentoElegido(eleccion, tipos.data);
  const cambio = textoDescuento(nuevo) !== textoDescuento(detalle.descuento) || eleccion.clase === 'puntual';

  return (
    <Dialogo
      titulo="Descuento de la estadía"
      descripcion={`Habitación ${detalle.habitacion.numero} · ahora: ${textoDescuento(detalle.descuento).toLowerCase()}`}
      alCerrar={alCerrar}
      alEnviar={() => enviar(() => api.put(`/estadias/${detalle.estadia.id}/descuento`, { descuento: descuentoParaEnviar(eleccion) }))}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={ocupado} disabled={!cambio || !eleccionValida(eleccion)}>
            Guardar descuento
          </Boton>
        </>
      }
    >
      <div className="columna">
        <SelectorDescuento valor={eleccion} alCambiar={setEleccion} />
        <Aviso tono="info">Se recalculan todas las noches de esta estadía con el descuento elegido. El cambio queda en la auditoría con su usuario.</Aviso>
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}
