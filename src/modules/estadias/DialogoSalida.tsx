import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { NOMBRE_CONCEPTO, NOMBRE_FORMA_PAGO, type ConceptoCargo, type FormaPago } from '../../../shared/tipos';
import { api, consulta, ErrorApi, mensajeDe } from '../../api';
import { useConfig, useMonedas, useRefrescar } from '../../datos';
import { enEscritorio, imprimir, type FormatoImpresion } from '../../escritorio';
import { Icono } from '../../design/Icono';
import { Aviso, Boton, Campo, CampoTexto, Cargando, Casilla, Dialogo, Entrada, EntradaMonto, Selector, useAvisar } from '../../design/ui';
import { ahoraLocal, fechaHoraCorta, gs, hora, noches, nombreCompleto } from '../../formato';
import { useSesion } from '../../sesion';
import { EditorPagos, lineaVacia, pagosCompletos, pagosParaEnviar, type LineaPago } from '../caja/EditorPagos';
import { DialogoFactura } from './DialogoFactura';
import type { DetalleEstadia, VistaSalida } from './tipos';

const ORDEN: ConceptoCargo[] = ['alojamiento', 'persona_adicional', 'desayuno', 'hora_extra', 'dia_adicional', 'consumo', 'dano', 'ajuste'];

interface Resultado {
  comprobante: { id: number; tipo: string; numero: string; estado: string };
  vuelto: number;
}

