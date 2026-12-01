import { crearApp } from '../app';
import { BaseDatos } from '../db/conexion';
import { sembrar } from '../db/semilla';
import { deIso, relojFijo } from '../nucleo/reloj';

/** Aplicación completa sobre una base en memoria y un reloj que la prueba controla. */
export async function entorno(ahora = '2026-12-01T08:00:00', opciones: { sesionesLargas?: boolean } = {}) {
  const db = new BaseDatos(':memory:');
  db.migrar();
  sembrar(db, deIso(ahora));
  const reloj = relojFijo(ahora);
  const app = crearApp({ db, reloj });

  const pedir = (token?: string) =>
    async function <T = any>(metodo: string, ruta: string, cuerpo?: unknown): Promise<{ status: number; body: T }> {
      const res = await app.request(`/api${ruta}`, {
        method: metodo,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
      });
      const body = (await res.json().catch(() => null)) as T;
      return { status: res.status, body };
    };

  const ingresar = async (usuario: string, password: string) => {
    const r = await pedir()('POST', '/acceso/login', { usuario, password });
    if (r.status !== 200) throw new Error(`No se pudo ingresar como ${usuario}`);
    return pedir(r.body.token);
  };

  const admin = await ingresar('admin', 'admin123');
  const recepcion = await ingresar('recepcion', 'recepcion123');
  // las pruebas avanzan el reloj varios días; salvo que se pruebe el vencimiento, la sesión no debe caducar
  if (opciones.sesionesLargas ?? true) db.run("UPDATE sesiones SET expira_en = '2099-01-01T00:00:00'");

  /** Atajo: da error con el mensaje del servidor si la respuesta no es 2xx. */
  const ok = async <T = any>(p: Promise<{ status: number; body: T }>): Promise<T> => {
    const r = await p;
    if (r.status >= 300) throw new Error(`HTTP ${r.status}: ${JSON.stringify(r.body)}`);
    return r.body;
  };

  const habitacion = (numero: string) => db.get<{ id: number; tipo_id: number }>('SELECT id, tipo_id FROM habitaciones WHERE numero = ?', numero)!;

  return { db, reloj, app, anonimo: pedir(), admin, recepcion, ok, habitacion };
}
