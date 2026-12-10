import { describe, expect, it } from 'vitest';
import { descuentoDe } from '../../shared/tipos';
import { BaseDatos } from './conexion';
import { MIGRACIONES } from './migraciones';

/** Base como la de una PC que instaló la primera versión y ya cargó datos. */
function baseEnVersion1(): BaseDatos {
  const db = new BaseDatos(':memory:');
  db.exec('CREATE TABLE _migraciones (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, aplicada_en TEXT NOT NULL)');
  db.exec(MIGRACIONES[0].sql);
  db.run("INSERT INTO _migraciones (id, nombre, aplicada_en) VALUES (1, 'esquema inicial', '2026-12-02')");
  db.exec(`
    INSERT INTO usuarios (usuario, nombre, rol, password_hash, creado_en) VALUES ('admin', 'Administrador', 'admin', 'x', '2026-12-02');
    INSERT INTO tipos_habitacion (id, nombre, capacidad_min, capacidad_max) VALUES (1, 'Doble', 1, 2);
    INSERT INTO habitaciones (id, numero, tipo_id, capacidad_max) VALUES (1, '106', 1, 2);
    INSERT INTO tipos_cliente (id, nombre, descuento_pct) VALUES (1, 'Particular', 0), (2, 'Frecuente', 10), (3, 'Empresa', 15);
    INSERT INTO clientes (id, nombre, tipo_cliente_id, creado_en) VALUES
      (1, 'Ana', 1, '2026-12-02'), (2, 'Luis', 2, '2026-12-02'), (3, 'Marta', NULL, '2026-12-02');
    INSERT INTO estadias (id, habitacion_id, titular_id, entrada, salida_prevista, personas_base, descuento_pct, descuento_motivo, creado_en)
      VALUES (1, 1, 2, '2026-12-03T14:00:00', '2026-12-05', 1, 10, 'Cliente Frecuente', '2026-12-03T14:00:00');
  `);
  return db;
}

describe('actualización de una instalación existente', () => {
  it('aplica solo las migraciones que faltan y conserva los datos', () => {
    const db = baseEnVersion1();
    expect(db.migrar()).toEqual(MIGRACIONES.slice(1).map((m) => m.id));
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM clientes')!.n).toBe(3);
    expect(db.migrar()).toEqual([]);
  });

  it('quita "Particular" y deja el descuento para vendedores', () => {
    const db = baseEnVersion1();
    db.migrar();
    const tipos = db.all<{ nombre: string; activo: number; descuento_modo: string; descuento_monto: number }>(
      'SELECT nombre, activo, descuento_modo, descuento_monto FROM tipos_cliente ORDER BY id',
    );
    expect(tipos).toEqual([
      { nombre: 'Particular', activo: 0, descuento_modo: 'porcentaje', descuento_monto: 0 },
      // "Frecuente" lo usa un cliente: no se toca, lo decide el administrador
      { nombre: 'Frecuente', activo: 1, descuento_modo: 'porcentaje', descuento_monto: 0 },
      { nombre: 'Empresa', activo: 0, descuento_modo: 'porcentaje', descuento_monto: 0 },
      { nombre: 'Vendedor', activo: 1, descuento_modo: 'monto', descuento_monto: 20000 },
    ]);
    // quien era "Particular" queda sin tipo: no cambia lo que paga
    expect(db.all('SELECT id, tipo_cliente_id FROM clientes ORDER BY id')).toEqual([
      { id: 1, tipo_cliente_id: null },
      { id: 2, tipo_cliente_id: 2 },
      { id: 3, tipo_cliente_id: null },
    ]);
  });

  it('una estadía en curso conserva el descuento que ya tenía', () => {
    const db = baseEnVersion1();
    db.migrar();
    const estadia = db.get<{ descuento_modo: string; descuento_pct: number; descuento_monto: number; descuento_tipo_id: number | null }>(
      'SELECT descuento_modo, descuento_pct, descuento_monto, descuento_tipo_id FROM estadias WHERE id = 1',
    )!;
    expect(descuentoDe(estadia)).toEqual({ modo: 'porcentaje', valor: 10 });
    expect(estadia.descuento_tipo_id).toBeNull();
  });

  it('en una instalación nueva la migración no carga datos: los pone la semilla', () => {
    const db = new BaseDatos(':memory:');
    db.migrar();
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM tipos_cliente')!.n).toBe(0);
  });
});
