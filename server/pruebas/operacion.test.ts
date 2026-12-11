import { describe, expect, it } from 'vitest';
import { entorno } from './util';

type E = Awaited<ReturnType<typeof entorno>>;

async function cliente(e: E, datos: Record<string, unknown>) {
  return (await e.ok(e.recepcion('POST', '/clientes', { nombre: 'Ana', apellido: 'Benítez', ...datos }))).id as number;
}

async function abrirCaja(e: E, inicial = 200000) {
  return e.ok(e.recepcion('POST', '/caja/abrir', { iniciales: { PYG: inicial } }));
}

describe('recorrido completo de un turno', () => {
  it('reserva con seña → check-in → consumo → persona adicional → salida tardía → cobro mixto → cierre de caja', async () => {
    const e = await entorno('2026-12-01T08:00:00');
    const { recepcion, ok, reloj } = e;
    const doble = e.habitacion('106'); // tipo Doble: 2 personas 200.000, adicional 50.000

    // El turno abre la caja con 200.000
    const caja = await abrirCaja(e);
    expect(caja.caja.turno_nombre).toBe('Mañana');

    // Reserva por dos noches con seña de 100.000 en efectivo
    const titular = await cliente(e, { documento: '1234567', fecha_nacimiento: '1985-05-05' });
    const reserva = await ok(
      recepcion('POST', '/reservas', {
        cliente_id: titular,
        habitacion_id: doble.id,
        fecha_entrada: '2026-12-01',
        fecha_salida: '2026-12-03',
        personas: 2,
        sena: [{ forma_pago: 'efectivo', monto: 100000 }],
      }),
    );
    expect(reserva).toMatchObject({ estado: 'pendiente', monto_estimado: 400000, sena: 100000, saldo: 300000 });

    // La habitación se ve reservada en el tablero
    let tablero = await ok(recepcion('GET', '/tablero'));
    expect(tablero.habitaciones.find((h: any) => h.numero === '106').estado_visible).toBe('reservada');
    expect(tablero.llegadas).toHaveLength(1);

    // Check-in a las 14:00 desde la reserva, con un acompañante
    reloj.poner('2026-12-01T14:00:00');
    const acompanante = await cliente(e, { nombre: 'Luis', apellido: 'Rojas', documento: '2222222', fecha_nacimiento: '1986-01-01' });
    const { id: estadia } = await ok(
      recepcion('POST', '/estadias', {
        reserva_id: reserva.id,
        habitacion_id: doble.id,
        titular_id: titular,
        acompanantes: [acompanante],
        salida_prevista: '2026-12-03',
      }),
    );
    tablero = await ok(recepcion('GET', '/tablero'));
    expect(tablero.habitaciones.find((h: any) => h.numero === '106')).toMatchObject({ estado_visible: 'ocupada' });
    expect(tablero.ocupacion).toMatchObject({ ocupadas: 1, total: 24, personas: 2 });

    // La seña de la reserva se arrastra a la cuenta (RF-21)
    let d = await ok(recepcion('GET', `/estadias/${estadia}`));
    expect(d.resumen).toMatchObject({ total: 400000, sena: 100000, pagado: 0, saldo: 300000 });

    // Consumo del frigobar que queda pendiente (RF-29, RF-30)
    const productos = await ok(recepcion('GET', '/productos'));
    const cerveza = productos.find((p: any) => p.nombre === 'Cerveza lata');
    await ok(recepcion('POST', `/estadias/${estadia}/consumos`, { items: [{ producto_id: cerveza.id, cantidad: 2 }] }));
    d = await ok(recepcion('GET', `/estadias/${estadia}`));
    expect(d.resumen.por_concepto.consumo).toBe(20000);

    // Al día siguiente entra una persona más: se cobra el adicional solo desde esa noche (RF-23)
    reloj.poner('2026-12-02T19:00:00');
    const tercero = await cliente(e, { nombre: 'Marta', apellido: 'Gómez', documento: '3333333', fecha_nacimiento: '1990-02-02' });
    const lleno = await recepcion('POST', `/estadias/${estadia}/huespedes`, { cliente_id: tercero });
    expect(lleno.status).toBe(400); // la doble admite 2 personas
    expect(lleno.body.error.mensaje).toContain('hasta 2');

    // Cambian a una triple, donde sí entran los tres (RF-24)
    const triple = e.habitacion('108');
    await ok(recepcion('POST', `/estadias/${estadia}/habitacion`, { habitacion_id: triple.id, motivo: 'Se suma una persona' }));
    await ok(recepcion('POST', `/estadias/${estadia}/huespedes`, { cliente_id: tercero }));
    d = await ok(recepcion('GET', `/estadias/${estadia}`));
    // noche del 1: doble 200.000 · noche del 2: triple para 2 (cobra la fila de 3: 330.000) + 1 adicional (60.000)
    expect(d.resumen.por_concepto).toMatchObject({ alojamiento: 530000, persona_adicional: 60000, consumo: 20000 });
    expect(d.tramos.map((t: any) => t.numero)).toEqual(['106', '108']);
    tablero = await ok(recepcion('GET', '/tablero'));
    expect(tablero.habitaciones.find((h: any) => h.numero === '106').estado_visible).toBe('limpieza');

    // Salida el día 3 a las 12:05: 3 horas extra = 30.000 (RF-28). Primero se ve el desglose sin guardar.
    reloj.poner('2026-12-03T12:05:00');
    const previa = await ok(recepcion('GET', `/estadias/${estadia}/salida`));
    expect(previa.recargo).toMatchObject({ concepto: 'hora_extra', cantidad: 3, monto_final: 30000 });
    expect(previa.cuenta.resumen).toMatchObject({ total: 640000, sena: 100000, saldo: 540000 });
    expect((await ok(recepcion('GET', `/estadias/${estadia}`))).estadia.estado).toBe('activa');

    // Cobro mixto: 340.000 por transferencia y 200.000 en efectivo (RF-39)
    const salida = await ok(
      recepcion('POST', `/estadias/${estadia}/salida`, {
        pagos: [
          { forma_pago: 'transferencia', monto: 340000, referencia: 'TRX-991' },
          { forma_pago: 'efectivo', monto: 200000 },
        ],
      }),
    );
    expect(salida.comprobante).toMatchObject({ tipo: 'interno', estado: 'emitido' });
    d = await ok(recepcion('GET', `/estadias/${estadia}`));
    expect(d.estadia).toMatchObject({ estado: 'finalizada', salida: '2026-12-03T12:05:00' });
    expect(d.resumen.saldo).toBe(0);
    tablero = await ok(recepcion('GET', '/tablero'));
    expect(tablero.habitaciones.find((h: any) => h.numero === '108').estado_visible).toBe('limpieza');

    // El comprobante refleja la cuenta consolidada (RF-37)
    const comprobante = await ok(recepcion('GET', `/comprobantes/${salida.comprobante.id}`));
    expect(comprobante.documento.totales).toMatchObject({ total: 640000, sena: 100000, pagado: 540000 });
    expect(comprobante.documento.items.map((i: any) => i.concepto).sort()).toEqual(
      ['alojamiento', 'alojamiento', 'consumo', 'hora_extra', 'persona_adicional'].sort(),
    );

    // Cierre de caja: esperado 200.000 + 100.000 (seña) + 200.000 (efectivo) = 500.000 (RF-34)
    const abierta = (await ok(recepcion('GET', '/caja'))).abierta;
    expect(abierta.arqueo.efectivo[0]).toMatchObject({ moneda: 'PYG', inicial: 200000, ingresos: 300000, egresos: 0, esperado: 500000 });
    expect(abierta.arqueo.por_forma_pago).toMatchObject({ efectivo: 300000, transferencia: 340000 });
    const cierre = await ok(recepcion('POST', '/caja/cerrar', { contado: { PYG: 495000 } }));
    expect(cierre.arqueos[0]).toMatchObject({ esperado: 500000, contado: 495000, diferencia: -5000 });
    expect((await ok(recepcion('GET', '/caja'))).abierta).toBeNull();

    // Historial del cliente (RF-16)
    const historial = await ok(recepcion('GET', `/clientes/${titular}`));
    expect(historial.resumen).toMatchObject({ estadias: 1, total_cobrado: 640000, total_consumos: 20000, ultima_visita: '2026-12-01' });
    expect(historial.acompanantes.map((a: any) => a.nombre).sort()).toEqual(['Luis', 'Marta']);
  });
});

