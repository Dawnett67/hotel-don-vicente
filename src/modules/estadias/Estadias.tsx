import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, consulta } from '../../api';
import { Icono } from '../../design/Icono';
import { Boton, Cargando, Entrada, Etiqueta, Segmentos, Vacio } from '../../design/ui';
import { fechaCorta, fechaHoraCorta, hoy, nombreCompleto, num, sumarDias } from '../../formato';
import { Pagina } from '../../layout/Shell';
import { CajonCheckin } from './CajonCheckin';

interface FilaEstadia {
  id: number;
  entrada: string;
  salida: string | null;
  salida_prevista: string;
  estado: 'activa' | 'finalizada';
  habitacion: string;
  tipo: string;
  titular_id: number;
  nombre: string;
  apellido: string;
  documento: string | null;
  personas: number;
  total: number;
}

type Vista = 'activa' | 'finalizada';

export function Estadias() {
  const navegar = useNavigate();
  const [vista, setVista] = useState<Vista>('activa');
  const [texto, setTexto] = useState('');
  const [q, setQ] = useState('');
  const [desde, setDesde] = useState(sumarDias(hoy(), -30));
  const [hasta, setHasta] = useState(hoy());
  const [checkin, setCheckin] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setQ(texto), 250);
    return () => clearTimeout(t);
  }, [texto]);

  const lista = useQuery({
    queryKey: ['estadias', vista, q, desde, hasta],
    queryFn: () => api.get<FilaEstadia[]>(`/estadias${consulta({ estado: vista, q, ...(vista === 'finalizada' ? { desde, hasta } : {}) })}`),
    placeholderData: keepPreviousData,
  });
  const filas = lista.data ?? [];

  return (
    <Pagina
      titulo="Estadías"
      subtitulo={vista === 'activa' ? 'Huéspedes alojados en este momento' : 'Estadías cerradas en el período'}
      acciones={
        <Boton variante="primario" icono="entrar" onClick={() => setCheckin(true)}>
          Check-in
        </Boton>
      }
    >
      <div className="barra-herramientas">
        <div className="fila" style={{ gap: 12, flexWrap: 'wrap' }}>
          <Segmentos<Vista>
            valor={vista}
            alCambiar={setVista}
            opciones={[
              { valor: 'activa', rotulo: 'Alojados', icono: 'cama' },
              { valor: 'finalizada', rotulo: 'Finalizadas', icono: 'historial' },
            ]}
          />
          {vista === 'finalizada' && (
            <div className="fila">
              <Entrada type="date" value={desde} max={hasta} onChange={(e) => e.target.value && setDesde(e.target.value)} aria-label="Desde" style={{ width: 150 }} />
              <span className="tenue">a</span>
              <Entrada type="date" value={hasta} min={desde} onChange={(e) => e.target.value && setHasta(e.target.value)} aria-label="Hasta" style={{ width: 150 }} />
            </div>
          )}
        </div>
        <div className="con-prefijo icono" style={{ width: 300 }}>
          <span className="prefijo">
            <Icono nombre="buscar" tam={16} />
          </span>
          <Entrada value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Nombre, cédula o número de habitación" aria-label="Buscar estadías" />
        </div>
      </div>

      <div className="panel">
        {lista.isLoading ? (
          <Cargando />
        ) : filas.length === 0 ? (
          <Vacio icono="cama" titulo={vista === 'activa' ? 'No hay huéspedes alojados' : 'No hay estadías en ese período'}>
            {q ? 'Pruebe con otro dato de búsqueda.' : undefined}
          </Vacio>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                <th>Habitación</th>
                <th>Titular</th>
                <th className="num">Personas</th>
                <th>Entrada</th>
                <th>{vista === 'activa' ? 'Salida prevista' : 'Salida'}</th>
                <th className="num">Total de la cuenta</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filas.map((e) => (
                <tr key={e.id} className="clic" onClick={() => navegar(`/estadias/${e.id}`)}>
                  <td>
                    <span className="serif" style={{ fontSize: 'var(--t-16)', fontWeight: 600, marginRight: 8 }}>
                      {e.habitacion}
                    </span>
                    <span className="suave">{e.tipo}</span>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{nombreCompleto(e)}</div>
                    {e.documento && <div className="tenue" style={{ fontSize: 'var(--t-12)' }}>C.I. {e.documento}</div>}
                  </td>
                  <td className="num">{e.personas}</td>
                  <td>{fechaHoraCorta(e.entrada)}</td>
                  <td>
                    {e.salida ? fechaHoraCorta(e.salida) : fechaCorta(e.salida_prevista)}
                    {!e.salida && e.salida_prevista <= hoy() && (
                      <span style={{ marginLeft: 8 }}>
                        <Etiqueta tono="ambar">Sale hoy</Etiqueta>
                      </span>
                    )}
                  </td>
                  <td className="num">{num(e.total)}</td>
                  <td className="acciones">
                    <Icono nombre="chevron-der" tam={16} className="tenue" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {checkin && <CajonCheckin alCerrar={() => setCheckin(false)} />}
    </Pagina>
  );
}
