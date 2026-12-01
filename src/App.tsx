import { Navigate, Route, Routes } from 'react-router';
import { Cargando } from './design/ui';
import { Shell } from './layout/Shell';
import { Login } from './modules/acceso/Login';
import { Analisis } from './modules/analisis/Analisis';
import { Auditoria } from './modules/auditoria/Auditoria';
import { Caja } from './modules/caja/Caja';
import { Cliente } from './modules/clientes/Cliente';
import { Clientes } from './modules/clientes/Clientes';
import { Configuracion } from './modules/configuracion/Configuracion';
import { Estadia } from './modules/estadias/Estadia';
import { Estadias } from './modules/estadias/Estadias';
import { Gastos } from './modules/gastos/Gastos';
import { Impresion } from './modules/impresion/Impresion';
import { Inventario } from './modules/inventario/Inventario';
import { Calendario } from './modules/reservas/Calendario';
import { Reservas } from './modules/reservas/Reservas';
import { Tablero } from './modules/tablero/Tablero';
import { useSesion } from './sesion';

function SoloAdmin({ children }: { children: React.ReactNode }) {
  const { esAdmin } = useSesion();
  return esAdmin ? <>{children}</> : <Navigate to="/" replace />;
}

export function App() {
  const { usuario, cargando } = useSesion();
  if (cargando) return <Cargando />;
  if (!usuario) return <Login />;

  return (
    <Routes>
      {/* Documentos para imprimir: sin barra lateral, los abre la impresión */}
      <Route path="imprimir/*" element={<Impresion />} />
      <Route element={<Shell />}>
        <Route index element={<Tablero />} />
        <Route path="calendario" element={<Calendario />} />
        <Route path="reservas" element={<Reservas />} />
        <Route path="estadias" element={<Estadias />} />
        <Route path="estadias/:id" element={<Estadia />} />
        <Route path="clientes" element={<Clientes />} />
        <Route path="clientes/:id" element={<Cliente />} />
        <Route path="caja" element={<Caja />} />
        <Route path="inventario" element={<SoloAdmin><Inventario /></SoloAdmin>} />
        <Route path="gastos" element={<SoloAdmin><Gastos /></SoloAdmin>} />
        <Route path="analisis" element={<SoloAdmin><Analisis /></SoloAdmin>} />
        <Route path="auditoria" element={<SoloAdmin><Auditoria /></SoloAdmin>} />
        <Route path="configuracion/*" element={<SoloAdmin><Configuracion /></SoloAdmin>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
