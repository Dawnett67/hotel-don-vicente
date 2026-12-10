import { describe, expect, it } from 'vitest';
import { entorno } from './util';

type E = Awaited<ReturnType<typeof entorno>>;

const articulo = async (e: E, nombre: string) => (await e.ok(e.admin('GET', '/articulos'))).find((a: any) => a.nombre === nombre);
const categoria = async (e: E, nombre: string) => (await e.ok(e.admin('GET', '/categorias-gasto'))).find((c: any) => c.nombre === nombre).id as number;
const abrirCaja = (e: E, inicial = 200000) => e.ok(e.recepcion('POST', '/caja/abrir', { iniciales: { PYG: inicial } }));

describe('inventario (RF-41)', () => {
  it('lista los artículos con su stock actual y su mínimo', async () => {
    const e = await entorno();
    const agua = await articulo(e, 'Agua mineral 500 ml');
    expect(agua).toMatchObject({ categoria: 'Frigobar', unidad: 'unidad', stock: 48, stock_minimo: 6, bajo_minimo: false, producto: 'Agua mineral 500 ml' });
    const papel = await articulo(e, 'Papel higiénico');
    expect(papel).toMatchObject({ categoria: 'Limpieza', unidad: 'rollo', stock: 120, producto: null });
  });

  it('es solo para el administrador', async () => {
    const e = await entorno();
    const agua = await articulo(e, 'Agua mineral 500 ml');
    expect((await e.recepcion('GET', '/articulos')).status).toBe(403);
    expect((await e.recepcion('POST', '/articulos', { nombre: 'X', categoria: 'Otros', unidad: 'unidad', stock_minimo: 0 })).status).toBe(403);
    expect((await e.recepcion('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'entrada', cantidad: 1 })).status).toBe(403);
    expect((await e.recepcion('GET', `/articulos/${agua.id}/movimientos`)).status).toBe(403);
  });

  it('da de alta un artículo con stock inicial y lo deja en auditoría', async () => {
    const e = await entorno();
    const nuevo = await e.ok(e.admin('POST', '/articulos', { nombre: 'Toallas de mano', categoria: 'Blancos', unidad: 'unidad', stock_minimo: 10, stock_inicial: 40 }));
    expect(nuevo).toMatchObject({ nombre: 'Toallas de mano', stock: 40, bajo_minimo: false, activo: 1 });
    const movimientos = await e.ok(e.admin('GET', `/articulos/${nuevo.id}/movimientos`));
    expect(movimientos).toHaveLength(1);
    expect(movimientos[0]).toMatchObject({ tipo: 'entrada', cantidad: 40, motivo: 'Stock inicial', usuario: 'Administrador' });
    expect(e.db.get("SELECT 1 FROM auditoria WHERE entidad = 'articulo' AND accion = 'crear' AND entidad_id = ?", String(nuevo.id))).toBeTruthy();
  });

  it('exige nombre y no admite un mínimo negativo', async () => {
    const e = await entorno();
    expect((await e.admin('POST', '/articulos', { nombre: ' ', categoria: 'Otros', unidad: 'unidad', stock_minimo: 0 })).status).toBe(400);
    expect((await e.admin('POST', '/articulos', { nombre: 'Algo', categoria: 'Otros', unidad: 'unidad', stock_minimo: -1 })).status).toBe(400);
  });

  it('edita un artículo guardando el valor anterior y el nuevo', async () => {
    const e = await entorno();
    const agua = await articulo(e, 'Agua mineral 500 ml');
    const editado = await e.ok(e.admin('PUT', `/articulos/${agua.id}`, { stock_minimo: 60 }));
    expect(editado).toMatchObject({ stock_minimo: 60, stock: 48, bajo_minimo: true });
    const fila = e.db.get<{ valor_anterior: string; valor_nuevo: string }>(
      "SELECT valor_anterior, valor_nuevo FROM auditoria WHERE entidad = 'articulo' AND accion = 'editar' ORDER BY id DESC LIMIT 1",
    )!;
    expect(JSON.parse(fila.valor_anterior).stock_minimo).toBe(6);
    expect(JSON.parse(fila.valor_nuevo).stock_minimo).toBe(60);
  });

  it('las entradas suman y las salidas restan', async () => {
    const e = await entorno();
    const agua = await articulo(e, 'Agua mineral 500 ml');
    await e.ok(e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'entrada', cantidad: 24, costo_unitario: 2500, motivo: 'Compra al mayorista' }));
    expect((await articulo(e, 'Agua mineral 500 ml')).stock).toBe(72);
    await e.ok(e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'salida', cantidad: 12, motivo: 'Reposición de frigobares' }));
    const despues = await articulo(e, 'Agua mineral 500 ml');
    expect(despues).toMatchObject({ stock: 60, ultimo_costo: 2500 });
  });

  it('no deja sacar más de lo que hay ni registrar cantidades en cero', async () => {
    const e = await entorno();
    const agua = await articulo(e, 'Agua mineral 500 ml');
    const r = await e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'salida', cantidad: 49, motivo: 'Uso interno' });
    expect(r.status).toBe(400);
    expect(r.body.error.mensaje).toContain('48');
    expect((await e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'entrada', cantidad: 0 })).status).toBe(400);
    expect((await e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'entrada', cantidad: -5 })).status).toBe(400);
  });

  it('una salida y un ajuste exigen motivo', async () => {
    const e = await entorno();
    const agua = await articulo(e, 'Agua mineral 500 ml');
    expect((await e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'salida', cantidad: 1 })).status).toBe(400);
    expect((await e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'ajuste', cantidad: -1, motivo: '' })).status).toBe(400);
  });

  it('el ajuste lleva signo y no puede dejar el stock en negativo', async () => {
    const e = await entorno();
    const agua = await articulo(e, 'Agua mineral 500 ml');
    await e.ok(e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'ajuste', cantidad: -3, motivo: 'Conteo físico' }));
    expect((await articulo(e, 'Agua mineral 500 ml')).stock).toBe(45);
    await e.ok(e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'ajuste', cantidad: 2, motivo: 'Aparecieron dos en depósito' }));
    expect((await articulo(e, 'Agua mineral 500 ml')).stock).toBe(47);
    expect((await e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'ajuste', cantidad: -48, motivo: 'Error' })).status).toBe(400);
  });

  it('marca para reponer cuando el stock llega al mínimo', async () => {
    const e = await entorno();
    const agua = await articulo(e, 'Agua mineral 500 ml');
    await e.ok(e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'salida', cantidad: 41, motivo: 'Evento' }));
    expect(await articulo(e, 'Agua mineral 500 ml')).toMatchObject({ stock: 7, bajo_minimo: false });
    await e.ok(e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'salida', cantidad: 1, motivo: 'Evento' }));
    expect(await articulo(e, 'Agua mineral 500 ml')).toMatchObject({ stock: 6, bajo_minimo: true });
  });

  it('un movimiento anulado deja de contar y queda guardado con su motivo', async () => {
    const e = await entorno();
    const agua = await articulo(e, 'Agua mineral 500 ml');
    const m = await e.ok(e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'entrada', cantidad: 100, motivo: 'Compra' }));
    expect((await e.admin('POST', `/stock/movimientos/${m.id}/anular`, { motivo: '' })).status).toBe(400);
    await e.ok(e.admin('POST', `/stock/movimientos/${m.id}/anular`, { motivo: 'Cantidad mal cargada' }));
    expect((await articulo(e, 'Agua mineral 500 ml')).stock).toBe(48);
    const movimientos = await e.ok(e.admin('GET', `/articulos/${agua.id}/movimientos`));
    expect(movimientos.find((x: any) => x.id === m.id)).toMatchObject({ anulado: 1, anulado_motivo: 'Cantidad mal cargada' });
    expect((await e.admin('POST', `/stock/movimientos/${m.id}/anular`, { motivo: 'Otra vez' })).status).toBe(409);
  });

  it('no deja anular una entrada si el stock quedaría negativo', async () => {
    const e = await entorno();
    const nuevo = await e.ok(e.admin('POST', '/articulos', { nombre: 'Cera', categoria: 'Limpieza', unidad: 'litro', stock_minimo: 1, stock_inicial: 10 }));
    await e.ok(e.admin('POST', `/articulos/${nuevo.id}/movimientos`, { tipo: 'salida', cantidad: 8, motivo: 'Uso del mes' }));
    const inicial = (await e.ok(e.admin('GET', `/articulos/${nuevo.id}/movimientos`))).find((m: any) => m.tipo === 'entrada');
    const r = await e.admin('POST', `/stock/movimientos/${inicial.id}/anular`, { motivo: 'Error' });
    expect(r.status).toBe(409);
  });

  it('el consumo de un huésped baja el stock y aparece en el historial con la habitación', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = (await e.ok(e.recepcion('POST', '/clientes', { nombre: 'Ana', apellido: 'Benítez' }))).id;
    const { id: estadia } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    const producto = (await e.ok(e.recepcion('GET', '/productos'))).find((p: any) => p.nombre === 'Cerveza lata');
    await e.ok(e.recepcion('POST', `/estadias/${estadia}/consumos`, { items: [{ producto_id: producto.id, cantidad: 3 }] }));
    const cerveza = await articulo(e, 'Cerveza lata');
    expect(cerveza.stock).toBe(45);
    const movimientos = await e.ok(e.admin('GET', `/articulos/${cerveza.id}/movimientos`));
    expect(movimientos[0]).toMatchObject({ tipo: 'salida', cantidad: 3, habitacion: '103', usuario: 'Recepción' });
    // el consumo se anula desde la estadía, no desde el inventario
    const r = await e.admin('POST', `/stock/movimientos/${movimientos[0].id}/anular`, { motivo: 'Error' });
    expect(r.status).toBe(409);
    expect(r.body.error.mensaje).toContain('consumo');
  });

  it('un artículo dado de baja no admite movimientos', async () => {
    const e = await entorno();
    const agua = await articulo(e, 'Agua mineral 500 ml');
    await e.ok(e.admin('PUT', `/articulos/${agua.id}`, { activo: false }));
    expect((await e.admin('POST', `/articulos/${agua.id}/movimientos`, { tipo: 'entrada', cantidad: 5 })).status).toBe(409);
    expect((await articulo(e, 'Agua mineral 500 ml')).activo).toBe(0);
  });
});

