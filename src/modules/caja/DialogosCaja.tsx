import { useState } from 'react';
import { NOMBRE_FORMA_PAGO, type FormaPago } from '../../../shared/tipos';
import { api, mensajeDe } from '../../api';
import { useMonedas, useRefrescar, type Moneda } from '../../datos';
import { imprimir } from '../../escritorio';
import { Icono } from '../../design/Icono';
import { Area, Aviso, Boton, Campo, CampoTexto, Dialogo, EntradaMonto, Etiqueta, Segmentos, Selector, useAvisar } from '../../design/ui';
import { fechaHora, gs, monto as formatoMonto } from '../../formato';
import { ICONO_FORMA_PAGO } from './EditorPagos';
import { lecturaDiferencia, type DetalleCaja, type Retiro } from './tiposCaja';

const nombreMoneda = (monedas: Moneda[], codigo: string) => monedas.find((m) => m.codigo === codigo)?.nombre ?? codigo;

/** Imprime el cierre y avisa si la impresión no se pudo iniciar. */
export function useImprimirCierre() {
  const avisar = useAvisar();
  return async (cajaId: number) => {
    try {
      await imprimir(`/imprimir/cierre/${cajaId}`);
    } catch (e) {
      avisar.error(mensajeDe(e));
    }
  };
}

// ───────────────────────── Ingreso o egreso manual

const CONCEPTOS = {
  ingreso: [
    { valor: 'aporte', rotulo: 'Ingreso a caja', ayuda: 'Dinero que se agrega al cajón, por ejemplo cambio.' },
    { valor: 'otro', rotulo: 'Otro ingreso', ayuda: 'Un cobro que no corresponde a una estadía ni a una reserva.' },
  ],
  egreso: [
    { valor: 'otro', rotulo: 'Otro egreso', ayuda: 'Una compra o un pago menor hecho con dinero de la caja.' },
  ],
} as const;

