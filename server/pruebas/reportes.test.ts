import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { mismoPeriodoAnioAnterior, periodoAnterior } from '../services/analisis';
import { entorno } from './util';

type E = Awaited<ReturnType<typeof entorno>>;

async function cliente(e: E, datos: Record<string, unknown>) {
  return (await e.ok(e.recepcion('POST', '/clientes', { nombre: 'Ana', apellido: 'Benítez', ...datos }))).id as number;
}

/**
 * Tres días de operación con montos conocidos:
 *  - Hab. 103 (matrimonial, 1 persona, 150.000): 2 noches + 2 cervezas (20.000) + salida 12:05 (30.000) = 350.000
 *  - Hab. 106 (doble, 2 personas, 200.000): 1 noche = 200.000
 *  - Seña de 100.000 por QR de una reserva futura
 *  - Gasto de 80.000
 */
async function escenario() {
  const e = await entorno('2026-12-01T15:00:00');
  const { recepcion, ok, reloj } = e;
  await ok(recepcion('POST', '/caja/abrir', { iniciales: { PYG: 100000 } }));

  const a = await cliente(e, { documento: '100' });
  const { id: estadiaA } = await ok(recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: a, salida_prevista: '2026-12-03' }));
  const cerveza = (await ok(recepcion('GET', '/productos'))).find((p: any) => p.nombre === 'Cerveza lata');
  await ok(recepcion('POST', `/estadias/${estadiaA}/consumos`, { items: [{ producto_id: cerveza.id, cantidad: 2 }] }));

  reloj.poner('2026-12-02T16:00:00');
  const b = await cliente(e, { nombre: 'Bruno', apellido: 'Rojas', documento: '200' });
  const acompanante = await cliente(e, { nombre: 'Carla', apellido: 'Rojas', documento: '201' });
  const { id: estadiaB } = await ok(
    recepcion('POST', '/estadias', { habitacion_id: e.habitacion('106').id, titular_id: b, acompanantes: [acompanante], salida_prevista: '2026-12-03' }),
  );
  const c = await cliente(e, { nombre: 'Delia', apellido: 'Sosa', documento: '300' });
  await ok(
    recepcion('POST', '/reservas', {
      cliente_id: c,
      habitacion_id: e.habitacion('101').id,
      fecha_entrada: '2026-12-10',
      fecha_salida: '2026-12-11',
      personas: 1,
      sena: [{ forma_pago: 'qr', monto: 100000 }],
    }),
  );
  const categoria = e.db.get<{ id: number }>("SELECT id FROM categorias_gasto WHERE nombre = 'Servicios'")!.id;
  e.db.insertar('gastos', { fecha: '2026-12-02', categoria_id: categoria, monto: 80000, descripcion: 'Factura de luz', usuario_id: 1, creado_en: '2026-12-02T17:00:00' });

  reloj.poner('2026-12-03T09:00:00');
  // paga con 250.000 en efectivo: 50.000 de vuelto
  await ok(recepcion('POST', `/estadias/${estadiaB}/salida`, { pagos: [{ forma_pago: 'efectivo', monto: 250000 }] }));
  reloj.poner('2026-12-03T12:05:00');
  await ok(
    recepcion('POST', `/estadias/${estadiaA}/salida`, {
      pagos: [
        { forma_pago: 'transferencia', monto: 200000 },
        { forma_pago: 'efectivo', monto: 150000 },
      ],
    }),
  );
  reloj.poner('2026-12-03T13:00:00');
  return { e, a, b };
}

