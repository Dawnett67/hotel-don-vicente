import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, consulta, mensajeDe } from '../../api';
import { useRefrescar } from '../../datos';
import { Aviso, Boton, Cargando, CampoTexto, Dialogo, Entrada, Etiqueta, Vacio, useAvisar } from '../../design/ui';
import { fechaCorta, gs, hora, hoy, monto as formatoMonto } from '../../formato';
import { useImprimirRetiro } from './DialogosCaja';
import type { Retiro } from './tiposCaja';

/** Registro de los retiros de caja para depósito bancario, con su boleta. */
export function CajaRetiros() {
  const [desde, setDesde] = useState(`${hoy().slice(0, 7)}-01`);
  const [hasta, setHasta] = useState(hoy());
  const [conBoleta, setConBoleta] = useState<Retiro | null>(null);
  const imprimirRetiro = useImprimirRetiro();

  const { data, isLoading, error } = useQuery({
    queryKey: ['caja', 'retiros', desde, hasta],
    queryFn: () => api.get<{ retiros: Retiro[]; total_gs: number }>(`/caja/retiros${consulta({ desde, hasta })}`),
    placeholderData: keepPreviousData,
  });
  const retiros = data?.retiros ?? [];
  const vigentes = retiros.filter((r) => !r.anulado);

  return (
    <>
      <div className="barra-herramientas">
        <div className="fila">
          <span className="rotulo">Desde</span>
          <Entrada type="date" value={desde} max={hasta} onChange={(e) => e.target.value && setDesde(e.target.value)} aria-label="Desde" style={{ width: 150 }} />
          <span className="rotulo">hasta</span>
          <Entrada type="date" value={hasta} min={desde} max={hoy()} onChange={(e) => e.target.value && setHasta(e.target.value)} aria-label="Hasta" style={{ width: 150 }} />
        </div>
        <span className="suave" style={{ fontSize: 'var(--t-13)' }}>
          Un retiro para el banco no es un gasto: no resta de la ganancia del día ni del mes.
        </span>
      </div>

      {error ? (
        <Aviso tono="error">{mensajeDe(error)}</Aviso>
      ) : isLoading ? (
        <Cargando />
      ) : retiros.length === 0 ? (
        <div className="panel">
          <Vacio icono="banco" titulo="No hay retiros en ese período">
            Se registran desde el turno actual con el botón "Retiro para el banco".
          </Vacio>
        </div>
      ) : (
        <div className="panel">
          <table className="tabla">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Turno</th>
                <th>Registró</th>
                <th>Banco o cuenta</th>
                <th>Boleta de depósito</th>
                <th className="num">Monto</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {retiros.map((r) => (
                <tr key={r.id} className={r.anulado ? 'inactivo' : ''}>
                  <td className="caja-hora">
                    {fechaCorta(r.fecha)}
                    <div className="caja-sub num">{hora(r.fecha)}</div>
                  </td>
                  <td>{r.turno_nombre}</td>
                  <td>{r.usuario}</td>
                  <td>
                    <span style={r.anulado ? { textDecoration: 'line-through' } : undefined}>{r.descripcion}</span>
                    {!!r.anulado && <div className="caja-sub">Anulado: {r.anulado_motivo}</div>}
                  </td>
                  <td>
                    {r.referencia ? (
                      <span className="num">{r.referencia}</span>
                    ) : r.anulado ? (
                      <span className="tenue">—</span>
                    ) : (
                      <Etiqueta tono="ambar">Falta cargar</Etiqueta>
                    )}
                  </td>
                  <td className="num" style={{ fontWeight: 620, textDecoration: r.anulado ? 'line-through' : undefined }}>
                    {formatoMonto(r.monto, r.moneda)}
                    {r.moneda !== 'PYG' && <div className="caja-sub">{gs(r.monto_gs)}</div>}
                  </td>
                  <td className="acciones">
                    {!r.anulado && (
                      <>
                        <Boton tam="s" icono="editar" onClick={() => setConBoleta(r)}>
                          {r.referencia ? 'Corregir boleta' : 'Cargar boleta'}
                        </Boton>{' '}
                        <Boton tam="s" icono="imprimir" onClick={() => imprimirRetiro(r.id)}>
                          Comprobante
                        </Boton>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={5}>Total retirado · {vigentes.length === 1 ? '1 retiro' : `${vigentes.length} retiros`}</td>
                <td className="num">{gs(data?.total_gs ?? 0)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {conBoleta && <DialogoBoleta retiro={conBoleta} alCerrar={() => setConBoleta(null)} />}
    </>
  );
}

function DialogoBoleta({ retiro, alCerrar }: { retiro: Retiro; alCerrar: () => void }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const [boleta, setBoleta] = useState(retiro.referencia ?? '');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    setError('');
    setGuardando(true);
    try {
      await api.put(`/caja/retiros/${retiro.id}/boleta`, { boleta });
      await refrescar();
      avisar.exito('Boleta guardada');
      alCerrar();
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo
      titulo="Boleta de depósito"
      descripcion={`Retiro de ${formatoMonto(retiro.monto, retiro.moneda)} del ${fechaCorta(retiro.fecha)} · ${retiro.descripcion ?? ''}`}
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={guardando} disabled={!boleta.trim()}>
            Guardar boleta
          </Boton>
        </>
      }
    >
      <div className="columna">
        <CampoTexto rotulo="N.º de boleta de depósito" valor={boleta} alCambiar={setBoleta} autoFocus />
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}
