import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Usuario } from '../shared/tipos';
import { alVencerSesion, api, sesionGuardada } from './api';

interface Sesion {
  usuario: Usuario | null;
  cargando: boolean;
  esAdmin: boolean;
  ingresar: (usuario: string, password: string) => Promise<void>;
  salir: () => Promise<void>;
}

const Contexto = createContext<Sesion | null>(null);

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [cargando, setCargando] = useState(true);
  const consultas = useQueryClient();

  useEffect(() => {
    alVencerSesion(() => {
      sesionGuardada.borrar();
      setUsuario(null);
      consultas.clear();
    });
    if (!sesionGuardada.leer()) {
      setCargando(false);
      return;
    }
    api
      .get<{ usuario: Usuario }>('/acceso/yo')
      .then((r) => setUsuario(r.usuario))
      .catch(() => sesionGuardada.borrar())
      .finally(() => setCargando(false));
  }, [consultas]);

  const ingresar = useCallback(
    async (nombre: string, password: string) => {
      const r = await api.post<{ token: string; usuario: Usuario }>('/acceso/login', { usuario: nombre, password });
      sesionGuardada.guardar(r.token);
      consultas.clear();
      setUsuario(r.usuario);
    },
    [consultas],
  );

  const salir = useCallback(async () => {
    await api.post('/acceso/logout').catch(() => {});
    sesionGuardada.borrar();
    consultas.clear();
    setUsuario(null);
  }, [consultas]);

  const valor = useMemo(
    () => ({ usuario, cargando, esAdmin: usuario?.rol === 'admin', ingresar, salir }),
    [usuario, cargando, ingresar, salir],
  );
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useSesion(): Sesion {
  const s = useContext(Contexto);
  if (!s) throw new Error('useSesion fuera de ProveedorSesion');
  return s;
}
