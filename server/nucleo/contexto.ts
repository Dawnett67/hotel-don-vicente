import type { Context } from 'hono';
import type { ZodType } from 'zod';
import type { BaseDatos } from '../db/conexion';
import type { Config, Usuario } from '../../shared/tipos';
import { CONFIG_INICIAL } from '../../shared/tipos';
import { conflicto, invalido, prohibido } from './errores';
import { fechaLocal, isoLocal, type Reloj } from './reloj';

export interface CajaAbierta {
  id: number;
  turno_id: number | null;
  turno_nombre: string;
  usuario_id: number;
  abierta_en: string;
}

export interface Auditable {
  accion: string;
  entidad: string;
  entidad_id?: number | string | null;
  descripcion?: string;
  antes?: unknown;
  despues?: unknown;
  motivo?: string | null;
}

/** Todo lo que necesita un caso de uso: base, reloj, usuario y caja del turno. */
export class Ctx {
  constructor(
    public readonly db: BaseDatos,
    public readonly reloj: Reloj,
    public readonly usuario: Usuario,
  ) {}

  /** Fecha y hora local actual, 'AAAA-MM-DDTHH:MM:SS'. */
  ahora(): string {
    return isoLocal(this.reloj.ahora());
  }

  /** Fecha local actual, 'AAAA-MM-DD'. */
  hoy(): string {
    return fechaLocal(this.reloj.ahora());
  }

  get esAdmin(): boolean {
    return this.usuario.rol === 'admin';
  }

  exigirAdmin(): void {
    if (!this.esAdmin) throw prohibido();
  }

  caja(): CajaAbierta | undefined {
    return this.db.get<CajaAbierta>(
      'SELECT id, turno_id, turno_nombre, usuario_id, abierta_en FROM cajas WHERE cerrada_en IS NULL ORDER BY id DESC LIMIT 1',
    );
  }

  /** Los movimientos de dinero exigen un turno de caja abierto. */
  exigirCaja(): CajaAbierta {
    const caja = this.caja();
    if (!caja) throw conflicto('No hay caja abierta. Abra la caja del turno para registrar cobros y pagos.');
    return caja;
  }

  config<K extends keyof Config>(clave: K): Config[K] {
    return leerConfig(this.db, clave);
  }

  /** Registra en auditoría con usuario, turno de caja, fecha y hora (RNF-01). */
  auditar(a: Auditable): void {
    this.db.run(
      `INSERT INTO auditoria (fecha, usuario_id, caja_id, accion, entidad, entidad_id, descripcion, valor_anterior, valor_nuevo, motivo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      this.ahora(),
      this.usuario.id,
      this.caja()?.id ?? null,
      a.accion,
      a.entidad,
      a.entidad_id == null ? null : String(a.entidad_id),
      a.descripcion ?? null,
      a.antes === undefined ? null : JSON.stringify(a.antes),
      a.despues === undefined ? null : JSON.stringify(a.despues),
      a.motivo ?? null,
    );
  }
}

export function leerConfig<K extends keyof Config>(db: BaseDatos, clave: K): Config[K] {
  const fila = db.get<{ valor: string }>('SELECT valor FROM config WHERE clave = ?', clave);
  const guardado = fila ? (JSON.parse(fila.valor) as Partial<Config[K]>) : {};
  return { ...CONFIG_INICIAL[clave], ...guardado };
}

export function guardarConfig<K extends keyof Config>(db: BaseDatos, clave: K, valor: Config[K]): void {
  db.run(
    'INSERT INTO config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor',
    clave,
    JSON.stringify(valor),
  );
}

// ───────────────────────── Integración con Hono

export type Entorno = { Variables: { ctx: Ctx } };
export type C = Context<Entorno>;

export const ctxDe = (c: C): Ctx => c.get('ctx');

/** Lee el cuerpo JSON y lo valida. El mensaje de error nombra el campo que falló. */
export async function leer<T>(c: C, esquema: ZodType<T>): Promise<T> {
  let cuerpo: unknown;
  try {
    cuerpo = await c.req.json();
  } catch {
    throw invalido('El cuerpo de la solicitud no es JSON válido');
  }
  return validar(esquema, cuerpo);
}

export function validar<T>(esquema: ZodType<T>, dato: unknown): T {
  const r = esquema.safeParse(dato);
  if (r.success) return r.data;
  const primero = r.error.issues[0];
  const campo = primero.path.join('.');
  throw invalido(campo ? `${campo}: ${primero.message}` : primero.message, r.error.issues);
}

export function idDe(c: C, nombre = 'id'): number {
  const id = Number(c.req.param(nombre));
  if (!Number.isInteger(id) || id <= 0) throw invalido('Identificador inválido');
  return id;
}