export function DialogoMovimiento({ tipo, alCerrar }: { tipo: 'ingreso' | 'egreso'; alCerrar: () => void }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const monedas = (useMonedas().data ?? []).filter((m) => m.activa);
  const [concepto, setConcepto] = useState<string>(CONCEPTOS[tipo][0].valor);
  const [forma, setForma] = useState<FormaPago>('efectivo');
  const [moneda, setMoneda] = useState('PYG');
  const [monto, setMonto] = useState<number | null>(null);
  const [descripcion, setDescripcion] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const elegida = monedas.find((m) => m.codigo === moneda);
  const sinCotizacion = !!elegida && !elegida.es_base && elegida.cotizacion == null;
  const equivalente = elegida && !elegida.es_base && elegida.cotizacion && monto ? Math.round(monto * elegida.cotizacion) : null;

  const guardar = async () => {
    setError('');
    setGuardando(true);
    try {
      await api.post('/caja/movimientos', { tipo, concepto, forma_pago: forma, moneda: forma === 'efectivo' ? moneda : 'PYG', monto, descripcion });
      await refrescar();
      avisar.exito(tipo === 'ingreso' ? 'Ingreso registrado' : 'Egreso registrado');
      alCerrar();
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo
      titulo={tipo === 'ingreso' ? 'Ingreso a caja' : 'Egreso de caja'}
      descripcion="Queda en la caja del turno con su usuario, la fecha y la hora."
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={guardando} disabled={!monto || !descripcion.trim() || sinCotizacion}>
            {tipo === 'ingreso' ? 'Registrar ingreso' : 'Registrar egreso'}
          </Boton>
        </>
      }
    >
      <div className="columna" style={{ gap: 14 }}>
        <Campo rotulo="Concepto" ayuda={CONCEPTOS[tipo].find((c) => c.valor === concepto)?.ayuda}>
          {(id) => (
            <Selector id={id} value={concepto} onChange={(e) => setConcepto(e.target.value)}>
              {CONCEPTOS[tipo].map((c) => (
                <option key={c.valor} value={c.valor}>
                  {c.rotulo}
                </option>
              ))}
            </Selector>
          )}
        </Campo>
        <div className="campo">
          <span className="rotulo">Forma de pago</span>
          <div>
            <Segmentos<FormaPago>
              valor={forma}
              alCambiar={setForma}
              opciones={(['efectivo', 'transferencia', 'qr', 'tarjeta'] as FormaPago[]).map((f) => ({ valor: f, rotulo: NOMBRE_FORMA_PAGO[f], icono: ICONO_FORMA_PAGO[f] }))}
            />
          </div>
        </div>
        <div className="fila" style={{ alignItems: 'flex-start', gap: 10 }}>
          {forma === 'efectivo' && monedas.length > 1 && (
            <Campo rotulo="Moneda">
              {(id) => (
                <Selector id={id} value={moneda} onChange={(e) => setMoneda(e.target.value)} style={{ width: 150 }}>
                  {monedas.map((m) => (
                    <option key={m.codigo} value={m.codigo}>
                      {m.nombre}
                    </option>
                  ))}
                </Selector>
              )}
            </Campo>
          )}
          <Campo rotulo="Monto" className="crece" ayuda={equivalente != null ? `Equivale a ${gs(equivalente)}` : undefined}>
            {(id) => (
              <EntradaMonto
                id={id}
                autoFocus
                valor={monto}
                alCambiar={setMonto}
                prefijo={forma === 'efectivo' ? (elegida?.simbolo ?? 'Gs.') : 'Gs.'}
                decimales={forma === 'efectivo' ? (elegida?.decimales ?? 0) : 0}
                placeholder="0"
              />
            )}
          </Campo>
        </div>
        <CampoTexto
          rotulo="Descripción"
          valor={descripcion}
          alCambiar={setDescripcion}
          placeholder={tipo === 'ingreso' ? 'Por ejemplo: cambio para el turno' : 'Por ejemplo: compra de hielo'}
        />
        {sinCotizacion && <Aviso tono="alerta">Falta cargar la cotización de {elegida!.nombre}.</Aviso>}
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}

// ───────────────────────── Retiro para depósito bancario

const CLAVE_BANCO = 'hdv.ultimoBanco';

/** Imprime el comprobante de un retiro y avisa si la impresión no se pudo iniciar. */
export function useImprimirRetiro() {
  const avisar = useAvisar();
  return async (retiroId: number) => {
    try {
      await imprimir(`/imprimir/retiro/${retiroId}`);
    } catch (e) {
      avisar.error(mensajeDe(e));
    }
  };
}

/**
 * Saca efectivo de la caja para depositarlo en el banco. Queda registrado con banco, boleta y usuario.
 * No es un gasto: no resta de la ganancia del día ni del mes.
 */
export function DialogoRetiroBanco({ detalle, alCerrar }: { detalle: DetalleCaja; alCerrar: () => void }) {
  const refrescar = useRefrescar();
  const monedas = (useMonedas().data ?? []).filter((m) => m.activa);
  const imprimirRetiro = useImprimirRetiro();
  const conEfectivo = detalle.arqueo.efectivo.filter((e) => e.esperado > 0);
  const [moneda, setMoneda] = useState(conEfectivo[0]?.moneda ?? 'PYG');
  const [monto, setMonto] = useState<number | null>(null);
  const [banco, setBanco] = useState(() => localStorage.getItem(CLAVE_BANCO) ?? '');
  const [boleta, setBoleta] = useState('');
  const [observacion, setObservacion] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [hecho, setHecho] = useState<Retiro | null>(null);

  const enCaja = detalle.arqueo.efectivo.find((e) => e.moneda === moneda)?.esperado ?? 0;
  const elegida = monedas.find((m) => m.codigo === moneda);
  const excede = monto != null && monto > enCaja;

  const guardar = async () => {
    setError('');
    setGuardando(true);
    try {
      const retiro = await api.post<Retiro>('/caja/retiros', { monto, moneda, banco, boleta: boleta || null, observacion: observacion || null });
      localStorage.setItem(CLAVE_BANCO, banco.trim());
      await refrescar();
      setHecho(retiro);
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  if (hecho) {
    return (
      <Dialogo
        titulo="Retiro registrado"
        descripcion="Quedó en el registro de retiros para el banco."
        alCerrar={alCerrar}
        pie={
          <>
            <Boton icono="imprimir" onClick={() => imprimirRetiro(hecho.id)}>
              Imprimir comprobante
            </Boton>
            <Boton variante="primario" icono="check" onClick={alCerrar}>
              Listo
            </Boton>
          </>
        }
      >
        <dl className="datos">
          <dt>Monto retirado</dt>
          <dd className="num">{formatoMonto(hecho.monto, hecho.moneda)}</dd>
          <dt>Destino</dt>
          <dd>{hecho.descripcion}</dd>
          <dt>Boleta de depósito</dt>
          <dd>{hecho.referencia ?? <span className="tenue">Se carga después</span>}</dd>
          <dt>Queda en caja</dt>
          <dd className="num">{formatoMonto(enCaja - hecho.monto, hecho.moneda)}</dd>
        </dl>
      </Dialogo>
    );
  }

  return (
    <Dialogo
      titulo="Retiro para el banco"
      descripcion="Efectivo que sale de la caja para depositarlo. No es un gasto: no resta de la ganancia."
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="banco" ocupado={guardando} disabled={!monto || excede || !banco.trim()}>
            Registrar retiro
          </Boton>
        </>
      }
    >
      <div className="columna" style={{ gap: 14 }}>
        <div className="fila" style={{ alignItems: 'flex-start', gap: 10 }}>
          {conEfectivo.length > 1 && (
            <Campo rotulo="Moneda">
              {(id) => (
                <Selector id={id} value={moneda} onChange={(e) => { setMoneda(e.target.value); setMonto(null); }} style={{ width: 150 }}>
                  {conEfectivo.map((e) => (
                    <option key={e.moneda} value={e.moneda}>
                      {nombreMoneda(monedas, e.moneda)}
                    </option>
                  ))}
                </Selector>
              )}
            </Campo>
          )}
          <Campo
            rotulo="Monto a retirar"
            className="crece"
            ayuda={`En la caja hay ${formatoMonto(enCaja, moneda)} en efectivo`}
            error={excede ? `No se puede retirar más de lo que hay: ${formatoMonto(enCaja, moneda)}` : undefined}
          >
            {(id) => <EntradaMonto id={id} autoFocus valor={monto} alCambiar={setMonto} prefijo={elegida?.simbolo ?? 'Gs.'} decimales={elegida?.decimales ?? 0} placeholder="0" />}
          </Campo>
        </div>
        <CampoTexto rotulo="Banco o cuenta de destino" valor={banco} alCambiar={setBanco} placeholder="Por ejemplo: Banco Continental, cuenta corriente" />
        <div className="rejilla-2">
          <CampoTexto rotulo="N.º de boleta de depósito" valor={boleta} alCambiar={setBoleta} ayuda="Si todavía no la tiene, se carga después" />
          <CampoTexto rotulo="Quién lo lleva u observación" valor={observacion} alCambiar={setObservacion} placeholder="Opcional" />
        </div>
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}

// ───────────────────────── Cierre de caja (RF-34)

export function DialogoCierre({ detalle, alCerrar, alCerrarCaja }: { detalle: DetalleCaja; alCerrar: () => void; alCerrarCaja: (resultado: DetalleCaja) => void }) {
  const refrescar = useRefrescar();
  const monedas = useMonedas().data ?? [];
  const { arqueo, caja } = detalle;
  const [contado, setContado] = useState<Record<string, number | null>>({});
  const [observaciones, setObservaciones] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const completo = arqueo.efectivo.every((e) => contado[e.moneda] != null);
  const otras = (['transferencia', 'qr', 'tarjeta'] as FormaPago[]).filter((f) => arqueo.por_forma_pago[f] > 0);

  const cerrar = async () => {
    if (!completo) return;
    setError('');
    setGuardando(true);
    try {
      const resultado = await api.post<DetalleCaja>('/caja/cerrar', { contado, observaciones });
      await refrescar();
      alCerrarCaja(resultado);
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo
      titulo="Cerrar caja"
      descripcion={`Turno ${caja.turno_nombre} · abierta el ${fechaHora(caja.abierta_en)} por ${caja.usuario}`}
      ancho="ancho"
      alCerrar={alCerrar}
      alEnviar={cerrar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="candado" ocupado={guardando} disabled={!completo}>
            Cerrar caja
          </Boton>
        </>
      }
    >
      <div className="columna" style={{ gap: 16 }}>
        <p className="suave">Cuente el efectivo del cajón e ingrese el total de cada moneda. El sistema lo compara con lo que espera encontrar.</p>

        <table className="tabla caja-arqueo">
          <thead>
            <tr>
              <th>Efectivo</th>
              <th className="num">Esperado</th>
              <th className="num">Contado</th>
              <th className="num">Diferencia</th>
            </tr>
          </thead>
          <tbody>
            {arqueo.efectivo.map((e, i) => {
              const moneda = monedas.find((m) => m.codigo === e.moneda);
              const valor = contado[e.moneda];
              const diferencia = valor == null ? null : Math.round((valor - e.esperado) * 100) / 100;
              const lectura = diferencia == null ? null : lecturaDiferencia(diferencia);
              return (
                <tr key={e.moneda}>
                  <td>
                    <div style={{ fontWeight: 620 }}>{nombreMoneda(monedas, e.moneda)}</div>
                    <div className="caja-sub caja-cifras-linea">
                      Inicial {formatoMonto(e.inicial, e.moneda)} · ingresos {formatoMonto(e.ingresos, e.moneda)} · egresos {formatoMonto(e.egresos, e.moneda)}
                    </div>
                  </td>
                  <td className="num" style={{ fontWeight: 620 }}>
                    {formatoMonto(e.esperado, e.moneda)}
                  </td>
                  <td style={{ width: 190 }}>
                    <EntradaMonto
                      autoFocus={i === 0}
                      valor={valor ?? null}
                      alCambiar={(v) => setContado((c) => ({ ...c, [e.moneda]: v }))}
                      prefijo={moneda?.simbolo ?? 'Gs.'}
                      decimales={moneda?.decimales ?? 0}
                      placeholder="0"
                      aria-label={`Efectivo contado en ${nombreMoneda(monedas, e.moneda)}`}
                    />
                  </td>
                  <td className="num" style={{ width: 170 }}>
                    {lectura ? (
                      <div className="caja-diferencia">
                        <span className="num" style={{ fontWeight: 650 }}>
                          {diferencia === 0 ? formatoMonto(0, e.moneda) : `${diferencia! < 0 ? '− ' : '+ '}${formatoMonto(Math.abs(diferencia!), e.moneda)}`}
                        </span>
                        <Etiqueta tono={lectura.tono}>{lectura.texto}</Etiqueta>
                      </div>
                    ) : (
                      <span className="tenue">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {otras.length > 0 && (
          <div className="caja-otras">
            <span className="seccion-titulo">Cobros que no pasan por el cajón</span>
            <div className="caja-otras-lista">
              {otras.map((f) => (
                <div key={f} className="fila-entre">
                  <span className="fila" style={{ gap: 7 }}>
                    <Icono nombre={ICONO_FORMA_PAGO[f]} tam={16} className="tenue" />
                    {NOMBRE_FORMA_PAGO[f]}
                  </span>
                  <span className="num" style={{ fontWeight: 620 }}>
                    {gs(arqueo.por_forma_pago[f])}
                  </span>
                </div>
              ))}
            </div>
            <span className="tenue" style={{ fontSize: 'var(--t-12)' }}>
              Verifíquelos contra los comprobantes de transferencia, QR y tarjeta.
            </span>
          </div>
        )}

        <Campo rotulo="Observaciones del cierre">
          {(id) => (
            <Area id={id} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} placeholder="Opcional. Por ejemplo, la explicación de una diferencia." style={{ minHeight: 56 }} />
          )}
        </Campo>
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}

/** Resultado del cierre, con la opción de imprimirlo. */
export function DialogoCierreHecho({ resultado, alCerrar }: { resultado: DetalleCaja; alCerrar: () => void }) {
  const monedas = useMonedas().data ?? [];
  const imprimirCierre = useImprimirCierre();
  const conDiferencia = resultado.arqueos.some((a) => (a.diferencia ?? 0) !== 0);

  return (
    <Dialogo
      titulo="Caja cerrada"
      descripcion={`Turno ${resultado.caja.turno_nombre} · ${fechaHora(resultado.caja.cerrada_en)}`}
      alCerrar={alCerrar}
      pie={
        <>
          <Boton icono="imprimir" onClick={() => imprimirCierre(resultado.caja.id)}>
            Imprimir cierre
          </Boton>
          <Boton variante="primario" icono="check" onClick={alCerrar}>
            Listo
          </Boton>
        </>
      }
    >
      <div className="columna" style={{ gap: 14 }}>
        <Aviso tono={conDiferencia ? 'alerta' : 'exito'}>
          {conDiferencia ? 'El cierre quedó registrado con diferencias entre lo esperado y lo contado.' : 'El efectivo contado coincide con lo esperado.'}
        </Aviso>
        <ResumenArqueo detalle={resultado} monedas={monedas} />
      </div>
    </Dialogo>
  );
}

/** Esperado, contado y diferencia por moneda de una caja ya cerrada. */
export function ResumenArqueo({ detalle, monedas }: { detalle: DetalleCaja; monedas: Moneda[] }) {
  return (
    <table className="tabla tabla-compacta caja-arqueo">
      <thead>
        <tr>
          <th>Efectivo</th>
          <th className="num">Inicial</th>
          <th className="num">Esperado</th>
          <th className="num">Contado</th>
          <th className="num">Diferencia</th>
        </tr>
      </thead>
      <tbody>
        {detalle.arqueos.map((a) => {
          const lectura = a.diferencia == null ? null : lecturaDiferencia(a.diferencia);
          return (
            <tr key={a.moneda}>
              <td style={{ fontWeight: 620 }}>{nombreMoneda(monedas, a.moneda)}</td>
              <td className="num">{formatoMonto(a.inicial, a.moneda)}</td>
              <td className="num">{a.esperado == null ? '—' : formatoMonto(a.esperado, a.moneda)}</td>
              <td className="num">{a.contado == null ? '—' : formatoMonto(a.contado, a.moneda)}</td>
              <td className="num">
                {lectura && a.diferencia != null ? (
                  <span className={`caja-tono-${lectura.tono}`} style={{ fontWeight: 650 }}>
                    {a.diferencia === 0 ? lectura.texto : `${a.diferencia < 0 ? '− ' : '+ '}${formatoMonto(Math.abs(a.diferencia), a.moneda)}`}
                  </span>
                ) : (
                  '—'
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