describe('check-out después de la hora de corte', () => {
  it('cobra un día adicional con la tarifa vigente en lugar de horas extra', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    await abrirCaja(e);
    const titular = await cliente(e, { fecha_nacimiento: '1980-01-01' });
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    e.reloj.poner('2026-12-02T17:10:00');
    const previa = await e.ok(e.recepcion('GET', `/estadias/${id}/salida`));
    // Matrimonial para 1 persona: 150.000 por noche
    expect(previa.recargo).toMatchObject({ concepto: 'dia_adicional', monto_final: 150000 });
    expect(previa.cuenta.resumen.total).toBe(300000);
  });

  it('usa los horarios de Configuración, no valores fijos', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const config = await e.ok(e.admin('GET', '/config'));
    await e.ok(e.admin('PUT', '/config/negocio', { ...config.negocio, hora_checkout: '12:00', hora_corte_dia: '18:00', recargo_hora_extra: 20000 }));
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    e.reloj.poner('2026-12-02T11:50:00');
    expect((await e.ok(e.recepcion('GET', `/estadias/${id}/salida`))).recargo).toBeNull();
    e.reloj.poner('2026-12-02T17:10:00');
    expect((await e.ok(e.recepcion('GET', `/estadias/${id}/salida`))).recargo).toMatchObject({ concepto: 'hora_extra', cantidad: 6, monto_final: 120000 });
  });
});

describe('ajuste de montos (RF-38)', () => {
  it('solo el administrador ajusta, con motivo, y queda el monto calculado, el final y la auditoría', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    await abrirCaja(e);
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    const cargo = (await e.ok(e.recepcion('GET', `/estadias/${id}`))).cargos[0];

    expect((await e.recepcion('PUT', `/cargos/${cargo.id}`, { monto_final: 100000, motivo: 'Favor' })).status).toBe(403);
    expect((await e.admin('PUT', `/cargos/${cargo.id}`, { monto_final: 100000, motivo: '' })).status).toBe(400);
    await e.ok(e.admin('PUT', `/cargos/${cargo.id}`, { monto_final: 100000, motivo: 'Cliente frecuente' }));

    const d = await e.ok(e.recepcion('GET', `/estadias/${id}`));
    expect(d.cargos[0]).toMatchObject({ monto_calculado: 150000, monto_final: 100000, ajustado: 1, ajuste_motivo: 'Cliente frecuente' });
    expect(d.resumen).toMatchObject({ total: 100000, total_calculado: 150000, diferencia: -50000 });

    const auditoria = e.db.get<{ valor_anterior: string; valor_nuevo: string; motivo: string }>(
      "SELECT valor_anterior, valor_nuevo, motivo FROM auditoria WHERE accion = 'ajustar_monto'",
    )!;
    expect(JSON.parse(auditoria.valor_anterior).monto_final).toBe(150000);
    expect(JSON.parse(auditoria.valor_nuevo).monto_final).toBe(100000);
    expect(auditoria.motivo).toBe('Cliente frecuente');

    // la diferencia entre lo calculado y lo cobrado aparece en el historial del cliente
    const historial = await e.ok(e.recepcion('GET', `/clientes/${titular}`));
    expect(historial.ajustes).toHaveLength(1);
    expect(historial.resumen.diferencia).toBe(-50000);
  });

  it('el ajuste sobrevive a un recálculo de la cuenta', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-03' }));
    const cargo = (await e.ok(e.recepcion('GET', `/estadias/${id}`))).cargos[0];
    await e.ok(e.admin('PUT', `/cargos/${cargo.id}`, { monto_final: 100000, motivo: 'Cortesía' }));
    await e.ok(e.recepcion('PUT', `/estadias/${id}/desayunos`, { dias: [{ fecha: '2026-12-02', cantidad: 1 }] }));
    const d = await e.ok(e.recepcion('GET', `/estadias/${id}`));
    expect(d.cargos.find((c: any) => c.id === cargo.id).monto_final).toBe(100000);
    expect(d.resumen.por_concepto.desayuno).toBe(25000);
  });
});

