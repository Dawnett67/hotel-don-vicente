import { NOMBRE_FORMA_PAGO, type FormaPago } from '../../../shared/tipos';
import { useMonedas, type Moneda } from '../../datos';
import type { NombreIcono } from '../../design/Icono';
import { Aviso, Boton, Entrada, EntradaMonto, Segmentos, Selector } from '../../design/ui';
import { gs, num } from '../../formato';
import './pagos.css';

export interface LineaPago {
  forma_pago: FormaPago;
  moneda: string;
  monto: number | null;
  referencia: string;
}

export const ICONO_FORMA_PAGO: Record<FormaPago, NombreIcono> = {
  efectivo: 'dinero',
  transferencia: 'transferencia',
  qr: 'qr',
  tarjeta: 'tarjeta',
};

const FORMAS: FormaPago[] = ['efectivo', 'transferencia', 'qr', 'tarjeta'];

export const lineaVacia = (monto: number | null = null): LineaPago => ({ forma_pago: 'efectivo', moneda: 'PYG', monto, referencia: '' });

function cotizacionDe(monedas: Moneda[], codigo: string): number | null {
  if (codigo === 'PYG') return 1;
  return monedas.find((m) => m.codigo === codigo)?.cotizacion ?? null;
}

/** Equivalente en guaraníes de cada línea, con la cotización vigente. */
export function totalPagos(pagos: LineaPago[], monedas: Moneda[]): number {
  return pagos.reduce((s, p) => s + Math.round((p.monto ?? 0) * (cotizacionDe(monedas, p.moneda) ?? 0)), 0);
}

/** Líneas con monto, en el formato que espera el servidor. */
export function pagosParaEnviar(pagos: LineaPago[]) {
  return pagos
    .filter((p) => (p.monto ?? 0) > 0)
    .map((p) => ({ forma_pago: p.forma_pago, moneda: p.moneda, monto: p.monto!, referencia: p.referencia.trim() || null }));
}

interface Props {
  pagos: LineaPago[];
  alCambiar: (pagos: LineaPago[]) => void;
  /** Monto a cubrir en guaraníes. Sin él, el editor solo suma lo ingresado (por ejemplo, una seña libre). */
  aCobrar?: number | null;
  /** Texto del total: "Saldo a cobrar", "Total del consumo"… */
  rotuloTotal?: string;
}

/**
 * RF-33, RF-35 y RF-39: una o varias formas de pago, en guaraníes o en moneda extranjera.
 * Muestra el equivalente con la cotización del día, lo que falta y el vuelto.
 */