describe('períodos de comparación (RF-46)', () => {
  it('un mes completo se compara con el mes anterior completo, aunque tengan distinto largo', () => {
    expect(periodoAnterior('2026-03-01', '2026-03-31')).toEqual({ desde: '2026-02-01', hasta: '2026-02-28' });
    expect(periodoAnterior('2026-01-01', '2026-01-31')).toEqual({ desde: '2025-12-01', hasta: '2025-12-31' });
  });
  it('un mes en curso se compara con los mismos días del mes anterior', () => {
    expect(periodoAnterior('2026-12-01', '2026-12-10')).toEqual({ desde: '2026-11-01', hasta: '2026-11-10' });
    expect(periodoAnterior('2026-03-01', '2026-03-30')).toEqual({ desde: '2026-02-01', hasta: '2026-02-28' });
  });
  it('un año se compara con el año anterior', () => {
    expect(periodoAnterior('2026-01-01', '2026-12-31')).toEqual({ desde: '2025-01-01', hasta: '2025-12-31' });
  });
  it('un rango cualquiera se compara con el rango del mismo largo que termina el día anterior', () => {
    expect(periodoAnterior('2026-12-10', '2026-12-16')).toEqual({ desde: '2026-12-03', hasta: '2026-12-09' });
  });
  it('el mismo período del año anterior conserva día y mes, y contempla el 29 de febrero', () => {
    expect(mismoPeriodoAnioAnterior('2026-12-01', '2026-12-31')).toEqual({ desde: '2025-12-01', hasta: '2025-12-31' });
    expect(mismoPeriodoAnioAnterior('2028-02-01', '2028-02-29')).toEqual({ desde: '2027-02-01', hasta: '2027-02-28' });
  });
});

