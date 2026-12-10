import { sumarDias } from '../domain/fechas';
import { edadEn } from '../domain/personas';
import type { Ctx } from '../nucleo/contexto';
import { conflicto, invalido, noEncontrado } from '../nucleo/errores';

export interface Cliente {
  id: number;
  nombre: string;
  apellido: string;
  documento: string | null;
  telefono: string | null;
  fecha_nacimiento: string | null;
  email: string | null;
  ruc: string | null;
  razon_social: string | null;
  tipo_cliente_id: number | null;
  observaciones: string | null;
  no_deseado: number;
  no_deseado_motivo: string | null;
  no_deseado_en: string | null;
  anulado: number;
}

export interface DatosCliente {
  nombre: string;
  apellido?: string;
  documento?: string | null;
  telefono?: string | null;
  fecha_nacimiento?: string | null;
  email?: string | null;
  ruc?: string | null;
  razon_social?: string | null;
  tipo_cliente_id?: number | null;
  observaciones?: string | null;
}

const SELECT = `SELECT c.*, tc.nombre AS tipo_cliente, tc.descuento_pct, tc.descuento_modo, tc.descuento_monto
  FROM clientes c LEFT JOIN tipos_cliente tc ON tc.id = c.tipo_cliente_id AND tc.activo = 1`;

type ClienteConTipo = Cliente & { tipo_cliente: string | null; descuento_pct: number | null; descuento_modo: string | null; descuento_monto: number | null };

export function obtenerCliente(ctx: Ctx, id: number): ClienteConTipo {
  const c = ctx.db.get<ClienteConTipo>(`${SELECT} WHERE c.id = ?`, id);
  if (!c) throw noEncontrado('El cliente');
  return c;
}

/** Búsqueda por nombre, apellido, cédula, teléfono o chapa de vehículo. */
export function buscarClientes(ctx: Ctx, q: string, limite = 40) {
  const texto = q.trim();
  const columnas = `c.id, c.nombre, c.apellido, c.documento, c.telefono, c.fecha_nacimiento, c.no_deseado, c.no_deseado_motivo,
    tc.nombre AS tipo_cliente,
    (SELECT COUNT(*) FROM estadias e WHERE e.titular_id = c.id AND e.estado <> 'anulada') AS estadias,
    (SELECT MAX(substr(e.entrada, 1, 10)) FROM estadias e WHERE e.titular_id = c.id AND e.estado <> 'anulada') AS ultima_visita`;
  if (!texto) {
    return ctx.db.all(
      `SELECT ${columnas} FROM clientes c LEFT JOIN tipos_cliente tc ON tc.id = c.tipo_cliente_id
       WHERE c.anulado = 0 ORDER BY c.id DESC LIMIT ?`,
      limite,
    );
  }
  const patron = `%${texto.replace(/[%_]/g, '')}%`;
  return ctx.db.all(
    `SELECT ${columnas} FROM clientes c LEFT JOIN tipos_cliente tc ON tc.id = c.tipo_cliente_id
     WHERE c.anulado = 0 AND (
       c.nombre || ' ' || c.apellido LIKE ? OR c.apellido || ' ' || c.nombre LIKE ?
       OR c.documento LIKE ? OR c.telefono LIKE ?
       OR EXISTS (SELECT 1 FROM vehiculos v WHERE v.cliente_id = c.id AND v.anulado = 0 AND v.chapa LIKE ?))
     ORDER BY c.apellido, c.nombre LIMIT ?`,
    patron,
    patron,
    patron,
    patron,
    patron,
    limite,
  );
}

function normalizar(d: DatosCliente) {
  const limpio = (v: string | null | undefined) => (v == null ? null : v.trim() || null);
  return {
    nombre: d.nombre.trim(),
    apellido: (d.apellido ?? '').trim(),
    documento: limpio(d.documento),
    telefono: limpio(d.telefono),
    fecha_nacimiento: limpio(d.fecha_nacimiento),
    email: limpio(d.email),
    ruc: limpio(d.ruc),
    razon_social: limpio(d.razon_social),
    tipo_cliente_id: d.tipo_cliente_id ?? null,
    observaciones: limpio(d.observaciones),
  };
}

function verificarDocumento(ctx: Ctx, documento: string | null, propioId?: number) {
  if (!documento) return;
  const otro = ctx.db.get<{ id: number; nombre: string; apellido: string }>(
    'SELECT id, nombre, apellido FROM clientes WHERE documento = ? AND anulado = 0 AND id <> ?',
    documento,
    propioId ?? 0,
  );
  if (otro) {
    throw conflicto(`Ya existe un cliente con ese documento: ${otro.nombre} ${otro.apellido}`.trim(), { cliente_id: otro.id });
  }
}

