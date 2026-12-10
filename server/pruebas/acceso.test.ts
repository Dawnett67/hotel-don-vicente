import { describe, expect, it } from 'vitest';
import { entorno } from './util';

describe('acceso con usuario y contraseña (RNF-02)', () => {
  it('rechaza sin sesión', async () => {
    const { anonimo } = await entorno();
    expect((await anonimo('GET', '/tablero')).status).toBe(401);
    expect((await anonimo('GET', '/config')).status).toBe(401);
  });

  it('rechaza una contraseña incorrecta sin revelar si el usuario existe', async () => {
    const { anonimo } = await entorno();
    const mala = await anonimo('POST', '/acceso/login', { usuario: 'admin', password: 'otra' });
    const inexistente = await anonimo('POST', '/acceso/login', { usuario: 'nadie', password: 'otra' });
    expect(mala.status).toBe(401);
    expect(inexistente.status).toBe(401);
    expect(mala.body.error.mensaje).toBe(inexistente.body.error.mensaje);
  });

  it('devuelve el usuario y su rol al ingresar, sin la contraseña', async () => {
    const { anonimo } = await entorno();
    const r = await anonimo('POST', '/acceso/login', { usuario: 'recepcion', password: 'recepcion123' });
    expect(r.status).toBe(200);
    expect(r.body.usuario).toMatchObject({ usuario: 'recepcion', rol: 'recepcionista' });
    expect(JSON.stringify(r.body)).not.toContain('scrypt');
  });

  it('la sesión vence', async () => {
    const { recepcion, reloj } = await entorno('2026-12-01T08:00:00', { sesionesLargas: false });
    expect((await recepcion('GET', '/acceso/yo')).status).toBe(200);
    reloj.poner('2026-12-02T08:00:00');
    expect((await recepcion('GET', '/acceso/yo')).status).toBe(401);
  });

  it('cerrar sesión invalida el token', async () => {
    const { recepcion } = await entorno();
    await recepcion('POST', '/acceso/logout');
    expect((await recepcion('GET', '/acceso/yo')).status).toBe(401);
  });
});

describe('permisos por rol', () => {
  it('recepción puede leer la configuración pero no cambiarla', async () => {
    const { recepcion } = await entorno();
    const config = await recepcion('GET', '/config');
    expect(config.status).toBe(200);
    const cambio = await recepcion('PUT', '/config/negocio', { ...config.body.negocio, recargo_hora_extra: 1 });
    expect(cambio.status).toBe(403);
  });

  it('recepción no ve la clave del proveedor de facturación', async () => {
    const { admin, recepcion, ok } = await entorno();
    const config = await ok(admin('GET', '/config'));
    await ok(admin('PUT', '/config/facturacion', { ...config.facturacion, api_key: 'secreta' }));
    expect((await ok(recepcion('GET', '/config'))).facturacion.api_key).toBe('');
    expect((await ok(admin('GET', '/config'))).facturacion.api_key).toBe('secreta');
  });

  it('recepción no puede gestionar usuarios, tarifas ni catálogos', async () => {
    const { recepcion } = await entorno();
    expect((await recepcion('GET', '/usuarios')).status).toBe(403);
    expect((await recepcion('POST', '/productos', { nombre: 'X', categoria: 'Y', precio: 1 })).status).toBe(403);
    expect((await recepcion('PUT', '/tarifas', { tipo_id: 1, temporada_id: null, filas: [], adicional: 0 })).status).toBe(403);
  });

  it('el administrador cambia un parámetro y queda en auditoría con valor anterior y nuevo (RNF-01)', async () => {
    const { admin, ok, db } = await entorno();
    const config = await ok(admin('GET', '/config'));
    await ok(admin('PUT', '/config/negocio', { ...config.negocio, recargo_hora_extra: 12000 }));
    const fila = db.get<{ valor_anterior: string; valor_nuevo: string; usuario_id: number }>(
      "SELECT valor_anterior, valor_nuevo, usuario_id FROM auditoria WHERE entidad = 'config' ORDER BY id DESC LIMIT 1",
    )!;
    expect(JSON.parse(fila.valor_anterior).recargo_hora_extra).toBe(10000);
    expect(JSON.parse(fila.valor_nuevo).recargo_hora_extra).toBe(12000);
    expect(fila.usuario_id).toBeGreaterThan(0);
  });

  it('no se puede dejar el sistema sin administrador', async () => {
    const { admin } = await entorno();
    const usuarios = (await admin('GET', '/usuarios')).body as { id: number; usuario: string }[];
    const yo = usuarios.find((u) => u.usuario === 'admin')!;
    expect((await admin('PUT', `/usuarios/${yo.id}`, { rol: 'recepcionista' })).status).toBe(400);
    expect((await admin('PUT', `/usuarios/${yo.id}`, { activo: false })).status).toBe(400);
  });
});