describe('panel de análisis (RF-44, RF-45)', () => {
  it('solo el administrador accede a los reportes', async () => {
    const e = await entorno();
    for (const ruta of ['/reportes/resumen?desde=2026-12-01&hasta=2026-12-31', '/reportes/serie?anio=2026', '/reportes/temporadas', '/reportes/rankings?desde=2026-12-01&hasta=2026-12-31', '/reportes/excel?desde=2026-12-01&hasta=2026-12-31']) {
      expect((await e.recepcion('GET', ruta)).status).toBe(403);
    }
  });

  it('rechaza un rango con las fechas invertidas', async () => {
    const e = await entorno();
    expect((await e.admin('GET', '/reportes/resumen?desde=2026-12-31&hasta=2026-12-01')).status).toBe(400);
  });

  it('resume clientes, huéspedes, estadías, noches, ocupación, ingresos, gastos y resultado', async () => {
    const { e } = await escenario();
    const r = await e.ok(e.admin('GET', '/reportes/resumen?desde=2026-12-01&hasta=2026-12-31'));
    expect(r.periodo).toMatchObject({
      desde: '2026-12-01',
      hasta: '2026-12-31',
      clientes: 2,
      huespedes: 3,
      estadias: 2,
      noches: 3,
      ingresos: 550000,
      gastos: 80000,
      resultado: 470000,
    });
    // 3 noches sobre 24 habitaciones por los 3 días transcurridos del mes
    expect(r.periodo.ocupacion).toBe(4.2);
    expect(r.periodo.dias_transcurridos).toBe(3);
  });

  it('desglosa los ingresos por concepto; horas extra y día adicional van juntos', async () => {
    const { e } = await escenario();
    const r = await e.ok(e.admin('GET', '/reportes/resumen?desde=2026-12-01&hasta=2026-12-31'));
    const monto = Object.fromEntries(r.por_concepto.map((c: any) => [c.concepto, c.monto]));
    expect(monto).toEqual({ alojamiento: 500000, persona_adicional: 0, desayuno: 0, hora_extra: 30000, consumo: 20000, dano: 0, ajuste: 0 });
    expect(r.por_concepto.reduce((s: number, c: any) => s + c.monto, 0)).toBe(r.periodo.ingresos);
  });

  it('desglosa lo cobrado por forma de pago: suma las señas y resta el vuelto', async () => {
    const { e } = await escenario();
    const r = await e.ok(e.admin('GET', '/reportes/resumen?desde=2026-12-01&hasta=2026-12-31'));
    const monto = Object.fromEntries(r.por_forma_pago.map((f: any) => [f.forma_pago, f.monto]));
    expect(monto).toEqual({ efectivo: 350000, transferencia: 200000, qr: 100000, tarjeta: 0 });
    expect(r.periodo.cobrado).toBe(650000);
  });

  it('agrupa los gastos por categoría', async () => {
    const { e } = await escenario();
    const r = await e.ok(e.admin('GET', '/reportes/resumen?desde=2026-12-01&hasta=2026-12-31'));
    expect(r.gastos_por_categoria).toEqual([{ categoria: 'Servicios', monto: 80000 }]);
  });

  it('incluye el período anterior y el mismo período del año anterior para comparar (RF-46)', async () => {
    const { e } = await escenario();
    const r = await e.ok(e.admin('GET', '/reportes/resumen?desde=2026-12-01&hasta=2026-12-31'));
    // el mes está en curso (día 3): se compara contra los mismos días, no contra el mes entero
    expect(r.en_curso).toBe(true);
    expect(r.anterior).toMatchObject({ desde: '2026-11-01', hasta: '2026-11-03', estadias: 0, ingresos: 0 });
    expect(r.anio_anterior).toMatchObject({ desde: '2025-12-01', hasta: '2025-12-03', estadias: 0, ingresos: 0 });
    // visto en febrero, enero ya cerró y se compara con diciembre completo
    e.reloj.poner('2027-02-10T10:00:00');
    const enero = await e.ok(e.admin('GET', '/reportes/resumen?desde=2027-01-01&hasta=2027-01-31'));
    expect(enero.en_curso).toBe(false);
    expect(enero.anterior).toMatchObject({ desde: '2026-12-01', hasta: '2026-12-31', estadias: 2, ingresos: 550000, gastos: 80000 });
    expect(enero.anio_anterior).toMatchObject({ desde: '2026-01-01', hasta: '2026-01-31' });
  });

  it('las noches futuras de una estadía en curso todavía no cuentan', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-05' }));
    const r = await e.ok(e.admin('GET', '/reportes/resumen?desde=2026-12-01&hasta=2026-12-31'));
    expect(r.periodo).toMatchObject({ noches: 1, ingresos: 150000, dias_transcurridos: 1 });
  });

  it('una estadía anulada no suma', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    await e.ok(e.admin('POST', `/estadias/${id}/anular`, { motivo: 'Cargada por error' }));
    const r = await e.ok(e.admin('GET', '/reportes/resumen?desde=2026-12-01&hasta=2026-12-31'));
    expect(r.periodo).toMatchObject({ estadias: 0, noches: 0, ingresos: 0, clientes: 0 });
  });

  it('un período sin datos devuelve ceros, también sin gastos cargados', async () => {
    const e = await entorno();
    const r = await e.ok(e.admin('GET', '/reportes/resumen?desde=2026-06-01&hasta=2026-06-30'));
    expect(r.periodo).toMatchObject({ estadias: 0, noches: 0, ocupacion: 0, ingresos: 0, gastos: 0, resultado: 0, cobrado: 0 });
    expect(r.gastos_por_categoria).toEqual([]);
  });
});

describe('serie mensual por año', () => {
  it('da los doce meses del año y los del año anterior', async () => {
    const { e } = await escenario();
    const r = await e.ok(e.admin('GET', '/reportes/serie?anio=2026'));
    expect(r.anio).toBe(2026);
    expect(r.meses).toHaveLength(12);
    expect(r.anterior).toHaveLength(12);
    expect(r.meses[11]).toMatchObject({ mes: 12, estadias: 2, noches: 3, ingresos: 550000, gastos: 80000, resultado: 470000, ocupacion: 4.2 });
    expect(r.meses[10]).toMatchObject({ mes: 11, estadias: 0, ingresos: 0, resultado: 0 });
    expect(r.anterior[11]).toMatchObject({ mes: 12, ingresos: 0 });
    expect(r.total).toMatchObject({ ingresos: 550000, gastos: 80000, resultado: 470000 });
  });
});

