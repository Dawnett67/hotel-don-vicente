import { createHash } from 'node:crypto';
import type { ConfigFacturacion } from '../../shared/tipos';
import type { DocumentoComprobante } from '../services/comprobantes';

/**
 * Punto de integración con el proveedor de factura electrónica (RF-40).
 *
 * El sistema arma un documento neutro y se lo entrega a un adaptador. Para conectar un proveedor
 * concreto se edita `adaptadorHttp`: ahí se traduce el documento al formato de su API y se lee su respuesta.
 * Nada más en el sistema depende del proveedor.
 */
export interface RespuestaProveedor {
  estado: 'aprobado' | 'rechazado' | 'pendiente_envio';
  /** Código de control de 44 dígitos que identifica el documento electrónico. */
  cdc?: string;
  /** Contenido del código QR del KuDE (URL de consulta). */
  qr?: string;
  mensaje?: string;
  /** Respuesta completa del proveedor, para diagnóstico. */
  original?: unknown;
}

export interface ProveedorFacturacion {
  emitir(documento: DocumentoComprobante, config: ConfigFacturacion): Promise<RespuestaProveedor>;
}

/** Sin proveedor: el comprobante es interno y no se envía. */
const adaptadorInterno: ProveedorFacturacion = {
  async emitir() {
    return { estado: 'aprobado', mensaje: 'Comprobante interno' };
  },
};

/** Devuelve un CDC y un QR de prueba para verificar el flujo y la impresión del KuDE. No tiene validez fiscal. */
const adaptadorSimulador: ProveedorFacturacion = {
  async emitir(documento) {
    const digitos = createHash('sha256')
      .update(`${documento.numero}|${documento.fecha}|${documento.totales.total}`)
      .digest('hex')
      .replace(/[a-f]/g, (c) => String(c.charCodeAt(0) % 10))
      .slice(0, 44);
    return {
      estado: 'aprobado',
      cdc: digitos,
      qr: `https://ekuatia.set.gov.py/consultas-test/qr?simulado=1&Id=${digitos}`,
      mensaje: 'Simulación: documento sin validez fiscal',
    };
  },
};

/**
 * Proveedor por HTTP. Envía el documento como JSON con la clave configurada.
 * Formato esperado de la respuesta: { estado, cdc, qr, mensaje }.
 * Al elegir proveedor, adaptar aquí el cuerpo de la solicitud y la lectura de la respuesta.
 */
const adaptadorHttp: ProveedorFacturacion = {
  async emitir(documento, config) {
    if (!config.url) throw new Error('Falta la URL del proveedor en Configuración › Facturación');
    const respuesta = await fetch(config.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.api_key ? { Authorization: `Bearer ${config.api_key}` } : {}),
      },
      body: JSON.stringify({
        timbrado: config.timbrado,
        establecimiento: config.establecimiento,
        punto_expedicion: config.punto_expedicion,
        documento,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const cuerpo = (await respuesta.json().catch(() => ({}))) as Record<string, unknown>;
    if (!respuesta.ok) {
      throw new Error(`El proveedor respondió ${respuesta.status}: ${String(cuerpo.mensaje ?? cuerpo.message ?? 'sin detalle')}`);
    }
    const estado = String(cuerpo.estado ?? '').toLowerCase();
    return {
      estado: estado === 'rechazado' ? 'rechazado' : estado === 'aprobado' ? 'aprobado' : 'pendiente_envio',
      cdc: cuerpo.cdc ? String(cuerpo.cdc) : undefined,
      qr: cuerpo.qr ? String(cuerpo.qr) : undefined,
      mensaje: cuerpo.mensaje ? String(cuerpo.mensaje) : undefined,
      original: cuerpo,
    };
  },
};

export function proveedorDe(nombre: ConfigFacturacion['proveedor']): ProveedorFacturacion {
  if (nombre === 'simulador') return adaptadorSimulador;
  if (nombre === 'http') return adaptadorHttp;
  return adaptadorInterno;
}