describe('datos iniciales', () => {
  it('las 24 habitaciones de ejemplo van de a 8 por piso', async () => {
    const { admin, ok } = await entorno();
    const habitaciones = (await ok(admin('GET', '/habitaciones'))) as { numero: string; piso: string; tipo: string }[];
    const porPiso = new Map<string, string[]>();
    for (const h of habitaciones) porPiso.set(h.piso, [...(porPiso.get(h.piso) ?? []), h.numero]);
    expect([...porPiso.entries()]).toEqual([
      ['Planta baja', ['101', '102', '103', '104', '105', '106', '107', '108']],
      ['Primer piso', ['201', '202', '203', '204', '205', '206', '207', '208']],
      ['Segundo piso', ['301', '302', '303', '304', '305', '306', '307', '308']],
    ]);
    // cada piso tiene todos los tipos
    expect(new Set(habitaciones.filter((h) => h.piso === 'Segundo piso').map((h) => h.tipo)).size).toBe(6);
  });

  it('carga 24 habitaciones y los 6 tipos del documento', async () => {
    const { admin, ok } = await entorno();
    const habitaciones = await ok(admin('GET', '/habitaciones'));
    const tipos = await ok(admin('GET', '/tipos-habitacion'));
    expect(habitaciones).toHaveLength(24);
    expect(tipos.map((t: { nombre: string }) => t.nombre)).toEqual(['Single', 'Matrimonial', 'Doble', 'Doble para 3', 'Doble para 4', 'Triple']);
    expect(tipos.find((t: { nombre: string }) => t.nombre === 'Triple')).toMatchObject({ capacidad_min: 3, capacidad_max: 6 });
  });

  it('las reglas iniciales son las de la tabla de la sección 4', async () => {
    const { admin, ok } = await entorno();
    expect((await ok(admin('GET', '/config'))).negocio).toMatchObject({
      hora_checkout: '10:00',
      recargo_hora_extra: 10000,
      hora_corte_dia: '17:00',
      edad_nino_sin_costo: 5,
    });
  });
});

describe('contraseñas iniciales', () => {
  it('avisa al administrador mientras sigan activas y deja de avisar al cambiarlas', async () => {
    const { admin, recepcion, ok } = await entorno();
    expect((await ok(admin('GET', '/tablero'))).contrasenas_iniciales).toEqual(['admin', 'recepcion']);
    expect((await ok(recepcion('GET', '/tablero'))).contrasenas_iniciales).toEqual([]);

    const usuarios = (await ok(admin('GET', '/usuarios'))) as { id: number; usuario: string }[];
    await ok(admin('PUT', `/usuarios/${usuarios.find((u) => u.usuario === 'admin')!.id}`, { password: 'una-clave-nueva' }));
    expect((await ok(admin('GET', '/tablero'))).contrasenas_iniciales).toEqual(['recepcion']);
  });
});