describe('cobro en moneda extranjera (RF-35)', () => {
  it('convierte con la cotización del día y registra el vuelto en guaraníes', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    await abrirCaja(e, 300000);
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    e.reloj.poner('2026-12-02T09:00:00');
    await e.ok(e.recepcion('POST', '/cotizaciones', { moneda: 'USD', valor: 7400 }));
    // cuenta de 150.000; paga con 50 dólares = 370.000; vuelto 220.000
    const r = await e.ok(e.recepcion('POST', `/estadias/${id}/salida`, { pagos: [{ forma_pago: 'efectivo', moneda: 'USD', monto: 50 }] }));
    expect(r.vuelto).toBe(220000);
    const caja = (await e.ok(e.recepcion('GET', '/caja'))).abierta;
    expect(caja.arqueo.efectivo).toEqual([
      { moneda: 'PYG', inicial: 300000, ingresos: 0, egresos: 220000, esperado: 80000 },
      { moneda: 'USD', inicial: 0, ingresos: 50, egresos: 0, esperado: 50 },
    ]);
    const cobro = caja.movimientos.find((m: any) => m.concepto === 'cobro_estadia');
    expect(cobro).toMatchObject({ moneda: 'USD', monto: 50, cotizacion: 7400, monto_gs: 370000 });
  });

  it('no permite cobrar sin caja abierta', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    const r = await e.recepcion('POST', `/estadias/${id}/pagos`, { pagos: [{ forma_pago: 'efectivo', monto: 50000 }] });
    expect(r.status).toBe(409);
    expect(r.body.error.mensaje).toContain('caja');
  });

  it('no permite cerrar la estadía con saldo pendiente', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    await abrirCaja(e);
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    e.reloj.poner('2026-12-02T09:00:00');
    const r = await e.recepcion('POST', `/estadias/${id}/salida`, { pagos: [{ forma_pago: 'efectivo', monto: 100000 }] });
    expect(r.status).toBe(400);
    expect(r.body.error.mensaje).toContain('saldo');
    // nada quedó a medias: ni el pago ni la salida
    const d = await e.ok(e.recepcion('GET', `/estadias/${id}`));
    expect(d.estadia.estado).toBe('activa');
    expect(d.pagos).toHaveLength(0);
  });
});

describe('clientes', () => {
  it('avisa al registrar o reservar a un cliente no deseado y permite continuar si se confirma (RF-17)', async () => {
    const e = await entorno();
    const id = await cliente(e, { documento: '999' });
    await e.ok(e.recepcion('PUT', `/clientes/${id}/no-deseado`, { marcar: true, motivo: 'Daños en la habitación' }));
    const datos = { habitacion_id: e.habitacion('103').id, titular_id: id, salida_prevista: '2026-12-02' };
    const r = await e.recepcion('POST', '/estadias', datos);
    expect(r.status).toBe(409);
    expect(r.body.error.datos.alerta).toBe('no_deseado');
    expect(r.body.error.mensaje).toContain('Daños en la habitación');
    const reserva = await e.recepcion('POST', '/reservas', { cliente_id: id, tipo_id: 1, fecha_entrada: '2026-12-05', fecha_salida: '2026-12-06', personas: 1 });
    expect(reserva.status).toBe(409);
    expect((await e.recepcion('POST', '/estadias', { ...datos, confirmar_no_deseado: true })).status).toBe(201);
  });

  it('solo el administrador quita la marca de no deseado', async () => {
    const e = await entorno();
    const id = await cliente(e, {});
    await e.ok(e.recepcion('PUT', `/clientes/${id}/no-deseado`, { marcar: true, motivo: 'Motivo' }));
    expect((await e.recepcion('PUT', `/clientes/${id}/no-deseado`, { marcar: false })).status).toBe(403);
    expect((await e.admin('PUT', `/clientes/${id}/no-deseado`, { marcar: false })).status).toBe(200);
  });

  it('no permite dos clientes con la misma cédula', async () => {
    const e = await entorno();
    await cliente(e, { documento: '4567890' });
    const r = await e.recepcion('POST', '/clientes', { nombre: 'Otra', documento: '4567890' });
    expect(r.status).toBe(409);
    expect(r.body.error.mensaje).toContain('Ana Benítez');
  });

  it('un niño menor de 5 años no paga ni ocupa cupo, y se valida con su fecha de nacimiento (RF-18)', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const madre = await cliente(e, { fecha_nacimiento: '1990-01-01' });
    const padre = await cliente(e, { nombre: 'Juan', documento: '111', fecha_nacimiento: '1988-01-01' });
    const nino = await cliente(e, { nombre: 'Tomás', fecha_nacimiento: '2023-03-03' });
    const { id } = await e.ok(
      e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: madre, acompanantes: [padre, nino], salida_prevista: '2026-12-02' }),
    );
    const d = await e.ok(e.recepcion('GET', `/estadias/${id}`));
    expect(d.personas).toEqual({ total: 3, pagan: 2 });
    expect(d.resumen.total).toBe(180000); // matrimonial para 2
    expect(d.huespedes.find((h: any) => h.nombre === 'Tomás').paga).toBe(false);
  });

  it('lista los cumpleaños de la semana (RF-14)', async () => {
    const e = await entorno('2026-12-01T08:00:00');
    await cliente(e, { nombre: 'Hoy', fecha_nacimiento: '1990-12-01' });
    await cliente(e, { nombre: 'Jueves', documento: '5', fecha_nacimiento: '1975-12-03' });
    await cliente(e, { nombre: 'Lejos', documento: '6', fecha_nacimiento: '1975-12-20' });
    const lista = await e.ok(e.recepcion('GET', '/clientes/cumpleanos'));
    expect(lista.map((c: any) => [c.nombre, c.es_hoy, c.cumple])).toEqual([
      ['Hoy', true, 36],
      ['Jueves', false, 51],
    ]);
  });

  it('guarda los vehículos del cliente y se pueden buscar por chapa (RF-15)', async () => {
    const e = await entorno();
    const id = await cliente(e, {});
    await e.ok(e.recepcion('POST', `/clientes/${id}/vehiculos`, { chapa: 'abc 123', modelo: 'Toyota Hilux', color: 'Blanco' }));
    const encontrados = await e.ok(e.recepcion('GET', '/clientes?q=ABC'));
    expect(encontrados.map((c: any) => c.id)).toEqual([id]);
  });
});

