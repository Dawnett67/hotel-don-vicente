import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App';
import './design/base.css';
import './design/componentes.css';
import { ProveedorConfirmacion, ProveedorNotificaciones } from './design/ui';
import './layout/layout.css';
import { ProveedorSesion } from './sesion';

const consultas = new QueryClient({
  defaultOptions: {
    queries: { refetchOnWindowFocus: false, retry: 1, staleTime: 5_000 },
  },
});

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <QueryClientProvider client={consultas}>
      <BrowserRouter>
        <ProveedorSesion>
          <ProveedorNotificaciones>
            <ProveedorConfirmacion>
              <App />
            </ProveedorConfirmacion>
          </ProveedorNotificaciones>
        </ProveedorSesion>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
