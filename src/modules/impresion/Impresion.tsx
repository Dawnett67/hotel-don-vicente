import { useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Route, Routes, useParams, useSearchParams } from 'react-router';
import { NOMBRE_CONCEPTO_MOVIMIENTO, NOMBRE_FORMA_PAGO, type Config, type ConceptoMovimiento, type FormaPago } from '../../../shared/tipos';
import { api, mensajeDe } from '../../api';
import logoColor from '../../assets/logo/logo.svg';
import logoNegro from '../../assets/logo/logo-negro.svg';
import { useConfig } from '../../datos';
import { Aviso, Boton, Cargando } from '../../design/ui';
import { ahoraLocal, fecha, fechaHora, monto as montoMoneda, num } from '../../formato';
import './impresion.css';

type Formato = 'ticket' | 'a4';

// ───────────────────────── Marco común

interface PropsHoja {
  formato: Formato;
  config: Config;
  listo: boolean;
  children: ReactNode;
}

/**
 * Presenta el documento, define el tamaño de página y avisa cuándo está listo.
 * La aplicación de escritorio espera `window.__listoParaImprimir` para imprimir sin diálogo;
 * en el navegador, `?auto=1` abre el diálogo de impresión.
 */
function Hoja({ formato, config, listo, children }: PropsHoja) {
  const [parametros] = useSearchParams();
  const papel = useRef<HTMLDivElement>(null);
  const ancho = config.impresion.ancho_mm;

  useEffect(() => {
    if (!listo || !papel.current) return;
    let cancelado = false;
    const estilo = document.createElement('style');
    document.head.appendChild(estilo);
    // El alto se mide recién cuando cargaron las tipografías y las imágenes (logo y QR):
    // medir antes deja la página corta y el ticket se parte en dos.
    const imagenes = [...papel.current.querySelectorAll('img')].map((img) =>
      img.complete
        ? null
        : new Promise<void>((resolver) => {
            img.addEventListener('load', () => resolver(), { once: true });
            img.addEventListener('error', () => resolver(), { once: true });
          }),
    );
    void Promise.all([document.fonts.ready, ...imagenes]).then(() => {
      if (cancelado || !papel.current) return;
      if (formato === 'ticket') {
        // el alto de la página es el del contenido: el rollo corta donde termina el ticket
        const altoMm = Math.ceil((papel.current.getBoundingClientRect().height * 25.4) / 96) + 6;
        estilo.textContent = `@page { size: ${ancho}mm ${altoMm}mm; margin: 0 }`;
        (window as any).__altoTicketMm = altoMm;
      } else {
        estilo.textContent = '@page { size: A4; margin: 14mm }';
      }
      (window as any).__listoParaImprimir = true;
      if (parametros.get('auto')) {
        window.addEventListener('afterprint', () => window.close(), { once: true });
        setTimeout(() => window.print(), 150);
      }
    });
    return () => {
      cancelado = true;
      estilo.remove();
    };
  }, [listo, formato, ancho, parametros]);

  return (
    <div className="imp-fondo">
      <div className="imp-barra">
        <Boton variante="primario" icono="imprimir" onClick={() => window.print()}>
          Imprimir
        </Boton>
        <Boton icono="x" onClick={() => window.close()}>
          Cerrar
        </Boton>
      </div>
      <div ref={papel} className={formato === 'ticket' ? `imp-ticket ancho-${ancho}` : 'imp-a4'}>
        {children}
      </div>
    </div>
  );
}

function useFormato(): Formato {
  const [parametros] = useSearchParams();
  return parametros.get('formato') === 'a4' ? 'a4' : 'ticket';
}

function Documento({ consulta, children }: { consulta: { isLoading: boolean; error: unknown; data: unknown }; children: () => ReactNode }) {
  const config = useConfig();
  if (consulta.isLoading || config.isLoading) return <Cargando />;
  if (consulta.error || !consulta.data || !config.data) {
    return (
      <div style={{ padding: 24 }}>
        <Aviso tono="error">{mensajeDe(consulta.error ?? config.error)}</Aviso>
      </div>
    );
  }
  return <>{children()}</>;
}

