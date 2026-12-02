import { sumarDias } from '../domain/fechas';
import type { Ctx } from '../nucleo/contexto';

export interface FiltroAuditoria {
  desde?: string;
  hasta?: string;
  usuario_id?: number;
  entidad?: string;
  accion?: string;
  q?: string;
  pagina?: number;
}

export interface FilaAuditoria {
  id: number;
  fecha: string;
  usuario_id: number | null;
  usuario: string | null;
  caja_id: number | null;
  /** Turno de la caja que estaba abierta cuando se hizo la acción. */
  turno: string | null;
  accion: string;
  entidad: string;
  entidad_id: string | null;
  descripcion: string | null;
  valor_anterior: unknown;
  valor_nuevo: unknown;
  motivo: string | null;
}

export const POR_PAGINA = 50;

function leerJson(texto: string | null): unknown {
  if (texto == null) return null;
  try {
    return JSON.parse(texto);
  } catch {
    return texto;
  }
}

/** RNF-01: consulta del registro de auditoría, de lo más reciente a lo más antiguo. */
export function consultarAuditoria(ctx: Ctx, f: FiltroAuditoria) {
  ctx.exigirAdmin();
  const filtros: string[] = [];
  const params: (string | number)[] = [];
  if (f.desde) {
    filtros.push('a.fecha >= ?');
    params.push(f.desde);
  }
  if (f.hasta) {
    filtros.push('a.fecha < ?');
    params.push(sumarDias(f.hasta, 1));
  }
  if (f.usuario_id) {
    filtros.push('a.usuario_id = ?');
    params.push(f.usuario_id);
  }
  if (f.entidad) {
    filtros.push('a.entidad = ?');
    params.push(f.entidad);
  }
  if (f.accion) {
    filtros.push('a.accion = ?');
    params.push(f.accion);
  }
  if (f.q?.trim()) {
    const patron = `%${f.q.trim().replace(/[%_]/g, '')}%`;
    filtros.push('(a.descripcion LIKE ? OR a.motivo LIKE ? OR a.entidad_id LIKE ? OR a.valor_anterior LIKE ? OR a.valor_nuevo LIKE ?)');
    params.push(patron, patron, patron, patron, patron);
  }
  const donde = filtros.length ? `WHERE ${filtros.join(' AND ')}` : '';
  const total = ctx.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM auditoria a ${donde}`, ...params)!.n;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const pagina = Math.min(Math.max(1, f.pagina ?? 1), paginas);
  const filas = ctx.db
    .all<FilaAuditoria & { valor_anterior: string | null; valor_nuevo: string | null }>(
      `SELECT a.id, a.fecha, a.usuario_id, u.nombre AS usuario, a.caja_id, c.turno_nombre AS turno,
              a.accion, a.entidad, a.entidad_id, a.descripcion, a.valor_anterior, a.valor_nuevo, a.motivo
       FROM auditoria a
       LEFT JOIN usuarios u ON u.id = a.usuario_id
       LEFT JOIN cajas c ON c.id = a.caja_id
       ${donde} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
      ...params,
      POR_PAGINA,
      (pagina - 1) * POR_PAGINA,
    )
    .map((fila) => ({ ...fila, valor_anterior: leerJson(fila.valor_anterior), valor_nuevo: leerJson(fila.valor_nuevo) }));
  return { filas, total, pagina, paginas, por_pagina: POR_PAGINA };
}

/** Valores presentes en el registro, para armar los selectores de filtro. */
export function filtrosAuditoria(ctx: Ctx) {
  ctx.exigirAdmin();
  return {
    entidades: ctx.db.all<{ entidad: string }>('SELECT DISTINCT entidad FROM auditoria ORDER BY entidad').map((f) => f.entidad),
    acciones: ctx.db.all<{ accion: string }>('SELECT DISTINCT accion FROM auditoria ORDER BY accion').map((f) => f.accion),
    usuarios: ctx.db.all<{ id: number; nombre: string }>('SELECT id, nombre FROM usuarios ORDER BY nombre'),
  };
}