describe('reservas y disponibilidad', () => {
  it('no permite reservar una habitación ocupada o ya reservada en esas fechas (RF-20)', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    const a = await cliente(e, {});
    const b = await cliente(e, { nombre: 'Bruno', documento: '77' });
    const hab = e.habitacion('103');
    await e.ok(e.recepcion('POST', '/reservas', { cliente_id: a, habitacion_id: hab.id, fecha_entrada: '2026-12-10', fecha_salida: '2026-12-12', personas: 2 }));
    const choque = await e.recepcion('POST', '/reservas', { cliente_id: b, habitacion_id: hab.id, fecha_entrada: '2026-12-11', fecha_salida: '2026-12-13', personas: 2 });
    expect(choque.status).toBe(409);
    // el día de salida de uno puede entrar otro
    const seguida = await e.recepcion('POST', '/reservas', { cliente_id: b, habitacion_id: hab.id, fecha_entrada: '2026-12-12', fecha_salida: '2026-12-13', personas: 2 });
    expect(seguida.status).toBe(201);
  });

  it('las reservas por tipo descuentan cupo y no dejan sobrevender', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    const triple = e.habitacion('108').tipo_id; // hay 3 triples, una por piso
    const ids = await Promise.all([1, 2, 3, 4].map((n) => cliente(e, { nombre: `C${n}`, documento: `d${n}` })));
    const datos = { tipo_id: triple, fecha_entrada: '2026-12-10', fecha_salida: '2026-12-11', personas: 4 };
    for (const id of ids.slice(0, 3)) expect((await e.recepcion('POST', '/reservas', { ...datos, cliente_id: id })).status).toBe(201);
    expect((await e.recepcion('POST', '/reservas', { ...datos, cliente_id: ids[3] })).status).toBe(409);
    const disp = await e.ok(e.recepcion('GET', '/disponibilidad?desde=2026-12-10&hasta=2026-12-11'));
    expect(disp.tipos.find((t: any) => t.id === triple)).toMatchObject({ total: 3, disponibles: 0 });
  });

  it('respeta la capacidad máxima al reservar (RF-07)', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    const id = await cliente(e, {});
    const r = await e.recepcion('POST', '/reservas', { cliente_id: id, habitacion_id: e.habitacion('101').id, fecha_entrada: '2026-12-10', fecha_salida: '2026-12-11', personas: 2 });
    expect(r.status).toBe(400);
    expect(r.body.error.mensaje).toContain('hasta 1');
  });

  it('al cancelar se puede devolver la seña como egreso de caja', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    await abrirCaja(e, 0);
    const id = await cliente(e, {});
    const reserva = await e.ok(
      e.recepcion('POST', '/reservas', {
        cliente_id: id,
        tipo_id: 1,
        fecha_entrada: '2026-12-10',
        fecha_salida: '2026-12-11',
        personas: 1,
        sena: [{ forma_pago: 'efectivo', monto: 60000 }],
      }),
    );
    await e.ok(e.recepcion('POST', `/reservas/${reserva.id}/cancelar`, { motivo: 'Cambio de planes', devolver: { monto: 60000, forma_pago: 'efectivo' } }));
    const caja = (await e.ok(e.recepcion('GET', '/caja'))).abierta;
    expect(caja.arqueo.efectivo[0]).toMatchObject({ ingresos: 60000, egresos: 60000, esperado: 0 });
    expect((await e.ok(e.recepcion('GET', `/reservas/${reserva.id}`))).estado).toBe('cancelada');
  });

  it('el calendario muestra la reserva nueva y la ocupación por día (RF-21a, RF-21c)', async () => {
    const e = await entorno('2026-12-01T10:00:00');
    const id = await cliente(e, {});
    await e.ok(e.recepcion('POST', '/reservas', { cliente_id: id, habitacion_id: e.habitacion('103').id, fecha_entrada: '2026-12-03', fecha_salida: '2026-12-05', personas: 2 }));
    const cal = await e.ok(e.recepcion('GET', '/calendario?desde=2026-12-01&dias=7'));
    expect(cal.barras).toHaveLength(1);
    expect(cal.barras[0]).toMatchObject({ clase: 'reserva', desde: '2026-12-03', hasta: '2026-12-05', titulo: 'Ana Benítez' });
    expect(cal.ocupacion.find((o: any) => o.fecha === '2026-12-03')).toMatchObject({ ocupadas: 1, total: 24, porcentaje: 4, personas: 2 });
    expect(cal.ocupacion.find((o: any) => o.fecha === '2026-12-05').ocupadas).toBe(0);
  });
});

describe('estadía', () => {
  it('objetos entregados: avisa en la salida si falta devolver alguno (RF-26)', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    await abrirCaja(e);
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    const { id: objeto } = await e.ok(e.recepcion('POST', `/estadias/${id}/objetos`, { objeto: 'Control remoto del televisor' }));
    e.reloj.poner('2026-12-02T09:00:00');
    const pagos = [{ forma_pago: 'efectivo', monto: 150000 }];
    const aviso = await e.recepcion('POST', `/estadias/${id}/salida`, { pagos });
    expect(aviso.status).toBe(409);
    expect(aviso.body.error.datos).toMatchObject({ alerta: 'objetos_pendientes' });
    await e.ok(e.recepcion('PUT', `/estadias/${id}/objetos/${objeto}`, {}));
    expect((await e.recepcion('POST', `/estadias/${id}/salida`, { pagos })).status).toBe(200);
  });

  it('daños y pérdidas se suman a la cuenta y al historial (RF-27)', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    await e.ok(e.recepcion('POST', `/estadias/${id}/danos`, { descripcion: 'Toalla manchada', monto: 40000 }));
    expect((await e.ok(e.recepcion('GET', `/estadias/${id}`))).resumen.por_concepto.dano).toBe(40000);
    expect((await e.ok(e.recepcion('GET', `/clientes/${titular}`))).danos).toHaveLength(1);
  });

  it('un consumo pagado en el momento no queda pendiente para el check-out (RF-30)', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    await abrirCaja(e);
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    const agua = (await e.ok(e.recepcion('GET', '/productos'))).find((p: any) => p.nombre === 'Agua mineral 500 ml');
    const r = await e.ok(
      e.recepcion('POST', `/estadias/${id}/consumos`, { items: [{ producto_id: agua.id, cantidad: 2 }], pagos: [{ forma_pago: 'efectivo', monto: 20000 }] }),
    );
    expect(r).toMatchObject({ total: 10000, vuelto: 10000 });
    const d = await e.ok(e.recepcion('GET', `/estadias/${id}`));
    expect(d.resumen).toMatchObject({ total: 160000, pagado: 10000, saldo: 150000 });
    expect(d.cargos.find((c: any) => c.concepto === 'consumo').pagado_movimiento_id).toBeGreaterThan(0);
    // y descuenta del inventario
    const stock = e.db.get<{ n: number }>("SELECT SUM(CASE WHEN tipo = 'entrada' THEN cantidad ELSE -cantidad END) AS n FROM movimientos_stock WHERE articulo_id = ? AND anulado = 0", agua.articulo_id)!;
    expect(stock.n).toBe(46);
  });

  it('acepta una salida en el mismo minuto de la entrada: la pantalla envía la hora sin segundos', async () => {
    const e = await entorno('2026-12-01T15:00:45');
    await abrirCaja(e);
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    e.reloj.poner('2026-12-01T15:00:58');
    const previa = await e.recepcion('GET', `/estadias/${id}/salida?salida=2026-12-01T15:00`);
    expect(previa.status).toBe(200);
    expect(previa.body.recargo).toBeNull();
    const salida = await e.recepcion('POST', `/estadias/${id}/salida`, { salida: '2026-12-01T15:00', pagos: [{ forma_pago: 'efectivo', monto: 150000 }] });
    expect(salida.status).toBe(200);
  });

  it('rechaza una hora de salida futura o anterior a la entrada', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    e.reloj.poner('2026-12-01T18:00:00');
    expect((await e.recepcion('GET', `/estadias/${id}/salida?salida=2026-12-01T19:00`)).status).toBe(400);
    expect((await e.recepcion('GET', `/estadias/${id}/salida?salida=2026-12-01T14:00`)).status).toBe(400);
  });

  it('una persona no puede estar alojada en dos habitaciones a la vez', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    const r = await e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('104').id, titular_id: titular, salida_prevista: '2026-12-02' });
    expect(r.status).toBe(409);
    expect(r.body.error.mensaje).toContain('103');
  });

  it('una habitación en limpieza o fuera de servicio no se puede asignar', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    const hab = e.habitacion('103');
    await e.ok(e.recepcion('PUT', `/habitaciones/${hab.id}/estado`, { estado: 'limpieza' }));
    expect((await e.recepcion('POST', '/estadias', { habitacion_id: hab.id, titular_id: titular, salida_prevista: '2026-12-02' })).status).toBe(409);
    await e.ok(e.recepcion('PUT', `/habitaciones/${hab.id}/estado`, { estado: 'libre' }));
    expect((await e.recepcion('POST', '/estadias', { habitacion_id: hab.id, titular_id: titular, salida_prevista: '2026-12-02' })).status).toBe(201);
  });

  it('los registros no se borran: una estadía anulada queda guardada con su motivo (RNF-06)', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    expect((await e.recepcion('POST', `/estadias/${id}/anular`, { motivo: 'Cargada por error' })).status).toBe(403);
    await e.ok(e.admin('POST', `/estadias/${id}/anular`, { motivo: 'Cargada por error' }));
    const fila = e.db.get<{ estado: string; anulado_motivo: string }>('SELECT estado, anulado_motivo FROM estadias WHERE id = ?', id)!;
    expect(fila).toMatchObject({ estado: 'anulada', anulado_motivo: 'Cargada por error' });
    expect((await e.ok(e.recepcion('GET', '/tablero'))).habitaciones.find((h: any) => h.numero === '103').estado_visible).toBe('libre');
  });
});