/** RF-28: check-out con hora de salida, desglose previo, cobro y comprobante. */
export function DialogoSalida({ detalle, alCerrar }: { detalle: DetalleEstadia; alCerrar: () => void }) {
  const { esAdmin } = useSesion();
  const navegar = useNavigate();
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const config = useConfig();
  const monedas = useMonedas();
  const id = detalle.estadia.id;

  const [salida, setSalida] = useState(ahoraLocal());
  const [pagos, setPagos] = useState<LineaPago[] | null>(null);
  const [ajuste, setAjuste] = useState<{ monto: number | null; motivo: string } | null>(null);
  const [sinObjetos, setSinObjetos] = useState(false);
  const [devolucion, setDevolucion] = useState<FormaPago>('efectivo');
  const [receptor, setReceptor] = useState({
    nombre: detalle.titular.razon_social ?? nombreCompleto(detalle.titular),
    documento: detalle.titular.ruc ?? detalle.titular.documento ?? '',
  });
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [factura, setFactura] = useState(false);

  const vista = useQuery({
    queryKey: ['estadia', id, 'salida', salida],
    queryFn: () => api.get<VistaSalida>(`/estadias/${id}/salida${consulta({ salida })}`),
    placeholderData: keepPreviousData,
    retry: false,
    enabled: !resultado,
  });

  const formato: FormatoImpresion = config.data?.impresion.formato ?? 'ticket';
  const imprimirComprobante = async (comprobanteId: number, f: FormatoImpresion) => {
    try {
      await imprimir(`/imprimir/comprobante/${comprobanteId}`, f);
    } catch (e) {
      avisar.error(mensajeDe(e));
    }
  };

  if (resultado && factura) {
    return <DialogoFactura comprobanteId={resultado.comprobante.id} alCerrar={() => setFactura(false)} />;
  }
  if (resultado) {
    const cerrar = () => {
      alCerrar();
      navegar('/');
    };
    return (
      <Dialogo
        titulo="Check-out registrado"
        descripcion={`Habitación ${detalle.habitacion.numero} · pasa a "En limpieza"`}
        ancho="ancho"
        alCerrar={cerrar}
        pie={
          <>
            <Boton icono="factura" onClick={() => setFactura(true)}>
              Datos para la factura
            </Boton>
            <Boton icono="imprimir" onClick={() => imprimirComprobante(resultado.comprobante.id, 'a4')}>
              Imprimir en A4
            </Boton>
            <Boton icono="imprimir" onClick={() => imprimirComprobante(resultado.comprobante.id, 'ticket')}>
              Imprimir ticket
            </Boton>
            <Boton variante="primario" icono="check" onClick={cerrar}>
              Listo
            </Boton>
          </>
        }
      >
        <div className="columna">
          {resultado.vuelto > 0 && (
            <div className="est-recargo ninguno">
              <Icono nombre="dinero" tam={22} />
              <div>
                <strong>Vuelto a entregar</strong>
                En guaraníes, en efectivo.
              </div>
              <span className="monto">{gs(resultado.vuelto)}</span>
            </div>
          )}
          <dl className="datos">
            <dt>{resultado.comprobante.tipo === 'factura' ? 'Factura electrónica' : 'Comprobante interno'}</dt>
            <dd>N.º {resultado.comprobante.numero}</dd>
          </dl>
          {resultado.comprobante.estado === 'pendiente_envio' && (
            <Aviso tono="alerta">
              La factura quedó pendiente de envío al proveedor. El check-out y el cobro ya están registrados; se puede reenviar desde la estadía.
            </Aviso>
          )}
          {resultado.comprobante.estado === 'rechazado' && <Aviso tono="error">El proveedor rechazó la factura. Revise los datos del receptor y reenvíe desde la estadía.</Aviso>}
        </div>
      </Dialogo>
    );
  }

  const v = vista.data;
  const recargo = v?.recargo ?? null;
  const diferenciaAjuste = recargo && ajuste?.monto != null ? ajuste.monto - recargo.monto_final : 0;
  const saldo = (v?.cuenta.resumen.saldo ?? 0) + diferenciaAjuste;
  const total = (v?.cuenta.resumen.total ?? 0) + diferenciaAjuste;
  const lineas = pagos ?? [lineaVacia(Math.max(0, saldo))];
  const objetosOk = !v || v.objetos_pendientes.length === 0 || sinObjetos;
  const ajusteOk = !ajuste || (ajuste.monto != null && ajuste.motivo.trim().length > 0);
  const pagoOk = saldo <= 0 || pagosCompletos(lineas, monedas.data ?? [], saldo);
  const cantidadNoches = v?.cuenta.cargos.filter((c) => c.concepto === 'alojamiento').length ?? 0;

  const confirmar = async () => {
    setError('');
    setOcupado(true);
    try {
      const r = await api.post<Resultado>(`/estadias/${id}/salida`, {
        salida,
        pagos: saldo > 0 ? pagosParaEnviar(lineas) : [],
        ajustes: ajuste && recargo ? [{ clave: recargo.clave, monto_final: ajuste.monto, motivo: ajuste.motivo }] : undefined,
        devolucion: saldo < 0 ? { forma_pago: devolucion } : null,
        confirmar_objetos: sinObjetos,
        receptor,
      });
      await refrescar();
      setResultado(r);
      if (enEscritorio) void imprimirComprobante(r.comprobante.id, formato);
    } catch (e) {
      setOcupado(false);
      if (e instanceof ErrorApi && e.datos?.alerta === 'objetos_pendientes') setSinObjetos(false);
      setError(mensajeDe(e));
    }
  };

  return (
    <Dialogo
      titulo={`Check-out · habitación ${detalle.habitacion.numero}`}
      descripcion={`${nombreCompleto(detalle.titular)} · entró ${fechaHoraCorta(detalle.estadia.entrada)}`}
      ancho="muy-ancho"
      alCerrar={alCerrar}
      alEnviar={confirmar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="salir" ocupado={ocupado} disabled={!v || vista.isFetching || !objetosOk || !ajusteOk || !pagoOk}>
            {saldo > 0 ? `Cobrar ${gs(saldo)} y cerrar` : 'Confirmar check-out'}
          </Boton>
        </>
      }
    >
      {vista.isError && !v ? (
        <Aviso tono="error">{mensajeDe(vista.error)}</Aviso>
      ) : !v ? (
        <Cargando texto="Calculando la cuenta" />
      ) : (
        <div className="est-dos">
          <div className="columna" style={{ gap: 14 }}>
            <Campo rotulo="Hora de salida" ayuda="Se registra la hora en que el huésped entrega la habitación.">
              {(idCampo) => <Entrada id={idCampo} type="datetime-local" value={salida} max={ahoraLocal()} onChange={(e) => e.target.value && setSalida(e.target.value)} />}
            </Campo>
            {vista.isError && <Aviso tono="error">{mensajeDe(vista.error)}</Aviso>}

            {recargo ? (
              <div className="est-recargo">
                <Icono nombre="reloj" tam={22} />
                <div>
                  <strong>{recargo.concepto === 'dia_adicional' ? 'Día adicional' : `${recargo.cantidad === 1 ? '1 hora extra' : `${recargo.cantidad} horas extra`}`}</strong>
                  {recargo.concepto === 'dia_adicional'
                    ? `Salida a las ${hora(v.salida)}, después de las ${config.data?.negocio.hora_corte_dia}. Se cobra la tarifa del día.`
                    : `Salida a las ${hora(v.salida)}; el check-out es hasta las ${config.data?.negocio.hora_checkout}. ${gs(recargo.precio_unitario)} por hora.`}
                </div>
                <span className="monto">{gs(ajuste?.monto ?? recargo.monto_final)}</span>
              </div>
            ) : (
              <div className="est-recargo ninguno">
                <Icono nombre="check-circulo" tam={22} />
                <div>
                  <strong>Sin recargo por horario</strong>
                  Salida a las {hora(v.salida)}.
                </div>
              </div>
            )}

            {recargo && esAdmin && !ajuste && (
              <div>
                <Boton tam="s" icono="editar" onClick={() => setAjuste({ monto: recargo.monto_final, motivo: '' })}>
                  Ajustar el recargo
                </Boton>
              </div>
            )}
            {recargo && ajuste && (
              <div className="pago-linea">
                <div className="fila-entre">
                  <span className="rotulo">Ajuste del recargo (calculado: {gs(recargo.monto_calculado)})</span>
                  <Boton variante="fantasma" tam="s" soloIcono icono="x" title="Quitar el ajuste" onClick={() => setAjuste(null)} />
                </div>
                <div className="rejilla-2">
                  <EntradaMonto valor={ajuste.monto} alCambiar={(monto) => setAjuste({ ...ajuste, monto })} aria-label="Monto final del recargo" />
                  <Entrada value={ajuste.motivo} onChange={(e) => setAjuste({ ...ajuste, motivo: e.target.value })} placeholder="Motivo del ajuste" aria-label="Motivo del ajuste" />
                </div>
              </div>
            )}

            <dl className="datos">
              {ORDEN.filter((c) => v.cuenta.resumen.por_concepto[c]).map((c) => (
                <div key={c} style={{ display: 'contents' }}>
                  <dt>
                    {NOMBRE_CONCEPTO[c]}
                    {c === 'alojamiento' && ` · ${noches(cantidadNoches)}`}
                  </dt>
                  <dd className="num">{gs((v.cuenta.resumen.por_concepto[c] ?? 0) + (recargo?.concepto === c ? diferenciaAjuste : 0))}</dd>
                </div>
              ))}
              <div className="linea" />
              <dt className="destacado">Total de la cuenta</dt>
              <dd className="num destacado">{gs(total)}</dd>
              {v.cuenta.resumen.sena > 0 && (
                <>
                  <dt>Seña de la reserva</dt>
                  <dd className="num">− {gs(v.cuenta.resumen.sena)}</dd>
                </>
              )}
              {v.cuenta.resumen.pagado > 0 && (
                <>
                  <dt>Pagos anteriores</dt>
                  <dd className="num">− {gs(v.cuenta.resumen.pagado)}</dd>
                </>
              )}
            </dl>

            {v.objetos_pendientes.length > 0 && (
              <Aviso tono="alerta" icono="llave">
                <strong>Objetos sin devolver</strong>
                <div>{v.objetos_pendientes.map((o) => `${o.objeto}${o.cantidad > 1 ? ` (${o.cantidad - o.devuelto_cantidad})` : ''}`).join(', ')}</div>
                <div style={{ marginTop: 6 }}>
                  <Casilla marcada={sinObjetos} alCambiar={setSinObjetos}>
                    Confirmo la salida sin la devolución
                  </Casilla>
                </div>
              </Aviso>
            )}
          </div>

          <div className="columna" style={{ gap: 14 }}>
            {saldo > 0 && <EditorPagos pagos={lineas} alCambiar={setPagos} aCobrar={saldo} rotuloTotal="Saldo a cobrar" />}
            {saldo === 0 && (
              <Aviso tono="exito">
                <strong>La cuenta está saldada.</strong> No hay nada que cobrar.
              </Aviso>
            )}
            {saldo < 0 && (
              <div className="columna">
                <Aviso tono="info">
                  <strong>El huésped tiene {gs(-saldo)} a favor.</strong> Se registra la devolución como egreso de caja.
                </Aviso>
                <Campo rotulo="Se devuelve por">
                  {(idCampo) => (
                    <Selector id={idCampo} value={devolucion} onChange={(e) => setDevolucion(e.target.value as FormaPago)}>
                      {(Object.keys(NOMBRE_FORMA_PAGO) as FormaPago[]).map((f) => (
                        <option key={f} value={f}>
                          {NOMBRE_FORMA_PAGO[f]}
                        </option>
                      ))}
                    </Selector>
                  )}
                </Campo>
              </div>
            )}

            <section className="columna" style={{ gap: 10 }}>
              <span className="seccion-titulo">Datos para el comprobante</span>
              <div className="rejilla-2">
                <CampoTexto rotulo="Nombre o razón social" valor={receptor.nombre} alCambiar={(nombre) => setReceptor({ ...receptor, nombre })} />
                <CampoTexto rotulo="RUC o cédula" valor={receptor.documento} alCambiar={(documento) => setReceptor({ ...receptor, documento })} />
              </div>
            </section>
            {error && <Aviso tono="error">{error}</Aviso>}
          </div>
        </div>
      )}
    </Dialogo>
  );
}
