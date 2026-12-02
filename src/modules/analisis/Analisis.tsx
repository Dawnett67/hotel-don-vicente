import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, consulta, mensajeDe } from '../../api';
import { useConfig } from '../../datos';
import { Icono } from '../../design/Icono';
import { Aviso, Boton, Campo, Cargando, Entrada, Etiqueta, Panel, Segmentos, useAvisar } from '../../design/ui';
import { descargar, exportarPdf } from '../../escritorio';
import { fecha, gs, hoy, nombreMes, num } from '../../formato';
import { Pagina } from '../../layout/Shell';
import './analisis.css';
import { BarrasHorizontales, GraficoMensual, GraficoOcupacion, MiniBarra, porcentaje } from './graficos';
import { atajoDe, rangoDe, rotuloPeriodo, validaFecha, type Atajo, type Rango } from './periodos';
import type { Cifras, Rankings, Resumen, Serie, Temporada } from './tipos';

const decimal = new Intl.NumberFormat('es-PY', { maximumFractionDigits: 1 });
const mayuscula = (texto: string) => texto.replace(/^./, (l) => l.toUpperCase());

// ───────────────────────── Variación contra otro período

interface PropsVariacion {
  actual: number;
  base: number;
  /** Contra qué se compara: "octubre de 2026". */
  contra?: string;
  /** La diferencia se expresa en puntos porcentuales (para la ocupación). */
  puntos?: boolean;
  /** Para los gastos, subir es desfavorable. */
  subeEsBueno?: boolean;
}

/** El sentido se lee por el icono y el signo; el color solo lo refuerza. */
function Variacion({ actual, base, contra, puntos, subeEsBueno = true }: PropsVariacion) {
  const sufijo = contra && <span className="contra">vs. {contra}</span>;
  if (base === 0 && (actual === 0 || !puntos)) {
    return (
      <div className="ana-var">
        <Icono nombre="menos" tam={13} grosor={2.2} />
        <span className="contra">{contra ? `Sin datos en ${contra}` : 'Sin datos'}</span>
      </div>
    );
  }
  const diferencia = Math.round((puntos ? actual - base : ((actual - base) / Math.abs(base)) * 100) * 10) / 10;
  if (diferencia === 0) {
    return (
      <div className="ana-var">
        <Icono nombre="menos" tam={13} grosor={2.2} />
        <strong>Sin cambio</strong>
        {sufijo}
      </div>
    );
  }
  const sube = diferencia > 0;
  return (
    <div className={`ana-var ${sube === subeEsBueno ? 'bien' : 'mal'}`}>
      <Icono nombre={sube ? 'chevron-arriba' : 'chevron-abajo'} tam={13} grosor={2.4} titulo={sube ? 'Subió' : 'Bajó'} />
      <strong>
        {sube ? '+' : '−'}
        {decimal.format(Math.abs(diferencia))} {puntos ? 'pts' : '%'}
      </strong>
      {sufijo}
    </div>
  );
}

interface PropsCifra {
  rotulo: string;
  valor: ReactNode;
  clave: keyof Cifras;
  resumen: Resumen;
  comparaciones: { datos: Cifras; rotulo: string }[];
  nota?: ReactNode;
  puntos?: boolean;
  subeEsBueno?: boolean;
}

function Cifra({ rotulo, valor, clave, resumen, comparaciones, nota, puntos, subeEsBueno }: PropsCifra) {
  return (
    <div className="ana-cifra">
      <div className="rotulo">{rotulo}</div>
      <div className="valor">{valor}</div>
      {comparaciones.map((c) => (
        <Variacion key={c.rotulo} actual={Number(resumen.periodo[clave])} base={Number(c.datos[clave])} contra={c.rotulo} puntos={puntos} subeEsBueno={subeEsBueno} />
      ))}
      {nota && <div className="nota">{nota}</div>}
    </div>
  );
}

const Guaranies = ({ monto }: { monto: number }) => (
  <>
    <small>Gs.</small>
    {num(monto)}
  </>
);

// ───────────────────────── Pantalla

