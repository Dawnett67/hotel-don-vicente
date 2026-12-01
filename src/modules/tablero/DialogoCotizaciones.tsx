import { useState } from 'react';
import { api, mensajeDe } from '../../api';
import { useMonedas, useRefrescar } from '../../datos';
import { Aviso, Boton, Cargando, Dialogo, EntradaMonto, useAvisar } from '../../design/ui';
import { fechaCorta } from '../../formato';

/** RF-04: carga de la cotización del día para cada moneda extranjera habilitada. */
export function DialogoCotizaciones({ alCerrar }: { alCerrar: () => void }) {
  const monedas = useMonedas();
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const [valores, setValores] = useState<Record<string, number | null>>({});
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const extranjeras = (monedas.data ?? []).filter((m) => !m.es_base && m.activa);

  const guardar = async () => {
    setError('');
    setGuardando(true);
    try {
      for (const m of extranjeras) {
        const valor = valores[m.codigo];
        if (valor == null || valor === m.cotizacion) {
          if (!m.cotizacion_al_dia && m.cotizacion != null && valor === undefined) {
            await api.post('/cotizaciones', { moneda: m.codigo, valor: m.cotizacion });
          }
          continue;
        }
        await api.post('/cotizaciones', { moneda: m.codigo, valor });
      }
      await refrescar();
      avisar.exito('Cotización de hoy guardada');
      alCerrar();
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo
      titulo="Cotización del día"
      descripcion="Guaraníes por cada unidad de moneda extranjera. Se usa para convertir los cobros."
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={guardando}>
            Guardar cotización de hoy
          </Boton>
        </>
      }
    >
      {monedas.isLoading ? (
        <Cargando />
      ) : (
        <div className="columna" style={{ gap: 14 }}>
          {extranjeras.map((m, i) => (
            <div key={m.codigo} className="fila-entre">
              <div>
                <div style={{ fontWeight: 620 }}>
                  {m.nombre} <span className="tenue">{m.codigo}</span>
                </div>
                <div className="tenue" style={{ fontSize: 'var(--t-12)' }}>
                  {m.cotizacion_fecha ? (m.cotizacion_al_dia ? 'Cargada hoy' : `Última: ${fechaCorta(m.cotizacion_fecha)}`) : 'Sin cotización cargada'}
                </div>
              </div>
              <div style={{ width: 170 }}>
                <EntradaMonto
                  autoFocus={i === 0}
                  decimales={2}
                  valor={valores[m.codigo] !== undefined ? valores[m.codigo] : m.cotizacion}
                  alCambiar={(v) => setValores((x) => ({ ...x, [m.codigo]: v }))}
                  aria-label={`Cotización de ${m.nombre}`}
                />
              </div>
            </div>
          ))}
          {extranjeras.length === 0 && <Aviso>No hay monedas extranjeras habilitadas. Se activan en Configuración › Monedas.</Aviso>}
          {error && <Aviso tono="error">{error}</Aviso>}
        </div>
      )}
    </Dialogo>
  );
}