describe('gastos (RF-42)', () => {
  const gasto = (cambios: Record<string, unknown> = {}) => ({ fecha: '2026-12-01', monto: 350000, descripcion: 'Factura de luz', forma_pago: 'transferencia', ...cambios });

  it('registra un gasto con fecha, categoría, monto y descripción', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    const servicios = await categoria(e, 'Servicios');
    const creado = await e.ok(e.admin('POST', '/gastos', gasto({ categoria_id: servicios, proveedor: 'ANDE' })));
    expect(creado).toMatchObject({ fecha: '2026-12-01', categoria: 'Servicios', monto: 350000, descripcion: 'Factura de luz', proveedor: 'ANDE', de_caja: 0, movimiento_id: null, usuario: 'Administrador' });
    const lista = await e.ok(e.admin('GET', '/gastos?desde=2026-12-01&hasta=2026-12-31'));
    expect(lista).toHaveLength(1);
    expect(e.db.get("SELECT 1 FROM auditoria WHERE entidad = 'gasto' AND accion = 'crear'")).toBeTruthy();
    expect(e.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM movimientos')!.n).toBe(0);
  });

  it('es solo para el administrador', async () => {
    const e = await entorno();
    const servicios = await categoria(e, 'Servicios');
    expect((await e.recepcion('GET', '/gastos?desde=2026-12-01&hasta=2026-12-31')).status).toBe(403);
    expect((await e.recepcion('POST', '/gastos', gasto({ categoria_id: servicios }))).status).toBe(403);
    expect((await e.recepcion('GET', '/gastos/resumen?mes=2026-12')).status).toBe(403);
  });

  it('valida monto, descripción, categoría y fecha', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    const servicios = await categoria(e, 'Servicios');
    expect((await e.admin('POST', '/gastos', gasto({ categoria_id: servicios, monto: 0 }))).status).toBe(400);
    expect((await e.admin('POST', '/gastos', gasto({ categoria_id: servicios, descripcion: '  ' }))).status).toBe(400);
    expect((await e.admin('POST', '/gastos', gasto({ categoria_id: 9999 }))).status).toBe(400);
    const futuro = await e.admin('POST', '/gastos', gasto({ categoria_id: servicios, fecha: '2026-12-02' }));
    expect(futuro.status).toBe(400);
    expect(futuro.body.error.mensaje).toContain('futura');
  });

  it('un gasto pagado de la caja exige caja abierta y sale como egreso del turno', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    const limpieza = await categoria(e, 'Limpieza');
    const datos = gasto({ categoria_id: limpieza, monto: 45000, descripcion: 'Detergente y lavandina', forma_pago: 'efectivo', de_caja: true });
    const sinCaja = await e.admin('POST', '/gastos', datos);
    expect(sinCaja.status).toBe(409);
    expect(e.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM gastos')!.n).toBe(0);

    await abrirCaja(e, 200000);
    const creado = await e.ok(e.admin('POST', '/gastos', datos));
    expect(creado.de_caja).toBe(1);
    expect(creado.movimiento_id).toBeGreaterThan(0);
    const caja = (await e.ok(e.recepcion('GET', '/caja'))).abierta;
    expect(caja.arqueo.efectivo[0]).toMatchObject({ egresos: 45000, esperado: 155000 });
    expect(caja.movimientos[0]).toMatchObject({ tipo: 'egreso', concepto: 'gasto', forma_pago: 'efectivo', monto_gs: 45000, gasto_id: creado.id, descripcion: 'Detergente y lavandina' });
  });

  it('de la caja solo sale efectivo y con fecha de hoy', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    await abrirCaja(e);
    const limpieza = await categoria(e, 'Limpieza');
    expect((await e.admin('POST', '/gastos', gasto({ categoria_id: limpieza, forma_pago: 'transferencia', de_caja: true }))).status).toBe(400);
    expect((await e.admin('POST', '/gastos', gasto({ categoria_id: limpieza, forma_pago: 'efectivo', de_caja: true, fecha: '2026-11-30' }))).status).toBe(400);
  });

  it('al anular un gasto de la caja abierta se anula también el egreso', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    await abrirCaja(e, 200000);
    const limpieza = await categoria(e, 'Limpieza');
    const creado = await e.ok(e.admin('POST', '/gastos', gasto({ categoria_id: limpieza, monto: 45000, forma_pago: 'efectivo', de_caja: true })));
    expect((await e.admin('POST', `/gastos/${creado.id}/anular`, { motivo: '' })).status).toBe(400);
    const r = await e.ok(e.admin('POST', `/gastos/${creado.id}/anular`, { motivo: 'Cargado dos veces' }));
    expect(r.aviso).toBeNull();
    const caja = (await e.ok(e.recepcion('GET', '/caja'))).abierta;
    expect(caja.arqueo.efectivo[0].esperado).toBe(200000);
    // nada se borra: el gasto queda anulado con su motivo
    const lista = await e.ok(e.admin('GET', '/gastos?desde=2026-12-01&hasta=2026-12-31'));
    expect(lista[0]).toMatchObject({ id: creado.id, anulado: 1, anulado_motivo: 'Cargado dos veces' });
    expect((await e.admin('POST', `/gastos/${creado.id}/anular`, { motivo: 'Otra vez' })).status).toBe(409);
  });

  it('si la caja ya cerró, anula el gasto y avisa que la corrección va en la caja actual', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    await abrirCaja(e, 200000);
    const limpieza = await categoria(e, 'Limpieza');
    const creado = await e.ok(e.admin('POST', '/gastos', gasto({ categoria_id: limpieza, monto: 45000, forma_pago: 'efectivo', de_caja: true })));
    await e.ok(e.recepcion('POST', '/caja/cerrar', { contado: { PYG: 155000 } }));
    const r = await e.ok(e.admin('POST', `/gastos/${creado.id}/anular`, { motivo: 'No correspondía' }));
    expect(r.aviso).toContain('caja');
    expect(e.db.get<{ anulado: number }>('SELECT anulado FROM gastos WHERE id = ?', creado.id)!.anulado).toBe(1);
    // el balance de la caja cerrada no cambia
    expect(e.db.get<{ anulado: number }>('SELECT anulado FROM movimientos WHERE id = ?', creado.movimiento_id)!.anulado).toBe(0);
  });

  it('edita todos los datos de un gasto y deja el valor anterior en la auditoría', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    const servicios = await categoria(e, 'Servicios');
    const otros = await categoria(e, 'Otros');
    const comun = await e.ok(e.admin('POST', '/gastos', gasto({ categoria_id: servicios })));
    const editado = await e.ok(
      e.admin('PUT', `/gastos/${comun.id}`, { categoria_id: otros, monto: 360000, descripcion: 'Factura de luz de noviembre', fecha: '2026-11-30', forma_pago: 'qr', proveedor: 'ANDE' }),
    );
    expect(editado).toMatchObject({ categoria: 'Otros', monto: 360000, descripcion: 'Factura de luz de noviembre', fecha: '2026-11-30', forma_pago: 'qr', proveedor: 'ANDE' });
    expect(editado.aviso).toBeNull();
    const fila = e.db.get<{ valor_anterior: string; valor_nuevo: string }>("SELECT valor_anterior, valor_nuevo FROM auditoria WHERE entidad = 'gasto' AND accion = 'editar'")!;
    expect(JSON.parse(fila.valor_anterior).monto).toBe(350000);
    expect(JSON.parse(fila.valor_nuevo).monto).toBe(360000);
  });

  it('al corregir el monto de un gasto pagado de la caja abierta, también se corrige el egreso del turno', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    await abrirCaja(e, 100000);
    const servicios = await categoria(e, 'Servicios');
    const deCaja = await e.ok(e.admin('POST', '/gastos', gasto({ categoria_id: servicios, monto: 20000, forma_pago: 'efectivo', de_caja: true })));
    expect((await e.ok(e.admin('GET', '/caja'))).abierta.arqueo.efectivo[0].esperado).toBe(80000);

    const editado = await e.ok(e.admin('PUT', `/gastos/${deCaja.id}`, { monto: 25000, descripcion: 'Bidón de agua' }));
    expect(editado).toMatchObject({ monto: 25000, descripcion: 'Bidón de agua', aviso: null });
    const caja = (await e.ok(e.admin('GET', '/caja'))).abierta;
    expect(caja.arqueo.efectivo[0].esperado).toBe(75000);
    expect(caja.movimientos.find((m: any) => m.concepto === 'gasto')).toMatchObject({ monto: 25000, monto_gs: 25000, descripcion: 'Bidón de agua' });
  });

  it('si la caja de ese gasto ya cerró, corrige el gasto, no toca el cierre y lo avisa', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    await abrirCaja(e, 100000);
    const servicios = await categoria(e, 'Servicios');
    const deCaja = await e.ok(e.admin('POST', '/gastos', gasto({ categoria_id: servicios, monto: 20000, forma_pago: 'efectivo', de_caja: true })));
    await e.ok(e.admin('POST', '/caja/cerrar', { contado: { PYG: 80000 } }));

    const editado = await e.ok(e.admin('PUT', `/gastos/${deCaja.id}`, { monto: 25000 }));
    expect(editado.monto).toBe(25000);
    expect(editado.aviso).toContain('caja');
    expect(e.db.get<{ monto_gs: number }>('SELECT monto_gs FROM movimientos WHERE id = ?', deCaja.movimiento_id)!.monto_gs).toBe(20000);
  });

  it('un gasto anulado no se edita, y recepción no edita gastos', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    const servicios = await categoria(e, 'Servicios');
    const g = await e.ok(e.admin('POST', '/gastos', gasto({ categoria_id: servicios })));
    expect((await e.recepcion('PUT', `/gastos/${g.id}`, { monto: 1 })).status).toBe(403);
    await e.ok(e.admin('POST', `/gastos/${g.id}/anular`, { motivo: 'Duplicado' }));
    expect((await e.admin('PUT', `/gastos/${g.id}`, { monto: 1000 })).status).toBe(409);
  });

  it('filtra por fechas y por categoría', async () => {
    const e = await entorno('2026-12-15T10:00:00');
    const servicios = await categoria(e, 'Servicios');
    const sueldos = await categoria(e, 'Sueldos');
    await e.ok(e.admin('POST', '/gastos', gasto({ categoria_id: servicios, fecha: '2026-11-28' })));
    await e.ok(e.admin('POST', '/gastos', gasto({ categoria_id: servicios, fecha: '2026-12-05' })));
    await e.ok(e.admin('POST', '/gastos', gasto({ categoria_id: sueldos, fecha: '2026-12-10', monto: 2500000, descripcion: 'Sueldo recepción' })));
    expect(await e.ok(e.admin('GET', '/gastos?desde=2026-12-01&hasta=2026-12-31'))).toHaveLength(2);
    expect(await e.ok(e.admin('GET', `/gastos?desde=2026-11-01&hasta=2026-12-31&categoria_id=${servicios}`))).toHaveLength(2);
    const diciembre = await e.ok(e.admin('GET', `/gastos?desde=2026-12-01&hasta=2026-12-31&categoria_id=${sueldos}`));
    expect(diciembre.map((g: any) => g.descripcion)).toEqual(['Sueldo recepción']);
  });
});

