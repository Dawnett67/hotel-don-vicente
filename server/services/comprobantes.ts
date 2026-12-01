import { NOMBRE_CONCEPTO, type ConceptoCargo, type ConfigFacturacion, type FormaPago } from '../../shared/tipos';
import { guardarConfig, type Ctx } from '../nucleo/contexto';
import { conflicto, noEncontrado } from '../nucleo/errores';
import { proveedorDe } from '../facturacion/proveedores';

/** Documento neutro: lo imprime el sistema y es lo que recibe el proveedor de factura electrónica. */
export interface DocumentoComprobante {
  tipo: 'interno' | 'factura';
  numero: string;
  fecha: string;
  timbrado: string | null;
  timbrado_vigencia: string | null;
  emisor: { nombre: string; razon_social: string; ruc: string; direccion: string; ciudad: string; telefono: string; email: string };
  receptor: { nombre: string; documento: string | null };
  estadia: { id: number; habitacion: string; tipo: string; entrada: string; salida: string | null; noches: number; personas: number } | null;
  items: { concepto: ConceptoCargo; descripcion: string; cantidad: number; precio_unitario: number; monto: number; iva: number }[];
  totales: {
    total: number;
    gravado_10: number;
    gravado_5: number;
    exento: number;
    iva_10: number;
    iva_5: number;
    iva_total: number;
    sena: number;
    pagado: number;
  };
  pagos: { fecha: string; forma_pago: FormaPago; moneda: string; monto: number; cotizacion: number; monto_gs: number; es_sena: boolean; tipo: 'ingreso' | 'egreso'; concepto: string }[];
  pie: string;
}

export interface Comprobante {
  id: number;
  tipo: 'interno' | 'factura';
  numero: string;
  estadia_id: number | null;
  fecha: string;
  receptor_nombre: string;
  receptor_documento: string | null;
  total: number;
  documento: string;
  estado: 'emitido' | 'pendiente_envio' | 'aprobado' | 'rechazado';
  proveedor: string;
  cdc: string | null;
  qr: string | null;
  respuesta: string | null;
  anulado: number;
}

const ETIQUETA: Partial<Record<ConceptoCargo, string>> = {
  alojamiento: 'Alojamiento',
  persona_adicional: 'Persona adicional',
  dia_adicional: 'Día adicional',
  hora_extra: 'Hora extra de salida',
  dano: 'Daño o pérdida',
  ajuste: 'Ajuste',
};

function tomarNumero(ctx: Ctx, facturacion: ConfigFacturacion, tipo: 'interno' | 'factura'): string {
  if (tipo === 'interno') {
    const n = facturacion.siguiente_interno;
    guardarConfig(ctx.db, 'facturacion', { ...facturacion, siguiente_interno: n + 1 });
    return String(n).padStart(7, '0');
  }
  const n = facturacion.siguiente_numero;
  guardarConfig(ctx.db, 'facturacion', { ...facturacion, siguiente_numero: n + 1 });
  return `${facturacion.establecimiento}-${facturacion.punto_expedicion}-${String(n).padStart(7, '0')}`;
}

