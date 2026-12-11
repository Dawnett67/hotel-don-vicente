import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { NOMBRE_CONCEPTO, NOMBRE_CONCEPTO_MOVIMIENTO, NOMBRE_FORMA_PAGO, textoDescuento, type ConceptoCargo, type ConceptoMovimiento } from '../../../shared/tipos';
import { api, ErrorApi, mensajeDe } from '../../api';
import { useConfig, useRefrescar } from '../../datos';
import { imprimir } from '../../escritorio';
import { Icono } from '../../design/Icono';
import { Aviso, Boton, Cargando, Contador, Entrada, Etiqueta, Panel, useAvisar, useConfirmar } from '../../design/ui';
import { edad, fecha, fechaCorta, fechaHoraCorta, gs, hora, hoy, monto, noches, nombreCompleto, num, personas } from '../../formato';
import { Pagina } from '../../layout/Shell';
import { useSesion } from '../../sesion';
import { ICONO_FORMA_PAGO } from '../caja/EditorPagos';
import { BuscadorCliente } from '../clientes/SelectorCliente';
import { DialogoFactura } from './DialogoFactura';
import { DialogoSalida } from './DialogoSalida';
import { DialogoAjusteCargo, DialogoAjusteGeneral, DialogoCambioHabitacion, DialogoCobro, DialogoConsumo, DialogoDano, DialogoDescuento, DialogoObjeto, DialogoVehiculo } from './DialogosEstadia';
import './estadia.css';
import type { Cargo, DetalleEstadia } from './tipos';

const ORDEN: ConceptoCargo[] = ['alojamiento', 'persona_adicional', 'desayuno', 'hora_extra', 'dia_adicional', 'consumo', 'dano', 'ajuste'];

type Ventana = 'consumo' | 'cobro' | 'dano' | 'ajuste' | 'habitacion' | 'objeto' | 'vehiculo' | 'salida' | 'descuento' | null;

