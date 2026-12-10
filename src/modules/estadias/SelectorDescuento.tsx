import { descuentoDe, textoDescuento, type Descuento, type ModoDescuento } from '../../../shared/tipos';
import { useTiposCliente, type TipoCliente } from '../../datos';
import { Campo, Entrada, EntradaMonto, Segmentos, Selector } from '../../design/ui';
import { useSesion } from '../../sesion';
import '../caja/pagos.css';

/**
 * Descuento elegido para una estadía:
 *  - uno de los configurados en Configuración › Descuentos, que cualquier usuario puede aplicar;
 *  - uno puntual con motivo, que solo aplica el administrador;
 *  - ninguno.
 */
export type EleccionDescuento =
  | { clase: 'ninguno' }
  | { clase: 'tipo'; tipo_id: number }
  | { clase: 'puntual'; modo: ModoDescuento; valor: number | null; motivo: string };

export const SIN_DESCUENTO: EleccionDescuento = { clase: 'ninguno' };

/** Descuentos configurados que efectivamente descuentan algo. */
export function descuentosDisponibles(tipos: TipoCliente[] | undefined): TipoCliente[] {
  return (tipos ?? []).filter((t) => t.activo && descuentoDe(t));
}

export function descuentoElegido(e: EleccionDescuento, tipos: TipoCliente[] | undefined): Descuento | null {
  if (e.clase === 'tipo') return descuentoDe((tipos ?? []).find((t) => t.id === e.tipo_id));
  if (e.clase === 'puntual') return e.valor && e.valor > 0 ? { modo: e.modo, valor: e.valor } : null;
  return null;
}

export function eleccionValida(e: EleccionDescuento): boolean {
  if (e.clase !== 'puntual') return true;
  return !!e.valor && e.valor > 0 && (e.modo === 'monto' || e.valor <= 100) && e.motivo.trim().length > 0;
}

/** Formato que espera el servidor en el check-in y en el cambio de descuento. */
export function descuentoParaEnviar(e: EleccionDescuento) {
  if (e.clase === 'tipo') return { tipo_id: e.tipo_id };
  if (e.clase === 'puntual') return { modo: e.modo, valor: e.valor ?? 0, motivo: e.motivo.trim() };
  return null;
}

/** Elección que corresponde al descuento ya guardado en una estadía. */
export function eleccionDeEstadia(estadia: { descuento_tipo_id: number | null; descuento_motivo: string | null }, actual: Descuento | null): EleccionDescuento {
  if (!actual) return SIN_DESCUENTO;
  if (estadia.descuento_tipo_id) return { clase: 'tipo', tipo_id: estadia.descuento_tipo_id };
  return { clase: 'puntual', modo: actual.modo, valor: actual.valor, motivo: estadia.descuento_motivo ?? '' };
}

interface Props {
  valor: EleccionDescuento;
  alCambiar: (e: EleccionDescuento) => void;
  rotulo?: string;
}

export function SelectorDescuento({ valor, alCambiar, rotulo = 'Descuento' }: Props) {
  const { esAdmin } = useSesion();
  const tipos = useTiposCliente();
  const disponibles = descuentosDisponibles(tipos.data);
  // un descuento configurado que ya se dio de baja sigue visible si es el que tiene la estadía
  const elegidoInactivo = valor.clase === 'tipo' && !disponibles.some((t) => t.id === valor.tipo_id) ? (tipos.data ?? []).find((t) => t.id === valor.tipo_id) : undefined;
  const clave = valor.clase === 'tipo' ? `tipo:${valor.tipo_id}` : valor.clase;

  const elegir = (nueva: string) => {
    if (nueva === 'ninguno') alCambiar(SIN_DESCUENTO);
    else if (nueva === 'puntual') alCambiar({ clase: 'puntual', modo: 'monto', valor: null, motivo: '' });
    else alCambiar({ clase: 'tipo', tipo_id: Number(nueva.slice(5)) });
  };

  return (
    <div className="columna" style={{ gap: 10 }}>
      <Campo
        rotulo={rotulo}
        ayuda={
          disponibles.length === 0 && !esAdmin
            ? 'No hay descuentos configurados. Los carga el administrador en Configuración › Descuentos.'
            : 'Se aplica al alojamiento de cada noche, no a consumos ni daños.'
        }
      >
        {(id) => (
          <Selector id={id} value={clave} onChange={(e) => elegir(e.target.value)}>
            <option value="ninguno">Sin descuento</option>
            {elegidoInactivo && (
              <option value={`tipo:${elegidoInactivo.id}`}>
                {elegidoInactivo.nombre} · {textoDescuento(descuentoDe(elegidoInactivo))}
              </option>
            )}
            {disponibles.map((t) => (
              <option key={t.id} value={`tipo:${t.id}`}>
                {t.nombre} · {textoDescuento(descuentoDe(t))}
              </option>
            ))}
            {(esAdmin || valor.clase === 'puntual') && <option value="puntual">Otro descuento (solo administrador)</option>}
          </Selector>
        )}
      </Campo>

      {valor.clase === 'puntual' && (
        <div className="pago-linea">
          <Segmentos<ModoDescuento>
            valor={valor.modo}
            alCambiar={(modo) => alCambiar({ ...valor, modo, valor: null })}
            opciones={[
              { valor: 'monto', rotulo: 'Monto fijo por noche', icono: 'dinero' },
              { valor: 'porcentaje', rotulo: 'Porcentaje', icono: 'porcentaje' },
            ]}
          />
          <div className="rejilla-2">
            {valor.modo === 'monto' ? (
              <EntradaMonto valor={valor.valor} alCambiar={(v) => alCambiar({ ...valor, valor: v })} aria-label="Monto de descuento por noche" placeholder="0" />
            ) : (
              <EntradaMonto valor={valor.valor} alCambiar={(v) => alCambiar({ ...valor, valor: v })} prefijo="%" decimales={2} aria-label="Porcentaje de descuento" placeholder="0" />
            )}
            <Entrada value={valor.motivo} onChange={(e) => alCambiar({ ...valor, motivo: e.target.value })} placeholder="Motivo del descuento" aria-label="Motivo del descuento" />
          </div>
          {valor.modo === 'porcentaje' && (valor.valor ?? 0) > 100 && <span className="error">El porcentaje no puede superar el 100 %.</span>}
        </div>
      )}
    </div>
  );
}