/** Arma el documento con los cargos y pagos tal como quedaron, y lo guarda como comprobante. */
export function crearComprobante(
  ctx: Ctx,
  estadiaId: number,
  receptor: { nombre?: string | null; documento?: string | null } | null,
): number {
  const hotel = ctx.config('hotel');
  const facturacion = ctx.config('facturacion');
  const tipo = facturacion.proveedor === 'interno' ? 'interno' : 'factura';

  const e = ctx.db.get<{
    id: number;
    entrada: string;
    salida: string | null;
    reserva_id: number | null;
    numero: string;
    tipo: string;
    nombre: string;
    apellido: string;
    documento: string | null;
    ruc: string | null;
    razon_social: string | null;
  }>(
    `SELECT e.id, e.entrada, e.salida, e.reserva_id, h.numero, t.nombre AS tipo,
            c.nombre, c.apellido, c.documento, c.ruc, c.razon_social
     FROM estadias e JOIN habitaciones h ON h.id = e.habitacion_id JOIN tipos_habitacion t ON t.id = h.tipo_id
     JOIN clientes c ON c.id = e.titular_id WHERE e.id = ?`,
    estadiaId,
  );
  if (!e) throw noEncontrado('La estadía');

  const cargos = ctx.db.all<{ concepto: ConceptoCargo; descripcion: string; cantidad: number; monto_final: number; iva: number }>(
    'SELECT concepto, descripcion, cantidad, monto_final, iva FROM cargos WHERE estadia_id = ? AND anulado = 0 ORDER BY fecha, id',
    estadiaId,
  );
  // agrupa líneas iguales: tres noches al mismo precio salen como una línea de cantidad 3
  const grupos = new Map<string, DocumentoComprobante['items'][number]>();
  for (const c of cargos) {
    const unitario = c.cantidad ? c.monto_final / c.cantidad : c.monto_final;
    const prefijo = ETIQUETA[c.concepto];
    const descripcion =
      c.concepto === 'consumo' || c.concepto === 'desayuno'
        ? c.concepto === 'desayuno'
          ? 'Desayuno'
          : c.descripcion
        : c.concepto === 'hora_extra'
          ? 'Hora extra de salida'
          : `${prefijo} · ${c.descripcion}`;
    const clave = `${c.concepto}|${descripcion}|${unitario}|${c.iva}`;
    const g = grupos.get(clave);
    if (g) {
      g.cantidad += c.cantidad;
      g.monto += c.monto_final;
    } else {
      grupos.set(clave, { concepto: c.concepto, descripcion, cantidad: c.cantidad, precio_unitario: Math.round(unitario), monto: c.monto_final, iva: c.iva });
    }
  }
  const items = [...grupos.values()];

  const pagos = ctx.db
    .all<{ fecha: string; forma_pago: FormaPago; moneda: string; monto: number; cotizacion: number; monto_gs: number; tipo: 'ingreso' | 'egreso'; concepto: string; estadia_id: number | null }>(
      `SELECT fecha, forma_pago, moneda, monto, cotizacion, monto_gs, tipo, concepto, estadia_id FROM movimientos
       WHERE anulado = 0 AND (estadia_id = ? OR (estadia_id IS NULL AND reserva_id IS NOT NULL AND reserva_id = ?)) ORDER BY id`,
      estadiaId,
      e.reserva_id,
    )
    .map(({ estadia_id, ...p }) => ({ ...p, es_sena: estadia_id == null }));

  const suma = (iva: number) => items.filter((i) => i.iva === iva).reduce((s, i) => s + i.monto, 0);
  const gravado_10 = suma(10);
  const gravado_5 = suma(5);
  const iva_10 = Math.round(gravado_10 / 11);
  const iva_5 = Math.round(gravado_5 / 21);
  const neto = (filtro: (p: (typeof pagos)[number]) => boolean) =>
    pagos.filter(filtro).reduce((s, p) => s + (p.tipo === 'ingreso' ? p.monto_gs : -p.monto_gs), 0);

  const nombreTitular = `${e.nombre} ${e.apellido}`.trim();
  const numero = tomarNumero(ctx, facturacion, tipo);
  const noches = ctx.db.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM cargos WHERE estadia_id = ? AND anulado = 0 AND concepto = 'alojamiento'",
    estadiaId,
  )!.n;
  const personas = ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM estadia_huespedes WHERE estadia_id = ? AND anulado = 0', estadiaId)!.n;

  const documento: DocumentoComprobante = {
    tipo,
    numero,
    fecha: ctx.ahora(),
    timbrado: tipo === 'factura' ? facturacion.timbrado || null : null,
    timbrado_vigencia: tipo === 'factura' ? facturacion.timbrado_vigencia || null : null,
    emisor: {
      nombre: hotel.nombre,
      razon_social: hotel.razon_social,
      ruc: hotel.ruc,
      direccion: hotel.direccion,
      ciudad: hotel.ciudad,
      telefono: hotel.telefono,
      email: hotel.email,
    },
    receptor: {
      nombre: receptor?.nombre?.trim() || e.razon_social || nombreTitular,
      documento: receptor?.documento?.trim() || e.ruc || e.documento,
    },
    estadia: { id: e.id, habitacion: e.numero, tipo: e.tipo, entrada: e.entrada, salida: e.salida, noches, personas },
    items,
    totales: {
      total: items.reduce((s, i) => s + i.monto, 0),
      gravado_10,
      gravado_5,
      exento: suma(0),
      iva_10,
      iva_5,
      iva_total: iva_10 + iva_5,
      sena: neto((p) => p.es_sena),
      pagado: neto((p) => !p.es_sena),
    },
    pagos,
    pie: hotel.pie_ticket,
  };

  return ctx.db.insertar('comprobantes', {
    tipo,
    numero,
    estadia_id: estadiaId,
    fecha: documento.fecha,
    receptor_nombre: documento.receptor.nombre,
    receptor_documento: documento.receptor.documento,
    total: documento.totales.total,
    documento: JSON.stringify(documento),
    estado: tipo === 'interno' ? 'emitido' : 'pendiente_envio',
    proveedor: facturacion.proveedor,
    usuario_id: ctx.usuario.id,
    caja_id: ctx.caja()?.id ?? null,
  });
}