export function crearCliente(ctx: Ctx, d: DatosCliente): number {
  const datos = normalizar(d);
  if (!datos.nombre) throw invalido('Ingrese el nombre');
  if (datos.fecha_nacimiento && datos.fecha_nacimiento > ctx.hoy()) throw invalido('La fecha de nacimiento no puede ser futura');
  verificarDocumento(ctx, datos.documento);
  const id = ctx.db.insertar('clientes', { ...datos, creado_en: ctx.ahora(), creado_por: ctx.usuario.id });
  ctx.auditar({ accion: 'crear', entidad: 'cliente', entidad_id: id, despues: datos });
  return id;
}

export function editarCliente(ctx: Ctx, id: number, d: DatosCliente): void {
  const antes = obtenerCliente(ctx, id);
  const datos = normalizar(d);
  if (!datos.nombre) throw invalido('Ingrese el nombre');
  if (datos.fecha_nacimiento && datos.fecha_nacimiento > ctx.hoy()) throw invalido('La fecha de nacimiento no puede ser futura');
  verificarDocumento(ctx, datos.documento, id);
  ctx.db.actualizar('clientes', id, datos);
  ctx.auditar({ accion: 'editar', entidad: 'cliente', entidad_id: id, antes, despues: datos });
}

/** RF-17: lista negra con motivo. Quitar la marca es decisión del administrador. */
export function marcarNoDeseado(ctx: Ctx, id: number, marcar: boolean, motivo: string | null): void {
  const antes = obtenerCliente(ctx, id);
  if (marcar && !motivo?.trim()) throw invalido('Indique el motivo');
  if (!marcar) ctx.exigirAdmin();
  ctx.db.actualizar('clientes', id, {
    no_deseado: marcar,
    no_deseado_motivo: marcar ? motivo!.trim() : null,
    no_deseado_en: marcar ? ctx.ahora() : null,
    no_deseado_por: marcar ? ctx.usuario.id : null,
  });
  ctx.auditar({
    accion: marcar ? 'marcar_no_deseado' : 'quitar_no_deseado',
    entidad: 'cliente',
    entidad_id: id,
    antes: { no_deseado: antes.no_deseado, motivo: antes.no_deseado_motivo },
    despues: { no_deseado: marcar ? 1 : 0, motivo },
    motivo,
  });
}

/** Rechaza con un aviso si el cliente está en la lista negra y no se confirmó continuar. */
export function alertarNoDeseado(ctx: Ctx, clienteIds: number[], confirmado: boolean): void {
  if (confirmado || clienteIds.length === 0) return;
  const marcados = ctx.db.all<{ id: number; nombre: string; apellido: string; no_deseado_motivo: string | null }>(
    `SELECT id, nombre, apellido, no_deseado_motivo FROM clientes
     WHERE no_deseado = 1 AND id IN (${clienteIds.map(() => '?').join(',')})`,
    ...clienteIds,
  );
  if (marcados.length > 0) {
    const m = marcados[0];
    throw conflicto(`${m.nombre} ${m.apellido} está marcado como cliente no deseado: ${m.no_deseado_motivo ?? 'sin motivo'}`.trim(), {
      alerta: 'no_deseado',
      clientes: marcados,
    });
  }
}

// ───────────── RF-15: vehículos
export function listarVehiculos(ctx: Ctx, clienteId: number) {
  return ctx.db.all('SELECT * FROM vehiculos WHERE cliente_id = ? AND anulado = 0 ORDER BY id DESC', clienteId);
}

export function guardarVehiculo(ctx: Ctx, clienteId: number, d: { chapa: string; modelo?: string | null; color?: string | null }, id?: number): number {
  obtenerCliente(ctx, clienteId);
  const datos = { chapa: d.chapa.trim().toUpperCase(), modelo: d.modelo?.trim() || null, color: d.color?.trim() || null };
  if (!datos.chapa) throw invalido('Ingrese el número de chapa');
  if (id) {
    const antes = ctx.db.get('SELECT * FROM vehiculos WHERE id = ? AND cliente_id = ?', id, clienteId);
    if (!antes) throw noEncontrado('El vehículo');
    ctx.db.actualizar('vehiculos', id, datos);
    ctx.auditar({ accion: 'editar', entidad: 'vehiculo', entidad_id: id, antes, despues: datos });
    return id;
  }
  const nuevo = ctx.db.insertar('vehiculos', { cliente_id: clienteId, ...datos, creado_en: ctx.ahora() });
  ctx.auditar({ accion: 'crear', entidad: 'vehiculo', entidad_id: nuevo, despues: datos });
  return nuevo;
}

