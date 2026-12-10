import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { NOMBRE_FORMA_PAGO, type FormaPago } from '../../../shared/tipos';
import { api, consulta, mensajeDe } from '../../api';
import { useMonedas } from '../../datos';
import { Icono } from '../../design/Icono';
import { Aviso, Boton, Cajon, Campo, Cargando, Entrada, Etiqueta, Segmentos, Selector, Vacio } from '../../design/ui';
import { fecha, fechaCorta, fechaHora, gs, hora, hoy, num, sumarDias } from '../../formato';
import { ResumenArqueo, useImprimirCierre } from './DialogosCaja';
import { ICONO_FORMA_PAGO } from './EditorPagos';
import { TablaMovimientos } from './TablaMovimientos';
import { lecturaDiferencia, type DetalleCaja, type FilaCierre } from './tiposCaja';

type Agrupacion = 'turno' | 'dia' | 'recepcionista';

interface Grupo {
  clave: string;
  rotulo: string;
  turnos: number;
  ingresos: number;
  egresos: number;
  retiros: number;
  efectivo: number;
  transferencia: number;
  qr: number;
  tarjeta: number;
  diferencia: number;
  conDiferencia: number;
}

function agrupar(filas: FilaCierre[], por: 'dia' | 'recepcionista'): Grupo[] {
  const grupos = new Map<string, Grupo>();
  for (const f of filas) {
    const clave = por === 'dia' ? f.abierta_en.slice(0, 10) : f.usuario;
    let g = grupos.get(clave);
    if (!g) {
      g = { clave, rotulo: por === 'dia' ? fechaCorta(clave) : clave, turnos: 0, ingresos: 0, egresos: 0, retiros: 0, efectivo: 0, transferencia: 0, qr: 0, tarjeta: 0, diferencia: 0, conDiferencia: 0 };
      grupos.set(clave, g);
    }
    g.turnos++;
    g.ingresos += f.ingresos;
    g.egresos += f.egresos;
    g.retiros += f.retiros;
    g.efectivo += f.efectivo;
    g.transferencia += f.transferencia;
    g.qr += f.qr;
    g.tarjeta += f.tarjeta;
    g.diferencia += f.diferencia ?? 0;
    if (f.diferencia) g.conDiferencia++;
  }
  const lista = [...grupos.values()];
  return por === 'dia' ? lista.sort((a, b) => b.clave.localeCompare(a.clave)) : lista.sort((a, b) => b.ingresos - a.ingresos);
}

function Diferencia({ valor }: { valor: number | null }) {
  if (valor == null) return <span className="tenue">—</span>;
  if (valor === 0) return <span className="tenue">0</span>;
  return (
    <span className={`caja-tono-${lecturaDiferencia(valor).tono}`} style={{ fontWeight: 650 }}>
      {valor < 0 ? '− ' : '+ '}
      {num(Math.abs(valor))}
    </span>
  );
}