describe('reporte mensual de gastos por categoría (RF-43)', () => {
  it('totaliza el mes por categoría y lo compara con el mes anterior, sin contar los anulados', async () => {
    const e = await entorno('2026-12-20T10:00:00');
    const servicios = await categoria(e, 'Servicios');
    const sueldos = await categoria(e, 'Sueldos');
    const limpieza = await categoria(e, 'Limpieza');
    const cargar = (categoria_id: number, fecha: string, monto: number) =>
      e.ok(e.admin('POST', '/gastos', { categoria_id, fecha, monto, descripcion: 'Gasto', forma_pago: 'transferencia' }));
    await cargar(servicios, '2026-11-10', 400000);
    await cargar(limpieza, '2026-11-12', 90000);
    await cargar(servicios, '2026-12-05', 300000);
    await cargar(servicios, '2026-12-06', 200000);
    await cargar(sueldos, '2026-12-01', 2500000);
    const anulado = await cargar(sueldos, '2026-12-02', 999999);
    await e.ok(e.admin('POST', `/gastos/${anulado.id}/anular`, { motivo: 'Duplicado' }));

    const r = await e.ok(e.admin('GET', '/gastos/resumen?mes=2026-12'));
    expect(r).toMatchObject({ mes: '2026-12', mes_anterior: '2026-11', total: 3000000, total_anterior: 490000, cantidad: 3 });
    // ordenado de mayor a menor; incluye la categoría que solo tuvo gasto el mes anterior
    expect(r.categorias.map((c: any) => [c.categoria, c.total, c.cantidad, c.anterior])).toEqual([
      ['Sueldos', 2500000, 1, 0],
      ['Servicios', 500000, 2, 400000],
      ['Limpieza', 0, 0, 90000],
    ]);
    expect(r.categorias[1]).toMatchObject({ porcentaje: 17, variacion_pct: 25 });
    expect(r.categorias[0].variacion_pct).toBeNull();
  });

  it('enero se compara con diciembre del año anterior', async () => {
    const e = await entorno('2027-01-10T10:00:00');
    const r = await e.ok(e.admin('GET', '/gastos/resumen?mes=2027-01'));
    expect(r).toMatchObject({ mes: '2027-01', mes_anterior: '2026-12', total: 0, categorias: [] });
  });

  it('rechaza un mes mal escrito', async () => {
    const e = await entorno();
    expect((await e.admin('GET', '/gastos/resumen?mes=2026-13')).status).toBe(400);
  });
});