describe('rankings (RF-47)', () => {
  it('ordena tipos de habitación, clientes y productos', async () => {
    const { e, a } = await escenario();
    const r = await e.ok(e.admin('GET', '/reportes/rankings?desde=2026-12-01&hasta=2026-12-31'));
    expect(r.tipos.map((t: any) => [t.tipo, t.noches, t.ingresos])).toEqual([
      ['Matrimonial', 2, 300000],
      ['Doble', 1, 200000],
    ]);
    expect(r.clientes[0]).toMatchObject({ id: a, nombre: 'Ana Benítez', estadias: 1, noches: 2, total: 350000 });
    expect(r.clientes).toHaveLength(2);
    expect(r.productos).toEqual([{ producto: 'Cerveza lata', cantidad: 2, monto: 20000 }]);
  });
});

describe('comparación de temporadas (RF-46)', () => {
  it('da las cifras de cada temporada configurada', async () => {
    const { e } = await escenario();
    await e.ok(e.admin('POST', '/temporadas', { nombre: 'Prueba', fecha_inicio: '2026-12-01', fecha_fin: '2026-12-02' }));
    const r = await e.ok(e.admin('GET', '/reportes/temporadas'));
    const prueba = r.find((t: any) => t.nombre === 'Prueba');
    // noches del 1 y del 2: dos de la 103 y una de la 106; ingresos de esos dos días incluyen las cervezas
    expect(prueba).toMatchObject({ dias: 2, noches: 3, ingresos: 520000, estadias: 2, ocupacion: 6.3, futura: false });
    expect(prueba.ingreso_por_noche).toBe(Math.round(500000 / 3));
    const fiestas = r.find((t: any) => t.nombre === 'Fiestas de fin de año');
    expect(fiestas).toMatchObject({ noches: 0, ingresos: 0, futura: true });
  });
});

describe('exportación a Excel (RF-48)', () => {
  it('genera un libro con resumen, desgloses, rankings y detalle de estadías', async () => {
    const { e } = await escenario();
    const { token } = (await e.anonimo('POST', '/acceso/login', { usuario: 'admin', password: 'admin123' })).body;
    const res = await e.app.request('/api/reportes/excel?desde=2026-12-01&hasta=2026-12-31', { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(res.headers.get('Content-Disposition')).toContain('analisis-2026-12-01_2026-12-31.xlsx');

    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(await res.arrayBuffer());
    expect(libro.worksheets.map((h) => h.name)).toEqual(['Resumen', 'Ingresos por concepto', 'Formas de pago', 'Rankings', 'Detalle de estadías']);

    const celdas = (nombre: string) => {
      const valores: unknown[] = [];
      libro.getWorksheet(nombre)!.eachRow((fila) => fila.eachCell((c) => valores.push(c.value)));
      return valores;
    };
    expect(celdas('Resumen')).toEqual(expect.arrayContaining(['Ingresos totales', 550000, 'Gastos totales', 80000, 'Resultado', 470000]));
    expect(celdas('Ingresos por concepto')).toEqual(expect.arrayContaining(['Alojamiento', 500000, 'Consumos', 20000]));
    expect(celdas('Formas de pago')).toEqual(expect.arrayContaining(['Efectivo', 350000, 'QR', 100000]));
    expect(celdas('Rankings')).toEqual(expect.arrayContaining(['Matrimonial', 'Ana Benítez', 'Cerveza lata']));
    const detalle = libro.getWorksheet('Detalle de estadías')!;
    expect(detalle.rowCount).toBe(1 + 2 + 1); // encabezado, dos estadías y totales
    expect(celdas('Detalle de estadías')).toEqual(expect.arrayContaining(['103', 'Ana Benítez', 350000, '106', 'Bruno Rojas', 200000]));
  });
});