export function anularVehiculo(ctx: Ctx, clienteId: number, id: number): void {
  const antes = ctx.db.get('SELECT * FROM vehiculos WHERE id = ? AND cliente_id = ?', id, clienteId);
  if (!antes) throw noEncontrado('El vehículo');
  ctx.db.run('UPDATE vehiculos SET anulado = 1, anulado_por = ?, anulado_en = ? WHERE id = ?', ctx.usuario.id, ctx.ahora(), id);
  ctx.auditar({ accion: 'anular', entidad: 'vehiculo', entidad_id: id, antes });
}

// ───────────── Observaciones
export function agregarNota(ctx: Ctx, clienteId: number, texto: string, estadiaId?: number | null): number {
  obtenerCliente(ctx, clienteId);
  if (!texto.trim()) throw invalido('Escriba la observación');
  return ctx.db.insertar('cliente_notas', {
    cliente_id: clienteId,
    estadia_id: estadiaId ?? null,
    fecha: ctx.ahora(),
    usuario_id: ctx.usuario.id,
    texto: texto.trim(),
  });
}

// ───────────── RF-14: cumpleaños
export function cumpleanos(ctx: Ctx, dias = 7) {
  const hoy = ctx.hoy();
  const fechas = Array.from({ length: dias }, (_, i) => sumarDias(hoy, i));
  const porMesDia = new Map(fechas.map((f) => [f.slice(5), f]));
  const filas = ctx.db.all<{ id: number; nombre: string; apellido: string; telefono: string | null; fecha_nacimiento: string; estadias: number }>(
    `SELECT id, nombre, apellido, telefono, fecha_nacimiento,
            (SELECT COUNT(*) FROM estadias e WHERE e.titular_id = clientes.id AND e.estado <> 'anulada') AS estadias
     FROM clientes
     WHERE anulado = 0 AND no_deseado = 0 AND fecha_nacimiento IS NOT NULL
       AND substr(fecha_nacimiento, 6, 5) IN (${fechas.map(() => '?').join(',')})`,
    ...fechas.map((f) => f.slice(5)),
  );
  return filas
    .map((c) => {
      const fecha = porMesDia.get(c.fecha_nacimiento.slice(5))!;
      const alojado = !!ctx.db.get(
        `SELECT 1 FROM estadia_huespedes eh JOIN estadias e ON e.id = eh.estadia_id
         WHERE eh.cliente_id = ? AND eh.anulado = 0 AND eh.hasta IS NULL AND e.estado = 'activa'`,
        c.id,
      );
      return { ...c, fecha, es_hoy: fecha === hoy, cumple: edadEn(c.fecha_nacimiento, fecha), alojado };
    })
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.apellido.localeCompare(b.apellido));
}