describe('editar número y tipo de las habitaciones (RF-05, RF-07)', () => {
  it('el administrador cambia el número, el tipo y la planta; recepción no puede', async () => {
    const e = await entorno();
    const hab = e.habitacion('108');
    const tipos = (await e.ok(e.admin('GET', '/tipos-habitacion'))) as { id: number; nombre: string; capacidad_min: number; capacidad_max: number }[];
    const matrimonial = tipos.find((t) => t.nombre === 'Matrimonial')!;

    expect((await e.recepcion('PUT', `/habitaciones/${hab.id}`, { numero: '110' })).status).toBe(403);

    const editada = await e.ok(
      e.admin('PUT', `/habitaciones/${hab.id}`, { numero: '110', tipo_id: matrimonial.id, piso: 'Anexo', capacidad_min: 1, capacidad_max: 2, camas: '1 cama matrimonial' }),
    );
    expect(editada).toMatchObject({ numero: '110', tipo_id: matrimonial.id, piso: 'Anexo' });

    const tablero = await e.ok(e.recepcion('GET', '/tablero'));
    expect(tablero.habitaciones.find((h: { id: number }) => h.id === hab.id)).toMatchObject({ numero: '110', tipo: 'Matrimonial', piso: 'Anexo' });
  });

  it('no deja repetir un número que ya usa otra habitación', async () => {
    const e = await entorno();
    const r = await e.admin('PUT', `/habitaciones/${e.habitacion('108').id}`, { numero: '101' });
    expect(r.status).toBe(409);
    expect(r.body.error.mensaje).toMatch(/ya existe/);
  });

  it('una reserva hecha para esa habitación sigue a la habitación cuando cambia de tipo', async () => {
    const e = await entorno('2026-12-01T08:00:00');
    const hab = e.habitacion('106'); // Doble
    const tipos = (await e.ok(e.admin('GET', '/tipos-habitacion'))) as { id: number; nombre: string }[];
    const triple = tipos.find((t) => t.nombre === 'Triple')!;
    const { id: cliente } = await e.ok(e.recepcion('POST', '/clientes', { nombre: 'Ana', apellido: 'Benítez', documento: '1234567' }));
    const reserva = await e.ok(
      e.recepcion('POST', '/reservas', { cliente_id: cliente, habitacion_id: hab.id, fecha_entrada: '2026-12-10', fecha_salida: '2026-12-12', personas: 2 }),
    );
    expect(reserva.tipo_id).toBe(hab.tipo_id);

    await e.ok(e.admin('PUT', `/habitaciones/${hab.id}`, { tipo_id: triple.id, capacidad_min: 3, capacidad_max: 6 }));

    const despues = await e.ok(e.recepcion('GET', `/reservas/${reserva.id}`));
    expect(despues).toMatchObject({ habitacion_id: hab.id, tipo_id: triple.id });
  });

  it('no deja bajar la capacidad por debajo de las personas que están alojadas', async () => {
    const e = await entorno('2026-12-01T14:00:00');
    await e.ok(e.recepcion('POST', '/caja/abrir', { iniciales: { PYG: 0 } }));
    const hab = e.habitacion('106');
    const { id: titular } = await e.ok(e.recepcion('POST', '/clientes', { nombre: 'Ana', apellido: 'Benítez', documento: '1234567', fecha_nacimiento: '1985-05-05' }));
    const { id: otro } = await e.ok(e.recepcion('POST', '/clientes', { nombre: 'Luis', apellido: 'Rojas', documento: '2222222', fecha_nacimiento: '1986-01-01' }));
    await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: hab.id, titular_id: titular, acompanantes: [otro], salida_prevista: '2026-12-03' }));

    const r = await e.admin('PUT', `/habitaciones/${hab.id}`, { capacidad_min: 1, capacidad_max: 1 });
    expect(r.status).toBe(400);
    expect(r.body.error.mensaje).toMatch(/2 personas alojadas/);

    // el número sí se puede corregir con la habitación ocupada
    expect((await e.admin('PUT', `/habitaciones/${hab.id}`, { numero: '106-B' })).status).toBe(200);
  });
});