export function EditorPagos({ pagos, alCambiar, aCobrar, rotuloTotal = 'A cobrar' }: Props) {
  const consulta = useMonedas();
  const monedas = (consulta.data ?? []).filter((m) => m.activa);
  const recibido = totalPagos(pagos, monedas);
  const falta = aCobrar != null ? aCobrar - recibido : 0;
  const efectivo = totalPagos(pagos.filter((p) => p.forma_pago === 'efectivo'), monedas);
  const vuelto = falta < 0 ? -falta : 0;

  const cambiar = (i: number, cambios: Partial<LineaPago>) => alCambiar(pagos.map((p, j) => (j === i ? { ...p, ...cambios } : p)));

  const cambiarMoneda = (i: number, codigo: string) => {
    // al cambiar de moneda, propone el monto que cubre lo que falta
    const cot = cotizacionDe(monedas, codigo);
    const otros = totalPagos(pagos.filter((_, j) => j !== i), monedas);
    const pendiente = aCobrar != null ? Math.max(0, aCobrar - otros) : null;
    const monto = pendiente != null && cot ? (codigo === 'PYG' ? pendiente : Math.ceil(pendiente / cot)) : pagos[i].monto;
    cambiar(i, { moneda: codigo, monto });
  };

  const agregar = () => alCambiar([...pagos, lineaVacia(aCobrar != null && falta > 0 ? falta : null)]);

  return (
    <div className="pagos">
      {pagos.map((p, i) => {
        const moneda = monedas.find((m) => m.codigo === p.moneda);
        const cot = cotizacionDe(monedas, p.moneda);
        return (
          <div className="pago-linea" key={i}>
            <div className="fila-entre">
              <Segmentos<FormaPago>
                valor={p.forma_pago}
                alCambiar={(forma) => cambiar(i, { forma_pago: forma, moneda: forma === 'efectivo' ? p.moneda : 'PYG' })}
                opciones={FORMAS.map((f) => ({ valor: f, rotulo: NOMBRE_FORMA_PAGO[f], icono: ICONO_FORMA_PAGO[f] }))}
              />
              {pagos.length > 1 && <Boton variante="fantasma" tam="s" soloIcono icono="x" title="Quitar esta forma de pago" onClick={() => alCambiar(pagos.filter((_, j) => j !== i))} />}
            </div>
            <div className="pago-campos">
              {p.forma_pago === 'efectivo' && monedas.length > 1 && (
                <Selector value={p.moneda} onChange={(e) => cambiarMoneda(i, e.target.value)} aria-label="Moneda" style={{ width: 132 }}>
                  {monedas.map((m) => (
                    <option key={m.codigo} value={m.codigo} disabled={!m.es_base && m.cotizacion == null}>
                      {m.nombre}
                    </option>
                  ))}
                </Selector>
              )}
              <div className="crece">
                <EntradaMonto
                  valor={p.monto}
                  alCambiar={(monto) => cambiar(i, { monto })}
                  prefijo={moneda?.simbolo ?? 'Gs.'}
                  decimales={moneda?.decimales ?? 0}
                  aria-label="Monto"
                  placeholder="0"
                />
              </div>
              {p.forma_pago !== 'efectivo' && (
                <Entrada
                  value={p.referencia}
                  onChange={(e) => cambiar(i, { referencia: e.target.value })}
                  placeholder={p.forma_pago === 'tarjeta' ? 'Nº de comprobante' : 'Nº de operación'}
                  aria-label="Referencia"
                  style={{ width: 170 }}
                />
              )}
            </div>
            {p.moneda !== 'PYG' && (
              <div className="pago-nota num">
                {cot ? (
                  <>
                    Equivale a {gs(Math.round((p.monto ?? 0) * cot))} · cotización {num(cot)}
                    {moneda && !moneda.cotizacion_al_dia && ' (no es de hoy)'}
                  </>
                ) : (
                  'Falta cargar la cotización de esta moneda'
                )}
              </div>
            )}
          </div>
        );
      })}

      <div>
        <Boton tam="s" variante="fantasma" icono="mas" onClick={agregar}>
          Agregar otra forma de pago
        </Boton>
      </div>

      <dl className="datos pagos-resumen">
        {aCobrar != null && (
          <>
            <dt>{rotuloTotal}</dt>
            <dd className="num">{gs(aCobrar)}</dd>
          </>
        )}
        <dt>Recibido</dt>
        <dd className="num">{gs(recibido)}</dd>
        {aCobrar != null && falta > 0 && (
          <>
            <dt className="pagos-falta">Falta</dt>
            <dd className="num pagos-falta">{gs(falta)}</dd>
          </>
        )}
        {vuelto > 0 && (
          <>
            <dt className="pagos-vuelto">Vuelto en guaraníes</dt>
            <dd className="num pagos-vuelto">{gs(vuelto)}</dd>
          </>
        )}
      </dl>
      {vuelto > efectivo && <Aviso tono="error">El pago supera lo que hay que cobrar. Solo se puede dar vuelto sobre lo recibido en efectivo.</Aviso>}
    </div>
  );
}

/** El conjunto de pagos cubre exactamente lo que hay que cobrar (o lo supera con vuelto posible). */
export function pagosCompletos(pagos: LineaPago[], monedas: Moneda[], aCobrar: number): boolean {
  const recibido = totalPagos(pagos, monedas);
  const efectivo = totalPagos(pagos.filter((p) => p.forma_pago === 'efectivo'), monedas);
  return recibido >= aCobrar && recibido - aCobrar <= efectivo;
}