describe('caja', () => {
  it('no permite dos cajas abiertas', async () => {
    const e = await entorno();
    await abrirCaja(e);
    expect((await e.recepcion('POST', '/caja/abrir', { iniciales: { PYG: 0 } })).status).toBe(409);
  });

  it('un movimiento anulado deja de contar y guarda quién lo anuló y por qué', async () => {
    const e = await entorno();
    await abrirCaja(e, 100000);
    const m = await e.ok(e.recepcion('POST', '/caja/movimientos', { tipo: 'egreso', concepto: 'otro', monto: 30000, descripcion: 'Compra de hielo' }));
    let caja = (await e.ok(e.recepcion('GET', '/caja'))).abierta;
    expect(caja.arqueo.efectivo[0].esperado).toBe(70000);
    await e.ok(e.recepcion('POST', `/caja/movimientos/${m.id}/anular`, { motivo: 'Monto mal cargado' }));
    caja = (await e.ok(e.recepcion('GET', '/caja'))).abierta;
    expect(caja.arqueo.efectivo[0].esperado).toBe(100000);
    expect(caja.movimientos.find((x: any) => x.id === m.id)).toMatchObject({ anulado: 1, anulado_motivo: 'Monto mal cargado' });
  });

  it('informa los cierres por turno y recepcionista (RF-36)', async () => {
    const e = await entorno('2026-12-01T08:00:00');
    await abrirCaja(e, 50000);
    await e.ok(e.recepcion('POST', '/caja/cerrar', { contado: { PYG: 50000 } }));
    const cierres = await e.ok(e.recepcion('GET', '/caja/cierres?desde=2026-12-01&hasta=2026-12-01'));
    expect(cierres).toHaveLength(1);
    expect(cierres[0]).toMatchObject({ turno_nombre: 'Mañana', usuario: 'Recepción', inicial: 50000, esperado: 50000, contado: 50000, diferencia: 0 });
  });
});

describe('facturación electrónica por proveedor (RF-40)', () => {
  async function estadiaLista(e: E) {
    await abrirCaja(e);
    const titular = await cliente(e, { documento: '80012345-6' });
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    e.reloj.poner('2026-12-02T09:00:00');
    return id as number;
  }
  const pagos = [{ forma_pago: 'efectivo', monto: 150000 }];

  it('sin proveedor emite un comprobante interno numerado', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const id = await estadiaLista(e);
    const r = await e.ok(e.recepcion('POST', `/estadias/${id}/salida`, { pagos }));
    expect(r.comprobante).toMatchObject({ tipo: 'interno', numero: '0000001', estado: 'emitido' });
  });

  it('con el simulador la factura sale aprobada, con CDC de 44 dígitos, QR y numeración de timbrado', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const config = await e.ok(e.admin('GET', '/config'));
    await e.ok(e.admin('PUT', '/config/facturacion', { ...config.facturacion, proveedor: 'simulador', timbrado: '12345678' }));
    const id = await estadiaLista(e);
    const r = await e.ok(e.recepcion('POST', `/estadias/${id}/salida`, { pagos }));
    expect(r.comprobante).toMatchObject({ tipo: 'factura', numero: '001-001-0000001', estado: 'aprobado' });
    const c = await e.ok(e.recepcion('GET', `/comprobantes/${r.comprobante.id}`));
    expect(c.cdc).toMatch(/^\d{44}$/);
    expect(c.qr).toContain(c.cdc);
    expect(c.documento.timbrado).toBe('12345678');
    expect(c.documento.totales).toMatchObject({ total: 150000, gravado_10: 150000, iva_10: 13636 });
    // la numeración avanza
    expect((await e.ok(e.admin('GET', '/config'))).facturacion.siguiente_numero).toBe(2);
  });

  it('si el proveedor no responde, el check-out queda hecho y la factura pendiente para reenviar', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const config = await e.ok(e.admin('GET', '/config'));
    await e.ok(e.admin('PUT', '/config/facturacion', { ...config.facturacion, proveedor: 'http', url: 'http://127.0.0.1:9/facturas' }));
    const id = await estadiaLista(e);
    const r = await e.ok(e.recepcion('POST', `/estadias/${id}/salida`, { pagos }));
    expect(r.comprobante).toMatchObject({ tipo: 'factura', estado: 'pendiente_envio' });
    const d = await e.ok(e.recepcion('GET', `/estadias/${id}`));
    expect(d.estadia.estado).toBe('finalizada');
    expect(d.resumen.saldo).toBe(0);
    // se puede reenviar sin volver a cobrar: al cambiar al simulador queda aprobada
    await e.ok(e.admin('PUT', '/config/facturacion', { ...config.facturacion, proveedor: 'simulador' }));
    const reenviada = await e.ok(e.recepcion('POST', `/comprobantes/${r.comprobante.id}/enviar`));
    expect(reenviada.estado).toBe('aprobado');
    expect((await e.ok(e.recepcion('GET', `/estadias/${id}`))).pagos).toHaveLength(1);
  });
});

