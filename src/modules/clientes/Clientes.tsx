import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { api, consulta } from '../../api';
import { Icono } from '../../design/Icono';
import { Aviso, Boton, Cargando, Etiqueta, Segmentos, Vacio } from '../../design/ui';
import { fecha, fechaCorta, nombreCompleto } from '../../formato';
import { Pagina } from '../../layout/Shell';
import { DialogoCliente, type ClienteResumen } from './DialogoCliente';
import './clientes.css';

function useRetardo<T>(valor: T, ms = 250): T {
  const [retrasado, setRetrasado] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setRetrasado(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return retrasado;
}

interface Cumpleanos {
  id: number;
  nombre: string;
  apellido: string;
  telefono: string | null;
  fecha_nacimiento: string;
  estadias: number;
  fecha: string;
  es_hoy: boolean;
  cumple: number;
  alojado: boolean;
}

const LIMITE = 40;

/** RF-13: listado y búsqueda de clientes. Con `?cumpleanos=1` muestra el aviso de cumpleaños (RF-14). */
export function Clientes() {
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();
  const vista = params.get('cumpleanos') ? 'cumpleanos' : 'todos';
  const [creando, setCreando] = useState(false);

  return (
    <Pagina
      titulo="Clientes"
      subtitulo={vista === 'todos' ? 'Ficha, vehículos, acompañantes e historial de cada cliente' : 'Clientes que cumplen años hoy o en los próximos días'}
      acciones={
        <Boton variante="primario" icono="usuario-mas" onClick={() => setCreando(true)}>
          Nuevo cliente
        </Boton>
      }
    >
      <div className="barra-herramientas">
        <Segmentos
          valor={vista}
          alCambiar={(v) => setParams(v === 'cumpleanos' ? { cumpleanos: '1' } : {})}
          opciones={[
            { valor: 'todos', rotulo: 'Todos los clientes', icono: 'clientes' },
            { valor: 'cumpleanos', rotulo: 'Cumpleaños', icono: 'torta' },
          ]}
        />
      </div>

      {vista === 'todos' ? <Listado /> : <VistaCumpleanos />}

      {creando && (
        <DialogoCliente
          alCerrar={() => setCreando(false)}
          alGuardar={(c) => {
            setCreando(false);
            navegar(`/clientes/${c.id}`);
          }}
        />
      )}
    </Pagina>
  );
}

function Listado() {
  const navegar = useNavigate();
  const [texto, setTexto] = useState('');
  const q = useRetardo(texto.trim());
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['clientes', 'lista', q],
    queryFn: () => api.get<ClienteResumen[]>(`/clientes${consulta({ q })}`),
    placeholderData: (previo) => previo,
  });
  const lista = data ?? [];

  return (
    <>
      <div className="con-prefijo icono cli-busqueda">
        <span className="prefijo">
          <Icono nombre="buscar" tam={16} />
        </span>
        <input
          className="entrada"
          value={texto}
          autoFocus
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Buscar por nombre, cédula, teléfono o chapa del vehículo"
          aria-label="Buscar clientes"
        />
      </div>

      {error ? (
        <Aviso tono="error">No se pudo cargar la lista de clientes.</Aviso>
      ) : isLoading ? (
        <Cargando />
      ) : (
        <section className="panel" style={{ opacity: isFetching ? 0.7 : 1 }}>
          {lista.length === 0 ? (
            <Vacio icono="clientes" titulo={q ? 'No se encontró ningún cliente' : 'Todavía no hay clientes'}>
              {q ? `Ningún cliente coincide con "${q}". Revise el dato o registre un cliente nuevo.` : 'Los clientes se registran aquí o al hacer una reserva o un check-in.'}
            </Vacio>
          ) : (
            <table className="tabla">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Cédula</th>
                  <th>Teléfono</th>
                  <th>Tipo</th>
                  <th className="num">Estadías</th>
                  <th>Última visita</th>
                  <th aria-label="Abrir" />
                </tr>
              </thead>
              <tbody>
                {lista.map((c) => (
                  <tr key={c.id} className="clic" onClick={() => navegar(`/clientes/${c.id}`)}>
                    <td>
                      <div className="fila">
                        <span style={{ fontWeight: 620 }}>{nombreCompleto(c)}</span>
                        {!!c.no_deseado && (
                          <Etiqueta tono="rojo" icono="bloqueo">
                            No deseado
                          </Etiqueta>
                        )}
                      </div>
                    </td>
                    <td className="num" style={{ textAlign: 'left' }}>
                      {c.documento ?? <span className="tenue">Sin documento</span>}
                    </td>
                    <td>{c.telefono ?? <span className="tenue">—</span>}</td>
                    <td>{c.tipo_cliente ? <Etiqueta contorno>{c.tipo_cliente}</Etiqueta> : <span className="tenue">—</span>}</td>
                    <td className="num">{c.estadias ?? 0}</td>
                    <td>{c.ultima_visita ? fecha(c.ultima_visita) : <span className="tenue">Sin estadías</span>}</td>
                    <td className="acciones">
                      <Icono nombre="chevron-der" tam={16} className="tenue" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      {lista.length >= LIMITE && (
        <p className="tenue cli-nota-pie">
          {q ? `Se muestran los primeros ${LIMITE} resultados. Escriba más datos para afinar la búsqueda.` : `Se muestran los ${LIMITE} clientes más recientes. Escriba para buscar entre todos.`}
        </p>
      )}
    </>
  );
}

function VistaCumpleanos() {
  const navegar = useNavigate();
  const [rango, setRango] = useState<'hoy' | 'semana'>('semana');
  const { data, isLoading, error } = useQuery({
    queryKey: ['clientes', 'cumpleanos', 7],
    queryFn: () => api.get<Cumpleanos[]>('/clientes/cumpleanos?dias=7'),
  });
  const todos = data ?? [];
  const deHoy = todos.filter((c) => c.es_hoy);
  const lista = rango === 'hoy' ? deHoy : todos;

  if (error) return <Aviso tono="error">No se pudieron cargar los cumpleaños.</Aviso>;
  if (isLoading) return <Cargando />;

  return (
    <>
      <div className="barra-herramientas">
        <Segmentos
          valor={rango}
          alCambiar={setRango}
          opciones={[
            { valor: 'hoy', rotulo: 'Hoy', cuenta: deHoy.length },
            { valor: 'semana', rotulo: 'Próximos 7 días', cuenta: todos.length },
          ]}
        />
      </div>
      <section className="panel">
        {lista.length === 0 ? (
          <Vacio icono="torta" titulo={rango === 'hoy' ? 'Hoy no cumple años ningún cliente' : 'Sin cumpleaños en los próximos 7 días'}>
            El aviso usa la fecha de nacimiento cargada en la ficha de cada cliente.
          </Vacio>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                <th>Día</th>
                <th>Cliente</th>
                <th className="num">Cumple</th>
                <th>Teléfono</th>
                <th className="num">Estadías</th>
                <th>Situación</th>
                <th aria-label="Abrir" />
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => (
                <tr key={c.id} className="clic" onClick={() => navegar(`/clientes/${c.id}`)}>
                  <td>{c.es_hoy ? <Etiqueta tono="ambar">Hoy</Etiqueta> : fechaCorta(c.fecha)}</td>
                  <td style={{ fontWeight: 620 }}>{nombreCompleto(c)}</td>
                  <td className="num">
                    {c.cumple} {c.cumple === 1 ? 'año' : 'años'}
                  </td>
                  <td>{c.telefono ?? <span className="tenue">Sin teléfono</span>}</td>
                  <td className="num">{c.estadias}</td>
                  <td>
                    {c.alojado ? (
                      <Etiqueta tono="bordo" icono="cama">
                        Alojado
                      </Etiqueta>
                    ) : (
                      <span className="tenue">—</span>
                    )}
                  </td>
                  <td className="acciones">
                    <Icono nombre="chevron-der" tam={16} className="tenue" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
