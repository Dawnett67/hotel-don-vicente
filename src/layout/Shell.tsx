import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { api } from '../api';
import { Icono, type NombreIcono } from '../design/Icono';
import { Logo } from '../design/Logo';
import { Boton } from '../design/ui';
import { hora, iniciales } from '../formato';
import { useSesion } from '../sesion';

interface Enlace {
  a: string;
  rotulo: string;
  icono: NombreIcono;
}

const OPERACION: Enlace[] = [
  { a: '/', rotulo: 'Tablero', icono: 'tablero' },
  { a: '/calendario', rotulo: 'Calendario', icono: 'calendario' },
  { a: '/reservas', rotulo: 'Reservas', icono: 'reserva' },
  { a: '/estadias', rotulo: 'Estadías', icono: 'cama' },
  { a: '/clientes', rotulo: 'Clientes', icono: 'clientes' },
  { a: '/caja', rotulo: 'Caja', icono: 'caja' },
];

const ADMINISTRACION: Enlace[] = [
  { a: '/inventario', rotulo: 'Inventario', icono: 'inventario' },
  { a: '/gastos', rotulo: 'Gastos', icono: 'gastos' },
  { a: '/analisis', rotulo: 'Análisis', icono: 'analisis' },
  { a: '/auditoria', rotulo: 'Auditoría', icono: 'auditoria' },
  { a: '/configuracion', rotulo: 'Configuración', icono: 'config' },
];

/** Estado de la caja del turno. Se consulta desde varias pantallas con la misma clave. */
export function useCaja() {
  return useQuery({ queryKey: ['caja'], queryFn: () => api.get('/caja'), refetchInterval: 60_000 });
}

function Grupo({ titulo, enlaces }: { titulo: string; enlaces: Enlace[] }) {
  return (
    <div className="lateral-grupo">
      <span>{titulo}</span>
      {enlaces.map((e) => (
        <NavLink key={e.a} to={e.a} end={e.a === '/'} className={({ isActive }) => (isActive ? 'activa' : '')}>
          <Icono nombre={e.icono} tam={18} />
          {e.rotulo}
        </NavLink>
      ))}
    </div>
  );
}

export function Shell() {
  const { usuario, esAdmin, salir } = useSesion();
  const caja = useCaja();
  const abierta = caja.data?.abierta?.caja;

  return (
    <div className="app">
      <aside className="lateral">
        <div className="lateral-marca">
          <Link to="/" aria-label="Ir al tablero">
            <Logo variante="horizontal" alto={46} />
          </Link>
        </div>
        <nav className="lateral-nav">
          <Grupo titulo="Operación" enlaces={OPERACION} />
          {esAdmin && <Grupo titulo="Administración" enlaces={ADMINISTRACION} />}
        </nav>
        <div className="lateral-pie">
          <Link to="/caja" className={`estado-caja ${abierta ? '' : 'cerrada'}`}>
            <span className="punto" />
            <span className="crece">
              <strong>{abierta ? `Caja abierta · ${abierta.turno_nombre}` : 'Caja cerrada'}</strong>
              <span className="suave">{abierta ? `Desde las ${hora(abierta.abierta_en)} · ${abierta.usuario}` : 'Abra la caja para cobrar'}</span>
            </span>
            <Icono nombre="chevron-der" tam={15} className="tenue" />
          </Link>
          <div className="usuario-actual">
            <span className="avatar">{iniciales(usuario?.nombre ?? '')}</span>
            <div className="crece">
              <div className="nombre cortar">{usuario?.nombre}</div>
              <div className="rol">{esAdmin ? 'Administrador' : 'Recepcionista'}</div>
            </div>
            <Boton variante="fantasma" soloIcono icono="apagar" title="Cerrar sesión" onClick={salir} />
          </div>
        </div>
      </aside>
      <main className="principal">
        <Outlet />
      </main>
    </div>
  );
}

interface PropsPagina {
  titulo: ReactNode;
  subtitulo?: ReactNode;
  acciones?: ReactNode;
  volver?: { a: string; rotulo: string };
  children: ReactNode;
}

export function Pagina({ titulo, subtitulo, acciones, volver, children }: PropsPagina) {
  return (
    <div className="pagina">
      <header className="pagina-cabecera">
        <div className="crece">
          {volver && (
            <Link to={volver.a} className="volver">
              <Icono nombre="chevron-izq" tam={14} />
              {volver.rotulo}
            </Link>
          )}
          <h1>{titulo}</h1>
          {subtitulo && <p className="subtitulo">{subtitulo}</p>}
        </div>
        {acciones && <div className="fila">{acciones}</div>}
      </header>
      {children}
    </div>
  );
}