describe('descuento para vendedores, aplicable a cualquier cliente (RF-12)', () => {
  const tipoVendedor = async (e: E) => (await e.ok(e.recepcion('GET', '/tipos-cliente'))).find((t: any) => t.nombre === 'Vendedor');
  const checkin = (e: E, quien: 'admin' | 'recepcion', titular: number, extra: Record<string, unknown> = {}) =>
    e[quien]('POST', '/estadias', { habitacion_id: e.habitacion('106').id, titular_id: titular, salida_prevista: '2026-12-03', ...extra });

  it('los datos iniciales traen solo el tipo Vendedor, con un monto por noche configurable', async () => {
    const e = await entorno();
    const tipos = await e.ok(e.recepcion('GET', '/tipos-cliente'));
    expect(tipos.map((t: any) => t.nombre)).toEqual(['Vendedor']);
    expect(tipos[0]).toMatchObject({ descuento_modo: 'monto', descuento_monto: 20000 });
    // el administrador cambia el monto sin tocar código
    await e.ok(e.admin('PUT', `/tipos-cliente/${tipos[0].id}`, { descuento_monto: 35000 }));
    expect((await tipoVendedor(e)).descuento_monto).toBe(35000);
    // y también puede pasarlo a porcentaje
    await e.ok(e.admin('PUT', `/tipos-cliente/${tipos[0].id}`, { descuento_modo: 'porcentaje', descuento_pct: 12.5 }));
    expect(await tipoVendedor(e)).toMatchObject({ descuento_modo: 'porcentaje', descuento_pct: 12.5 });
    expect((await e.recepcion('PUT', `/tipos-cliente/${tipos[0].id}`, { descuento_monto: 1 })).status).toBe(403);
  });

  it('un cliente marcado como vendedor recibe el descuento solo, en cada noche', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const vendedor = await tipoVendedor(e);
    const titular = await cliente(e, { tipo_cliente_id: vendedor.id });
    const { id } = await e.ok(checkin(e, 'recepcion', titular));
    const d = await e.ok(e.recepcion('GET', `/estadias/${id}`));
    expect(d.descuento).toEqual({ modo: 'monto', valor: 20000 });
    expect(d.estadia.descuento_motivo).toBe('Vendedor');
    // doble para 1 persona: 150.000 − 20.000 por noche, dos noches
    expect(d.cargos.map((c: any) => c.monto_final)).toEqual([130000, 130000]);
  });

  it('recepción puede aplicar el descuento configurado a cualquier cliente cuando hace falta', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const vendedor = await tipoVendedor(e);
    const titular = await cliente(e, {});
    const { id } = await e.ok(checkin(e, 'recepcion', titular, { descuento: { tipo_id: vendedor.id } }));
    expect((await e.ok(e.recepcion('GET', `/estadias/${id}`))).resumen.total).toBe(260000);
  });

  it('se puede hacer el check-in de un vendedor sin descuento', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const vendedor = await tipoVendedor(e);
    const titular = await cliente(e, { tipo_cliente_id: vendedor.id });
    const { id } = await e.ok(checkin(e, 'recepcion', titular, { descuento: null }));
    expect((await e.ok(e.recepcion('GET', `/estadias/${id}`))).resumen.total).toBe(300000);
  });

  it('un descuento fuera de la lista lo aplica solo el administrador, con motivo', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    const puntual = { modo: 'porcentaje', valor: 10, motivo: 'Convenio con la empresa' };
    expect((await checkin(e, 'recepcion', titular, { descuento: puntual })).status).toBe(403);
    expect((await checkin(e, 'admin', titular, { descuento: { ...puntual, motivo: '  ' } })).status).toBe(400);
    expect((await checkin(e, 'admin', titular, { descuento: { ...puntual, valor: 120 } })).status).toBe(400);
    const { id } = await e.ok(checkin(e, 'admin', titular, { descuento: puntual }));
    const d = await e.ok(e.recepcion('GET', `/estadias/${id}`));
    expect(d.descuento).toEqual({ modo: 'porcentaje', valor: 10 });
    expect(d.resumen.total).toBe(270000);
  });

  it('durante la estadía se puede aplicar o quitar; la cuenta se recalcula y queda auditado', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const vendedor = await tipoVendedor(e);
    const titular = await cliente(e, {});
    const { id } = await e.ok(checkin(e, 'recepcion', titular));
    expect((await e.ok(e.recepcion('GET', `/estadias/${id}`))).resumen.total).toBe(300000);

    await e.ok(e.recepcion('PUT', `/estadias/${id}/descuento`, { descuento: { tipo_id: vendedor.id } }));
    expect((await e.ok(e.recepcion('GET', `/estadias/${id}`))).resumen.total).toBe(260000);

    await e.ok(e.admin('PUT', `/estadias/${id}/descuento`, { descuento: { modo: 'monto', valor: 50000, motivo: 'Cliente de muchos años' } }));
    expect((await e.ok(e.recepcion('GET', `/estadias/${id}`))).resumen.total).toBe(200000);

    await e.ok(e.recepcion('PUT', `/estadias/${id}/descuento`, { descuento: null }));
    expect((await e.ok(e.recepcion('GET', `/estadias/${id}`))).resumen.total).toBe(300000);

    const registros = e.db.all<{ valor_anterior: string; valor_nuevo: string }>("SELECT valor_anterior, valor_nuevo FROM auditoria WHERE accion = 'descuento' ORDER BY id");
    expect(registros).toHaveLength(3);
    expect(JSON.parse(registros[1].valor_anterior).descuento).toBe('Gs. 20.000 por noche');
    expect(JSON.parse(registros[1].valor_nuevo)).toMatchObject({ descuento: 'Gs. 50.000 por noche', motivo: 'Cliente de muchos años' });
  });

  it('la cotización previa al check-in usa el mismo descuento', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const doble = e.habitacion('106').tipo_id;
    const base = `/tarifas/cotizar?tipo_id=${doble}&personas=2&desde=2026-12-01&hasta=2026-12-03`;
    expect((await e.ok(e.recepcion('GET', base))).total).toBe(400000);
    expect((await e.ok(e.recepcion('GET', `${base}&descuento_modo=monto&descuento_valor=20000`))).total).toBe(360000);
    expect((await e.ok(e.recepcion('GET', `${base}&descuento_modo=porcentaje&descuento_valor=10`))).total).toBe(360000);
  });
});