/** RF-36: reporte de cierres por turno, por día y por recepcionista. */
export function CajaCierres() {
  const [desde, setDesde] = useState(sumarDias(hoy(), -6));
  const [hasta, setHasta] = useState(hoy());
  const [agrupacion, setAgrupacion] = useState<Agrupacion>('turno');
  const [recepcionista, setRecepcionista] = useState('');
  const [abierto, setAbierto] = useState<number | null>(null);
  const rangoValido = desde <= hasta;

  const { data, isLoading, error } = useQuery({
    queryKey: ['caja', 'cierres', desde, hasta],
    queryFn: () => api.get<FilaCierre[]>(`/caja/cierres${consulta({ desde, hasta })}`),
    enabled: rangoValido,
  });

  const todas = data ?? [];
  const recepcionistas = useMemo(() => [...new Set(todas.map((f) => f.usuario))].sort(), [todas]);
  const filas = recepcionista ? todas.filter((f) => f.usuario === recepcionista) : todas;
  const grupos = useMemo(() => (agrupacion === 'turno' ? [] : agrupar(filas, agrupacion)), [filas, agrupacion]);

  const total = filas.reduce(
    (t, f) => ({
      ingresos: t.ingresos + f.ingresos,
      egresos: t.egresos + f.egresos,
      retiros: t.retiros + f.retiros,
      efectivo: t.efectivo + f.efectivo,
      transferencia: t.transferencia + f.transferencia,
      qr: t.qr + f.qr,
      tarjeta: t.tarjeta + f.tarjeta,
      diferencia: t.diferencia + (f.diferencia ?? 0),
    }),
    { ingresos: 0, egresos: 0, retiros: 0, efectivo: 0, transferencia: 0, qr: 0, tarjeta: 0, diferencia: 0 },
  );

  return (
    <>
      <div className="barra-herramientas caja-filtros">
        <div className="fila" style={{ alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <Campo rotulo="Desde">{(id) => <Entrada id={id} type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} />}</Campo>
          <Campo rotulo="Hasta">{(id) => <Entrada id={id} type="date" value={hasta} min={desde} max={hoy()} onChange={(e) => setHasta(e.target.value)} />}</Campo>
          <Campo rotulo="Recepcionista">
            {(id) => (
              <Selector id={id} value={recepcionista} onChange={(e) => setRecepcionista(e.target.value)} style={{ width: 200 }}>
                <option value="">Todos</option>
                {recepcionistas.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </Selector>
            )}
          </Campo>
          <div className="fila" style={{ gap: 4 }}>
            <Boton tam="s" variante="fantasma" onClick={() => { setDesde(hoy()); setHasta(hoy()); }}>
              Hoy
            </Boton>
            <Boton tam="s" variante="fantasma" onClick={() => { setDesde(sumarDias(hoy(), -6)); setHasta(hoy()); }}>
              7 días
            </Boton>
            <Boton tam="s" variante="fantasma" onClick={() => { setDesde(`${hoy().slice(0, 7)}-01`); setHasta(hoy()); }}>
              Este mes
            </Boton>
          </div>
        </div>
        <Segmentos<Agrupacion>
          valor={agrupacion}
          alCambiar={setAgrupacion}
          opciones={[
            { valor: 'turno', rotulo: 'Por turno', icono: 'reloj' },
            { valor: 'dia', rotulo: 'Por día', icono: 'calendario' },
            { valor: 'recepcionista', rotulo: 'Por recepcionista', icono: 'usuario' },
          ]}
        />
      </div>

      {!rangoValido ? (
        <Aviso tono="alerta">La fecha inicial no puede ser posterior a la final.</Aviso>
      ) : error ? (
        <Aviso tono="error">{mensajeDe(error)}</Aviso>
      ) : isLoading ? (
        <Cargando />
      ) : filas.length === 0 ? (
        <section className="panel">
          <Vacio icono="caja" titulo="Sin cierres en ese período">
            No se abrió ninguna caja entre el {fecha(desde)} y el {fecha(hasta)}.
          </Vacio>
        </section>
      ) : (
        <section className="panel caja-tabla-ancha">
          <table className="tabla">
            <thead>
              <tr>
                {agrupacion === 'turno' ? (
                  <>
                    <th>Apertura</th>
                    <th>Turno</th>
                    <th>Recepcionista</th>
                  </>
                ) : (
                  <>
                    <th>{agrupacion === 'dia' ? 'Día' : 'Recepcionista'}</th>
                    <th className="num">Turnos</th>
                  </>
                )}
                <th className="num">Ingresos</th>
                <th className="num">Egresos</th>
                <th className="num" title="Retiros para depósito bancario. No son gastos.">
                  Al banco
                </th>
                <th className="num">Efectivo</th>
                <th className="num" title="Transferencia">
                  Transf.
                </th>
                <th className="num">QR</th>
                <th className="num">Tarjeta</th>
                {agrupacion === 'turno' && (
                  <>
                    <th className="num">Esperado</th>
                    <th className="num">Contado</th>
                  </>
                )}
                <th className="num">Diferencia</th>
              </tr>
            </thead>
            <tbody>
              {agrupacion === 'turno'
                ? filas.map((f) => (
                    <tr key={f.id} className="clic" onClick={() => setAbierto(f.id)}>
                      <td className="caja-hora">
                        {fechaCorta(f.abierta_en)}
                        <div className="caja-sub num">
                          {hora(f.abierta_en)} a {f.cerrada_en ? hora(f.cerrada_en) : '…'}
                        </div>
                      </td>
                      <td>
                        <div className="fila" style={{ gap: 6 }}>
                          {f.turno_nombre}
                          {!f.cerrada_en && <Etiqueta tono="verde">Abierta</Etiqueta>}
                        </div>
                      </td>
                      <td>{f.usuario}</td>
                      <td className="num">{num(f.ingresos)}</td>
                      <td className="num">{f.egresos ? num(f.egresos) : <span className="tenue">0</span>}</td>
                      <td className="num">{f.retiros ? num(f.retiros) : <span className="tenue">0</span>}</td>
                      <td className="num">{num(f.efectivo)}</td>
                      <td className="num">{num(f.transferencia)}</td>
                      <td className="num">{num(f.qr)}</td>
                      <td className="num">{num(f.tarjeta)}</td>
                      <td className="num">{f.esperado == null ? <span className="tenue">—</span> : num(f.esperado)}</td>
                      <td className="num">{f.contado == null ? <span className="tenue">—</span> : num(f.contado)}</td>
                      <td className="num">
                        <Diferencia valor={f.cerrada_en ? f.diferencia : null} />
                      </td>
                    </tr>
                  ))
                : grupos.map((g) => (
                    <tr key={g.clave}>
                      <td style={{ fontWeight: 620 }}>{g.rotulo}</td>
                      <td className="num">{g.turnos}</td>
                      <td className="num">{num(g.ingresos)}</td>
                      <td className="num">{g.egresos ? num(g.egresos) : <span className="tenue">0</span>}</td>
                      <td className="num">{g.retiros ? num(g.retiros) : <span className="tenue">0</span>}</td>
                      <td className="num">{num(g.efectivo)}</td>
                      <td className="num">{num(g.transferencia)}</td>
                      <td className="num">{num(g.qr)}</td>
                      <td className="num">{num(g.tarjeta)}</td>
                      <td className="num">
                        <Diferencia valor={g.diferencia} />
                        {g.conDiferencia > 0 && <div className="caja-sub">{g.conDiferencia === 1 ? 'en 1 turno' : `en ${g.conDiferencia} turnos`}</div>}
                      </td>
                    </tr>
                  ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={agrupacion === 'turno' ? 3 : 1}>
                  Total · {filas.length === 1 ? '1 turno' : `${filas.length} turnos`}
                </td>
                {agrupacion !== 'turno' && <td className="num">{filas.length}</td>}
                <td className="num">{num(total.ingresos)}</td>
                <td className="num">{num(total.egresos)}</td>
                <td className="num">{num(total.retiros)}</td>
                <td className="num">{num(total.efectivo)}</td>
                <td className="num">{num(total.transferencia)}</td>
                <td className="num">{num(total.qr)}</td>
                <td className="num">{num(total.tarjeta)}</td>
                {agrupacion === 'turno' && <td colSpan={2} />}
                <td className="num">
                  <Diferencia valor={total.diferencia} />
                </td>
              </tr>
            </tfoot>
          </table>
        </section>
      )}
      {filas.length > 0 && rangoValido && (
        <p className="tenue caja-nota-pie">
          Montos en guaraníes. {agrupacion === 'turno' ? 'Elija un turno para ver su detalle y reimprimir el cierre.' : 'La diferencia suma faltantes y sobrantes del efectivo en guaraníes.'}
        </p>
      )}

      {abierto != null && <CajonCierre cajaId={abierto} alCerrar={() => setAbierto(null)} />}
    </>
  );
}

function CajonCierre({ cajaId, alCerrar }: { cajaId: number; alCerrar: () => void }) {
  const monedas = useMonedas().data ?? [];
  const imprimirCierre = useImprimirCierre();
  const { data, isLoading, error } = useQuery({ queryKey: ['caja', cajaId], queryFn: () => api.get<DetalleCaja>(`/caja/${cajaId}`) });
  const cerrada = !!data?.caja.cerrada_en;
  const cruzaDia = !!data && data.movimientos.some((m) => m.fecha.slice(0, 10) !== data.caja.abierta_en.slice(0, 10));

  return (
    <Cajon
      titulo={data ? `Turno ${data.caja.turno_nombre}` : 'Cierre de caja'}
      descripcion={data ? `${fechaHora(data.caja.abierta_en)} · ${data.caja.usuario}` : undefined}
      ancho="ancho"
      alCerrar={alCerrar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cerrar</Boton>
          {cerrada && (
            <Boton variante="primario" icono="imprimir" onClick={() => imprimirCierre(cajaId)}>
              Imprimir cierre
            </Boton>
          )}
        </>
      }
    >
      {error ? (
        <Aviso tono="error">{mensajeDe(error)}</Aviso>
      ) : isLoading || !data ? (
        <Cargando />
      ) : (
        <div className="columna" style={{ gap: 20 }}>
          <dl className="datos">
            <dt>Recepcionista responsable</dt>
            <dd>{data.caja.usuario}</dd>
            <dt>Apertura</dt>
            <dd>{fechaHora(data.caja.abierta_en)}</dd>
            <dt>Cierre</dt>
            <dd>{cerrada ? `${fechaHora(data.caja.cerrada_en)}${data.caja.cerrada_por_nombre ? ` · ${data.caja.cerrada_por_nombre}` : ''}` : 'Sigue abierta'}</dd>
            <dt>Ingresos del turno</dt>
            <dd className="num">{gs(data.arqueo.ingresos_gs)}</dd>
            <dt>Egresos del turno</dt>
            <dd className="num">{gs(data.arqueo.egresos_gs)}</dd>
            {data.arqueo.retiros_gs > 0 && (
              <>
                <dt>Retirado para el banco</dt>
                <dd className="num">{gs(data.arqueo.retiros_gs)}</dd>
              </>
            )}
          </dl>
          {data.caja.observaciones && <Aviso icono="nota">{data.caja.observaciones}</Aviso>}

          <section className="columna" style={{ gap: 8 }}>
            <span className="seccion-titulo">Arqueo del efectivo</span>
            <div className="panel">
              <ResumenArqueo detalle={data} monedas={monedas} />
            </div>
          </section>

          <section className="columna" style={{ gap: 8 }}>
            <span className="seccion-titulo">Ingresos por forma de pago</span>
            <div className="caja-formas">
              {(Object.keys(NOMBRE_FORMA_PAGO) as FormaPago[]).map((f) => (
                <div key={f}>
                  <div className="rotulo fila" style={{ gap: 6 }}>
                    <Icono nombre={ICONO_FORMA_PAGO[f]} tam={15} />
                    {NOMBRE_FORMA_PAGO[f]}
                  </div>
                  <div className="num caja-forma-valor">{num(data.arqueo.por_forma_pago[f])}</div>
                </div>
              ))}
            </div>
          </section>

          <section className="columna" style={{ gap: 8 }}>
            <span className="seccion-titulo">Movimientos ({data.movimientos.length})</span>
            {data.movimientos.length === 0 ? (
              <p className="tenue">El turno no tuvo movimientos.</p>
            ) : (
              <div className="panel">
                <TablaMovimientos movimientos={data.movimientos} compacta conFecha={cruzaDia} />
              </div>
            )}
          </section>
        </div>
      )}
    </Cajon>
  );
}
