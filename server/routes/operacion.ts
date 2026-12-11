import { Hono } from 'hono';
import { z } from 'zod';
import { FORMAS_PAGO } from '../../shared/tipos';
import { ctxDe, idDe, leer, validar, type Entorno } from '../nucleo/contexto';
import { invalido } from '../nucleo/errores';
import * as caja from '../services/caja';
import * as clientes from '../services/clientes';
import * as comprobantes from '../services/comprobantes';
import * as estadias from '../services/estadias';
import * as reservas from '../services/reservas';
import { calendario, cambiarEstadoHabitacion, tablero } from '../services/tablero';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');
const fechaHora = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/, 'Fecha y hora inválidas');
const opcional = z.string().nullish();
const formaPago = z.enum(FORMAS_PAGO as [string, ...string[]]) as z.ZodType<(typeof FORMAS_PAGO)[number]>;
const pago = z.object({
  forma_pago: formaPago,
  moneda: z.string().optional(),
  monto: z.number().positive('El monto debe ser mayor a cero'),
  referencia: opcional,
});
const motivo = z.object({ motivo: z.string().trim().min(1, 'Indique el motivo') });
const descuento = z.union([
  z.object({ tipo_id: z.number().int() }),
  z.object({ modo: z.enum(['porcentaje', 'monto']), valor: z.number().positive('El descuento debe ser mayor a cero'), motivo: z.string().trim().min(1, 'Indique el motivo del descuento') }),
  z.null(),
]);

const datosCliente = z.object({
  nombre: z.string().trim().min(1, 'Ingrese el nombre'),
  apellido: z.string().optional(),
  documento: opcional,
  telefono: opcional,
  fecha_nacimiento: fecha.nullish().or(z.literal('')),
  email: opcional,
  ruc: opcional,
  razon_social: opcional,
  tipo_cliente_id: z.number().int().nullish(),
  observaciones: opcional,
});

const datosReserva = z.object({
  tipo_id: z.number().int().nullish(),
  habitacion_id: z.number().int().nullish(),
  fecha_entrada: fecha,
  fecha_salida: fecha,
  personas: z.number().int().min(1),
  ninos: z.number().int().min(0).default(0),
  con_desayuno: z.boolean().default(false),
  observaciones: opcional,
});