describe('retiro de caja para depósito bancario', () => {
  it('queda registrado, baja el efectivo esperado y no cuenta como egreso', async () => {
    const e = await entorno('2026-12-01T09:00:00');
    await abrirCaja(e, 800000);
    const retiro = await e.ok(e.recepcion('POST', '/caja/retiros', { monto: 500000, banco: 'Banco Continental, cuenta corriente', observacion: 'Lo lleva Carlos' }));
    expect(retiro).toMatchObject({ monto_gs: 500000, descripcion: 'Banco Continental, cuenta corriente · Lo lleva Carlos', referencia: null, usuario: 'Recepción', turno_nombre: 'Mañana' });

    const caja = (await e.ok(e.recepcion('GET', '/caja'))).abierta;
    expect(caja.arqueo.efectivo[0]).toMatchObject({ inicial: 800000, egresos: 500000, esperado: 300000 });
    expect(caja.arqueo).toMatchObject({ retiros_gs: 500000, egresos_gs: 0, neto_gs: 0 });

    const auditoria = e.db.get<{ descripcion: string }>("SELECT descripcion FROM auditoria WHERE accion = 'retiro_banco'")!;
    expect(auditoria.descripcion).toContain('Banco Continental');
  });

  it('no deja retirar más efectivo del que hay en la caja', async () => {
    const e = await entorno('2026-12-01T09:00:00');
    await abrirCaja(e, 100000);
    const r = await e.recepcion('POST', '/caja/retiros', { monto: 150000, banco: 'Banco' });
    expect(r.status).toBe(400);
    expect(r.body.error.mensaje).toContain('100.000');
    expect((await e.recepcion('POST', '/caja/retiros', { monto: 50000, banco: '  ' })).status).toBe(400);
  });

  it('exige caja abierta', async () => {
    const e = await entorno('2026-12-01T09:00:00');
    expect((await e.recepcion('POST', '/caja/retiros', { monto: 1000, banco: 'Banco' })).status).toBe(409);
  });

  it('la boleta se carga después, y el registro se consulta por fechas', async () => {
    const e = await entorno('2026-12-01T09:00:00');
    await abrirCaja(e, 900000);
    const a = await e.ok(e.recepcion('POST', '/caja/retiros', { monto: 300000, banco: 'Banco Itaú' }));
    e.reloj.poner('2026-12-01T11:00:00');
    await e.ok(e.recepcion('POST', '/caja/retiros', { monto: 200000, banco: 'Banco Itaú', boleta: '000-7781' }));
    const conBoleta = await e.ok(e.recepcion('PUT', `/caja/retiros/${a.id}/boleta`, { boleta: '000-7790' }));
    expect(conBoleta.referencia).toBe('000-7790');

    const registro = await e.ok(e.recepcion('GET', '/caja/retiros?desde=2026-12-01&hasta=2026-12-01'));
    expect(registro.total_gs).toBe(500000);
    expect(registro.retiros.map((r: any) => [r.monto_gs, r.referencia])).toEqual([
      [200000, '000-7781'],
      [300000, '000-7790'],
    ]);
    expect((await e.ok(e.recepcion('GET', '/caja/retiros?desde=2026-11-01&hasta=2026-11-30'))).retiros).toEqual([]);
  });

  it('el retiro para el banco solo se registra por su ruta, con el banco', async () => {
    const e = await entorno('2026-12-01T08:00:00');
    await abrirCaja(e, 500000);
    const generico = await e.recepcion('POST', '/caja/movimientos', { tipo: 'egreso', concepto: 'retiro', monto: 100000, descripcion: 'Al banco' });
    expect(generico.status).toBe(400);
  });

  it('un retiro anulado vuelve a contar como efectivo en caja y sale del total', async () => {
    const e = await entorno('2026-12-01T09:00:00');
    await abrirCaja(e, 400000);
    const retiro = await e.ok(e.recepcion('POST', '/caja/retiros', { monto: 300000, banco: 'Banco' }));
    await e.ok(e.recepcion('POST', `/caja/movimientos/${retiro.id}/anular`, { motivo: 'No se llegó a depositar' }));
    expect((await e.ok(e.recepcion('GET', '/caja'))).abierta.arqueo).toMatchObject({ retiros_gs: 0 });
    expect((await e.ok(e.recepcion('GET', '/caja'))).abierta.arqueo.efectivo[0].esperado).toBe(400000);
    expect((await e.ok(e.recepcion('GET', '/caja/retiros?desde=2026-12-01&hasta=2026-12-01'))).total_gs).toBe(0);
  });

  it('en el reporte de cierres va en su propia columna, separado de los egresos', async () => {
    const e = await entorno('2026-12-01T09:00:00');
    await abrirCaja(e, 600000);
    await e.ok(e.recepcion('POST', '/caja/movimientos', { tipo: 'egreso', concepto: 'otro', monto: 40000, descripcion: 'Compra de hielo' }));
    await e.ok(e.recepcion('POST', '/caja/retiros', { monto: 500000, banco: 'Banco' }));
    await e.ok(e.recepcion('POST', '/caja/cerrar', { contado: { PYG: 60000 } }));
    const [cierre] = await e.ok(e.recepcion('GET', '/caja/cierres?desde=2026-12-01&hasta=2026-12-01'));
    expect(cierre).toMatchObject({ egresos: 40000, retiros: 500000, esperado: 60000, diferencia: 0 });
  });

  it('no resta de la ganancia del día ni del mes', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    await abrirCaja(e, 100000);
    const titular = await cliente(e, {});
    const { id } = await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion('103').id, titular_id: titular, salida_prevista: '2026-12-02' }));
    e.reloj.poner('2026-12-02T09:00:00');
    await e.ok(e.recepcion('POST', `/estadias/${id}/salida`, { pagos: [{ forma_pago: 'efectivo', monto: 150000 }] }));
    const cifras = async () => {
      const r = await e.ok(e.admin('GET', '/reportes/resumen?desde=2026-12-01&hasta=2026-12-31'));
      return JSON.stringify(r.actual ?? r.periodo ?? r);
    };
    const antes = await cifras();
    await e.ok(e.recepcion('POST', '/caja/retiros', { monto: 200000, banco: 'Banco Continental' }));
    expect(await cifras()).toBe(antes);
    expect(antes).toContain('150000');
  });
});

