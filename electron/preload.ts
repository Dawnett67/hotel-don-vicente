/** Puente mínimo entre la interfaz y el proceso principal. La interfaz lo ve como `window.escritorio`. */
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('escritorio', {
  version: process.versions.electron,
  imprimir: (opciones: { ruta: string; formato: 'ticket' | 'a4' }) => ipcRenderer.invoke('imprimir', opciones),
  guardarPdf: (opciones: { ruta: string; nombre: string; horizontal?: boolean }) => ipcRenderer.invoke('guardarPdf', opciones),
  impresoras: () => ipcRenderer.invoke('impresoras'),
  elegirCarpeta: () => ipcRenderer.invoke('elegirCarpeta'),
  respaldos: () => ipcRenderer.invoke('respaldos'),
  respaldarAhora: () => ipcRenderer.invoke('respaldarAhora'),
  abrirCarpetaRespaldos: () => ipcRenderer.invoke('abrirCarpetaRespaldos'),
});
