import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, mensajeDe } from '../../api';
import { useMonedas, useRefrescar, type Moneda } from '../../datos';
import { Aviso, Boton, Campo, CampoTexto, Cargando, Dialogo, EntradaMonto, Etiqueta, Selector, Vacio, useAvisar } from '../../design/ui';
import { fecha, fechaCorta, hora, num } from '../../formato';
import { EstadoActivo, Seccion } from './comunes';

interface Cotizacion {
  id: number;
  moneda: string;
  fecha: string;
  valor: number;
  usuario: string | null;
  creado_en: string;
}

const valorCotizacion = (v: number) => new Intl.NumberFormat('es-PY', { maximumFractionDigits: 2 }).format(v);

/** RF-04: monedas aceptadas y carga de la cotización del día. */
export function Monedas() {
  const monedas = useMonedas();
  const historial = useQuery({ queryKey: ['cotizaciones'], queryFn: () => api.get<Cotizacion[]>('/cotizaciones') });
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const [valores, setValores] = useState<Record<string, number | null>>({});
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState<Moneda | 'nueva' | null>(null);

  if (monedas.isLoading) return <Cargando />;
  const lista = monedas.data ?? [];
  const extranjeras = lista.filter((m) => !m.es_base && m.activa);
  const pendientes = extranjeras.filter((m) => {
    const v = valores[m.codigo];
    return (v != null && v > 0 && v !== m.cotizacion) || (v === undefined && m.cotizacion != null && !m.cotizacion_al_dia);
  });

  const guardarCotizaciones = async () => {
    setError('');
    setGuardando(true);
    try {
      for (const m of pendientes) {
        await api.post('/cotizaciones', { moneda: m.codigo, valor: valores[m.codigo] ?? m.cotizacion });
      }
      setValores({});
      await refrescar();
      avisar.exito('Cotización de hoy guardada');
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setGuardando(false);
    }
  };

  const alternar = async (m: Moneda, activa: boolean) => {
    try {
      await api.put(`/monedas/${m.codigo}`, { nombre: m.nombre, simbolo: m.simbolo, activa });
      await refrescar();
      avisar.exito(`${m.nombre}: ${activa ? 'habilitada' : 'deshabilitada'}`);
    } catch (e) {
      avisar.error(mensajeDe(e));
    }
  };

  return (
    <Seccion
      titulo="Monedas y cotización"
      descripcion="La moneda base es el guaraní. Un cobro en otra moneda se convierte con la cotización del día cargada aquí."
      acciones={
        <Boton variante="primario" icono="mas" onClick={() => setEditando('nueva')}>
          Agregar moneda
        </Boton>
      }
    >
      <section className="panel">
        <header className="panel-cabecera">
          <h3>Cotización de hoy</h3>
          <Boton variante="primario" icono="check" ocupado={guardando} disabled={pendientes.length === 0} onClick={guardarCotizaciones}>
            Guardar cotización
          </Boton>
        </header>
        {extranjeras.length === 0 ? (
          <div className="panel-cuerpo">
            <Aviso>No hay monedas extranjeras habilitadas. Habilite una en la tabla de abajo.</Aviso>
          </div>
        ) : (
          <div className="cfg-cotizaciones">
            {extranjeras.map((m) => (
              <div className="cfg-cotizacion" key={m.codigo}>
                <div className="fila-entre">
                  <span className="cfg-nombre">
                    {m.nombre} <span className="tenue">{m.codigo}</span>
                  </span>
                  {m.cotizacion == null ? <Etiqueta tono="rojo">Sin cargar</Etiqueta> : m.cotizacion_al_dia ? <Etiqueta tono="verde">De hoy</Etiqueta> : <Etiqueta tono="ambar">De {fechaCorta(m.cotizacion_fecha)}</Etiqueta>}
                </div>
                <EntradaMonto
                  decimales={2}
                  valor={valores[m.codigo] !== undefined ? valores[m.codigo] : m.cotizacion}
                  alCambiar={(v) => setValores((x) => ({ ...x, [m.codigo]: v }))}
                  aria-label={`Guaraníes por 1 ${m.nombre}`}
                />
                <span className="cfg-sub">Guaraníes por 1 {m.codigo}</span>
              </div>
            ))}
          </div>
        )}
        {error && (
          <div className="panel-cuerpo">
            <Aviso tono="error">{error}</Aviso>
          </div>
        )}
      </section>

      <section className="panel">
        <table className="tabla">
          <thead>
            <tr>
              <th style={{ width: 80 }}>Código</th>
              <th>Moneda</th>
              <th>Símbolo</th>
              <th className="num">Decimales</th>
              <th className="num">Cotización vigente</th>
              <th style={{ width: 150 }}>Estado</th>
              <th className="acciones" style={{ width: 1 }}>
                <span className="solo-lectores">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lista.map((m) => (
              <tr key={m.codigo} className={m.activa ? '' : 'inactivo'}>
                <td className="cfg-nombre">{m.codigo}</td>
                <td>{m.nombre}</td>
                <td>{m.simbolo}</td>
                <td className="num">{m.decimales}</td>
                <td className="num">{m.es_base ? '—' : m.cotizacion == null ? 'Sin cargar' : valorCotizacion(m.cotizacion)}</td>
                <td>{m.es_base ? <Etiqueta tono="bordo">Moneda base</Etiqueta> : <EstadoActivo activo={!!m.activa} alCambiar={(v) => alternar(m, v)} nombre={m.nombre} rotulos={['Habilitada', 'Deshabilitada']} />}</td>
                <td className="acciones">
                  <Boton tam="s" variante="fantasma" icono="editar" onClick={() => setEditando(m)}>
                    Editar
                  </Boton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel">
        <header className="panel-cabecera">
          <h3>Historial de cotizaciones</h3>
          <span className="tenue" style={{ fontSize: 'var(--t-12)' }}>
            Últimas cargas
          </span>
        </header>
        {historial.isLoading ? (
          <Cargando />
        ) : (historial.data ?? []).length === 0 ? (
          <Vacio icono="moneda" titulo="Sin cotizaciones cargadas" />
        ) : (
          <table className="tabla tabla-compacta">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Moneda</th>
                <th className="num">Guaraníes por unidad</th>
                <th>Cargada por</th>
                <th>Hora</th>
              </tr>
            </thead>
            <tbody>
              {(historial.data ?? []).slice(0, 45).map((c) => (
                <tr key={c.id}>
                  <td>
                    <span className="num">{fecha(c.fecha)}</span>
                  </td>
                  <td>{lista.find((m) => m.codigo === c.moneda)?.nombre ?? c.moneda}</td>
                  <td className="num">{valorCotizacion(c.valor)}</td>
                  <td>{c.usuario ?? <span className="tenue">Carga inicial</span>}</td>
                  <td>
                    <span className="num suave">{hora(c.creado_en)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {editando && <DialogoMoneda moneda={editando === 'nueva' ? null : editando} alCerrar={() => setEditando(null)} />}
    </Seccion>
  );
}

function DialogoMoneda({ moneda, alCerrar }: { moneda: Moneda | null; alCerrar: () => void }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const [codigo, setCodigo] = useState(moneda?.codigo ?? '');
  const [nombre, setNombre] = useState(moneda?.nombre ?? '');
  const [simbolo, setSimbolo] = useState(moneda?.simbolo ?? '');
  const [decimales, setDecimales] = useState(moneda?.decimales ?? 2);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    setError('');
    setGuardando(true);
    try {
      if (moneda) await api.put(`/monedas/${moneda.codigo}`, { nombre, simbolo, activa: !!moneda.activa });
      else await api.post('/monedas', { codigo: codigo.trim().toUpperCase(), nombre, simbolo, decimales });
      await refrescar();
      avisar.exito(moneda ? 'Cambios guardados' : `${nombre} agregada. Cargue su cotización para poder cobrar.`);
      alCerrar();
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo
      titulo={moneda ? `Editar ${moneda.nombre}` : 'Agregar moneda'}
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={guardando} disabled={!nombre.trim() || !simbolo.trim() || (!moneda && !/^[a-zA-Z]{3}$/.test(codigo.trim()))}>
            Guardar
          </Boton>
        </>
      }
    >
      <div className="columna" style={{ gap: 14 }}>
        <div className="rejilla-2">
          <CampoTexto
            rotulo="Código"
            valor={codigo}
            alCambiar={(v) => setCodigo(v.toUpperCase().slice(0, 3))}
            disabled={!!moneda}
            ayuda={moneda ? 'El código no se puede cambiar' : 'Tres letras, por ejemplo EUR'}
            autoFocus={!moneda}
          />
          <CampoTexto rotulo="Símbolo" valor={simbolo} alCambiar={setSimbolo} placeholder="€" />
        </div>
        <CampoTexto rotulo="Nombre" valor={nombre} alCambiar={setNombre} placeholder="Euro" autoFocus={!!moneda} />
        {!moneda && (
          <Campo rotulo="Decimales" ayuda="Cantidad de decimales con que se ingresan los montos">
            {(id) => (
              <Selector id={id} value={decimales} onChange={(e) => setDecimales(Number(e.target.value))}>
                <option value={2}>2 (10,50)</option>
                <option value={0}>Sin decimales</option>
              </Selector>
            )}
          </Campo>
        )}
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}