describe('vehículo de la estadía: se carga después del check-in (RF-15)', () => {
  async function alojar(e: E, titular: number, habitacion = '103', extra: Record<string, unknown> = {}) {
    return (await e.ok(e.recepcion('POST', '/estadias', { habitacion_id: e.habitacion(habitacion).id, titular_id: titular, salida_prevista: '2026-12-03', ...extra }))).id as number;
  }
  const vehiculoDe = async (e: E, id: number) => (await e.ok(e.recepcion('GET', `/estadias/${id}`))).vehiculo;

  it('el check-in no pide vehículo y después se registra uno nuevo, que queda en la ficha del titular', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    const id = await alojar(e, titular);
    expect(await vehiculoDe(e, id)).toBeNull();

    await e.ok(e.recepcion('PUT', `/estadias/${id}/vehiculo`, { chapa: ' abcd 123 ', modelo: 'Toyota Hilux', color: 'Blanco' }));
    expect(await vehiculoDe(e, id)).toMatchObject({ chapa: 'ABCD 123', modelo: 'Toyota Hilux', color: 'Blanco' });

    const delCliente = await e.ok(e.recepcion('GET', `/clientes/${titular}/vehiculos`));
    expect(delCliente.map((v: any) => v.chapa)).toEqual(['ABCD 123']);
    // y sirve para encontrar al cliente por la chapa
    expect((await e.ok(e.recepcion('GET', '/clientes?q=ABCD'))).map((c: any) => c.id)).toEqual([titular]);
  });

  it('ofrece los vehículos ya registrados del titular y de sus acompañantes', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    const acompanante = await cliente(e, { nombre: 'Luis', apellido: 'Rojas', documento: '22' });
    const ajeno = await cliente(e, { nombre: 'Otro', documento: '33' });
    await e.ok(e.recepcion('POST', `/clientes/${titular}/vehiculos`, { chapa: 'AAA 111', modelo: 'Kia Picanto' }));
    await e.ok(e.recepcion('POST', `/clientes/${acompanante}/vehiculos`, { chapa: 'BBB 222' }));
    await e.ok(e.recepcion('POST', `/clientes/${ajeno}/vehiculos`, { chapa: 'CCC 333' }));
    const id = await alojar(e, titular, '106', { acompanantes: [acompanante] });

    const lista = await e.ok(e.recepcion('GET', `/estadias/${id}/vehiculos`));
    expect(lista.map((v: any) => [v.chapa, v.propietario, v.es_titular])).toEqual([
      ['AAA 111', 'Ana Benítez', 1],
      ['BBB 222', 'Luis Rojas', 0],
    ]);

    await e.ok(e.recepcion('PUT', `/estadias/${id}/vehiculo`, { vehiculo_id: lista[1].id }));
    expect(await vehiculoDe(e, id)).toMatchObject({ chapa: 'BBB 222' });
  });

  it('rechaza un vehículo que no es de ninguno de los huéspedes', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    const ajeno = await cliente(e, { nombre: 'Otro', documento: '33' });
    const { id: vehiculo } = await e.ok(e.recepcion('POST', `/clientes/${ajeno}/vehiculos`, { chapa: 'CCC 333' }));
    const id = await alojar(e, titular);

    const r = await e.recepcion('PUT', `/estadias/${id}/vehiculo`, { vehiculo_id: vehiculo });
    expect(r.status).toBe(400);
    expect(r.body.error.mensaje).toBe('El vehículo no pertenece a ninguno de los huéspedes');
    expect(await vehiculoDe(e, id)).toBeNull();
  });

  it('una chapa que el huésped ya tenía no se duplica: se usa la registrada y se completa lo que faltaba', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    const { id: registrado } = await e.ok(e.recepcion('POST', `/clientes/${titular}/vehiculos`, { chapa: 'AAA 111' }));
    const id = await alojar(e, titular);

    await e.ok(e.recepcion('PUT', `/estadias/${id}/vehiculo`, { chapa: 'aaa 111', color: 'Gris' }));
    expect(await vehiculoDe(e, id)).toMatchObject({ id: registrado, chapa: 'AAA 111', modelo: null, color: 'Gris' });
    expect(await e.ok(e.recepcion('GET', `/clientes/${titular}/vehiculos`))).toHaveLength(1);
  });

  it('se puede cambiar o quitar, y cada cambio queda en la auditoría', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    const titular = await cliente(e, {});
    const id = await alojar(e, titular);
    await e.ok(e.recepcion('PUT', `/estadias/${id}/vehiculo`, { chapa: 'AAA 111', modelo: 'Kia Picanto', color: 'Rojo' }));
    await e.ok(e.recepcion('PUT', `/estadias/${id}/vehiculo`, { chapa: 'BBB 222' }));
    await e.ok(e.recepcion('PUT', `/estadias/${id}/vehiculo`, { vehiculo_id: null }));
    expect(await vehiculoDe(e, id)).toBeNull();
    // quitarlo de la estadía no lo borra de la ficha del cliente
    expect(await e.ok(e.recepcion('GET', `/clientes/${titular}/vehiculos`))).toHaveLength(2);

    const registros = e.db
      .all<{ valor_anterior: string; valor_nuevo: string }>("SELECT valor_anterior, valor_nuevo FROM auditoria WHERE entidad = 'estadia' AND descripcion = 'Vehículo de la estadía' ORDER BY id")
      .map((r) => [JSON.parse(r.valor_anterior).vehiculo, JSON.parse(r.valor_nuevo).vehiculo]);
    expect(registros).toEqual([
      [null, 'AAA 111 · Kia Picanto · Rojo'],
      ['AAA 111 · Kia Picanto · Rojo', 'BBB 222'],
      ['BBB 222', null],
    ]);
  });

  it('exige una chapa o un vehículo elegido, y no se toca en una estadía cerrada', async () => {
    const e = await entorno('2026-12-01T15:00:00');
    await abrirCaja(e);
    const titular = await cliente(e, {});
    const id = await alojar(e, titular, '103', { salida_prevista: '2026-12-02' });

    const vacio = await e.recepcion('PUT', `/estadias/${id}/vehiculo`, { chapa: '  ' });
    expect(vacio.status).toBe(400);
    expect(vacio.body.error.mensaje).toBe('Ingrese el número de chapa o elija un vehículo');

    e.reloj.poner('2026-12-02T09:00:00');
    await e.ok(e.recepcion('POST', `/estadias/${id}/salida`, { pagos: [{ forma_pago: 'efectivo', monto: 150000 }] }));
    const cerrada = await e.recepcion('PUT', `/estadias/${id}/vehiculo`, { chapa: 'AAA 111' });
    expect(cerrada.status).toBe(409);
    expect(cerrada.body.error.mensaje).toBe('La estadía ya está cerrada');
  });
});