/** Encabezado del ticket con los datos configurados del hotel (RF-01). */
function EncabezadoTicket({ config }: { config: Config }) {
  const h = config.hotel;
  return (
    <div className="centro">
      <img className="logo-ticket" src={h.logo || logoNegro} alt="" />
      {h.razon_social && h.razon_social !== h.nombre && <div className="hotel">{h.razon_social}</div>}
      {h.ruc && <div>RUC {h.ruc}</div>}
      {h.direccion && (
        <div>
          {h.direccion}
          {h.ciudad && ` · ${h.ciudad}`}
        </div>
      )}
      {h.telefono && <div>Tel. {h.telefono}</div>}
    </div>
  );
}

function Par({ a, b, clase }: { a: ReactNode; b: ReactNode; clase?: string }) {
  return (
    <div className={`par ${clase ?? ''}`}>
      <span>{a}</span>
      <span>{b}</span>
    </div>
  );
}

const cdcEnGrupos = (cdc: string) => cdc.replace(/(.{4})/g, '$1 ').trim();

function useQr(texto: string | null | undefined) {
  const [imagen, setImagen] = useState<string | null>(null);
  useEffect(() => {
    if (!texto) return;
    QRCode.toDataURL(texto, { margin: 0, width: 320, errorCorrectionLevel: 'M' }).then(setImagen);
  }, [texto]);
  return { imagen, listo: !texto || !!imagen };
}

// ───────────────────────── Comprobante de cobro o KuDE (RF-40)

interface Item {
  concepto: string;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  monto: number;
  iva: number;
}

interface PagoDoc {
  fecha: string;
  forma_pago: FormaPago;
  moneda: string;
  monto: number;
  monto_gs: number;
  es_sena: boolean;
  tipo: 'ingreso' | 'egreso';
  concepto: string;
}

interface DatosComprobante {
  id: number;
  tipo: 'interno' | 'factura';
  numero: string;
  estado: string;
  cdc: string | null;
  qr: string | null;
  proveedor: string;
  documento: {
    tipo: 'interno' | 'factura';
    numero: string;
    fecha: string;
    timbrado: string | null;
    timbrado_vigencia: string | null;
    emisor: Config['hotel'];
    receptor: { nombre: string; documento: string | null };
    estadia: { habitacion: string; tipo: string; entrada: string; salida: string | null; noches: number; personas: number } | null;
    items: Item[];
    totales: { total: number; gravado_10: number; gravado_5: number; exento: number; iva_10: number; iva_5: number; iva_total: number; sena: number; pagado: number };
    pagos: PagoDoc[];
    pie: string;
  };
}

function rotuloPago(p: PagoDoc): string {
  if (p.concepto === 'vuelto') return 'Vuelto';
  if (p.concepto === 'devolucion') return 'Devolución';
  const forma = NOMBRE_FORMA_PAGO[p.forma_pago];
  const extra = p.moneda !== 'PYG' ? ` ${montoMoneda(p.monto, p.moneda)}` : '';
  return `${p.es_sena ? 'Seña · ' : ''}${forma}${extra}`;
}

