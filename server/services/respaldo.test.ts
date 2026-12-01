import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BaseDatos } from '../db/conexion';
import { sembrar } from '../db/semilla';
import { listarRespaldos, respaldar, respaldoDiario } from './respaldo';

let carpeta: string;
let db: BaseDatos;

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'hdv-respaldo-'));
  db = new BaseDatos(join(carpeta, 'hotel.db'));
  db.migrar();
  sembrar(db);
});

afterEach(() => {
  db.cerrar();
  rmSync(carpeta, { recursive: true, force: true });
});

const destino = () => join(carpeta, 'respaldos');

describe('respaldo de la base de datos (RNF-05)', () => {
  it('crea una copia completa que se puede abrir y contiene los datos', () => {
    const r = respaldar(db, destino(), { ahora: new Date(2026, 11, 1, 3, 0) });
    expect(r.archivo).toMatch(/hotel-2026-12-01\.db$/);
    const copia = new BaseDatos(r.archivo);
    expect(copia.get<{ n: number }>('SELECT COUNT(*) AS n FROM habitaciones')!.n).toBe(24);
    copia.cerrar();
  });

  it('el respaldo diario se hace una sola vez por día', () => {
    const lunes = new Date(2026, 11, 1, 9, 0);
    expect(respaldoDiario(db, destino(), { ahora: lunes })).not.toBeNull();
    expect(respaldoDiario(db, destino(), { ahora: new Date(2026, 11, 1, 18, 0) })).toBeNull();
    expect(respaldoDiario(db, destino(), { ahora: new Date(2026, 11, 2, 9, 0) })).not.toBeNull();
    expect(listarRespaldos(destino())).toHaveLength(2);
  });

  it('un respaldo a pedido del mismo día no pisa el automático', () => {
    const ahora = new Date(2026, 11, 1, 9, 0);
    respaldoDiario(db, destino(), { ahora });
    const manual = respaldar(db, destino(), { ahora: new Date(2026, 11, 1, 15, 30), manual: true });
    expect(manual.archivo).toMatch(/hotel-2026-12-01-1530\.db$/);
    expect(listarRespaldos(destino())).toHaveLength(2);
  });

  it('conserva solo las últimas copias indicadas', () => {
    for (let dia = 1; dia <= 6; dia++) respaldar(db, destino(), { ahora: new Date(2026, 11, dia, 3, 0), conservar: 4 });
    const nombres = listarRespaldos(destino()).map((r) => r.archivo);
    expect(nombres).toEqual(['hotel-2026-12-06.db', 'hotel-2026-12-05.db', 'hotel-2026-12-04.db', 'hotel-2026-12-03.db']);
  });

  it('copia también a la carpeta secundaria si está configurada', () => {
    const secundaria = join(carpeta, 'disco-externo');
    respaldar(db, destino(), { ahora: new Date(2026, 11, 1, 3, 0), secundaria });
    expect(existsSync(join(secundaria, 'hotel-2026-12-01.db'))).toBe(true);
  });

  it('si la carpeta secundaria no está disponible, el respaldo local se hace igual y lo informa', () => {
    const bloqueada = join(carpeta, 'no-es-carpeta');
    writeFileSync(bloqueada, 'archivo');
    const r = respaldar(db, destino(), { ahora: new Date(2026, 11, 1, 3, 0), secundaria: join(bloqueada, 'adentro') });
    expect(existsSync(r.archivo)).toBe(true);
    expect(r.aviso).toContain('carpeta secundaria');
  });

  it('ignora archivos ajenos al listar', () => {
    respaldar(db, destino(), { ahora: new Date(2026, 11, 1, 3, 0) });
    writeFileSync(join(destino(), 'notas.txt'), 'x');
    expect(listarRespaldos(destino()).map((r) => r.archivo)).toEqual(['hotel-2026-12-01.db']);
    expect(readdirSync(destino())).toContain('notas.txt');
  });
});
