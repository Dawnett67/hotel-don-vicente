import { Navigate, NavLink, Route, Routes } from 'react-router';
import { Icono, type NombreIcono } from '../../design/Icono';
import { Pagina } from '../../layout/Shell';
import { CategoriasGasto, Objetos, Productos, Turnos } from './Catalogos';
import './cfg.css';
import { Habitaciones, TiposHabitacion } from './Habitaciones';
import { Hotel } from './Hotel';
import { Monedas } from './Monedas';
import { Reglas } from './Reglas';
import { ConfigImpresion, Facturacion, Respaldo } from './Sistema';
import { Tarifas, Temporadas, TiposCliente } from './Tarifas';
import { Usuarios } from './Usuarios';

interface Enlace {
  a: string;
  rotulo: string;
  icono: NombreIcono;
  pantalla: React.ReactNode;
}

const GRUPOS: { titulo: string; enlaces: Enlace[] }[] = [
  {
    titulo: 'Hotel',
    enlaces: [
      { a: 'hotel', rotulo: 'Hotel y ticket', icono: 'edificio', pantalla: <Hotel /> },
      { a: 'reglas', rotulo: 'Reglas de negocio', icono: 'config', pantalla: <Reglas /> },
      { a: 'turnos', rotulo: 'Turnos', icono: 'reloj', pantalla: <Turnos /> },
      { a: 'monedas', rotulo: 'Monedas y cotización', icono: 'moneda', pantalla: <Monedas /> },
    ],
  },
  {
    titulo: 'Habitaciones y tarifas',
    enlaces: [
      { a: 'tipos-habitacion', rotulo: 'Tipos de habitación', icono: 'cama', pantalla: <TiposHabitacion /> },
      { a: 'habitaciones', rotulo: 'Habitaciones', icono: 'puerta', pantalla: <Habitaciones /> },
      { a: 'tarifas', rotulo: 'Tarifas', icono: 'etiqueta', pantalla: <Tarifas /> },
      { a: 'temporadas', rotulo: 'Temporadas', icono: 'sol', pantalla: <Temporadas /> },
      { a: 'tipos-cliente', rotulo: 'Tipos de cliente', icono: 'porcentaje', pantalla: <TiposCliente /> },
    ],
  },
  {
    titulo: 'Catálogos',
    enlaces: [
      { a: 'productos', rotulo: 'Productos', icono: 'botella', pantalla: <Productos /> },
      { a: 'objetos', rotulo: 'Objetos entregables', icono: 'llave', pantalla: <Objetos /> },
      { a: 'categorias-gasto', rotulo: 'Categorías de gasto', icono: 'gastos', pantalla: <CategoriasGasto /> },
    ],
  },
  {
    titulo: 'Sistema',
    enlaces: [
      { a: 'usuarios', rotulo: 'Usuarios', icono: 'clientes', pantalla: <Usuarios /> },
      { a: 'impresion', rotulo: 'Impresión', icono: 'imprimir', pantalla: <ConfigImpresion /> },
      { a: 'facturacion', rotulo: 'Facturación electrónica', icono: 'factura', pantalla: <Facturacion /> },
      { a: 'respaldo', rotulo: 'Respaldo', icono: 'respaldo', pantalla: <Respaldo /> },
    ],
  },
];

/** Todo valor de negocio se edita aquí: nada de esto está fijo en el código. */
export function Configuracion() {
  return (
    <Pagina titulo="Configuración" subtitulo="Datos del hotel, reglas, tarifas y catálogos. Solo el administrador puede cambiarlos.">
      <div className="cfg">
        <nav className="cfg-nav no-imprimir" aria-label="Secciones de configuración">
          {GRUPOS.map((g) => (
            <div className="cfg-nav-grupo" key={g.titulo}>
              <span>{g.titulo}</span>
              {g.enlaces.map((e) => (
                <NavLink key={e.a} to={`/configuracion/${e.a}`} className={({ isActive }) => (isActive ? 'activa' : '')}>
                  <Icono nombre={e.icono} tam={17} />
                  {e.rotulo}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <Routes>
          <Route index element={<Navigate to="/configuracion/hotel" replace />} />
          {GRUPOS.flatMap((g) => g.enlaces).map((e) => (
            <Route key={e.a} path={e.a} element={e.pantalla} />
          ))}
          <Route path="*" element={<Navigate to="/configuracion/hotel" replace />} />
        </Routes>
      </div>
    </Pagina>
  );
}
