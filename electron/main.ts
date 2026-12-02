/**
 * Aplicación de escritorio. Abre la base local, levanta el servidor en esta misma PC,
 * muestra la ventana y se ocupa de lo que un navegador no puede: imprimir sin diálogo,
 * guardar PDF, listar impresoras y hacer el respaldo diario.
 */
import { serve } from '@hono/node-server';
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { crearApp } from '../server/app';
import { abrirBase, type BaseDatos } from '../server/db/conexion';
import { sembrar } from '../server/db/semilla';
import { guardarConfig, leerConfig } from '../server/nucleo/contexto';
import { isoLocal } from '../server/nucleo/reloj';
import { listarRespaldos, respaldar, respaldoDiario } from '../server/services/respaldo';

const PUERTO_PREFERIDO = 4317;
const HUMO = process.env.HOTEL_PRUEBA_HUMO; // ruta de una captura: arranca, captura y sale (prueba de arranque)

let db: BaseDatos;
let base = '';
let ventana: BrowserWindow | null = null;

// Fechas y horas de los campos nativos en español, sin depender del idioma de Windows
app.commandLine.appendSwitch('lang', 'es');
if (process.platform === 'linux') app.disableHardwareAcceleration();

const carpetaDatos = () => process.env.HOTEL_DATOS ?? join(app.getPath('userData'), 'datos');
const carpetaRespaldos = () => join(app.getPath('userData'), 'respaldos');

function escuchar(fetch: Parameters<typeof serve>[0]['fetch'], puerto: number): Promise<number> {
  return new Promise((resolver, rechazar) => {
    const servidor = serve({ fetch, port: puerto, hostname: '127.0.0.1' });
    servidor.once('listening', () => resolver((servidor.address() as AddressInfo).port));
    servidor.once('error', (e: NodeJS.ErrnoException) => {
      // si el puerto habitual está ocupado, se usa uno libre cualquiera
      if (e.code === 'EADDRINUSE' && puerto !== 0) escuchar(fetch, 0).then(resolver, rechazar);
      else rechazar(e);
    });
  });
}

function crearVentana() {
  ventana = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#faf8f6',
    title: 'Hotel Don Vicente',
    icon: join(__dirname, '..', 'web', 'icono.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  ventana.once('ready-to-show', () => {
    if (!HUMO) ventana?.maximize();
    ventana?.show();
  });
  // La aplicación no navega fuera de sí misma ni abre ventanas
  ventana.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  ventana.webContents.on('will-navigate', (evento, url) => {
    if (!url.startsWith(base)) evento.preventDefault();
  });
  ventana.on('closed', () => (ventana = null));
  void ventana.loadURL(base);
}

