import { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { Aviso, Cargando } from './design/ui';
import { Pagina, Shell } from './layout/Shell';
import { Login } from './modules/acceso/Login';
import { Estadia } from './modules/estadias/Estadia';
import { Estadias } from './modules/estadias/Estadias';
import { Tablero } from './modules/tablero/Tablero';
import { useSesion } from './sesion';

/** Carga una pantalla recién cuando se abre: el arranque es más liviano y un módulo no depende de otro. */
function perezoso<M extends Record<string, unknown>>(cargar: () => Promise<M>, nombre: keyof M) {
  return lazy(async () => ({ default: (await cargar())[nombre] as ComponentType }));
}

const Reservas = perezoso(() => import('./modules/reservas/Reservas'), 'Reservas');
const Calendario = perezoso(() => import('./modules/reservas/Calendario'), 'Calendario');
const Clientes = perezoso(() => import('./modules/clientes/Clientes'), 'Clientes');
const Cliente = perezoso(() => import('./modules/clientes/Cliente'), 'Cliente');
const Caja = perezoso(() => import('./modules/caja/Caja'), 'Caja');
const Inventario = perezoso(() => import('./modules/inventario/Inventario'), 'Inventario');
const Gastos = perezoso(() => import('./modules/gastos/Gastos'), 'Gastos');
const Analisis = perezoso(() => import('./modules/analisis/Analisis'), 'Analisis');
const Auditoria = perezoso(() => import('./modules/auditoria/Auditoria'), 'Auditoria');
const Configuracion = perezoso(() => import('./modules/configuracion/Configuracion'), 'Configuracion');
const Impresion = perezoso(() => import('./modules/impresion/Impresion'), 'Impresion');

/** Si una pantalla falla, el resto de la aplicación sigue funcionando. */
class Contencion extends Component<{ clave: string; children: ReactNode }, { error: Error | null; clave: string }> {
  state = { error: null as Error | null, clave: this.props.clave };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  static getDerivedStateFromProps(props: { clave: string }, estado: { clave: string }) {
    return props.clave !== estado.clave ? { error: null, clave: props.clave } : null;
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Pagina titulo="No se pudo abrir esta pantalla">
        <Aviso tono="error">
          <strong>Ocurrió un error al mostrar la pantalla.</strong>
          <div>Vuelva a intentarlo desde el menú. Si se repite, avise al administrador del sistema.</div>
          <div className="tenue" style={{ marginTop: 6, fontSize: 'var(--t-12)' }}>
            {this.state.error.message}
          </div>
        </Aviso>
      </Pagina>
    );
  }
}

function Pantalla({ children, soloAdmin }: { children: ReactNode; soloAdmin?: boolean }) {
  const { esAdmin } = useSesion();
  const { pathname } = useLocation();
  if (soloAdmin && !esAdmin) return <Navigate to="/" replace />;
  return (
    <Contencion clave={pathname}>
      <Suspense fallback={<Cargando />}>{children}</Suspense>
    </Contencion>
  );
}

export function App() {
  const { usuario, cargando } = useSesion();
  if (cargando) return <Cargando />;
  if (!usuario) return <Login />;

  return (
    <Routes>
      {/* Documentos para imprimir: sin barra lateral */}
      <Route path="imprimir/*" element={<Pantalla><Impresion /></Pantalla>} />
      <Route element={<Shell />}>
        <Route index element={<Pantalla><Tablero /></Pantalla>} />
        <Route path="calendario" element={<Pantalla><Calendario /></Pantalla>} />
        <Route path="reservas" element={<Pantalla><Reservas /></Pantalla>} />
        <Route path="estadias" element={<Pantalla><Estadias /></Pantalla>} />
        <Route path="estadias/:id" element={<Pantalla><Estadia /></Pantalla>} />
        <Route path="clientes" element={<Pantalla><Clientes /></Pantalla>} />
        <Route path="clientes/:id" element={<Pantalla><Cliente /></Pantalla>} />
        <Route path="caja" element={<Pantalla><Caja /></Pantalla>} />
        <Route path="inventario" element={<Pantalla soloAdmin><Inventario /></Pantalla>} />
        <Route path="gastos" element={<Pantalla soloAdmin><Gastos /></Pantalla>} />
        <Route path="analisis" element={<Pantalla soloAdmin><Analisis /></Pantalla>} />
        <Route path="auditoria" element={<Pantalla soloAdmin><Auditoria /></Pantalla>} />
        <Route path="configuracion/*" element={<Pantalla soloAdmin><Configuracion /></Pantalla>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
