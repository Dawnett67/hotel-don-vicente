import { Link } from 'react-router';
import { NOMBRE_CONCEPTO_MOVIMIENTO, NOMBRE_FORMA_PAGO } from '../../../shared/tipos';
import { Icono } from '../../design/Icono';
import { Boton, Etiqueta } from '../../design/ui';
import { fecha, gs, hora, monto } from '../../formato';
import { ICONO_FORMA_PAGO } from './EditorPagos';
import type { MovimientoCaja } from './tiposCaja';

interface Props {
  movimientos: MovimientoCaja[];
  /** Si se indica, cada movimiento vigente se puede anular. */
  alAnular?: (m: MovimientoCaja) => void;
  compacta?: boolean;
  /** Muestra la fecha además de la hora cuando el turno cruza la medianoche. */
  conFecha?: boolean;
}

/** RF-33: ingresos y egresos del turno con su forma de pago, moneda y responsable. */
export function TablaMovimientos({ movimientos, alAnular, compacta, conFecha }: Props) {
  return (
    <table className={`tabla ${compacta ? 'tabla-compacta' : ''}`}>
      <thead>
        <tr>
          <th>Hora</th>
          <th>Concepto</th>
          <th>Forma de pago</th>
          <th className="num">Monto</th>
          {!compacta && <th>Usuario</th>}
          {alAnular && <th aria-label="Acciones" />}
        </tr>
      </thead>
      <tbody>
        {movimientos.map((m) => {
          const egreso = m.tipo === 'egreso';
          const origen = m.habitacion ? `Hab. ${m.habitacion}` : m.reserva_id ? `Reserva ${m.reserva_id}` : null;
          const nombre = NOMBRE_CONCEPTO_MOVIMIENTO[m.concepto];
          // la descripción solo aporta si dice algo distinto del nombre del concepto
          const descripcion = m.descripcion && m.descripcion.toLowerCase() !== nombre.toLowerCase() ? m.descripcion : null;
          const detalle = [descripcion, m.referencia ? `Ref. ${m.referencia}` : null].filter(Boolean).join(' · ');
          return (
            <tr key={m.id} className={m.anulado ? 'caja-anulado' : ''}>
              <td className="num caja-hora">
                {hora(m.fecha)}
                {conFecha && <div className="caja-sub">{fecha(m.fecha)}</div>}
              </td>
              <td>
                <div className="fila" style={{ gap: 6 }}>
                  <span className="caja-concepto">{nombre}</span>
                  {origen &&
                    (m.estadia_id && !compacta ? (
                      <Link to={`/estadias/${m.estadia_id}`} className="caja-origen">
                        {origen}
                      </Link>
                    ) : (
                      <span className="caja-origen">{origen}</span>
                    ))}
                  {!!m.anulado && <Etiqueta>Anulado</Etiqueta>}
                </div>
                {detalle && <div className="caja-sub">{detalle}</div>}
                {!!m.anulado && <div className="caja-sub caja-motivo">Motivo: {m.anulado_motivo ?? 'sin motivo'}</div>}
              </td>
              <td>
                <span className="fila caja-forma" style={{ gap: 6 }}>
                  <Icono nombre={ICONO_FORMA_PAGO[m.forma_pago]} tam={15} className="tenue" />
                  {NOMBRE_FORMA_PAGO[m.forma_pago]}
                </span>
              </td>
              <td className={`num caja-monto ${egreso ? 'caja-egreso' : ''}`}>
                {egreso ? '− ' : ''}
                {gs(m.monto_gs)}
                {m.moneda !== 'PYG' && (
                  <div className="caja-sub">
                    {monto(m.monto, m.moneda)} a {new Intl.NumberFormat('es-PY').format(m.cotizacion)}
                  </div>
                )}
              </td>
              {!compacta && <td className="suave">{m.usuario}</td>}
              {alAnular && (
                <td className="acciones">
                  {!m.anulado && m.concepto !== 'vuelto' && (
                    <Boton tam="s" variante="fantasma" icono="x-circulo" onClick={() => alAnular(m)}>
                      Anular
                    </Boton>
                  )}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
