/** Cliente del servidor local. Todas las llamadas pasan por aquí. */

const CLAVE_TOKEN = 'hdv.token';

export class ErrorApi extends Error {
  constructor(
    public status: number,
    public codigo: string,
    mensaje: string,
    public datos?: any,
  ) {
    super(mensaje);
  }
}

export const sesionGuardada = {
  leer: () => localStorage.getItem(CLAVE_TOKEN),
  guardar: (token: string) => localStorage.setItem(CLAVE_TOKEN, token),
  borrar: () => localStorage.removeItem(CLAVE_TOKEN),
};

let alVencer: (() => void) | null = null;
/** La sesión avisa aquí para volver a la pantalla de acceso cuando el servidor responde 401. */
export function alVencerSesion(fn: () => void) {
  alVencer = fn;
}

async function pedir<T>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  const token = sesionGuardada.leer();
  let respuesta: Response;
  try {
    respuesta = await fetch(`/api${ruta}`, {
      method: metodo,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    });
  } catch {
    throw new ErrorApi(0, 'sin_conexion', 'No se pudo conectar con el sistema. Verifique que la aplicación esté abierta.');
  }
  if (respuesta.status === 204) return undefined as T;
  const datos = await respuesta.json().catch(() => null);
  if (!respuesta.ok) {
    if (respuesta.status === 401 && !ruta.startsWith('/acceso/login')) alVencer?.();
    const e = datos?.error;
    throw new ErrorApi(respuesta.status, e?.codigo ?? 'error', e?.mensaje ?? 'Ocurrió un error inesperado', e?.datos);
  }
  return datos as T;
}

/** Arma '?a=1&b=2' omitiendo valores vacíos. */
export function consulta(params: Record<string, string | number | boolean | null | undefined>): string {
  const pares = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (pares.length === 0) return '';
  return '?' + pares.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
}

export const api = {
  get: <T = any>(ruta: string) => pedir<T>('GET', ruta),
  post: <T = any>(ruta: string, cuerpo?: unknown) => pedir<T>('POST', ruta, cuerpo ?? {}),
  put: <T = any>(ruta: string, cuerpo?: unknown) => pedir<T>('PUT', ruta, cuerpo ?? {}),
  del: <T = any>(ruta: string) => pedir<T>('DELETE', ruta),
};

export const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : 'Ocurrió un error inesperado');