async function esperarDocumento(w: BrowserWindow, ms = 15000) {
  const limite = Date.now() + ms;
  while (Date.now() < limite) {
    if (await w.webContents.executeJavaScript('window.__listoParaImprimir === true').catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('El documento tardó demasiado en prepararse');
}

const MENSAJES_IMPRESION: Record<string, string> = {
  cancelled: 'La impresión se canceló.',
  failed: 'La impresora no respondió. Verifique que esté encendida y con papel.',
  'Invalid deviceName provided': 'La impresora configurada no existe en esta PC. Elíjala de nuevo en Configuración › Impresión.',
};

function registrarPuente() {
  ipcMain.handle('imprimir', async (_e, o: { ruta: string; formato: 'ticket' | 'a4' }) => {
    const impresion = leerConfig(db, 'impresion');
    const oculta = new BrowserWindow({ show: false, width: o.formato === 'ticket' ? 420 : 900, height: 1100 });
    try {
      await oculta.loadURL(base + o.ruta);
      await esperarDocumento(oculta);
      const altoMm: number = await oculta.webContents.executeJavaScript('window.__altoTicketMm || 0');
      const ticket = o.formato === 'ticket';
      return await new Promise<{ ok: boolean; error?: string }>((resolver) => {
        oculta.webContents.print(
          {
            silent: true,
            printBackground: true,
            deviceName: (ticket ? impresion.impresora_ticket : impresion.impresora_a4) || undefined,
            copies: ticket ? impresion.copias : 1,
            margins: { marginType: ticket ? 'none' : 'default' },
            // medidas en micrones; el alto del ticket es el de su contenido
            pageSize: ticket ? { width: impresion.ancho_mm * 1000, height: Math.max(altoMm, 60) * 1000 } : 'A4',
          },
          (ok, razon) => resolver({ ok, error: ok ? undefined : (MENSAJES_IMPRESION[razon] ?? `No se pudo imprimir: ${razon}`) }),
        );
      });
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    } finally {
      oculta.destroy();
    }
  });

  // Exporta a PDF la pantalla que se está viendo, con sus estilos de impresión
  ipcMain.handle('guardarPdf', async (evento, o: { nombre: string; horizontal?: boolean }) => {
    const origen = BrowserWindow.fromWebContents(evento.sender);
    if (!origen) return false;
    const destino = await dialog.showSaveDialog(origen, {
      title: 'Guardar como PDF',
      defaultPath: join(app.getPath('documents'), `${o.nombre}.pdf`),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (destino.canceled || !destino.filePath) return false;
    const pdf = await evento.sender.printToPDF({ printBackground: true, pageSize: 'A4', landscape: !!o.horizontal, preferCSSPageSize: true });
    writeFileSync(destino.filePath, pdf);
    void shell.openPath(destino.filePath);
    return true;
  });

  ipcMain.handle('impresoras', async (evento) => {
    const lista = await evento.sender.getPrintersAsync();
    return lista.map((p) => ({ nombre: p.name, predeterminada: !!(p as { isDefault?: boolean }).isDefault }));
  });

  ipcMain.handle('elegirCarpeta', async (evento) => {
    const origen = BrowserWindow.fromWebContents(evento.sender);
    const r = await dialog.showOpenDialog(origen!, { title: 'Elegir carpeta', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });

  ipcMain.handle('respaldos', () => ({ carpeta: carpetaRespaldos(), lista: listarRespaldos(carpetaRespaldos()) }));
  ipcMain.handle('respaldarAhora', () => hacerRespaldo(true));
  ipcMain.handle('abrirCarpetaRespaldos', async () => {
    mkdirSync(carpetaRespaldos(), { recursive: true });
    await shell.openPath(carpetaRespaldos());
  });
}

/** RNF-05: respaldo automático diario. `manual` fuerza uno aunque ya exista el del día. */
function hacerRespaldo(manual: boolean): { ok: boolean; archivo?: string; error?: string } {
  try {
    const config = leerConfig(db, 'respaldo');
    const opciones = { conservar: config.conservar, secundaria: config.carpeta_secundaria || undefined };
    const r = manual ? respaldar(db, carpetaRespaldos(), { ...opciones, manual: true }) : respaldoDiario(db, carpetaRespaldos(), opciones);
    if (r) guardarConfig(db, 'respaldo', { ...config, ultimo: isoLocal(new Date()) });
    return { ok: true, archivo: r?.archivo, error: r?.aviso };
  } catch (e) {
    console.error('Respaldo fallido', e);
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function iniciar() {
  mkdirSync(carpetaDatos(), { recursive: true });
  db = abrirBase(join(carpetaDatos(), 'hotel.db'));
  sembrar(db);

  const servidor = crearApp({ db, estaticos: join(__dirname, '..', 'web') });
  base = `http://127.0.0.1:${await escuchar(servidor.fetch, PUERTO_PREFERIDO)}`;

  Menu.setApplicationMenu(null);
  registrarPuente();
  crearVentana();

  setTimeout(() => hacerRespaldo(false), 20_000);
  setInterval(() => hacerRespaldo(false), 30 * 60_000);

  if (HUMO && ventana) {
    ventana.webContents.once('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 1500));
      const imagen = await ventana!.webContents.capturePage();
      writeFileSync(HUMO, imagen.toPNG());
      const impresoras = await ventana!.webContents.getPrintersAsync();
      const idioma = await ventana!.webContents.executeJavaScript('navigator.language + " " + new Date(2026, 11, 31).toLocaleDateString()');
      console.log(`HUMO ok · ${base} · idioma: ${idioma} · impresoras: ${impresoras.length} · respaldo: ${JSON.stringify(hacerRespaldo(true))}`);
      app.quit();
    });
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!ventana) return;
    if (ventana.isMinimized()) ventana.restore();
    ventana.focus();
  });
  app.whenReady().then(iniciar).catch((e) => {
    dialog.showErrorBox('No se pudo iniciar el sistema', e instanceof Error ? e.message : String(e));
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    try {
      db?.cerrar();
    } catch {
      // la base ya estaba cerrada
    }
  });
}