export function Estadia() {
  const { id } = useParams();
  const [parametros, setParametros] = useSearchParams();
  const { esAdmin } = useSesion();
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const confirmar = useConfirmar();
  const config = useConfig();
  const [ventana, setVentana] = useState<Ventana>(null);
  const [cargoAjuste, setCargoAjuste] = useState<Cargo | null>(null);
  const [agregando, setAgregando] = useState(false);
  const [facturaDe, setFacturaDe] = useState<number | null>(null);

  const consulta = useQuery({ queryKey: ['estadia', id], queryFn: () => api.get<DetalleEstadia>(`/estadias/${id}`) });
  const d = consulta.data;

  // El tablero abre esta pantalla directo en el consumo, el vehículo o el check-out
  useEffect(() => {
    if (!d || d.estadia.estado !== 'activa') return;
    if (parametros.get('salida')) setVentana('salida');
    else if (parametros.get('consumo')) setVentana('consumo');
    else if (parametros.get('vehiculo')) setVentana('vehiculo');
    if (parametros.size > 0) setParametros({}, { replace: true });
  }, [d?.estadia.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (consulta.isLoading) return <Cargando />;
  if (!d) {
    return (
      <Pagina titulo="Estadía" volver={{ a: '/estadias', rotulo: 'Estadías' }}>
        <Aviso tono="error">{mensajeDe(consulta.error)}</Aviso>
      </Pagina>
    );
  }

  const e = d.estadia;
  const activa = e.estado === 'activa';
  const edadLimite = config.data?.negocio.edad_nino_sin_costo ?? 5;
  const presentes = d.huespedes.filter((h) => !h.hasta);
  const pendientesObjetos = d.objetos.filter((o) => o.devuelto_cantidad < o.cantidad).length;

  const ejecutar = async (accion: () => Promise<unknown>, exito: string) => {
    try {
      await accion();
      await refrescar();
      avisar.exito(exito);
    } catch (err) {
      avisar.error(mensajeDe(err));
    }
  };

  const agregarHuesped = async (clienteId: number, confirmarNoDeseado = false) => {
    try {
      await api.post(`/estadias/${e.id}/huespedes`, { cliente_id: clienteId, confirmar_no_deseado: confirmarNoDeseado });
      await refrescar();
      avisar.exito('Persona agregada. El adicional se cobra desde esta noche.');
      setAgregando(false);
    } catch (err) {
      if (err instanceof ErrorApi && err.datos?.alerta === 'no_deseado') {
        const r = await confirmar({ titulo: 'Cliente no deseado', mensaje: err.message, confirmar: 'Agregar de todos modos', peligro: true });
        if (r.ok) await agregarHuesped(clienteId, true);
        return;
      }
      avisar.error(mensajeDe(err));
    }
  };

  const retirar = async (huespedId: number, nombre: string) => {
    const r = await confirmar({ titulo: `Retirar a ${nombre}`, mensaje: 'Deja de contarse desde esta noche. El resto de la estadía sigue igual.', confirmar: 'Retirar' });
    if (r.ok) await ejecutar(() => api.del(`/estadias/${e.id}/huespedes/${huespedId}`), 'Persona retirada de la estadía');
  };

  const anularCargo = async (c: Cargo) => {
    const r = await confirmar({ titulo: 'Anular cargo', mensaje: `${c.descripcion} · ${gs(c.monto_final)}`, conMotivo: true, confirmar: 'Anular', peligro: true });
    if (r.ok) await ejecutar(() => api.post(`/cargos/${c.id}/anular`, { motivo: r.motivo }), 'Cargo anulado');
  };

  const anularEstadia = async () => {
    const r = await confirmar({
      titulo: 'Anular la estadía',
      mensaje: 'Úselo solo si se cargó por error. La estadía queda guardada como anulada y la habitación vuelve a estar libre.',
      conMotivo: true,
      confirmar: 'Anular estadía',
      peligro: true,
    });
    if (r.ok) await ejecutar(() => api.post(`/estadias/${e.id}/anular`, { motivo: r.motivo }), 'Estadía anulada');
  };

  const reenviarFactura = (comprobanteId: number) => ejecutar(() => api.post(`/comprobantes/${comprobanteId}/enviar`), 'Factura enviada al proveedor');

  const cantidadNoches = d.cargos.filter((c) => c.concepto === 'alojamiento').length;

  return (
    <Pagina
      volver={{ a: '/', rotulo: 'Tablero' }}
      titulo={
        <span className="fila" style={{ gap: 12 }}>
          Habitación {d.habitacion.numero}
          <Etiqueta tono={activa ? 'bordo' : e.estado === 'finalizada' ? 'gris' : 'rojo'} icono={activa ? 'cama' : e.estado === 'finalizada' ? 'check' : 'x'}>
            {activa ? 'Estadía activa' : e.estado === 'finalizada' ? 'Finalizada' : 'Anulada'}
          </Etiqueta>
        </span>
      }
      subtitulo={
        <>
          <Link to={`/clientes/${d.titular.id}`}>{nombreCompleto(d.titular)}</Link> · {d.habitacion.tipo} · {personas(d.personas.total)} · entró {fechaHoraCorta(e.entrada)} ·{' '}
          {e.salida ? `salió ${fechaHoraCorta(e.salida)}` : `sale ${fechaCorta(e.salida_prevista)}`}
        </>
      }
      acciones={
        <>
          <Boton icono="imprimir" onClick={() => imprimir(`/imprimir/cuenta/${e.id}`).catch((err) => avisar.error(mensajeDe(err)))}>
            Imprimir cuenta
          </Boton>
          {activa && (
            <>
              <Boton icono="botella" onClick={() => setVentana('consumo')}>
                Cargar consumo
              </Boton>
              <Boton icono="dinero" disabled={d.resumen.saldo <= 0} onClick={() => setVentana('cobro')}>
                Registrar pago
              </Boton>
              <Boton variante="primario" icono="salir" onClick={() => setVentana('salida')}>
                Check-out
              </Boton>
            </>
          )}
        </>
      }
    >
      {e.estado === 'anulada' && (
        <Aviso tono="error" className="est-aviso">
          <strong>Estadía anulada.</strong> {e.anulado_motivo}
        </Aviso>
      )}
      {!!d.titular.no_deseado && activa && (
        <Aviso tono="error" icono="bloqueo">
          <strong>El titular está marcado como cliente no deseado.</strong>
        </Aviso>
      )}

      <div className="est-cuerpo" style={{ marginTop: e.estado === 'anulada' || d.titular.no_deseado ? 14 : 0 }}>
        <div className="est-columna">
          <Panel
            titulo="Cuenta"
            icono="factura"
            sinRelleno
            acciones={
              activa && (
                <>
                  <Boton tam="s" icono="alerta" onClick={() => setVentana('dano')}>
                    Daño o pérdida
                  </Boton>
                  {esAdmin && (
                    <Boton tam="s" icono="porcentaje" onClick={() => setVentana('ajuste')}>
                      Descuento o recargo
                    </Boton>
                  )}
                </>
              )
            }
          >
            <table className="tabla est-cuenta">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Detalle</th>
                  <th className="num">Cant.</th>
                  <th className="num">Precio</th>
                  <th className="num">Monto</th>
                  <th style={{ width: 76 }} />
                </tr>
              </thead>
              <tbody>
                {ORDEN.filter((c) => d.cargos.some((x) => x.concepto === c)).map((concepto) => (
                  <GrupoCargos
                    key={concepto}
                    concepto={concepto}
                    cargos={d.cargos.filter((x) => x.concepto === concepto)}
                    subtotal={d.resumen.por_concepto[concepto] ?? 0}
                    nota={concepto === 'alojamiento' ? noches(cantidadNoches) : undefined}
                    editable={activa}
                    esAdmin={esAdmin}
                    alAjustar={setCargoAjuste}
                    alAnular={anularCargo}
                  />
                ))}
                {d.cargos.length === 0 && (
                  <tr>
                    <td colSpan={6} className="tenue">
                      La cuenta no tiene cargos.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <div className="est-totales">
              <dl className="datos">
                <dt>Total de la cuenta</dt>
                <dd className="num">{gs(d.resumen.total)}</dd>
                {d.resumen.diferencia !== 0 && (
                  <>
                    <dt>Calculado por el sistema</dt>
                    <dd className="num suave">{gs(d.resumen.total_calculado)}</dd>
                  </>
                )}
                {d.resumen.sena > 0 && (
                  <>
                    <dt>Seña de la reserva</dt>
                    <dd className="num">− {gs(d.resumen.sena)}</dd>
                  </>
                )}
                {d.resumen.pagado !== 0 && (
                  <>
                    <dt>Pagos recibidos</dt>
                    <dd className="num">− {gs(d.resumen.pagado)}</dd>
                  </>
                )}
                <div className="linea" />
                <div className={`saldo ${d.resumen.saldo <= 0 ? 'pago' : ''}`} style={{ display: 'contents' }}>
                  <dt>{d.resumen.saldo < 0 ? 'Saldo a favor del huésped' : 'Saldo pendiente'}</dt>
                  <dd className="num">{gs(Math.abs(d.resumen.saldo))}</dd>
                </div>
              </dl>
            </div>
          </Panel>

          <Panel titulo="Pagos" icono="dinero" sinRelleno>
            {d.pagos.length === 0 ? (
              <div className="panel-vacio">Todavía no se registraron pagos.</div>
            ) : (
              <table className="tabla">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Concepto</th>
                    <th>Forma de pago</th>
                    <th>Recibió</th>
                    <th className="num">Monto</th>
                  </tr>
                </thead>
                <tbody>
                  {d.pagos.map((p) => (
                    <tr key={p.id}>
                      <td className="suave">{fechaHoraCorta(p.fecha)}</td>
                      <td>{NOMBRE_CONCEPTO_MOVIMIENTO[p.concepto as ConceptoMovimiento] ?? p.concepto}</td>
                      <td>
                        <span className="fila" style={{ gap: 6 }}>
                          <Icono nombre={ICONO_FORMA_PAGO[p.forma_pago]} tam={15} className="suave" />
                          {NOMBRE_FORMA_PAGO[p.forma_pago]}
                          {p.moneda !== 'PYG' && <span className="tenue">{monto(p.monto, p.moneda)}</span>}
                          {p.referencia && <span className="tenue">{p.referencia}</span>}
                        </span>
                      </td>
                      <td className="suave">{p.usuario}</td>
                      <td className="num">
                        {p.tipo === 'egreso' ? '− ' : ''}
                        {num(p.monto_gs)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          {d.comprobantes.length > 0 && (
            <Panel titulo="Comprobantes" icono="gastos" sinRelleno>
              <ul className="est-lista">
                {d.comprobantes.map((c) => (
                  <li key={c.id}>
                    <div className="crece">
                      <div className="titulo">
                        {c.tipo === 'factura' ? 'Factura electrónica' : 'Comprobante interno'} N.º {c.numero}
                      </div>
                      <div className="sub num">
                        {fechaHoraCorta(c.fecha)} · {gs(c.total)}
                        {c.cdc && ` · CDC ${c.cdc.slice(0, 12)}…`}
                      </div>
                    </div>
                    {c.estado === 'pendiente_envio' && <Etiqueta tono="ambar">Pendiente de envío</Etiqueta>}
                    {c.estado === 'rechazado' && <Etiqueta tono="rojo">Rechazada</Etiqueta>}
                    {c.estado === 'aprobado' && <Etiqueta tono="verde">Aprobada</Etiqueta>}
                    {(c.estado === 'pendiente_envio' || c.estado === 'rechazado') && (
                      <Boton tam="s" icono="actualizar" onClick={() => reenviarFactura(c.id)}>
                        Reenviar
                      </Boton>
                    )}
                    <Boton tam="s" icono="factura" onClick={() => setFacturaDe(c.id)}>
                      Datos para la factura
                    </Boton>
                    <Boton tam="s" icono="imprimir" onClick={() => imprimir(`/imprimir/comprobante/${c.id}`, 'ticket').catch((err) => avisar.error(mensajeDe(err)))}>
                      Ticket
                    </Boton>
                    <Boton tam="s" icono="imprimir" onClick={() => imprimir(`/imprimir/comprobante/${c.id}`, 'a4').catch((err) => avisar.error(mensajeDe(err)))}>
                      A4
                    </Boton>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>

        <div className="est-columna">
          <Panel
            titulo="Huéspedes"
            icono="clientes"
            sinRelleno
            acciones={
              <Etiqueta icono="clientes">
                {d.personas.pagan} de {d.habitacion.capacidad_max}
              </Etiqueta>
            }
          >
            <ul className="est-lista">
              {d.huespedes.map((h) => {
                const anios = edad(h.fecha_nacimiento);
                return (
                  <li key={h.id} className={h.hasta ? 'retirado' : ''}>
                    <div className="crece">
                      <div className="fila" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <Link to={`/clientes/${h.cliente_id}`} className="titulo" style={{ color: 'inherit' }}>
                          {nombreCompleto(h)}
                        </Link>
                        {!!h.es_titular && <Etiqueta tono="bordo">Titular</Etiqueta>}
                        {h.adicional && !h.hasta && h.paga && <Etiqueta tono="ambar">Adicional</Etiqueta>}
                        {!h.paga && <Etiqueta tono="verde">Sin costo</Etiqueta>}
                      </div>
                      <div className="sub">
                        {h.documento ? `C.I. ${h.documento}` : 'Sin documento'}
                        {anios != null && ` · ${anios} ${anios === 1 ? 'año' : 'años'}`}
                        {h.adicional && ` · desde ${fechaHoraCorta(h.desde)}`}
                        {h.hasta && ` · se retiró ${fechaHoraCorta(h.hasta)}`}
                      </div>
                    </div>
                    {activa && !h.es_titular && !h.hasta && <Boton variante="fantasma" tam="s" soloIcono icono="x" title={`Retirar a ${nombreCompleto(h)}`} onClick={() => retirar(h.id, nombreCompleto(h))} />}
                  </li>
                );
              })}
            </ul>
            {activa && (
              <div className="est-pie-panel">
                {agregando ? (
                  <div className="columna" style={{ gap: 6 }}>
                    <BuscadorCliente breve autoFocus placeholder="Buscar o registrar a la persona" excluir={presentes.map((h) => h.cliente_id)} alElegir={(c) => agregarHuesped(c.id)} />
                    <span className="tenue" style={{ fontSize: 'var(--t-12)' }}>
                      Los menores de {edadLimite} años no pagan. A las demás personas se les cobra el adicional desde esta noche.
                    </span>
                  </div>
                ) : (
                  <Boton tam="s" icono="usuario-mas" onClick={() => setAgregando(true)}>
                    Agregar persona
                  </Boton>
                )}
              </div>
            )}
          </Panel>

          <Panel
            titulo="Estadía"
            icono="cama"
            acciones={
              activa && (
                <Boton tam="s" icono="cambiar" onClick={() => setVentana('habitacion')}>
                  Cambiar habitación
                </Boton>
              )
            }
          >
            <dl className="datos">
              <dt>Habitación</dt>
              <dd>
                {d.habitacion.numero} · {d.habitacion.tipo}
              </dd>
              <dt>Entrada</dt>
              <dd>{fechaHoraCorta(e.entrada)}</dd>
              <dt>{e.salida ? 'Salida' : 'Salida prevista'}</dt>
              <dd>
                {e.salida ? (
                  fechaHoraCorta(e.salida)
                ) : activa ? (
                  <Entrada
                    type="date"
                    value={e.salida_prevista}
                    min={hoy()}
                    onChange={(ev) => ev.target.value && ejecutar(() => api.put(`/estadias/${e.id}/salida-prevista`, { fecha: ev.target.value }), 'Salida prevista actualizada')}
                    style={{ width: 160, marginLeft: 'auto', height: 30 }}
                    aria-label="Salida prevista"
                  />
                ) : (
                  fecha(e.salida_prevista)
                )}
              </dd>
              <dt>Descuento</dt>
              <dd>
                <span className="fila" style={{ justifyContent: 'flex-end', gap: 8 }}>
                  <span>
                    {d.descuento ? textoDescuento(d.descuento) : <span className="tenue">Sin descuento</span>}
                    {d.descuento && e.descuento_motivo && <span className="suave"> · {e.descuento_motivo}</span>}
                  </span>
                  {activa && (
                    <Boton tam="s" icono="porcentaje" onClick={() => setVentana('descuento')}>
                      {d.descuento ? 'Cambiar' : 'Aplicar'}
                    </Boton>
                  )}
                </span>
              </dd>
              {d.titular.telefono && (
                <>
                  <dt>Teléfono</dt>
                  <dd>{d.titular.telefono}</dd>
                </>
              )}
            </dl>
            {e.observaciones && <Aviso className="est-nota">{e.observaciones}</Aviso>}
            {d.tramos.length > 1 && (
              <div className="columna" style={{ gap: 4, marginTop: 12 }}>
                <span className="seccion-titulo">Cambios de habitación</span>
                {d.tramos.map((t) => (
                  <div key={t.id} className="suave" style={{ fontSize: 'var(--t-12)' }}>
                    {fechaHoraCorta(t.desde)} · {t.numero} {t.tipo}
                    {t.motivo && ` · ${t.motivo}`}
                  </div>
                ))}
              </div>
            )}
          </Panel>

          {/* El vehículo no se pide en el check-in: se anota acá cuando el huésped ya estacionó */}
          <Panel
            titulo="Vehículo"
            icono="auto"
            sinRelleno
            acciones={
              activa && (
                <Boton tam="s" icono={d.vehiculo ? 'editar' : 'mas'} onClick={() => setVentana('vehiculo')}>
                  {d.vehiculo ? 'Cambiar' : 'Cargar'}
                </Boton>
              )
            }
          >
            {d.vehiculo ? (
              <ul className="est-lista">
                <li>
                  <div className="crece">
                    <div className="titulo">{d.vehiculo.chapa}</div>
                    <div className="sub">{[d.vehiculo.modelo, d.vehiculo.color].filter(Boolean).join(' · ') || 'Sin modelo ni color cargados'}</div>
                  </div>
                </li>
              </ul>
            ) : (
              <div className="panel-vacio">{activa ? 'Todavía no se cargó el vehículo.' : 'No se registró ningún vehículo.'}</div>
            )}
          </Panel>

          <Panel titulo="Desayunos" icono="cafe" sinRelleno acciones={<span className="tenue num">{gs(d.precio_desayuno)} por persona</span>}>
            <ul className="est-lista">
              {d.desayunos.map((dia) => (
                <li key={dia.fecha}>
                  <div className="crece">
                    <div className="titulo">{fechaCorta(dia.fecha)}</div>
                    <div className="sub num">{dia.cantidad > 0 ? gs(dia.cantidad * d.precio_desayuno) : 'Sin desayuno'}</div>
                  </div>
                  {activa ? (
                    <Contador
                      valor={dia.cantidad}
                      max={Math.max(d.personas.total, dia.cantidad)}
                      alCambiar={(cantidad) => ejecutar(() => api.put(`/estadias/${e.id}/desayunos`, { dias: [{ fecha: dia.fecha, cantidad }] }), 'Desayuno actualizado')}
                    />
                  ) : (
                    <span className="num">{dia.cantidad}</span>
                  )}
                </li>
              ))}
            </ul>
            {activa && d.desayunos.length > 1 && (
              <div className="est-pie-panel fila">
                <Boton
                  tam="s"
                  icono="check"
                  onClick={() => ejecutar(() => api.put(`/estadias/${e.id}/desayunos`, { dias: d.desayunos.map((x) => ({ fecha: x.fecha, cantidad: d.personas.pagan })) }), 'Desayuno marcado todos los días')}
                >
                  Todos los días
                </Boton>
                <Boton tam="s" variante="fantasma" onClick={() => ejecutar(() => api.put(`/estadias/${e.id}/desayunos`, { dias: d.desayunos.map((x) => ({ fecha: x.fecha, cantidad: 0 })) }), 'Desayunos quitados')}>
                  Ninguno
                </Boton>
              </div>
            )}
          </Panel>

          <Panel
            titulo="Objetos entregados"
            icono="llave"
            sinRelleno
            acciones={
              activa ? (
                <Boton tam="s" icono="mas" onClick={() => setVentana('objeto')}>
                  Entregar
                </Boton>
              ) : (
                pendientesObjetos > 0 && <Etiqueta tono="ambar">{pendientesObjetos === 1 ? '1 sin devolver' : `${pendientesObjetos} sin devolver`}</Etiqueta>
              )
            }
          >
            {d.objetos.length === 0 ? (
              <div className="panel-vacio">No se entregó ningún objeto.</div>
            ) : (
              <ul className="est-lista">
                {d.objetos.map((o) => {
                  const devuelto = o.devuelto_cantidad >= o.cantidad;
                  return (
                    <li key={o.id}>
                      <div className="crece">
                        <div className="titulo">
                          {o.objeto}
                          {o.cantidad > 1 && ` × ${o.cantidad}`}
                        </div>
                        <div className="sub">
                          Entregado {fechaHoraCorta(o.entregado_en)}
                          {devuelto && o.devuelto_en && ` · devuelto ${hora(o.devuelto_en)}`}
                        </div>
                      </div>
                      {devuelto ? (
                        <Etiqueta tono="verde" icono="check">
                          Devuelto
                        </Etiqueta>
                      ) : (
                        <Boton tam="s" icono="check" onClick={() => ejecutar(() => api.put(`/estadias/${e.id}/objetos/${o.id}`, {}), 'Devolución registrada')}>
                          Devuelto
                        </Boton>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          {activa && esAdmin && (
            <div>
              <Boton variante="peligro" tam="s" icono="x-circulo" onClick={anularEstadia}>
                Anular estadía cargada por error
              </Boton>
            </div>
          )}
        </div>
      </div>

      {ventana === 'consumo' && <DialogoConsumo estadiaId={e.id} habitacion={d.habitacion.numero} alCerrar={() => setVentana(null)} />}
      {ventana === 'cobro' && <DialogoCobro estadiaId={e.id} saldo={d.resumen.saldo} alCerrar={() => setVentana(null)} />}
      {ventana === 'dano' && <DialogoDano estadiaId={e.id} alCerrar={() => setVentana(null)} />}
      {ventana === 'ajuste' && <DialogoAjusteGeneral estadiaId={e.id} alCerrar={() => setVentana(null)} />}
      {ventana === 'habitacion' && <DialogoCambioHabitacion detalle={d} alCerrar={() => setVentana(null)} />}
      {ventana === 'objeto' && <DialogoObjeto estadiaId={e.id} alCerrar={() => setVentana(null)} />}
      {ventana === 'vehiculo' && <DialogoVehiculo detalle={d} alCerrar={() => setVentana(null)} />}
      {ventana === 'salida' && <DialogoSalida detalle={d} alCerrar={() => setVentana(null)} />}
      {ventana === 'descuento' && <DialogoDescuento detalle={d} alCerrar={() => setVentana(null)} />}
      {facturaDe != null && <DialogoFactura comprobanteId={facturaDe} alCerrar={() => setFacturaDe(null)} />}
      {cargoAjuste && <DialogoAjusteCargo cargo={cargoAjuste} alCerrar={() => setCargoAjuste(null)} />}
    </Pagina>
  );
}

interface PropsGrupo {
  concepto: ConceptoCargo;
  cargos: Cargo[];
  subtotal: number;
  nota?: string;
  editable: boolean;
  esAdmin: boolean;
  alAjustar: (c: Cargo) => void;
  alAnular: (c: Cargo) => void;
}

function GrupoCargos({ concepto, cargos, subtotal, nota, editable, esAdmin, alAjustar, alAnular }: PropsGrupo) {
  return (
    <>
      <tr className="grupo">
        <td colSpan={4}>
          {NOMBRE_CONCEPTO[concepto]}
          {nota && <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 500 }}> · {nota}</span>}
        </td>
        <td className="num">{num(subtotal)}</td>
        <td />
      </tr>
      {cargos.map((c) => {
        const manual = !c.clave;
        const puedeAnular = editable && manual && (concepto !== 'ajuste' || esAdmin) && !c.pagado_movimiento_id;
        return (
          <tr key={c.id}>
            <td className="fecha">{fechaCorta(c.fecha)}</td>
            <td>
              {c.descripcion}
              {!!c.pagado_movimiento_id && (
                <span style={{ marginLeft: 8 }}>
                  <Etiqueta tono="verde" icono="check">
                    Pagado
                  </Etiqueta>
                </span>
              )}
              {!!c.ajustado && concepto !== 'ajuste' && (
                <div className="motivo">
                  Ajustado{c.ajuste_por_nombre ? ` por ${c.ajuste_por_nombre}` : ''}: {c.ajuste_motivo}
                </div>
              )}
            </td>
            <td className="num">{concepto === 'ajuste' ? '' : num(c.cantidad)}</td>
            <td className="num">{concepto === 'ajuste' ? '' : num(c.precio_unitario)}</td>
            <td className="num">
              {!!c.ajustado && concepto !== 'ajuste' && <span className="antes">{num(c.monto_calculado)}</span>}
              {num(c.monto_final)}
            </td>
            <td className="acciones">
              <span className="accion-fila">
                {editable && esAdmin && concepto !== 'ajuste' && <Boton variante="fantasma" tam="s" soloIcono icono="editar" title="Ajustar el monto" onClick={() => alAjustar(c)} />}
                {puedeAnular && <Boton variante="fantasma" tam="s" soloIcono icono="x" title="Anular este cargo" onClick={() => alAnular(c)} />}
              </span>
            </td>
          </tr>
        );
      })}
    </>
  );
}
