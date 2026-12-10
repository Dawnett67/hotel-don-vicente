import { useQuery } from '@tanstack/react-query';
import { datosFactura, type ItemFactura } from '../../../shared/factura';
import { api, mensajeDe } from '../../api';
import { Aviso, Boton, Cargando, Dialogo, useAvisar } from '../../design/ui';
import { imprimir } from '../../escritorio';
import { fecha, num } from '../../formato';
import './factura.css';

interface ComprobanteParaFactura {
  id: number;
  numero: string;
  documento: {
    fecha: string;
    receptor: { nombre: string; documento: string | null };
    estadia: { habitacion: string; tipo: string } | null;
    items: ItemFactura[];
  };
}

const celda = (valor: number | null) => (valor == null ? '' : num(valor));

/**
 * Todo lo que va en la factura preimpresa, ya calculado y en el mismo orden del talonario:
 * el usuario solo copia. Los valores de venta van en su columna y el IVA sale liquidado.
 */
export function DialogoFactura({ comprobanteId, alCerrar }: { comprobanteId: number; alCerrar: () => void }) {
  const avisar = useAvisar();
  const consulta = useQuery({
    queryKey: ['comprobante', comprobanteId, 'factura'],
    queryFn: () => api.get<ComprobanteParaFactura>(`/comprobantes/${comprobanteId}`),
  });
  const c = consulta.data;
  const f = c ? datosFactura(c.documento.items) : null;

  return (
    <Dialogo
      titulo="Datos para la factura"
      descripcion="Copie estos valores al talonario, en el mismo orden. El IVA ya está calculado."
      ancho="muy-ancho"
      alCerrar={alCerrar}
      pie={
        <>
          <Boton
            icono="imprimir"
            disabled={!c}
            onClick={() => imprimir(`/imprimir/datos-factura/${comprobanteId}`, 'ticket').catch((e) => avisar.error(mensajeDe(e)))}
          >
            Imprimir guía
          </Boton>
          <Boton variante="primario" icono="check" onClick={alCerrar}>
            Listo
          </Boton>
        </>
      }
    >
      {consulta.error ? (
        <Aviso tono="error">{mensajeDe(consulta.error)}</Aviso>
      ) : !c || !f ? (
        <Cargando />
      ) : (
        <div className="fac-hoja">
          <dl className="fac-cabecera">
            <div>
              <dt>Fecha de emisión</dt>
              <dd className="num">{fecha(c.documento.fecha)}</dd>
            </div>
            <div>
              <dt>Condición de venta</dt>
              <dd>Contado</dd>
            </div>
            <div className="fac-ancho">
              <dt>Nombre o razón social</dt>
              <dd>{c.documento.receptor.nombre}</dd>
            </div>
            <div>
              <dt>RUC o C.I.</dt>
              <dd className="num">{c.documento.receptor.documento ?? '—'}</dd>
            </div>
          </dl>

          <table className="fac-tabla">
            <thead>
              <tr>
                <th rowSpan={2} className="num fac-cant">
                  Cant.
                </th>
                <th rowSpan={2}>Descripción</th>
                <th rowSpan={2} className="num">
                  Precio unitario
                </th>
                <th colSpan={3} className="fac-grupo">
                  Valor de venta
                </th>
              </tr>
              <tr>
                <th className="num">Exentas</th>
                <th className="num">5 %</th>
                <th className="num">10 %</th>
              </tr>
            </thead>
            <tbody>
              {f.renglones.map((r, n) => (
                <tr key={n}>
                  <td className="num fac-cant">{num(r.cantidad)}</td>
                  <td>{r.descripcion}</td>
                  <td className="num">{num(r.precio_unitario)}</td>
                  <td className="num">{celda(r.exentas)}</td>
                  <td className="num">{celda(r.gravado_5)}</td>
                  <td className="num">{celda(r.gravado_10)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="fac-subtotal">
                <td colSpan={3}>Subtotales</td>
                <td className="num">{num(f.subtotal_exentas)}</td>
                <td className="num">{num(f.subtotal_5)}</td>
                <td className="num">{num(f.subtotal_10)}</td>
              </tr>
              <tr className="fac-total">
                <td colSpan={5}>
                  <span className="fac-rotulo">Total a pagar</span>
                  <span className="fac-letras">{f.total_en_letras}</span>
                </td>
                <td className="num">{num(f.total)}</td>
              </tr>
              <tr className="fac-iva">
                <td colSpan={6}>
                  <span className="fac-rotulo">Liquidación del IVA</span>
                  <span className="fac-liquidacion">
                    <span>
                      (5 %) <strong className="num">{num(f.iva_5)}</strong>
                    </span>
                    <span>
                      (10 %) <strong className="num">{num(f.iva_10)}</strong>
                    </span>
                    <span>
                      Total IVA <strong className="num">{num(f.iva_total)}</strong>
                    </span>
                  </span>
                </td>
              </tr>
            </tfoot>
          </table>

          <p className="fac-nota">
            Los precios ya incluyen el IVA: al 10 % es el subtotal dividido 11, y al 5 % el subtotal dividido 21. Montos en guaraníes.
            {c.documento.estadia && ` Habitación ${c.documento.estadia.habitacion} · comprobante del sistema N.º ${c.numero}.`}
          </p>
        </div>
      )}
    </Dialogo>
  );
}
