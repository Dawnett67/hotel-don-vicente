import { useState } from 'react';
// Regla pura, sin base ni reloj: el ejemplo usa exactamente el mismo cálculo que el check-out.
import { recargoSalida } from '../../../server/domain/salida';
import { Aviso, Campo, Cargando, Contador, EntradaMonto, Interruptor, Selector } from '../../design/ui';
import { gs } from '../../formato';
import { Bloque, EntradaHora, PieGuardar, Seccion, useSeccionConfig } from './comunes';

const dd = (n: number) => String(n).padStart(2, '0');
const aMinutos = (hora: string) => {
  const [h, m] = hora.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
const aHora = (minutos: number) => `${dd(Math.floor(minutos / 60))}:${dd(minutos % 60)}`;
const horaValida = (hora: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(hora);

/** RF-02: parámetros de negocio. Los valores iniciales son los de la sección 4 de los requisitos. */
export function Reglas() {
  const s = useSeccionConfig('negocio');
  const [prueba, setPrueba] = useState('12:05');
  const n = s.valores;

  if (s.cargando || !n) return <Cargando />;

  const horasBien = horaValida(n.hora_checkout) && horaValida(n.hora_corte_dia);
  const ordenBien = horasBien && n.hora_corte_dia > n.hora_checkout;
  const reglas = { hora_checkout: n.hora_checkout, hora_corte_dia: n.hora_corte_dia, recargo_hora_extra: n.recargo_hora_extra ?? 0 };

  const resultado = (hora: string) => {
    const r = recargoSalida('2026-01-01T14:00:00', `2026-01-03T${hora}:00`, reglas);
    if (r.tipo === 'ninguno') return { detalle: '—', cobro: 'Sin recargo' };
    if (r.tipo === 'dia_adicional') return { detalle: `Pasó las ${n.hora_corte_dia}`, cobro: '1 día adicional' };
    const h = Math.floor(r.minutos_pasados / 60);
    const m = r.minutos_pasados % 60;
    const pasado = [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
    return { detalle: `${pasado} → ${r.horas === 1 ? '1 hora' : `${r.horas} horas`}`, cobro: gs(r.monto) };
  };

  const checkout = aMinutos(n.hora_checkout);
  const corte = aMinutos(n.hora_corte_dia);
  const ejemplos = ordenBien
    ? [...new Set([checkout - 15, checkout + 20, checkout + 125, corte - 30, corte + 10].filter((m) => m >= 0 && m < 1440))].sort((a, b) => a - b).map(aHora)
    : [];

  return (
    <Seccion
      titulo="Reglas de negocio"
      descripcion="Horarios, recargos y edades que usa el sistema para calcular la cuenta. Un cambio rige para los cálculos que se hagan desde ese momento."
    >
      <div className="cfg-dos">
        <div className="panel">
          <Bloque titulo="Horario de salida" ayuda="Desde la hora de check-out corre la hora extra. Desde la hora de corte se cobra un día más en lugar de horas extra. Las horas van en formato de 24 horas.">
            <div className="rejilla-2">
              <Campo rotulo="Hora de check-out">{(id) => <EntradaHora id={id} valor={n.hora_checkout} alCambiar={(hora_checkout) => s.cambiar({ hora_checkout })} />}</Campo>
              <Campo rotulo="Corte a día completo" error={horasBien && !ordenBien ? 'Debe ser posterior al check-out' : undefined}>
                {(id) => <EntradaHora id={id} valor={n.hora_corte_dia} alCambiar={(hora_corte_dia) => s.cambiar({ hora_corte_dia })} />}
              </Campo>
              <Campo rotulo="Recargo por hora extra" ayuda="Se redondea a hora completa hacia arriba">
                {(id) => <EntradaMonto id={id} valor={n.recargo_hora_extra} alCambiar={(v) => s.cambiar({ recargo_hora_extra: v ?? 0 })} />}
              </Campo>
            </div>
          </Bloque>
          <Bloque titulo="Niños" ayuda="La edad se valida con la fecha de nacimiento registrada del huésped.">
            <Campo rotulo="Edad desde la que se paga" ayuda={`Los menores de ${n.edad_nino_sin_costo} años no pagan alojamiento.`}>
              <div>
                <Contador valor={n.edad_nino_sin_costo} alCambiar={(v) => s.cambiar({ edad_nino_sin_costo: v })} min={0} max={18} />
              </div>
            </Campo>
            <Interruptor activo={n.ninos_cuentan_capacidad} alCambiar={(v) => s.cambiar({ ninos_cuentan_capacidad: v })}>
              Los niños sin costo cuentan para la capacidad máxima de la habitación
            </Interruptor>
          </Bloque>
          <Bloque titulo="Desayuno e impuestos" ayuda="El desayuno se cobra por persona y por día, solo en los días marcados en la estadía.">
            <div className="rejilla-2">
              <Campo rotulo="Precio del desayuno por persona">
                {(id) => <EntradaMonto id={id} valor={n.precio_desayuno} alCambiar={(v) => s.cambiar({ precio_desayuno: v ?? 0 })} />}
              </Campo>
              <Campo rotulo="IVA del alojamiento" ayuda="Incluido en la tarifa">
                {(id) => (
                  <Selector id={id} value={n.iva_alojamiento} onChange={(e) => s.cambiar({ iva_alojamiento: Number(e.target.value) })}>
                    <option value={10}>10 %</option>
                    <option value={5}>5 %</option>
                    <option value={0}>Exento</option>
                  </Selector>
                )}
              </Campo>
            </div>
          </Bloque>
          {s.error && (
            <div className="panel-cuerpo" style={{ paddingTop: 0 }}>
              <Aviso tono="error">{s.error}</Aviso>
            </div>
          )}
          <PieGuardar sucio={s.sucio} guardando={s.guardando} alGuardar={s.guardar} alDescartar={s.descartar} />
        </div>

        <aside className="panel">
          <header className="panel-cabecera">
            <h3>Cómo se cobra la salida</h3>
          </header>
          {ordenBien ? (
            <>
              <table className="tabla tabla-compacta cfg-ejemplo">
                <thead>
                  <tr>
                    <th>Salida</th>
                    <th>Tiempo pasado</th>
                    <th className="num">Se cobra</th>
                  </tr>
                </thead>
                <tbody>
                  {ejemplos.map((hora) => {
                    const r = resultado(hora);
                    return (
                      <tr key={hora}>
                        <td>{hora}</td>
                        <td className="suave">{r.detalle}</td>
                        <td className="num">{r.cobro}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="cfg-nota-ejemplo">El día adicional se cobra con la tarifa vigente de la habitación.</div>
              <div className="cfg-prueba">
                <label htmlFor="cfg-prueba-hora" className="suave">
                  Probar otra hora
                </label>
                <EntradaHora id="cfg-prueba-hora" valor={prueba} alCambiar={setPrueba} />
                {horaValida(prueba) && <strong className="num crece derecha">{resultado(prueba).cobro}</strong>}
              </div>
            </>
          ) : (
            <div className="panel-cuerpo">
              <Aviso tono="alerta">Corrija los horarios para ver el ejemplo.</Aviso>
            </div>
          )}
        </aside>
      </div>
      {s.sucio && ordenBien && (
        <span className="tenue" style={{ fontSize: 'var(--t-12)' }}>
          El ejemplo ya muestra los valores que está editando. Rigen cuando guarde los cambios.
        </span>
      )}
    </Seccion>
  );
}
