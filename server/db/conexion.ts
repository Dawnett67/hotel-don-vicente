import { DatabaseSync, type StatementSync, type SQLInputValue } from 'node:sqlite';
import { MIGRACIONES } from './migraciones';

export type Param = SQLInputValue | boolean | undefined;

function normalizar(params: Param[]): SQLInputValue[] {
  return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
}

/** Envoltorio mínimo sobre SQLite: consultas con parámetros, transacciones anidables y migraciones. */
export class BaseDatos {
  private sqlite: DatabaseSync;
  private cache = new Map<string, StatementSync>();
  private nivel = 0;

  constructor(public readonly ruta: string) {
    this.sqlite = new DatabaseSync(ruta);
    this.sqlite.exec('PRAGMA foreign_keys = ON');
    if (ruta !== ':memory:') {
      this.sqlite.exec('PRAGMA journal_mode = WAL');
      this.sqlite.exec('PRAGMA synchronous = NORMAL');
    }
  }

  private sentencia(sql: string): StatementSync {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.sqlite.prepare(sql);
      this.cache.set(sql, s);
    }
    return s;
  }

  all<T = Record<string, unknown>>(sql: string, ...params: Param[]): T[] {
    return this.sentencia(sql).all(...normalizar(params)) as T[];
  }

  get<T = Record<string, unknown>>(sql: string, ...params: Param[]): T | undefined {
    return this.sentencia(sql).get(...normalizar(params)) as T | undefined;
  }

  run(sql: string, ...params: Param[]): { cambios: number; id: number } {
    const r = this.sentencia(sql).run(...normalizar(params));
    return { cambios: Number(r.changes), id: Number(r.lastInsertRowid) };
  }

  exec(sql: string): void {
    this.sqlite.exec(sql);
  }

  /** Inserta un objeto y devuelve el id. Las claves son nombres de columna de confianza, nunca datos del usuario. */
  insertar(tabla: string, fila: Record<string, Param>): number {
    const columnas = Object.keys(fila);
    const sql = `INSERT INTO ${tabla} (${columnas.join(', ')}) VALUES (${columnas.map(() => '?').join(', ')})`;
    return this.run(sql, ...columnas.map((c) => fila[c])).id;
  }

  /** Actualiza por id. Devuelve true si la fila existía. */
  actualizar(tabla: string, id: number | string, cambios: Record<string, Param>, columnaId = 'id'): boolean {
    const columnas = Object.keys(cambios);
    if (columnas.length === 0) return true;
    const sql = `UPDATE ${tabla} SET ${columnas.map((c) => `${c} = ?`).join(', ')} WHERE ${columnaId} = ?`;
    return this.run(sql, ...columnas.map((c) => cambios[c]), id).cambios > 0;
  }

  /** Ejecuta `fn` en una transacción. Si ya hay una abierta usa un punto de guardado. */
  tx<T>(fn: () => T): T {
    const punto = `sp_${this.nivel}`;
    if (this.nivel === 0) this.sqlite.exec('BEGIN IMMEDIATE');
    else this.sqlite.exec(`SAVEPOINT ${punto}`);
    this.nivel++;
    try {
      const resultado = fn();
      this.nivel--;
      if (this.nivel === 0) this.sqlite.exec('COMMIT');
      else this.sqlite.exec(`RELEASE ${punto}`);
      return resultado;
    } catch (e) {
      this.nivel--;
      if (this.nivel === 0) {
        this.sqlite.exec('ROLLBACK');
      } else {
        this.sqlite.exec(`ROLLBACK TO ${punto}`);
        this.sqlite.exec(`RELEASE ${punto}`);
      }
      throw e;
    }
  }

  /**
   * Ejecuta `fn` y deshace todos sus cambios. Permite previsualizar un resultado
   * con exactamente la misma lógica que después lo guarda.
   */
  simular<T>(fn: () => T): T {
    const deshacer = Symbol('deshacer');
    let resultado!: T;
    try {
      this.tx(() => {
        resultado = fn();
        throw deshacer;
      });
    } catch (e) {
      if (e !== deshacer) throw e;
    }
    return resultado;
  }

  migrar(): number[] {
    this.exec(
      'CREATE TABLE IF NOT EXISTS _migraciones (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, aplicada_en TEXT NOT NULL)',
    );
    const hechas = new Set(this.all<{ id: number }>('SELECT id FROM _migraciones').map((m) => m.id));
    const aplicadas: number[] = [];
    for (const m of MIGRACIONES) {
      if (hechas.has(m.id)) continue;
      this.tx(() => {
        this.exec(m.sql);
        this.run(
          'INSERT INTO _migraciones (id, nombre, aplicada_en) VALUES (?, ?, ?)',
          m.id,
          m.nombre,
          new Date().toISOString(),
        );
      });
      aplicadas.push(m.id);
    }
    return aplicadas;
  }

  /** Copia consistente de la base a otro archivo. El destino no debe existir. */
  respaldar(destino: string): void {
    this.cache.clear();
    const literal = destino.split("'").join("''");
    this.sqlite.exec(`VACUUM INTO '${literal}'`);
  }

  cerrar(): void {
    this.cache.clear();
    this.sqlite.close();
  }
}

export function abrirBase(ruta: string): BaseDatos {
  const db = new BaseDatos(ruta);
  db.migrar();
  return db;
}