export function obtenerComprobante(ctx: Ctx, id: number) {
  const c = ctx.db.get<Comprobante>('SELECT * FROM comprobantes WHERE id = ?', id);
  if (!c) throw noEncontrado('El comprobante');
  const { documento, respuesta, ...resto } = c;
  return {
    ...resto,
    documento: JSON.parse(documento) as DocumentoComprobante,
    respuesta: respuesta ? JSON.parse(respuesta) : null,
    logo: ctx.config('hotel').logo,
    conceptos: NOMBRE_CONCEPTO,
  };
}

/**
 * RF-40: envía una factura al proveedor configurado y guarda su respuesta.
 * Si falla queda "pendiente de envío" y se puede reintentar; el cobro no se repite.
 */
export async function enviarComprobante(ctx: Ctx, id: number): Promise<Comprobante> {
  const c = ctx.db.get<Comprobante>('SELECT * FROM comprobantes WHERE id = ?', id);
  if (!c) throw noEncontrado('El comprobante');
  if (c.tipo !== 'factura') return c;
  if (c.estado === 'aprobado') throw conflicto('La factura ya fue aprobada');
  const facturacion = ctx.config('facturacion');
  let estado: Comprobante['estado'] = 'pendiente_envio';
  let cdc: string | null = null;
  let qr: string | null = null;
  let respuesta: unknown;
  try {
    const r = await proveedorDe(facturacion.proveedor).emitir(JSON.parse(c.documento), facturacion);
    estado = r.estado;
    cdc = r.cdc ?? null;
    qr = r.qr ?? null;
    respuesta = r;
  } catch (e) {
    respuesta = { error: e instanceof Error ? e.message : String(e) };
  }
  ctx.db.run('UPDATE comprobantes SET estado = ?, cdc = ?, qr = ?, respuesta = ? WHERE id = ?', estado, cdc, qr, JSON.stringify(respuesta), id);
  ctx.auditar({ accion: 'enviar', entidad: 'comprobante', entidad_id: id, despues: { estado, cdc } });
  return ctx.db.get<Comprobante>('SELECT * FROM comprobantes WHERE id = ?', id)!;
}

export function listarComprobantes(ctx: Ctx, f: { desde: string; hasta: string }) {
  return ctx.db.all(
    `SELECT c.id, c.tipo, c.numero, c.fecha, c.receptor_nombre, c.receptor_documento, c.total, c.estado, c.cdc, c.estadia_id,
            u.nombre AS usuario
     FROM comprobantes c LEFT JOIN usuarios u ON u.id = c.usuario_id
     WHERE c.anulado = 0 AND substr(c.fecha, 1, 10) BETWEEN ? AND ? ORDER BY c.id DESC`,
    f.desde,
    f.hasta,
  );
}