export function rutasOperacion() {
  const r = new Hono<Entorno>();

  // ───────────── Tablero y calendario
  r.get('/tablero', (c) => c.json(tablero(ctxDe(c))));

  r.put('/habitaciones/:id/estado', async (c) => {
    const d = await leer(c, z.object({ estado: z.enum(['libre', 'limpieza', 'fuera_servicio']), nota: opcional }));
    cambiarEstadoHabitacion(ctxDe(c), idDe(c), d.estado, d.nota ?? null);
    return c.json({ ok: true });
  });

  r.get('/calendario', (c) => {
    const ctx = ctxDe(c);
    const q = validar(z.object({ desde: fecha.optional(), dias: z.coerce.number().int().min(7).max(62).default(21) }), c.req.query());
    return c.json(calendario(ctx, q.desde ?? ctx.hoy(), q.dias));
  });

  // ───────────── Clientes (RF-13 a RF-18)
  r.get('/clientes', (c) => c.json(clientes.buscarClientes(ctxDe(c), c.req.query('q') ?? '')));
  r.get('/clientes/cumpleanos', (c) => c.json(clientes.cumpleanos(ctxDe(c), Number(c.req.query('dias') ?? 7))));
  r.post('/clientes', async (c) => {
    const ctx = ctxDe(c);
    const id = clientes.crearCliente(ctx, await leer(c, datosCliente));
    return c.json(clientes.obtenerCliente(ctx, id), 201);
  });
  r.get('/clientes/:id', (c) => c.json(clientes.historialCliente(ctxDe(c), idDe(c))));
  r.put('/clientes/:id', async (c) => {
    const ctx = ctxDe(c);
    clientes.editarCliente(ctx, idDe(c), await leer(c, datosCliente));
    return c.json(clientes.obtenerCliente(ctx, idDe(c)));
  });
  r.put('/clientes/:id/no-deseado', async (c) => {
    const d = await leer(c, z.object({ marcar: z.boolean(), motivo: opcional }));
    clientes.marcarNoDeseado(ctxDe(c), idDe(c), d.marcar, d.motivo ?? null);
    return c.json({ ok: true });
  });
  r.get('/clientes/:id/acompanantes', (c) => c.json(clientes.acompanantesFrecuentes(ctxDe(c), idDe(c))));
  r.get('/clientes/:id/vehiculos', (c) => c.json(clientes.listarVehiculos(ctxDe(c), idDe(c))));
  const vehiculo = z.object({ chapa: z.string().trim().min(1, 'Ingrese la chapa'), modelo: opcional, color: opcional });
  r.post('/clientes/:id/vehiculos', async (c) => {
    const ctx = ctxDe(c);
    const id = clientes.guardarVehiculo(ctx, idDe(c), await leer(c, vehiculo));
    return c.json(ctx.db.get('SELECT * FROM vehiculos WHERE id = ?', id), 201);
  });
  r.put('/clientes/:id/vehiculos/:vid', async (c) => {
    clientes.guardarVehiculo(ctxDe(c), idDe(c), await leer(c, vehiculo), idDe(c, 'vid'));
    return c.json({ ok: true });
  });
  r.delete('/clientes/:id/vehiculos/:vid', (c) => {
    clientes.anularVehiculo(ctxDe(c), idDe(c), idDe(c, 'vid'));
    return c.json({ ok: true });
  });
  r.post('/clientes/:id/notas', async (c) => {
    const d = await leer(c, z.object({ texto: z.string().trim().min(1, 'Escriba la observación'), estadia_id: z.number().int().nullish() }));
    return c.json({ id: clientes.agregarNota(ctxDe(c), idDe(c), d.texto, d.estadia_id) }, 201);
  });

  // ───────────── Reservas (RF-19 a RF-21)
  r.get('/disponibilidad', (c) => {
    const q = validar(z.object({ desde: fecha, hasta: fecha, ignorar_reserva: z.coerce.number().int().optional() }), c.req.query());
    return c.json(reservas.disponibilidad(ctxDe(c), q.desde, q.hasta, q.ignorar_reserva));
  });
  r.get('/reservas', (c) => c.json(reservas.listarReservas(ctxDe(c), c.req.query())));
  r.post('/reservas', async (c) => {
    const ctx = ctxDe(c);
    const d = await leer(
      c,
      datosReserva.extend({ cliente_id: z.number().int(), confirmar_no_deseado: z.boolean().optional(), sena: z.array(pago).optional() }),
    );
    return c.json(reservas.obtenerReserva(ctx, reservas.crearReserva(ctx, d)), 201);
  });
  r.get('/reservas/:id', (c) => c.json(reservas.obtenerReserva(ctxDe(c), idDe(c))));
  r.put('/reservas/:id', async (c) => {
    const ctx = ctxDe(c);
    reservas.editarReserva(ctx, idDe(c), await leer(c, datosReserva));
    return c.json(reservas.obtenerReserva(ctx, idDe(c)));
  });
  r.post('/reservas/:id/sena', async (c) => {
    const ctx = ctxDe(c);
    const d = await leer(c, z.object({ pagos: z.array(pago).min(1) }));
    reservas.agregarSena(ctx, idDe(c), d.pagos);
    return c.json(reservas.obtenerReserva(ctx, idDe(c)));
  });
  r.post('/reservas/:id/cancelar', async (c) => {
    const d = await leer(
      c,
      motivo.extend({
        no_show: z.boolean().optional(),
        devolver: z.object({ monto: z.number().min(0), forma_pago: formaPago }).nullish(),
      }),
    );
    reservas.cancelarReserva(ctxDe(c), idDe(c), d);
    return c.json({ ok: true });
  });

  // ───────────── Estadías (RF-22 a RF-30, RF-37 a RF-39)
  r.get('/estadias', (c) => c.json(estadias.listarEstadias(ctxDe(c), c.req.query())));
  r.post('/estadias', async (c) => {
    const ctx = ctxDe(c);
    const d = await leer(
      c,
      z.object({
        reserva_id: z.number().int().nullish(),
        habitacion_id: z.number().int(),
        titular_id: z.number().int(),
        acompanantes: z.array(z.number().int()).default([]),
        vehiculo_id: z.number().int().nullish(),
        salida_prevista: fecha,
        desayuno: z.boolean().default(false),
        observaciones: opcional,
        confirmar_no_deseado: z.boolean().optional(),
        descuento: descuento.optional(),
      }),
    );
    return c.json({ id: estadias.checkin(ctx, d) }, 201);
  });
  r.get('/estadias/:id', (c) => c.json(estadias.detalleEstadia(ctxDe(c), idDe(c))));

  r.post('/estadias/:id/huespedes', async (c) => {
    const d = await leer(c, z.object({ cliente_id: z.number().int(), confirmar_no_deseado: z.boolean().optional() }));
    estadias.agregarHuesped(ctxDe(c), idDe(c), d.cliente_id, d.confirmar_no_deseado);
    return c.json({ ok: true }, 201);
  });
  r.delete('/estadias/:id/huespedes/:hid', (c) => {
    estadias.retirarHuesped(ctxDe(c), idDe(c), idDe(c, 'hid'));
    return c.json({ ok: true });
  });
  r.post('/estadias/:id/habitacion', async (c) => {
    const d = await leer(c, z.object({ habitacion_id: z.number().int(), motivo: opcional }));
    estadias.cambiarHabitacion(ctxDe(c), idDe(c), d.habitacion_id, d.motivo ?? null);
    return c.json({ ok: true });
  });
  r.put('/estadias/:id/salida-prevista', async (c) => {
    const d = await leer(c, z.object({ fecha }));
    estadias.cambiarSalidaPrevista(ctxDe(c), idDe(c), d.fecha);
    return c.json({ ok: true });
  });
  r.put('/estadias/:id/descuento', async (c) => {
    const d = await leer(c, z.object({ descuento }));
    estadias.cambiarDescuento(ctxDe(c), idDe(c), d.descuento);
    return c.json({ ok: true });
  });
  r.get('/estadias/:id/vehiculos', (c) => c.json(estadias.vehiculosDeEstadia(ctxDe(c), idDe(c))));
  r.put('/estadias/:id/vehiculo', async (c) => {
    const d = await leer(c, z.object({ vehiculo_id: z.number().int().nullish(), chapa: opcional, modelo: opcional, color: opcional }));
    estadias.cambiarVehiculo(ctxDe(c), idDe(c), d);
    return c.json({ ok: true });
  });
  r.put('/estadias/:id/desayunos', async (c) => {
    const d = await leer(c, z.object({ dias: z.array(z.object({ fecha, cantidad: z.number().int().min(0) })) }));
    estadias.guardarDesayunos(ctxDe(c), idDe(c), d.dias);
    return c.json({ ok: true });
  });
  r.post('/estadias/:id/objetos', async (c) => {
    const d = await leer(c, z.object({ objeto: z.string().trim().min(1), cantidad: z.number().int().min(1).default(1), observacion: opcional }));
    return c.json({ id: estadias.entregarObjeto(ctxDe(c), idDe(c), d.objeto, d.cantidad, d.observacion) }, 201);
  });
  r.put('/estadias/:id/objetos/:oid', async (c) => {
    const d = await leer(c, z.object({ devuelto: z.number().int().min(0).optional() }));
    estadias.devolverObjeto(ctxDe(c), idDe(c), idDe(c, 'oid'), d.devuelto);
    return c.json({ ok: true });
  });
  r.post('/estadias/:id/danos', async (c) => {
    const d = await leer(c, z.object({ descripcion: z.string().trim().min(1, 'Describa el daño'), monto: z.number().int().positive() }));
    return c.json({ id: estadias.registrarDano(ctxDe(c), idDe(c), d.descripcion, d.monto) }, 201);
  });
  r.post('/estadias/:id/consumos', async (c) => {
    const d = await leer(
      c,
      z.object({
        items: z.array(z.object({ producto_id: z.number().int(), cantidad: z.number().positive() })).min(1, 'Agregue al menos un producto'),
        pagos: z.array(pago).optional(),
      }),
    );
    return c.json(estadias.agregarConsumos(ctxDe(c), idDe(c), d.items, d.pagos), 201);
  });
  r.post('/estadias/:id/ajustes', async (c) => {
    const d = await leer(c, motivo.extend({ monto: z.number().int() }));
    return c.json({ id: estadias.agregarAjuste(ctxDe(c), idDe(c), d.monto, d.motivo) }, 201);
  });
  r.put('/cargos/:id', async (c) => {
    const d = await leer(c, motivo.extend({ monto_final: z.number().int().min(0) }));
    estadias.ajustarCargo(ctxDe(c), idDe(c), d.monto_final, d.motivo);
    return c.json({ ok: true });
  });
  r.post('/cargos/:id/anular', async (c) => {
    estadias.anularCargo(ctxDe(c), idDe(c), (await leer(c, motivo)).motivo);
    return c.json({ ok: true });
  });
  r.post('/estadias/:id/pagos', async (c) => {
    const d = await leer(c, z.object({ pagos: z.array(pago).min(1, 'Ingrese al menos un pago') }));
    return c.json(estadias.cobrarEstadia(ctxDe(c), idDe(c), d.pagos), 201);
  });
  r.get('/estadias/:id/salida', (c) => {
    const salida = c.req.query('salida');
    if (salida) validar(fechaHora, salida);
    return c.json(estadias.previsualizarSalida(ctxDe(c), idDe(c), salida));
  });
  r.post('/estadias/:id/salida', async (c) => {
    const ctx = ctxDe(c);
    const d = await leer(
      c,
      z.object({
        salida: fechaHora.nullish(),
        pagos: z.array(pago).default([]),
        ajustes: z
          .array(z.object({ cargo_id: z.number().int().optional(), clave: z.string().optional(), monto_final: z.number().int().min(0), motivo: z.string().trim().min(1) }))
          .optional(),
        devolucion: z.object({ forma_pago: formaPago }).nullish(),
        confirmar_objetos: z.boolean().optional(),
        receptor: z.object({ nombre: opcional, documento: opcional }).nullish(),
      }),
    );
    const resultado = estadias.checkout(ctx, idDe(c), d);
    // el envío al proveedor ocurre fuera de la transacción: si falla, el check-out ya quedó registrado
    const comprobante = await comprobantes.enviarComprobante(ctx, resultado.comprobante_id);
    return c.json({ ...resultado, comprobante: { id: comprobante.id, tipo: comprobante.tipo, numero: comprobante.numero, estado: comprobante.estado } });
  });
  r.post('/estadias/:id/anular', async (c) => {
    estadias.anularEstadia(ctxDe(c), idDe(c), (await leer(c, motivo)).motivo);
    return c.json({ ok: true });
  });

  // ───────────── Comprobantes
  r.get('/comprobantes', (c) => {
    const ctx = ctxDe(c);
    const q = validar(z.object({ desde: fecha.optional(), hasta: fecha.optional() }), c.req.query());
    return c.json(comprobantes.listarComprobantes(ctx, { desde: q.desde ?? ctx.hoy(), hasta: q.hasta ?? ctx.hoy() }));
  });
  r.get('/comprobantes/:id', (c) => c.json(comprobantes.obtenerComprobante(ctxDe(c), idDe(c))));
  r.post('/comprobantes/:id/enviar', async (c) => c.json(await comprobantes.enviarComprobante(ctxDe(c), idDe(c))));

  // ───────────── Caja (RF-32 a RF-36)
  r.get('/caja', (c) => {
    const ctx = ctxDe(c);
    const abierta = ctx.caja();
    return c.json({
      abierta: abierta ? caja.detalleCaja(ctx, abierta.id) : null,
      turno_sugerido: caja.turnoActual(ctx) ?? null,
      ultima: ctx.db.get(
        `SELECT c.id, c.turno_nombre, c.cerrada_en, u.nombre AS usuario, a.contado
         FROM cajas c JOIN usuarios u ON u.id = c.usuario_id
         LEFT JOIN caja_arqueos a ON a.caja_id = c.id AND a.moneda = 'PYG'
         WHERE c.cerrada_en IS NOT NULL ORDER BY c.id DESC LIMIT 1`,
      ) ?? null,
    });
  });
  r.post('/caja/abrir', async (c) => {
    const ctx = ctxDe(c);
    const d = await leer(
      c,
      z.object({
        turno_id: z.number().int().nullish(),
        iniciales: z.record(z.string(), z.number().min(0)).default({}),
        observaciones: opcional,
      }),
    );
    return c.json(caja.detalleCaja(ctx, caja.abrirCaja(ctx, d)), 201);
  });
  r.post('/caja/cerrar', async (c) => {
    const d = await leer(c, z.object({ contado: z.record(z.string(), z.number().min(0)), observaciones: opcional }));
    return c.json(caja.cerrarCaja(ctxDe(c), d));
  });
  r.post('/caja/movimientos', async (c) => {
    const d = await leer(
      c,
      z.object({
        tipo: z.enum(['ingreso', 'egreso']),
        // el retiro para el banco tiene su propia ruta (/caja/retiros), que exige el banco y deja el registro
        concepto: z.enum(['aporte', 'otro']),
        forma_pago: formaPago.default('efectivo'),
        moneda: z.string().optional(),
        monto: z.number().positive('El monto debe ser mayor a cero'),
        descripcion: z.string().trim().min(1, 'Describa el movimiento'),
      }),
    );
    if (d.concepto === 'aporte' && d.tipo !== 'ingreso') throw invalido('Un ingreso a caja es un ingreso');
    return c.json(caja.registrarMovimiento(ctxDe(c), d), 201);
  });
  // Retiro de efectivo para depositar en el banco: queda registrado y no cuenta como gasto
  r.get('/caja/retiros', (c) => {
    const q = validar(z.object({ desde: fecha, hasta: fecha }), c.req.query());
    return c.json(caja.listarRetiros(ctxDe(c), q));
  });
  r.post('/caja/retiros', async (c) => {
    const d = await leer(
      c,
      z.object({
        monto: z.number().positive('El monto debe ser mayor a cero'),
        moneda: z.string().optional(),
        banco: z.string().trim().min(1, 'Indique el banco o la cuenta'),
        boleta: opcional,
        observacion: opcional,
      }),
    );
    return c.json(caja.retirarParaBanco(ctxDe(c), d), 201);
  });
  r.get('/caja/retiros/:id', (c) => c.json(caja.obtenerRetiro(ctxDe(c), idDe(c))));
  r.put('/caja/retiros/:id/boleta', async (c) => {
    const d = await leer(c, z.object({ boleta: z.string().trim().min(1, 'Ingrese el número de boleta') }));
    return c.json(caja.cargarBoleta(ctxDe(c), idDe(c), d.boleta));
  });
  r.post('/caja/movimientos/:id/anular', async (c) => {
    caja.anularMovimiento(ctxDe(c), idDe(c), (await leer(c, motivo)).motivo);
    return c.json({ ok: true });
  });
  r.get('/caja/cierres', (c) => {
    const ctx = ctxDe(c);
    const q = validar(z.object({ desde: fecha, hasta: fecha, usuario_id: z.coerce.number().int().optional() }), c.req.query());
    return c.json(caja.listarCierres(ctx, q));
  });
  r.get('/caja/:id', (c) => c.json(caja.detalleCaja(ctxDe(c), idDe(c))));

  return r;
}