describe('visor de auditoría (RNF-01)', () => {
  it('es solo para el administrador', async () => {
    const e = await entorno();
    expect((await e.recepcion('GET', '/auditoria')).status).toBe(403);
  });

  it('muestra quién, cuándo, en qué turno, y el valor anterior y el nuevo', async () => {
    const e = await entorno('2026-12-01T08:00:00');
    await abrirCaja(e);
    e.reloj.poner('2026-12-01T09:30:00');
    const config = await e.ok(e.admin('GET', '/config'));
    await e.ok(e.admin('PUT', '/config/negocio', { ...config.negocio, recargo_hora_extra: 12000 }));
    const r = await e.ok(e.admin('GET', '/auditoria?entidad=config'));
    expect(r.total).toBe(1);
    expect(r.filas[0]).toMatchObject({ fecha: '2026-12-01T09:30:00', usuario: 'Administrador', turno: 'Mañana', accion: 'editar', entidad: 'config', entidad_id: 'negocio' });
    expect(r.filas[0].valor_anterior.recargo_hora_extra).toBe(10000);
    expect(r.filas[0].valor_nuevo.recargo_hora_extra).toBe(12000);
  });

  it('ordena de lo más reciente a lo más antiguo y pagina', async () => {
    const e = await entorno('2026-12-01T08:00:00');
    for (let i = 0; i < 55; i++) await e.ok(e.recepcion('POST', '/clientes', { nombre: `Cliente ${i}`, documento: `doc-${i}` }));
    const uno = await e.ok(e.admin('GET', '/auditoria?entidad=cliente'));
    expect(uno).toMatchObject({ total: 55, pagina: 1, paginas: 2, por_pagina: 50 });
    expect(uno.filas).toHaveLength(50);
    expect(uno.filas[0].valor_nuevo.nombre).toBe('Cliente 54');
    const dos = await e.ok(e.admin('GET', '/auditoria?entidad=cliente&pagina=2'));
    expect(dos.filas).toHaveLength(5);
    expect(dos.filas[4].valor_nuevo.nombre).toBe('Cliente 0');
  });

  it('filtra por fechas, usuario, acción y texto', async () => {
    const e = await entorno('2026-12-01T08:00:00');
    const id = (await e.ok(e.recepcion('POST', '/clientes', { nombre: 'Ana', apellido: 'Benítez' }))).id;
    e.reloj.poner('2026-12-03T08:00:00');
    await e.ok(e.recepcion('PUT', `/clientes/${id}/no-deseado`, { marcar: true, motivo: 'Se retiró sin pagar' }));
    await e.ok(e.admin('PUT', `/clientes/${id}/no-deseado`, { marcar: false }));

    const recepcion = e.db.get<{ id: number }>("SELECT id FROM usuarios WHERE usuario = 'recepcion'")!.id;
    const porUsuario = await e.ok(e.admin('GET', `/auditoria?usuario_id=${recepcion}&entidad=cliente`));
    expect(porUsuario.filas.map((f: any) => f.accion)).toEqual(['marcar_no_deseado', 'crear']);

    const porFecha = await e.ok(e.admin('GET', '/auditoria?desde=2026-12-02&hasta=2026-12-03&entidad=cliente'));
    expect(porFecha.filas.map((f: any) => f.accion)).toEqual(['quitar_no_deseado', 'marcar_no_deseado']);

    const porAccion = await e.ok(e.admin('GET', '/auditoria?accion=marcar_no_deseado'));
    expect(porAccion.filas).toHaveLength(1);
    expect(porAccion.filas[0].motivo).toBe('Se retiró sin pagar');

    // la búsqueda mira también dentro del valor anterior y del nuevo: el motivo figura en ambos registros
    const porTexto = await e.ok(e.admin('GET', '/auditoria?q=sin pagar'));
    expect(porTexto.filas.map((f: any) => f.accion)).toEqual(['quitar_no_deseado', 'marcar_no_deseado']);
    expect((await e.ok(e.admin('GET', '/auditoria?q=texto que no existe'))).total).toBe(0);
  });

  it('ofrece los valores para armar los filtros', async () => {
    const e = await entorno();
    await e.ok(e.recepcion('POST', '/clientes', { nombre: 'Ana' }));
    const f = await e.ok(e.admin('GET', '/auditoria/filtros'));
    expect(f.entidades).toContain('cliente');
    expect(f.entidades).toContain('sesion');
    expect(f.acciones).toContain('crear');
    expect(f.usuarios.map((u: any) => u.nombre).sort()).toEqual(['Administrador', 'Recepción']);
  });
});