export function Analisis() {
  const [params, setParams] = useSearchParams();
  const avisar = useAvisar();
  const config = useConfig();
  const [exportando, setExportando] = useState(false);
  const fechaHoy = hoy();

  const porDefecto = rangoDe('este_mes', fechaHoy);
  const rango: Rango = {
    desde: validaFecha(params.get('desde')) ? params.get('desde')! : porDefecto.desde,
    hasta: validaFecha(params.get('hasta')) ? params.get('hasta')! : porDefecto.hasta,
  };
  const rangoValido = rango.desde <= rango.hasta;
  const atajo = atajoDe(rango, fechaHoy);
  const anioActual = Number(fechaHoy.slice(0, 4));
  const anio = Number(params.get('anio')) || Math.min(anioActual, Number(rango.hasta.slice(0, 4)));

  // El período vive en la dirección de la página: así la exportación a PDF abre exactamente el mismo reporte
  const cambiarRango = (nuevo: Rango) => setParams({ desde: nuevo.desde, hasta: nuevo.hasta }, { replace: true });
  const cambiarAnio = (nuevo: number) => setParams({ desde: rango.desde, hasta: rango.hasta, anio: String(nuevo) }, { replace: true });

  const filtro = consulta({ desde: rango.desde, hasta: rango.hasta });
  const resumen = useQuery({ queryKey: ['reportes', 'resumen', rango.desde, rango.hasta], queryFn: () => api.get<Resumen>(`/reportes/resumen${filtro}`), enabled: rangoValido, placeholderData: keepPreviousData });
  const rankings = useQuery({ queryKey: ['reportes', 'rankings', rango.desde, rango.hasta], queryFn: () => api.get<Rankings>(`/reportes/rankings${filtro}`), enabled: rangoValido, placeholderData: keepPreviousData });
  const serie = useQuery({ queryKey: ['reportes', 'serie', anio], queryFn: () => api.get<Serie>(`/reportes/serie?anio=${anio}`), placeholderData: keepPreviousData });
  const temporadas = useQuery({ queryKey: ['reportes', 'temporadas'], queryFn: () => api.get<Temporada[]>('/reportes/temporadas') });

  const nombreArchivo = `analisis-${rango.desde}_${rango.hasta}`;
  const aExcel = async () => {
    setExportando(true);
    try {
      await descargar(`/reportes/excel${filtro}`, `${nombreArchivo}.xlsx`);
    } catch (e) {
      avisar.error(mensajeDe(e));
    } finally {
      setExportando(false);
    }
  };
  const aPdf = () => exportarPdf(nombreArchivo).catch((e) => avisar.error(mensajeDe(e)));

  const r = resumen.data;
  const rk = rankings.data;
  const s = serie.data;
  const listo = !!r && !!rk && !!s && !!temporadas.data;
  const actualizando = resumen.isPlaceholderData || rankings.isPlaceholderData || serie.isPlaceholderData;
  const mesEnCurso = anio === anioActual ? Number(fechaHoy.slice(5, 7)) : null;
  const ahora = new Date();
  const generado = `${fecha(fechaHoy)} ${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`;

  // Con un año completo, "período anterior" y "año anterior" son lo mismo: se muestra una sola comparación
  const comparaciones = r
    ? [
        { datos: r.anterior, rotulo: rotuloPeriodo(r.anterior) },
        ...(r.anterior.desde === r.anio_anterior.desde && r.anterior.hasta === r.anio_anterior.hasta ? [] : [{ datos: r.anio_anterior, rotulo: rotuloPeriodo(r.anio_anterior) }]),
      ]
    : [];

  return (
    <Pagina
      titulo="Análisis"
      subtitulo={mayuscula(rotuloPeriodo(rango))}
      acciones={
        <div className="fila no-imprimir">
          <Boton icono="planilla" onClick={aExcel} ocupado={exportando} disabled={!rangoValido}>
            Exportar a Excel
          </Boton>
          <Boton icono="factura" onClick={aPdf} disabled={!listo}>
            Exportar a PDF
          </Boton>
        </div>
      }
    >
      <div className="solo-impresion ana-impreso">
        <h1>{config.data?.hotel.nombre ?? 'Hotel Don Vicente'}</h1>
        <p>
          Análisis histórico · {mayuscula(rotuloPeriodo(rango))} ({fecha(rango.desde)} al {fecha(rango.hasta)}) · Generado el {generado}
        </p>
      </div>

      <div className="ana-filtros no-imprimir">
        <Segmentos<Atajo>
          valor={atajo}
          alCambiar={(a) => a !== 'personalizado' && cambiarRango(rangoDe(a, fechaHoy))}
          opciones={[
            { valor: 'este_mes', rotulo: 'Este mes' },
            { valor: 'mes_anterior', rotulo: 'Mes anterior' },
            { valor: 'este_anio', rotulo: 'Este año' },
            { valor: 'anio_anterior', rotulo: 'Año anterior' },
            { valor: 'personalizado', rotulo: 'Otras fechas', icono: 'calendario' },
          ]}
        />
        <div className="ana-fechas">
          <Campo rotulo="Desde">{(id) => <Entrada id={id} type="date" value={rango.desde} max={rango.hasta} onChange={(e) => e.target.value && cambiarRango({ ...rango, desde: e.target.value })} />}</Campo>
          <span className="ana-hasta">al</span>
          <Campo rotulo="Hasta">{(id) => <Entrada id={id} type="date" value={rango.hasta} min={rango.desde} onChange={(e) => e.target.value && cambiarRango({ ...rango, hasta: e.target.value })} />}</Campo>
        </div>
      </div>

      {!rangoValido && <Aviso tono="alerta">La fecha "hasta" no puede ser anterior a la fecha "desde".</Aviso>}
      {(resumen.error || rankings.error || serie.error) && <Aviso tono="error">{mensajeDe(resumen.error ?? rankings.error ?? serie.error)}</Aviso>}
      {rangoValido && !r && resumen.isLoading && <Cargando texto="Calculando el período" />}

      {r && (
        <div className={`ana-pagina ${actualizando ? 'ana-actualizando' : ''}`} data-listo={listo ? '1' : undefined}>
          {/* ── Período seleccionado */}
          <section className="panel ana-seccion">
            <div className="ana-cifras">
              <Cifra
                rotulo="Ingresos"
                clave="ingresos"
                resumen={r}
                comparaciones={comparaciones}
                valor={<Guaranies monto={r.periodo.ingresos} />}
                nota={`Cobrado en el período: ${gs(r.periodo.cobrado)}`}
              />
              <Cifra rotulo="Gastos" clave="gastos" resumen={r} comparaciones={comparaciones} subeEsBueno={false} valor={<Guaranies monto={r.periodo.gastos} />} />
              <Cifra
                rotulo="Resultado"
                clave="resultado"
                resumen={r}
                comparaciones={comparaciones}
                valor={<Guaranies monto={r.periodo.resultado} />}
                nota={r.periodo.ingresos > 0 ? `Margen ${porcentaje((r.periodo.resultado / r.periodo.ingresos) * 100)} de los ingresos` : 'Ingresos menos gastos'}
              />
              <Cifra
                rotulo="Ocupación"
                clave="ocupacion"
                resumen={r}
                comparaciones={comparaciones}
                puntos
                valor={
                  <>
                    {decimal.format(r.periodo.ocupacion)}
                    <small className="despues">%</small>
                  </>
                }
                nota={`${r.periodo.habitaciones} habitaciones · ${r.periodo.dias_transcurridos === 1 ? '1 día' : `${num(r.periodo.dias_transcurridos)} días`}`}
              />
              <Cifra
                rotulo="Noches vendidas"
                clave="noches"
                resumen={r}
                comparaciones={comparaciones}
                valor={num(r.periodo.noches)}
                nota={r.periodo.noches > 0 ? `Tarifa media ${gs(r.periodo.tarifa_media)} por noche` : undefined}
              />
              <Cifra
                rotulo="Estadías"
                clave="estadias"
                resumen={r}
                comparaciones={comparaciones}
                valor={num(r.periodo.estadias)}
                nota={r.periodo.estadias > 0 ? `${decimal.format(r.periodo.noches / r.periodo.estadias)} noches por estadía` : undefined}
              />
              <Cifra rotulo="Clientes" clave="clientes" resumen={r} comparaciones={comparaciones} valor={num(r.periodo.clientes)} nota="Titulares con estadía en el período" />
              <Cifra rotulo="Huéspedes" clave="huespedes" resumen={r} comparaciones={comparaciones} valor={num(r.periodo.huespedes)} nota="Personas alojadas, con acompañantes" />
            </div>
            <div className="ana-comparacion">
              {r.en_curso
                ? `El período está en curso: se compara contra los mismos días ya transcurridos (${rotuloPeriodo(r.anterior)}${comparaciones.length > 1 ? ` y ${rotuloPeriodo(r.anio_anterior)}` : ''}).`
                : `Comparado con ${rotuloPeriodo(r.anterior)}${comparaciones.length > 1 ? ` y con ${rotuloPeriodo(r.anio_anterior)}` : ''}.`}
            </div>
          </section>

          <div className="ana-rejilla-3">
            <Panel titulo="Ingresos por concepto" icono="factura" className="ana-seccion">
              <BarrasHorizontales filas={r.por_concepto.map((c) => ({ nombre: c.nombre, valor: c.monto }))} vacio="Sin ingresos en el período." />
              <p className="ana-pie-panel">Cargos de las cuentas según la fecha a la que corresponden.</p>
            </Panel>
            <Panel titulo="Cobrado por forma de pago" icono="dinero" className="ana-seccion">
              <BarrasHorizontales filas={r.por_forma_pago.map((f) => ({ nombre: f.nombre, valor: f.monto }))} vacio="Sin cobros en el período." />
              <p className="ana-pie-panel">Cobros de estadías y señas, menos vueltos y devoluciones.</p>
            </Panel>
            <Panel titulo="Gastos por categoría" icono="gastos" className="ana-seccion">
              <BarrasHorizontales filas={r.gastos_por_categoria.map((g) => ({ nombre: g.categoria, valor: g.monto }))} vacio="Sin gastos cargados en el período." />
            </Panel>
          </div>

          {rk && (
            <div className="ana-rejilla-3">
              <Panel titulo="Tipos de habitación más vendidos" icono="cama" sinRelleno className="ana-seccion">
                {rk.tipos.length === 0 ? (
                  <p className="ana-sin-datos panel-cuerpo">Sin noches vendidas en el período.</p>
                ) : (
                  <table className="tabla tabla-compacta">
                    <thead>
                      <tr>
                        <th className="ana-puesto">N.º</th>
                        <th>Tipo</th>
                        <th className="num">Noches</th>
                        <th className="num">Ingresos</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rk.tipos.map((t, i) => (
                        <tr key={t.tipo}>
                          <td className="ana-puesto">{i + 1}</td>
                          <td>
                            {t.tipo}
                            <MiniBarra parte={t.noches / rk.tipos[0].noches} />
                          </td>
                          <td className="num">{num(t.noches)}</td>
                          <td className="num">{num(t.ingresos)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Panel>
              <Panel titulo="Clientes más frecuentes" icono="clientes" sinRelleno className="ana-seccion">
                {rk.clientes.length === 0 ? (
                  <p className="ana-sin-datos panel-cuerpo">Sin estadías en el período.</p>
                ) : (
                  <table className="tabla tabla-compacta">
                    <thead>
                      <tr>
                        <th className="ana-puesto">N.º</th>
                        <th>Cliente</th>
                        <th className="num">Estadías</th>
                        <th className="num">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rk.clientes.map((c, i) => (
                        <tr key={c.id}>
                          <td className="ana-puesto">{i + 1}</td>
                          <td>
                            <Link to={`/clientes/${c.id}`} className="ana-cliente">
                              {c.nombre}
                            </Link>
                          </td>
                          <td className="num" title={`${c.noches} noches`}>
                            {c.estadias}
                          </td>
                          <td className="num">{num(c.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Panel>
              <Panel titulo="Productos más consumidos" icono="botella" sinRelleno className="ana-seccion">
                {rk.productos.length === 0 ? (
                  <p className="ana-sin-datos panel-cuerpo">Sin consumos en el período.</p>
                ) : (
                  <table className="tabla tabla-compacta">
                    <thead>
                      <tr>
                        <th className="ana-puesto">N.º</th>
                        <th>Producto</th>
                        <th className="num">Cantidad</th>
                        <th className="num">Monto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rk.productos.map((p, i) => (
                        <tr key={p.producto}>
                          <td className="ana-puesto">{i + 1}</td>
                          <td>
                            {p.producto}
                            <MiniBarra parte={p.cantidad / rk.productos[0].cantidad} />
                          </td>
                          <td className="num">{num(p.cantidad)}</td>
                          <td className="num">{num(p.monto)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Panel>
            </div>
          )}

          {/* ── Evolución del año */}
          {s && (
            <Panel
              titulo={
                <>
                  Evolución mensual de {s.anio} <span className="ana-subtitulo">Ingresos, gastos y resultado, en guaraníes</span>
                </>
              }
              icono="analisis"
              sinRelleno
              className="ana-seccion"
              acciones={
                <span className="ana-anio no-imprimir">
                  <Boton variante="fantasma" tam="s" soloIcono icono="chevron-izq" title={`Ver ${anio - 1}`} onClick={() => cambiarAnio(anio - 1)} />
                  <output>{anio}</output>
                  <Boton variante="fantasma" tam="s" soloIcono icono="chevron-der" title={`Ver ${anio + 1}`} disabled={anio >= anioActual} onClick={() => cambiarAnio(anio + 1)} />
                </span>
              }
            >
              <div className="panel-cuerpo">
                <GraficoMensual anio={s.anio} meses={s.meses} anterior={s.anterior} mesEnCurso={mesEnCurso} />
              </div>
              <div className="ana-tabla-panel">
                <table className="tabla tabla-compacta">
                  <thead>
                    <tr>
                      <th>Mes</th>
                      <th className="num">Estadías</th>
                      <th className="num">Noches</th>
                      <th className="num">Ocupación</th>
                      <th className="num">Ingresos</th>
                      <th className="num">Gastos</th>
                      <th className="num">Resultado</th>
                      <th className="num">Ingresos {s.anio - 1}</th>
                      <th className="num">Variación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.meses.map((m, i) => (
                      <tr key={m.mes} className={m.futuro ? 'inactivo' : ''}>
                        <td>
                          {mayuscula(nombreMes(m.mes))}
                          {m.mes === mesEnCurso && <span className="tenue"> · en curso</span>}
                        </td>
                        <td className="num">{m.futuro ? '—' : num(m.estadias)}</td>
                        <td className="num">{m.futuro ? '—' : num(m.noches)}</td>
                        <td className="num">{m.futuro ? '—' : porcentaje(m.ocupacion)}</td>
                        <td className="num">{m.futuro ? '—' : num(m.ingresos)}</td>
                        <td className="num">{m.futuro ? '—' : num(m.gastos)}</td>
                        <td className="num">{m.futuro ? '—' : num(m.resultado)}</td>
                        <td className="num">{s.anterior[i].ingresos > 0 ? num(s.anterior[i].ingresos) : '—'}</td>
                        <td className="num">
                          {m.futuro || m.mes === mesEnCurso || s.anterior[i].ingresos === 0 ? (
                            '—'
                          ) : (
                            <span className="ana-var-celda">
                              <Variacion actual={m.ingresos} base={s.anterior[i].ingresos} />
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total {s.anio}</td>
                      <td className="num">{num(s.total.estadias)}</td>
                      <td className="num">{num(s.total.noches)}</td>
                      <td className="num" />
                      <td className="num">{num(s.total.ingresos)}</td>
                      <td className="num">{num(s.total.gastos)}</td>
                      <td className="num">{num(s.total.resultado)}</td>
                      <td className="num">{s.total_anterior.ingresos > 0 ? num(s.total_anterior.ingresos) : '—'}</td>
                      <td className="num" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Panel>
          )}

          {s && (
            <Panel titulo={`Ocupación por mes de ${s.anio}`} icono="cama" className="ana-seccion">
              <GraficoOcupacion anio={s.anio} meses={s.meses} anterior={s.anterior} mesEnCurso={mesEnCurso} />
              <p className="ana-pie-panel">Noches vendidas sobre las habitaciones disponibles en los días transcurridos de cada mes.</p>
            </Panel>
          )}

          <Panel titulo="Comparación de temporadas" icono="sol" sinRelleno className="ana-seccion">
            {(temporadas.data ?? []).length === 0 ? (
              <p className="ana-sin-datos panel-cuerpo">No hay temporadas cargadas. Se crean en Configuración › Tarifas.</p>
            ) : (
              <div className="ana-tabla-panel" style={{ borderTop: 0 }}>
                <table className="tabla tabla-compacta">
                  <thead>
                    <tr>
                      <th>Temporada</th>
                      <th>Fechas</th>
                      <th className="num">Días</th>
                      <th className="num">Estadías</th>
                      <th className="num">Huéspedes</th>
                      <th className="num">Noches</th>
                      <th className="num">Ocupación</th>
                      <th className="num">Ingresos</th>
                      <th className="num">Ingreso por día</th>
                      <th className="num">Tarifa media por noche</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(temporadas.data ?? []).map((t) => (
                      <tr key={t.id} className={t.futura ? 'inactivo' : ''}>
                        <td>
                          <div className="fila ana-temporada" style={{ gap: 6 }}>
                            {t.nombre}
                            {t.en_curso && <Etiqueta tono="bordo">En curso</Etiqueta>}
                            {t.futura && <Etiqueta contorno>Próxima</Etiqueta>}
                          </div>
                        </td>
                        <td className="ana-fechas-temporada">
                          {fecha(t.fecha_inicio)} al {fecha(t.fecha_fin)}
                        </td>
                        <td className="num">{t.dias}</td>
                        <td className="num">{t.futura ? '—' : num(t.estadias)}</td>
                        <td className="num">{t.futura ? '—' : num(t.huespedes)}</td>
                        <td className="num">{t.futura ? '—' : num(t.noches)}</td>
                        <td className="num">
                          {t.futura ? (
                            '—'
                          ) : (
                            <>
                              {porcentaje(t.ocupacion)}
                              <MiniBarra parte={t.ocupacion / 100} />
                            </>
                          )}
                        </td>
                        <td className="num">{t.futura ? '—' : num(t.ingresos)}</td>
                        <td className="num">{t.futura ? '—' : num(t.ingreso_por_dia)}</td>
                        <td className="num">{t.futura ? '—' : num(t.ingreso_por_noche)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}
    </Pagina>
  );
}