function Comprobante() {
  const { id } = useParams();
  const formato = useFormato();
  const config = useConfig();
  const consulta = useQuery({ queryKey: ['comprobante', id], queryFn: () => api.get<DatosComprobante>(`/comprobantes/${id}`) });
  const qr = useQr(consulta.data?.qr);

  return (
    <Documento consulta={consulta}>
      {() => {
        const c = consulta.data!;
        const d = c.documento;
        const esFactura = c.tipo === 'factura';
        const titulo = esFactura ? 'Factura electrónica' : 'Comprobante interno';
        const avisoEstado =
          esFactura && c.estado !== 'aprobado' ? (c.estado === 'rechazado' ? 'Factura rechazada por el proveedor' : 'Pendiente de envío: todavía sin validez fiscal') : null;
        const simulada = c.proveedor === 'simulador';

        if (formato === 'ticket') {
          return (
            <Hoja formato="ticket" config={config.data!} listo={qr.listo}>
              <EncabezadoTicket config={config.data!} />
              <hr />
              <div className="centro">
                <div className="titulo-doc">{esFactura ? 'KuDE de factura electrónica' : titulo}</div>
                <div className="fuerte">N.º {d.numero}</div>
                {d.timbrado && (
                  <div className="chico">
                    Timbrado {d.timbrado}
                    {d.timbrado_vigencia && ` · vigencia desde ${fecha(d.timbrado_vigencia)}`}
                  </div>
                )}
                <div>{fechaHora(d.fecha)}</div>
              </div>
              <hr />
              <Par a="Cliente" b={d.receptor.nombre} />
              {d.receptor.documento && <Par a="RUC o C.I." b={d.receptor.documento} />}
              {d.estadia && (
                <>
                  <Par a="Habitación" b={`${d.estadia.habitacion} · ${d.estadia.tipo}`} />
                  <Par a="Entrada" b={fechaHora(d.estadia.entrada)} />
                  {d.estadia.salida && <Par a="Salida" b={fechaHora(d.estadia.salida)} />}
                  <Par a="Personas" b={d.estadia.personas} />
                </>
              )}
              <hr />
              {d.items.map((i, n) => (
                <div className="item" key={n}>
                  <Par a={i.descripcion} b={num(i.monto)} />
                  {i.cantidad !== 1 && (
                    <div className="detalle">
                      {num(i.cantidad)} × {num(i.precio_unitario)}
                    </div>
                  )}
                </div>
              ))}
              <hr />
              <Par a="TOTAL Gs." b={num(d.totales.total)} clase="total" />
              <hr />
              {d.pagos.map((p, n) => (
                <Par key={n} a={rotuloPago(p)} b={`${p.tipo === 'egreso' ? '− ' : ''}${num(p.monto_gs)}`} />
              ))}
              <hr />
              <div className="chico">
                <div className="fuerte">Liquidación del IVA</div>
                {d.totales.gravado_10 > 0 && <Par a={`Gravado 10 %: ${num(d.totales.gravado_10)}`} b={`IVA ${num(d.totales.iva_10)}`} />}
                {d.totales.gravado_5 > 0 && <Par a={`Gravado 5 %: ${num(d.totales.gravado_5)}`} b={`IVA ${num(d.totales.iva_5)}`} />}
                {d.totales.exento !== 0 && <Par a="Exento" b={num(d.totales.exento)} />}
                <Par a="Total IVA" b={num(d.totales.iva_total)} clase="fuerte" />
              </div>
              {esFactura && c.cdc && (
                <>
                  <hr />
                  {qr.imagen && <img className="qr" src={qr.imagen} alt="Código QR de consulta" />}
                  <div className="centro chico">Consulte la validez de esta factura electrónica con el CDC en ekuatia.set.gov.py/consultas</div>
                  <div className="cdc">{cdcEnGrupos(c.cdc)}</div>
                  <div className="centro chico">Este documento es una representación gráfica de un documento electrónico (XML).</div>
                </>
              )}
              {avisoEstado && (
                <>
                  <hr />
                  <div className="centro fuerte">{avisoEstado}</div>
                </>
              )}
              {simulada && <div className="centro fuerte">SIMULACIÓN · SIN VALIDEZ FISCAL</div>}
              {!esFactura && (
                <>
                  <hr />
                  <div className="centro chico">Comprobante interno. No válido como factura.</div>
                </>
              )}
              {d.pie && (
                <>
                  <hr />
                  <div className="centro">{d.pie}</div>
                </>
              )}
            </Hoja>
          );
        }

        const columna = (i: Item, iva: number) => (i.iva === iva ? num(i.monto) : '');
        return (
          <Hoja formato="a4" config={config.data!} listo={qr.listo}>
            <div className="cabecera">
              <div className="emisor">
                <img src={config.data!.hotel.logo || logoColor} alt="" />
                <div>
                  <div className="nombre">{d.emisor.razon_social || d.emisor.nombre}</div>
                  {d.emisor.direccion && (
                    <div>
                      {d.emisor.direccion}
                      {d.emisor.ciudad && ` · ${d.emisor.ciudad}`}
                    </div>
                  )}
                  {d.emisor.telefono && <div>Tel. {d.emisor.telefono}</div>}
                  {d.emisor.email && <div>{d.emisor.email}</div>}
                </div>
              </div>
              <div className="caja-doc">
                {d.emisor.ruc && <div>RUC {d.emisor.ruc}</div>}
                {d.timbrado && <div>Timbrado N.º {d.timbrado}</div>}
                {d.timbrado_vigencia && <div>Inicio de vigencia {fecha(d.timbrado_vigencia)}</div>}
                <div className="tipo">{titulo}</div>
                <div className="numero">N.º {d.numero}</div>
              </div>
            </div>

            <div className="bloques">
              <div className="bloque">
                <h4>Cliente</h4>
                <div style={{ fontWeight: 650 }}>{d.receptor.nombre}</div>
                {d.receptor.documento && <div>RUC o C.I. {d.receptor.documento}</div>}
                <div>Fecha de emisión: {fechaHora(d.fecha)}</div>
                <div>Condición de venta: contado</div>
              </div>
              {d.estadia && (
                <div className="bloque">
                  <h4>Estadía</h4>
                  <div>
                    Habitación {d.estadia.habitacion} · {d.estadia.tipo} · {d.estadia.personas} {d.estadia.personas === 1 ? 'persona' : 'personas'}
                  </div>
                  <div>Entrada: {fechaHora(d.estadia.entrada)}</div>
                  {d.estadia.salida && <div>Salida: {fechaHora(d.estadia.salida)}</div>}
                  <div>{d.estadia.noches === 1 ? '1 noche' : `${d.estadia.noches} noches`}</div>
                </div>
              )}
            </div>

            <table>
              <thead>
                <tr>
                  <th className="num">Cant.</th>
                  <th>Descripción</th>
                  <th className="num">Precio unitario</th>
                  <th className="num">Exentas</th>
                  <th className="num">5 %</th>
                  <th className="num">10 %</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((i, n) => (
                  <tr key={n}>
                    <td className="num">{num(i.cantidad)}</td>
                    <td>{i.descripcion}</td>
                    <td className="num">{num(i.precio_unitario)}</td>
                    <td className="num">{columna(i, 0)}</td>
                    <td className="num">{columna(i, 5)}</td>
                    <td className="num">{columna(i, 10)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="pie-tabla">
              <div>
                <div className="bloque">
                  <h4>Formas de pago</h4>
                  {d.pagos.map((p, n) => (
                    <div key={n} className="num" style={{ textAlign: 'left' }}>
                      {fecha(p.fecha)} · {rotuloPago(p)}: {p.tipo === 'egreso' ? '− ' : ''}Gs. {num(p.monto_gs)}
                    </div>
                  ))}
                </div>
                <div className="bloque" style={{ marginTop: '4mm' }}>
                  <h4>Liquidación del IVA</h4>
                  <div className="num" style={{ textAlign: 'left' }}>
                    10 %: {num(d.totales.iva_10)} · 5 %: {num(d.totales.iva_5)} · Total IVA: {num(d.totales.iva_total)}
                  </div>
                </div>
              </div>
              <div className="totales">
                {d.totales.gravado_10 > 0 && <Par a="Gravado 10 %" b={num(d.totales.gravado_10)} />}
                {d.totales.gravado_5 > 0 && <Par a="Gravado 5 %" b={num(d.totales.gravado_5)} />}
                {d.totales.exento !== 0 && <Par a="Exento" b={num(d.totales.exento)} />}
                <Par a="Total Gs." b={num(d.totales.total)} clase="total" />
              </div>
            </div>

            {esFactura && c.cdc && (
              <div className="electronico">
                {qr.imagen ? <img src={qr.imagen} alt="Código QR de consulta" /> : <span />}
                <div>
                  <div>Consulte la validez de esta factura electrónica con el número de CDC en https://ekuatia.set.gov.py/consultas</div>
                  <div className="cdc">CDC: {cdcEnGrupos(c.cdc)}</div>
                  <div>ESTE DOCUMENTO ES UNA REPRESENTACIÓN GRÁFICA DE UN DOCUMENTO ELECTRÓNICO (XML)</div>
                  {simulada && <div style={{ fontWeight: 700 }}>SIMULACIÓN · SIN VALIDEZ FISCAL</div>}
                </div>
              </div>
            )}
            {avisoEstado && <div className="pie-hoja" style={{ fontWeight: 700 }}>{avisoEstado}</div>}
            <div className="pie-hoja">
              {!esFactura && <div>Comprobante interno. No válido como factura.</div>}
              {d.pie}
            </div>
          </Hoja>
        );
      }}
    </Documento>
  );
}

// ───────────────────────── Estado de cuenta (antes del check-out)

function Cuenta() {
  const { id } = useParams();
  const config = useConfig();
  const consulta = useQuery({ queryKey: ['estadia', id, 'impresion'], queryFn: () => api.get(`/estadias/${id}`) });

  return (
    <Documento consulta={consulta}>
      {() => {
        const d = consulta.data;
        // agrupa noches iguales en una línea
        const grupos = new Map<string, { descripcion: string; cantidad: number; monto: number; unitario: number }>();
        for (const c of d.cargos as { concepto: string; descripcion: string; cantidad: number; monto_final: number }[]) {
          const unitario = c.cantidad ? c.monto_final / c.cantidad : c.monto_final;
          const descripcion = c.concepto === 'alojamiento' ? `Alojamiento · ${c.descripcion}` : c.concepto === 'persona_adicional' ? `Adicional · ${c.descripcion}` : c.descripcion;
          const clave = `${c.concepto}|${descripcion}|${unitario}`;
          const g = grupos.get(clave);
          if (g) {
            g.cantidad += c.cantidad;
            g.monto += c.monto_final;
          } else grupos.set(clave, { descripcion, cantidad: c.cantidad, monto: c.monto_final, unitario });
        }
        return (
          <Hoja formato="ticket" config={config.data!} listo>
            <EncabezadoTicket config={config.data!} />
            <hr />
            <div className="centro">
              <div className="titulo-doc">Estado de cuenta</div>
              <div>{fechaHora(ahoraLocal())}</div>
            </div>
            <hr />
            <Par a="Habitación" b={`${d.habitacion.numero} · ${d.habitacion.tipo}`} />
            <Par a="Huésped" b={`${d.titular.nombre} ${d.titular.apellido}`} />
            <Par a="Entrada" b={fechaHora(d.estadia.entrada)} />
            <Par a={d.estadia.salida ? 'Salida' : 'Salida prevista'} b={d.estadia.salida ? fechaHora(d.estadia.salida) : fecha(d.estadia.salida_prevista)} />
            <Par a="Personas" b={d.personas.total} />
            <hr />
            {[...grupos.values()].map((g, n) => (
              <div className="item" key={n}>
                <Par a={g.descripcion} b={num(g.monto)} />
                {g.cantidad !== 1 && (
                  <div className="detalle">
                    {num(g.cantidad)} × {num(g.unitario)}
                  </div>
                )}
              </div>
            ))}
            <hr />
            <Par a="Total" b={num(d.resumen.total)} clase="fuerte" />
            {d.resumen.sena > 0 && <Par a="Seña de la reserva" b={`− ${num(d.resumen.sena)}`} />}
            {d.resumen.pagado !== 0 && <Par a="Pagos recibidos" b={`− ${num(d.resumen.pagado)}`} />}
            <Par a="SALDO Gs." b={num(d.resumen.saldo)} clase="total" />
            <hr />
            <div className="centro chico">Documento informativo. No es comprobante de pago.</div>
          </Hoja>
        );
      }}
    </Documento>
  );
}

// ───────────────────────── Recibo de seña

function Sena() {
  const { id } = useParams();
  const config = useConfig();
  const consulta = useQuery({ queryKey: ['reserva', id, 'impresion'], queryFn: () => api.get(`/reservas/${id}`) });
  return (
    <Documento consulta={consulta}>
      {() => {
        const r = consulta.data;
        return (
          <Hoja formato="ticket" config={config.data!} listo>
            <EncabezadoTicket config={config.data!} />
            <hr />
            <div className="centro">
              <div className="titulo-doc">Recibo de seña</div>
              <div className="fuerte">Reserva N.º {r.id}</div>
            </div>
            <hr />
            <Par a="Cliente" b={`${r.nombre} ${r.apellido}`} />
            {r.documento && <Par a="C.I." b={r.documento} />}
            <Par a="Entrada" b={fecha(r.fecha_entrada)} />
            <Par a="Salida" b={fecha(r.fecha_salida)} />
            <Par a="Habitación" b={r.habitacion ? `${r.habitacion} · ${r.tipo}` : r.tipo} />
            <Par a="Personas" b={r.personas + r.ninos} />
            <hr />
            {(r.pagos as { fecha: string; tipo: string; forma_pago: FormaPago; moneda: string; monto: number; monto_gs: number }[]).map((p, n) => (
              <Par
                key={n}
                a={`${fecha(p.fecha)} · ${p.tipo === 'egreso' ? 'Devolución' : NOMBRE_FORMA_PAGO[p.forma_pago]}${p.moneda !== 'PYG' ? ` ${montoMoneda(p.monto, p.moneda)}` : ''}`}
                b={`${p.tipo === 'egreso' ? '− ' : ''}${num(p.monto_gs)}`}
              />
            ))}
            <hr />
            <Par a="SEÑA RECIBIDA Gs." b={num(r.sena)} clase="total" />
            <Par a="Estimado de la estadía" b={num(r.monto_estimado)} />
            <Par a="Saldo estimado" b={num(r.saldo)} clase="fuerte" />
            <hr />
            <div className="centro chico">La seña se descuenta de la cuenta al hacer el check-in.</div>
            {config.data!.hotel.pie_ticket && <div className="centro">{config.data!.hotel.pie_ticket}</div>}
          </Hoja>
        );
      }}
    </Documento>
  );
}

// ───────────────────────── Cierre de caja (RF-34, RF-36)

function Cierre() {
  const { id } = useParams();
  const config = useConfig();
  const consulta = useQuery({ queryKey: ['caja', id, 'impresion'], queryFn: () => api.get(`/caja/${id}`) });
  return (
    <Documento consulta={consulta}>
      {() => {
        const d = consulta.data;
        const caja = d.caja;
        const cerrada = !!caja.cerrada_en;
        const arqueos = d.arqueos as { moneda: string; inicial: number; esperado: number | null; contado: number | null; diferencia: number | null }[];
        const movimientos = (d.movimientos as { anulado: number; tipo: string; concepto: ConceptoMovimiento; monto_gs: number }[]).filter((m) => !m.anulado);
        const egresos = new Map<string, number>();
        for (const m of movimientos.filter((x) => x.tipo === 'egreso')) {
          egresos.set(m.concepto, (egresos.get(m.concepto) ?? 0) + m.monto_gs);
        }
        return (
          <Hoja formato="ticket" config={config.data!} listo>
            <EncabezadoTicket config={config.data!} />
            <hr />
            <div className="centro">
              <div className="titulo-doc">{cerrada ? 'Cierre de caja' : 'Arqueo parcial de caja'}</div>
              <div className="fuerte">Turno {caja.turno_nombre}</div>
            </div>
            <hr />
            <Par a="Responsable" b={caja.usuario} />
            <Par a="Apertura" b={fechaHora(caja.abierta_en)} />
            {cerrada && <Par a="Cierre" b={fechaHora(caja.cerrada_en)} />}
            {cerrada && caja.cerrada_por_nombre && <Par a="Cerró" b={caja.cerrada_por_nombre} />}
            <hr />
            <div className="fuerte">Ingresos por forma de pago</div>
            {(Object.keys(NOMBRE_FORMA_PAGO) as FormaPago[]).map((f) => (
              <Par key={f} a={NOMBRE_FORMA_PAGO[f]} b={num(d.arqueo.por_forma_pago[f])} />
            ))}
            <Par a="Total de ingresos" b={num(d.arqueo.ingresos_gs)} clase="fuerte" />
            <hr />
            <div className="fuerte">Egresos</div>
            {egresos.size === 0 && <div>Sin egresos</div>}
            {[...egresos.entries()].map(([concepto, total]) => (
              <Par key={concepto} a={NOMBRE_CONCEPTO_MOVIMIENTO[concepto as ConceptoMovimiento]} b={num(total)} />
            ))}
            <Par a="Total de egresos" b={num(d.arqueo.egresos_gs)} clase="fuerte" />
            <hr />
            <div className="fuerte">Efectivo en caja</div>
            {(d.arqueo.efectivo as { moneda: string; inicial: number; esperado: number }[]).map((e) => {
              const cierre = arqueos.find((a) => a.moneda === e.moneda);
              return (
                <div key={e.moneda} className="item">
                  <Par a={`Inicial ${e.moneda}`} b={montoMoneda(e.inicial, e.moneda)} />
                  <Par a="Esperado" b={montoMoneda(cierre?.esperado ?? e.esperado, e.moneda)} clase="fuerte" />
                  {cerrada && cierre?.contado != null && (
                    <>
                      <Par a="Contado" b={montoMoneda(cierre.contado, e.moneda)} />
                      <Par a="Diferencia" b={montoMoneda(cierre.diferencia ?? 0, e.moneda)} clase="fuerte" />
                    </>
                  )}
                </div>
              );
            })}
            <hr />
            <Par a="Movimientos registrados" b={movimientos.length} />
            {caja.observaciones && <div>Observaciones: {caja.observaciones}</div>}
            <div className="firma">Entrega</div>
            <div className="firma">Recibe</div>
          </Hoja>
        );
      }}
    </Documento>
  );
}

// ───────────────────────── Página de prueba

function Prueba() {
  const config = useConfig();
  const formato = useFormato();
  if (!config.data) return <Cargando />;
  if (formato === 'a4') {
    return (
      <Hoja formato="a4" config={config.data} listo>
        <div className="cabecera">
          <div className="emisor">
            <img src={config.data.hotel.logo || logoColor} alt="" />
            <div>
              <div className="nombre">{config.data.hotel.razon_social || config.data.hotel.nombre}</div>
              <div>Página de prueba de impresión en A4</div>
            </div>
          </div>
          <div className="caja-doc">
            <div className="tipo">Prueba</div>
            <div>{fechaHora(ahoraLocal())}</div>
          </div>
        </div>
        <p style={{ marginTop: '8mm' }}>Si esta hoja se imprimió completa y con los márgenes parejos, la impresora A4 está bien configurada.</p>
      </Hoja>
    );
  }
  return (
    <Hoja formato="ticket" config={config.data} listo>
      <EncabezadoTicket config={config.data} />
      <hr />
      <div className="centro titulo-doc">Prueba de impresión</div>
      <hr />
      <Par a="Ancho de papel" b={`${config.data.impresion.ancho_mm} mm`} />
      <Par a="Alojamiento · 2 noches" b="400.000" />
      <Par a="Cerveza lata × 2" b="20.000" />
      <Par a="TOTAL Gs." b="420.000" clase="total" />
      <div className="regla">
        <span />
      </div>
      <div className="centro chico">La línea de arriba debe verse completa de borde a borde.</div>
      <hr />
      <div className="centro">{config.data.hotel.pie_ticket}</div>
    </Hoja>
  );
}

export function Impresion() {
  return (
    <Routes>
      <Route path="comprobante/:id" element={<Comprobante />} />
      <Route path="cuenta/:id" element={<Cuenta />} />
      <Route path="sena/:id" element={<Sena />} />
      <Route path="cierre/:id" element={<Cierre />} />
      <Route path="prueba" element={<Prueba />} />
    </Routes>
  );
}