// ───────────── RF-16: historial completo
export function historialCliente(ctx: Ctx, id: number) {
  const cliente = obtenerCliente(ctx, id);
  const edadLimite = ctx.config('negocio').edad_nino_sin_costo;

  const estadias = ctx.db.all<{
    id: number;
    entrada: string;
    salida: string | null;
    salida_prevista: string;
    estado: string;
    habitacion: string;
    tipo: string;
    es_titular: number;
    total: number;
    calculado: number;
    consumos: number;
    danos: number;
  }>(
    `SELECT e.id, e.entrada, e.salida, e.salida_prevista, e.estado, h.numero AS habitacion, t.nombre AS tipo,
            MAX(eh.es_titular) AS es_titular,
            COALESCE((SELECT SUM(monto_final) FROM cargos c WHERE c.estadia_id = e.id AND c.anulado = 0), 0) AS total,
            COALESCE((SELECT SUM(monto_calculado) FROM cargos c WHERE c.estadia_id = e.id AND c.anulado = 0), 0) AS calculado,
            COALESCE((SELECT SUM(monto_final) FROM cargos c WHERE c.estadia_id = e.id AND c.anulado = 0 AND c.concepto = 'consumo'), 0) AS consumos,
            COALESCE((SELECT SUM(monto_final) FROM cargos c WHERE c.estadia_id = e.id AND c.anulado = 0 AND c.concepto = 'dano'), 0) AS danos
     FROM estadia_huespedes eh
     JOIN estadias e ON e.id = eh.estadia_id
     JOIN habitaciones h ON h.id = e.habitacion_id
     JOIN tipos_habitacion t ON t.id = h.tipo_id
     WHERE eh.cliente_id = ? AND eh.anulado = 0 AND e.estado <> 'anulada'
     GROUP BY e.id ORDER BY e.entrada DESC`,
    id,
  );

  const comoTitular = estadias.filter((e) => e.es_titular);
  const ajustes = ctx.db.all(
    `SELECT c.id, c.estadia_id, c.fecha, c.concepto, c.descripcion, c.monto_calculado, c.monto_final,
            c.ajuste_motivo, c.ajuste_en, u.nombre AS ajuste_por
     FROM cargos c JOIN estadias e ON e.id = c.estadia_id LEFT JOIN usuarios u ON u.id = c.ajuste_por
     WHERE e.titular_id = ? AND c.anulado = 0 AND c.monto_final <> c.monto_calculado
     ORDER BY c.ajuste_en DESC`,
    id,
  );
  const danos = ctx.db.all(
    `SELECT c.id, c.estadia_id, c.fecha, c.descripcion, c.monto_final
     FROM cargos c JOIN estadias e ON e.id = c.estadia_id
     WHERE e.titular_id = ? AND c.anulado = 0 AND c.concepto = 'dano' ORDER BY c.fecha DESC`,
    id,
  );
  const consumos = ctx.db.all(
    `SELECT c.descripcion AS producto, SUM(c.cantidad) AS cantidad, SUM(c.monto_final) AS monto
     FROM cargos c JOIN estadias e ON e.id = c.estadia_id
     WHERE e.titular_id = ? AND c.anulado = 0 AND c.concepto = 'consumo'
     GROUP BY c.descripcion ORDER BY monto DESC LIMIT 12`,
    id,
  );
  const notas = ctx.db.all(
    `SELECT n.id, n.fecha, n.texto, n.estadia_id, u.nombre AS usuario
     FROM cliente_notas n LEFT JOIN usuarios u ON u.id = n.usuario_id
     WHERE n.cliente_id = ? AND n.anulado = 0 ORDER BY n.fecha DESC`,
    id,
  );
  const acompanantes = acompanantesFrecuentes(ctx, id).map((a) => ({
    ...a,
    edad: a.fecha_nacimiento ? edadEn(a.fecha_nacimiento, ctx.hoy()) : null,
    sin_costo: a.fecha_nacimiento ? edadEn(a.fecha_nacimiento, ctx.hoy()) < edadLimite : false,
  }));
  const reservas = ctx.db.all(
    `SELECT r.id, r.fecha_entrada, r.fecha_salida, r.estado, t.nombre AS tipo, h.numero AS habitacion
     FROM reservas r JOIN tipos_habitacion t ON t.id = r.tipo_id LEFT JOIN habitaciones h ON h.id = r.habitacion_id
     WHERE r.cliente_id = ? ORDER BY r.fecha_entrada DESC LIMIT 20`,
    id,
  );

  return {
    cliente,
    vehiculos: listarVehiculos(ctx, id),
    notas,
    estadias,
    reservas,
    ajustes,
    danos,
    consumos,
    acompanantes,
    resumen: {
      estadias: comoTitular.length,
      ultima_visita: estadias[0]?.entrada.slice(0, 10) ?? null,
      primera_visita: estadias.length > 0 ? estadias[estadias.length - 1].entrada.slice(0, 10) : null,
      total_cobrado: comoTitular.reduce((s, e) => s + e.total, 0),
      total_consumos: comoTitular.reduce((s, e) => s + e.consumos, 0),
      total_danos: comoTitular.reduce((s, e) => s + e.danos, 0),
      diferencia: comoTitular.reduce((s, e) => s + (e.total - e.calculado), 0),
    },
  };
}

/** RF-18: personas que ya se alojaron con este titular, para reutilizar sus datos y su fecha de nacimiento. */
export function acompanantesFrecuentes(ctx: Ctx, titularId: number) {
  return ctx.db.all<{
    id: number;
    nombre: string;
    apellido: string;
    documento: string | null;
    fecha_nacimiento: string | null;
    veces: number;
    no_deseado: number;
  }>(
    `SELECT c.id, c.nombre, c.apellido, c.documento, c.fecha_nacimiento, c.no_deseado, COUNT(DISTINCT e.id) AS veces
     FROM estadias e
     JOIN estadia_huespedes eh ON eh.estadia_id = e.id AND eh.anulado = 0
     JOIN clientes c ON c.id = eh.cliente_id
     WHERE e.titular_id = ? AND e.estado <> 'anulada' AND eh.cliente_id <> ? AND c.anulado = 0
     GROUP BY c.id ORDER BY veces DESC, c.nombre LIMIT 20`,
    titularId,
    titularId,
  );
}
