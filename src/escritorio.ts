/**
 * Puente con la aplicación de escritorio (Electron).
 * En un navegador común no existe: cada función tiene una alternativa que usa el diálogo de impresión.
 */

export interface Impresora {
  nombre: string;
  predeterminada: boolean;
}

export interface Respaldo {
  archivo: string;
  fecha: string;
  bytes: number;
}

interface PuenteEscritorio {
  version: string;
  /** Imprime sin diálogo la página interna indicada (por ejemplo '/imprimir/comprobante/12'). */
  imprimir(opciones: { ruta: string; formato: 'ticket' | 'a4' }): Promise<{ ok: boolean; error?: string }>;
  /** Guarda como PDF la página interna indicada. Devuelve false si el usuario cancela. */
  guardarPdf(opciones: { ruta: string; nombre: string; horizontal?: boolean }): Promise<boolean>;
  impresoras(): Promise<Impresora[]>;
  elegirCarpeta(): Promise<string | null>;
  respaldos(): Promise<{ carpeta: string; lista: Respaldo[] }>;
  respaldarAhora(): Promise<{ ok: boolean; archivo?: string; error?: string }>;
  abrirCarpetaRespaldos(): Promise<void>;
}

export const escritorio: PuenteEscritorio | undefined = (window as unknown as { escritorio?: PuenteEscritorio }).escritorio;

export const enEscritorio = !!escritorio;

export type FormatoImpresion = 'ticket' | 'a4';

function abrirVentanaDeImpresion(ruta: string) {
  const ventana = window.open(`${ruta}${ruta.includes('?') ? '&' : '?'}auto=1`, '_blank', 'width=460,height=720');
  if (!ventana) throw new Error('El navegador bloqueó la ventana de impresión. Permita las ventanas emergentes.');
}

/**
 * Imprime un documento del sistema: comprobante, cuenta, cierre de caja o seña.
 * `ruta` es una de las páginas bajo /imprimir/…
 */
export async function imprimir(ruta: string, formato: FormatoImpresion = 'ticket'): Promise<void> {
  const destino = `${ruta}${ruta.includes('?') ? '&' : '?'}formato=${formato}`;
  if (escritorio) {
    const r = await escritorio.imprimir({ ruta: destino, formato });
    if (!r.ok) throw new Error(r.error ?? 'No se pudo imprimir. Revise la impresora en Configuración › Impresión.');
    return;
  }
  abrirVentanaDeImpresion(destino);
}

/**
 * Exporta a PDF la pantalla actual tal como se ve al imprimir (los reportes tienen estilo de impresión propio).
 * En el navegador abre el diálogo de impresión, donde se elige "Guardar como PDF".
 */
export async function exportarPdf(nombre: string, opciones: { horizontal?: boolean } = {}): Promise<void> {
  if (escritorio) {
    await escritorio.guardarPdf({ ruta: window.location.pathname + window.location.search, nombre, horizontal: opciones.horizontal });
    return;
  }
  const titulo = document.title;
  document.title = nombre;
  window.print();
  document.title = titulo;
}

/** Descarga un archivo generado por el servidor (por ejemplo, un Excel) con la sesión actual. */
export async function descargar(rutaApi: string, nombre: string): Promise<void> {
  const token = localStorage.getItem('hdv.token');
  const respuesta = await fetch(`/api${rutaApi}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!respuesta.ok) {
    const cuerpo = await respuesta.json().catch(() => null);
    throw new Error(cuerpo?.error?.mensaje ?? 'No se pudo generar el archivo');
  }
  const url = URL.createObjectURL(await respuesta.blob());
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
