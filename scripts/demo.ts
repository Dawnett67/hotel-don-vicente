/**
 * Carga datos de demostración: unos 14 meses de operación simulada hasta el momento actual.
 * Sirve para probar el sistema y ver los reportes con contenido. No se usa en la instalación real.
 *
 *   npm run demo            crea datos/hotel.db con la demostración (falla si ya tiene estadías)
 *   HOTEL_DB=otra.db npm run demo
 *   REINICIAR=1 npm run demo   borra la base indicada y la genera de nuevo
 */
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { FormaPago, Usuario } from '../shared/tipos';
import { abrirBase } from '../server/db/conexion';
import { sembrar } from '../server/db/semilla';
import { rangoFechas, sumarDias } from '../server/domain/fechas';
import { Ctx } from '../server/nucleo/contexto';
import { hashPassword } from '../server/nucleo/password';
import { deIso, fechaLocal, isoLocal, relojFijo } from '../server/nucleo/reloj';
import * as caja from '../server/services/caja';
import * as clientes from '../server/services/clientes';
import * as estadias from '../server/services/estadias';
import * as gastos from '../server/services/gastos';
import * as inventario from '../server/services/inventario';
import * as reservas from '../server/services/reservas';
import { cambiarEstadoHabitacion } from '../server/services/tablero';

const DIAS = 430;

// Generador determinista: la demostración sale igual cada vez
let semilla = 20261201;
function azar(): number {
  semilla |= 0;
  semilla = (semilla + 0x6d2b79f5) | 0;
  let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const entre = (min: number, max: number) => Math.floor(azar() * (max - min + 1)) + min;
const elegir = <T>(lista: T[]): T => lista[Math.floor(azar() * lista.length)];
const pesos = <T>(opciones: [T, number][]): T => {
  let r = azar() * opciones.reduce((s, [, p]) => s + p, 0);
  for (const [valor, peso] of opciones) {
    r -= peso;
    if (r <= 0) return valor;
  }
  return opciones[0][0];
};
const dd = (n: number) => String(n).padStart(2, '0');
const horaAzar = (desde: number, hasta: number) => `${dd(entre(desde, hasta))}:${dd(entre(0, 59))}`;

const NOMBRES = ['María', 'José', 'Juan', 'Ana', 'Luis', 'Carlos', 'Rosa', 'Lucía', 'Diego', 'Sofía', 'Miguel', 'Carmen', 'Pedro', 'Laura', 'Jorge', 'Gabriela', 'Ricardo', 'Patricia', 'Fernando', 'Verónica', 'Derlis', 'Liz', 'Hugo', 'Nilda', 'Rubén', 'Mirta', 'Óscar', 'Celeste', 'Arnaldo', 'Zulma', 'Blas', 'Elena', 'Marcos', 'Noelia', 'Víctor', 'Sandra'];
const APELLIDOS = ['Benítez', 'González', 'Martínez', 'López', 'Giménez', 'Vera', 'Duarte', 'Villalba', 'Fernández', 'Ramírez', 'Acosta', 'Rojas', 'Cáceres', 'Ortiz', 'Núñez', 'Ayala', 'Báez', 'Bogado', 'Cardozo', 'Cabrera', 'Franco', 'Galeano', 'Insfrán', 'Mendoza', 'Paredes', 'Riveros', 'Sosa', 'Torres', 'Valdez', 'Zárate'];
const VEHICULOS: [string, string][] = [['Toyota Hilux', 'Blanco'], ['Kia Picanto', 'Rojo'], ['Toyota Vitz', 'Gris'], ['Hyundai Tucson', 'Negro'], ['Chevrolet Onix', 'Plata'], ['Nissan Frontier', 'Azul'], ['Volkswagen Gol', 'Blanco'], ['Toyota Allion', 'Gris']];

const ruta = resolve(process.env.HOTEL_DB ?? 'datos/hotel.db');
mkdirSync(dirname(ruta), { recursive: true });
if (process.env.REINICIAR === '1') for (const sufijo of ['', '-wal', '-shm']) rmSync(ruta + sufijo, { force: true });
const db = abrirBase(ruta);

const ahoraReal = new Date();
const hoyReal = fechaLocal(ahoraReal);
const horaReal = isoLocal(ahoraReal).slice(11, 16);
const inicio = sumarDias(hoyReal, -DIAS);

sembrar(db, deIso(`${inicio}T05:00:00`));
if ((db.get<{ n: number }>('SELECT COUNT(*) AS n FROM estadias')?.n ?? 0) > 0) {
  console.error('La base ya tiene estadías. La demostración solo se carga sobre una base nueva.');
  process.exit(1);
}

const reloj = relojFijo(`${inicio}T05:00:00`);
const usuario = (nombre: string) => db.get<Usuario>('SELECT id, usuario, nombre, rol, activo FROM usuarios WHERE usuario = ?', nombre)!;
for (const [u, nombre] of [['maria', 'María Benítez'], ['carlos', 'Carlos Giménez'], ['lucia', 'Lucía Duarte']]) {
  db.insertar('usuarios', { usuario: u, nombre, rol: 'recepcionista', password_hash: hashPassword('recepcion123'), creado_en: `${inicio}T05:00:00` });
}
const admin = new Ctx(db, reloj, usuario('admin'));
const turnos = [new Ctx(db, reloj, usuario('maria')), new Ctx(db, reloj, usuario('carlos')), new Ctx(db, reloj, usuario('lucia'))];
let ctx = turnos[0];

// Cotizaciones mensuales con una variación leve
for (const fecha of rangoFechas(inicio, sumarDias(hoyReal, 1))) {
  if (fecha !== inicio && fecha.slice(8) !== '01' && fecha !== hoyReal) continue;
  for (const [moneda, base] of [['USD', 7300], ['BRL', 1300], ['ARS', 5]] as const) {
    const valor = moneda === 'ARS' ? base + entre(0, 1) : Math.round(base * (0.97 + azar() * 0.06));
    db.run(
      'INSERT INTO cotizaciones (moneda, fecha, valor, creado_en) VALUES (?, ?, ?, ?) ON CONFLICT(moneda, fecha) DO UPDATE SET valor = excluded.valor',
      moneda,
      fecha,
      valor,
      `${fecha}T06:05:00`,
    );
  }
}

const tiposCliente = db.all<{ id: number; nombre: string }>('SELECT id, nombre FROM tipos_cliente');
const tipoCliente = (nombre: string) => tiposCliente.find((t) => t.nombre === nombre)!.id;
const productos = db.all<{ id: number }>('SELECT id FROM productos');
const habitaciones = db.all<{ id: number; numero: string; tipo_id: number; capacidad_max: number }>('SELECT id, numero, tipo_id, capacidad_max FROM habitaciones');
const idsClientes: number[] = [];
let documento = 1_200_000;

function nuevoCliente(opciones: { nino?: boolean } = {}): number {
  // los niños nacen antes del año simulado, para que la fecha nunca sea futura
  const anioActual = Number(ctx.hoy().slice(0, 4));
  const anio = opciones.nino ? entre(anioActual - 9, anioActual - 1) : entre(1956, 2004);
  // uno de cada diez clientes es vendedor, con su descuento configurado
  const tipo = opciones.nino ? null : pesos<number | null>([[null, 90], [tipoCliente('Vendedor'), 10]]);
  const id = clientes.crearCliente(ctx, {
    nombre: elegir(NOMBRES),
    apellido: `${elegir(APELLIDOS)}${azar() < 0.25 ? ` ${elegir(APELLIDOS)}` : ''}`,
    documento: opciones.nino && azar() < 0.6 ? null : String((documento += entre(3, 4000))),
    telefono: opciones.nino ? null : `09${entre(61, 99)} ${entre(100, 999)} ${entre(100, 999)}`,
    fecha_nacimiento: `${anio}-${dd(entre(1, 12))}-${dd(entre(1, 28))}`,
    tipo_cliente_id: tipo,
  });
  if (!opciones.nino) {
    idsClientes.push(id);
    if (azar() < 0.45) {
      const [modelo, color] = elegir(VEHICULOS);
      clientes.guardarVehiculo(ctx, id, { chapa: `${String.fromCharCode(65 + entre(0, 25))}${String.fromCharCode(65 + entre(0, 25))}${String.fromCharCode(65 + entre(0, 25))}${String.fromCharCode(65 + entre(0, 25))} ${entre(100, 999)}`, modelo, color });
    }
  }
  return id;
}

const alojados = () =>
  new Set(
    db
      .all<{ cliente_id: number }>("SELECT eh.cliente_id FROM estadia_huespedes eh JOIN estadias e ON e.id = eh.estadia_id WHERE e.estado = 'activa' AND eh.hasta IS NULL AND eh.anulado = 0")
      .map((x) => x.cliente_id),
  );
const conReserva = () => new Set(db.all<{ cliente_id: number }>("SELECT cliente_id FROM reservas WHERE estado = 'pendiente'").map((x) => x.cliente_id));

function titularLibre(): number {
  if (idsClientes.length > 30 && azar() < 0.45) {
    const ocupados = alojados();
    const reservados = conReserva();
    for (let i = 0; i < 12; i++) {
      const id = elegir(idsClientes);
      if (!ocupados.has(id) && !reservados.has(id)) return id;
    }
  }
  return nuevoCliente();
}

function pagoPara(saldo: number): estadias.PagoEntrada[] {
  const forma = pesos<FormaPago | 'mixto' | 'usd'>([['efectivo', 50], ['transferencia', 20], ['qr', 12], ['tarjeta', 8], ['mixto', 6], ['usd', 4]]);
  if (forma === 'mixto' && saldo > 100000) {
    const parte = Math.round((saldo * (0.3 + azar() * 0.4)) / 10000) * 10000;
    return [
      { forma_pago: 'efectivo', monto: parte },
      { forma_pago: elegir<FormaPago>(['transferencia', 'qr', 'tarjeta']), monto: saldo - parte, referencia: `OP-${entre(10000, 99999)}` },
    ];
  }
  if (forma === 'usd') {
    const cotizacion = db.get<{ valor: number }>("SELECT valor FROM cotizaciones WHERE moneda = 'USD' AND fecha <= ? ORDER BY fecha DESC LIMIT 1", ctx.hoy())!.valor;
    return [{ forma_pago: 'efectivo', moneda: 'USD', monto: Math.ceil(saldo / cotizacion / 5) * 5 }];
  }
  const f = forma === 'mixto' ? 'efectivo' : forma;
  return [{ forma_pago: f, monto: saldo, referencia: f === 'efectivo' ? null : `OP-${entre(10000, 99999)}` }];
}

function hacerCheckin(fecha: string, reserva?: { id: number; cliente_id: number; habitacion_id: number | null; tipo_id: number; fecha_salida: string; personas: number }) {
  const noches = reserva ? 0 : pesos([[1, 55], [2, 25], [3, 12], [entre(4, 6), 8]]);
  const salida = reserva && reserva.fecha_salida > fecha ? reserva.fecha_salida : sumarDias(fecha, noches || 1);
  const libres = db
    .all<{ id: number; tipo_id: number; capacidad_max: number }>(
      `SELECT h.id, h.tipo_id, h.capacidad_max FROM habitaciones h
       WHERE h.estado = 'libre' AND h.activo = 1 AND NOT EXISTS (SELECT 1 FROM estadias e WHERE e.habitacion_id = h.id AND e.estado = 'activa')`,
    )
    .filter((h) => (reserva ? (reserva.habitacion_id ? h.id === reserva.habitacion_id : h.tipo_id === reserva.tipo_id) : true));
  for (const h of libres.sort(() => azar() - 0.5)) {
    const titular = reserva?.cliente_id ?? titularLibre();
    const cupo = h.capacidad_max - 1;
    const cantidad = reserva ? Math.min(cupo, reserva.personas - 1) : Math.min(cupo, pesos([[0, 30], [1, 45], [2, 15], [3, 10]]));
    const acompanantes: number[] = [];
    const frecuentes = clientes.acompanantesFrecuentes(ctx, titular).filter((a) => !alojados().has(a.id));
    for (let i = 0; i < cantidad; i++) acompanantes.push(frecuentes[i]?.id ?? nuevoCliente());
    if (azar() < 0.12) acompanantes.push(nuevoCliente({ nino: true }));
    const vehiculo = db.get<{ id: number }>('SELECT id FROM vehiculos WHERE cliente_id = ? AND anulado = 0', titular);
    try {
      const id = estadias.checkin(ctx, {
        reserva_id: reserva?.id ?? null,
        habitacion_id: h.id,
        titular_id: titular,
        acompanantes,
        vehiculo_id: vehiculo?.id ?? null,
        salida_prevista: salida,
        desayuno: azar() < 0.35,
        confirmar_no_deseado: true,
        // a veces recepción aplica el descuento de vendedor a un cliente que no lo tiene asignado
        ...(azar() < 0.03 ? { descuento: { tipo_id: tipoCliente('Vendedor') } } : {}),
      });
      estadias.entregarObjeto(ctx, id, 'Llave de la habitación', 1);
      if (azar() < 0.7) estadias.entregarObjeto(ctx, id, 'Control remoto del televisor', 1);
      return id;
    } catch {
      continue; // reservada, sin cupo o capacidad: se prueba con otra habitación
    }
  }
  return null;
}

function hacerCheckout(id: number) {
  for (const o of db.all<{ id: number }>('SELECT id FROM estadia_objetos WHERE estadia_id = ? AND devuelto_cantidad < cantidad', id)) {
    if (azar() < 0.015) estadias.registrarDano(ctx, id, 'Control remoto no devuelto', 60000);
    else estadias.devolverObjeto(ctx, id, o.id);
  }
  if (azar() < 0.02) estadias.registrarDano(ctx, id, elegir(['Toalla manchada', 'Vaso roto', 'Sábana quemada con cigarrillo', 'Llave extraviada']), elegir([25000, 40000, 80000]));
  if (azar() < 0.05) {
    const cargo = db.get<{ id: number; monto_calculado: number }>("SELECT id, monto_calculado FROM cargos WHERE estadia_id = ? AND anulado = 0 AND concepto = 'alojamiento' LIMIT 1", id);
    if (cargo) estadias.ajustarCargo(admin, cargo.id, Math.round((cargo.monto_calculado * 0.8) / 1000) * 1000, elegir(['Cortesía de la casa', 'Descuento por estadía larga', 'Compensación por corte de agua']));
  }
  const previa = estadias.previsualizarSalida(ctx, id);
  const saldo = previa.cuenta.resumen.saldo;
  estadias.checkout(ctx, id, { pagos: saldo > 0 ? pagoPara(saldo) : [], devolucion: saldo < 0 ? { forma_pago: 'efectivo' } : null, confirmar_objetos: true });
}

function cerrarCajaAbierta() {
  const abierta = ctx.caja();
  if (!abierta) return;
  const { arqueo } = caja.detalleCaja(ctx, abierta.id);
  const contado = Object.fromEntries(arqueo.efectivo.map((e) => [e.moneda, Math.max(0, e.moneda === 'PYG' && azar() < 0.12 ? e.esperado + elegir([-5000, -2000, 1000, 5000]) : e.esperado)]));
  caja.cerrarCaja(ctx, { contado });
}

function abrirTurno(indice: number) {
  cerrarCajaAbierta();
  ctx = turnos[indice];
  caja.abrirCaja(ctx, { iniciales: { PYG: 300000 } });
}

type Evento = { hora: string; hacer: () => void };

function eventosDelDia(fecha: string): Evento[] {
  const eventos: Evento[] = [
    { hora: '06:00', hacer: () => abrirTurno(0) },
    { hora: '14:00', hacer: () => abrirTurno(1) },
    { hora: '22:00', hacer: () => abrirTurno(2) },
    {
      hora: '12:30',
      hacer: () => {
        for (const h of db.all<{ id: number }>("SELECT id FROM habitaciones WHERE estado = 'limpieza'")) cambiarEstadoHabitacion(ctx, h.id, 'libre', null);
      },
    },
  ];
  // Retiro para el banco: cuando en la caja se juntó efectivo, se deposita y queda el registro
  eventos.push({
    hora: '13:20',
    hacer: () => {
      const abierta = ctx.caja();
      if (!abierta) return;
      const enCaja = caja.detalleCaja(ctx, abierta.id).arqueo.efectivo.find((e) => e.moneda === 'PYG')?.esperado ?? 0;
      const monto = Math.floor((enCaja - 300_000) / 50_000) * 50_000;
      if (monto < 500_000) return;
      const esHoy = fecha === hoyReal;
      caja.retirarParaBanco(ctx, {
        monto,
        banco: elegir(['Banco Continental · cta. cte. 12-345678', 'Banco Continental · cta. cte. 12-345678', 'Banco Itaú · caja de ahorro 800-1234']),
        boleta: esHoy || azar() < 0.1 ? null : String(entre(4_100_000, 4_999_999)),
      });
    },
  });

  const semana = new Date(`${fecha}T12:00:00`).getDay();
  const mes = Number(fecha.slice(5, 7));
  const temporada = mes === 12 || mes === 1 || mes === 7 ? 1.25 : mes === 3 || mes === 4 ? 1.1 : 1;

  // Salidas de las estadías que terminan hoy
  for (const e of db.all<{ id: number }>("SELECT id FROM estadias WHERE estado = 'activa' AND salida_prevista <= ?", fecha)) {
    const hora = pesos<() => string>([[() => horaAzar(7, 9), 70], [() => horaAzar(10, 12), 20], [() => horaAzar(13, 16), 5], [() => `17:${dd(entre(5, 55))}`, 5]])();
    eventos.push({ hora, hacer: () => hacerCheckout(e.id) });
  }

  // Llegadas con reserva
  for (const r of db.all<{ id: number; cliente_id: number; habitacion_id: number | null; tipo_id: number; fecha_salida: string; personas: number }>(
    "SELECT id, cliente_id, habitacion_id, tipo_id, fecha_salida, personas FROM reservas WHERE estado = 'pendiente' AND fecha_entrada = ?",
    fecha,
  )) {
    eventos.push({
      hora: horaAzar(14, 21),
      hacer: () => {
        if (azar() < 0.07) reservas.cancelarReserva(ctx, r.id, { motivo: 'El cliente no se presentó', no_show: true });
        else if (!hacerCheckin(fecha, r)) reservas.cancelarReserva(ctx, r.id, { motivo: 'Se reubicó al cliente en otra fecha' });
      },
    });
  }

  // Llegadas sin reserva
  const llegadas = Math.round((semana === 5 || semana === 6 ? entre(4, 8) : entre(2, 6)) * temporada);
  for (let i = 0; i < llegadas; i++) eventos.push({ hora: horaAzar(14, 22), hacer: () => void hacerCheckin(fecha) });

  // Reservas nuevas para los próximos días, la mitad con seña
  for (let i = 0; i < entre(1, 3); i++) {
    eventos.push({
      hora: horaAzar(9, 20),
      hacer: () => {
        const entrada = sumarDias(fecha, entre(1, 12));
        const salida = sumarDias(entrada, pesos([[1, 50], [2, 30], [3, 20]]));
        const h = elegir(habitaciones);
        const personas = entre(1, h.capacidad_max);
        try {
          reservas.crearReserva(ctx, {
            cliente_id: titularLibre(),
            ...(azar() < 0.6 ? { habitacion_id: h.id } : { tipo_id: h.tipo_id }),
            fecha_entrada: entrada,
            fecha_salida: salida,
            personas: h.capacidad_max >= 3 ? Math.max(personas, db.get<{ m: number }>('SELECT capacidad_min AS m FROM tipos_habitacion WHERE id = ?', h.tipo_id)!.m) : personas,
            con_desayuno: azar() < 0.3,
            confirmar_no_deseado: true,
            sena: azar() < 0.55 ? [{ forma_pago: elegir<FormaPago>(['efectivo', 'transferencia', 'qr']), monto: elegir([50000, 100000, 150000]) }] : undefined,
          });
        } catch {
          // sin disponibilidad en esas fechas: no se reserva
        }
      },
    });
  }

  // Consumos de frigobar
  for (const e of db.all<{ id: number }>("SELECT id FROM estadias WHERE estado = 'activa'")) {
    if (azar() > 0.45) continue;
    eventos.push({
      hora: horaAzar(15, 23),
      hacer: () => {
        const activa = db.get("SELECT 1 FROM estadias WHERE id = ? AND estado = 'activa'", e.id);
        if (!activa) return;
        const items = Array.from({ length: entre(1, 3) }, () => ({ producto_id: elegir(productos).id, cantidad: entre(1, 3) }));
        const total = items.reduce((s, i) => s + i.cantidad * db.get<{ precio: number }>('SELECT precio FROM productos WHERE id = ?', i.producto_id)!.precio, 0);
        estadias.agregarConsumos(ctx, e.id, items, azar() < 0.3 ? [{ forma_pago: 'efectivo', monto: total }] : undefined);
      },
    });
  }

  eventos.push(...eventosDeAdministracion(fecha, semana));

  return eventos.sort((a, b) => a.hora.localeCompare(b.hora));
}

// ───────────── Gastos del hotel e inventario (RF-41 a RF-43)

const categoriasGasto = new Map(db.all<{ id: number; nombre: string }>('SELECT id, nombre FROM categorias_gasto').map((c) => [c.nombre, c.id]));
const redondo = (n: number, paso = 5000) => Math.round(n / paso) * paso;

function gasto(fecha: string, categoria: string, monto: number, descripcion: string, proveedor: string | null, deCaja = false) {
  gastos.crearGasto(admin, {
    fecha,
    categoria_id: categoriasGasto.get(categoria)!,
    monto,
    descripcion,
    proveedor,
    forma_pago: deCaja ? 'efectivo' : 'transferencia',
    de_caja: deCaja && !!admin.caja(),
  });
}

function eventosDeAdministracion(fecha: string, semana: number): Evento[] {
  const eventos: Evento[] = [];
  const dia = Number(fecha.slice(8));
  const mesTexto = new Intl.DateTimeFormat('es', { month: 'long' }).format(new Date(`${fecha}T12:00:00`));

  if (dia === 5) {
    eventos.push({
      hora: '10:10',
      hacer: () => {
        gasto(fecha, 'Servicios', redondo(1_700_000 + azar() * 900_000), `Energía eléctrica de ${mesTexto}`, 'ANDE');
        gasto(fecha, 'Servicios', redondo(360_000 + azar() * 160_000), `Agua corriente de ${mesTexto}`, 'ESSAP');
        gasto(fecha, 'Servicios', 290_000, 'Internet y telefonía', 'Tigo');
      },
    });
  }
  if (dia === 12) eventos.push({ hora: '10:20', hacer: () => gasto(fecha, 'Impuestos', redondo(650_000 + azar() * 500_000), 'IVA y patente comercial', 'DNIT') });
  if (dia === 28) {
    eventos.push({
      hora: '11:00',
      hacer: () => {
        for (const persona of ['María Benítez', 'Carlos Giménez', 'Lucía Duarte']) gasto(fecha, 'Sueldos', 2_900_000, `Sueldo de recepción · ${persona}`, null);
        gasto(fecha, 'Sueldos', 5_600_000, 'Sueldos del personal de limpieza (2)', null);
      },
    });
  }
  // Lavandería: todos los jueves, en efectivo de la caja
  if (semana === 4) eventos.push({ hora: '10:40', hacer: () => gasto(fecha, 'Lavandería', redondo(190_000 + azar() * 140_000), 'Lavado de sábanas y toallas', 'Lavandería San Blas', true) });
  // Mantenimiento: de vez en cuando
  if (azar() < 0.06) {
    const [descripcion, base] = elegir<[string, number]>([
      ['Reparación de aire acondicionado', 380_000],
      ['Cambio de cerradura', 120_000],
      ['Plomería en baño', 180_000],
      ['Pintura de pasillo', 450_000],
      ['Focos y materiales eléctricos', 85_000],
      ['Servicio técnico del televisor', 150_000],
    ]);
    eventos.push({ hora: '11:20', hacer: () => gasto(fecha, 'Mantenimiento', redondo(base * (0.8 + azar() * 0.5)), descripcion, null, base < 200_000) });
  }

  // Lunes: se repone el frigobar que quedó bajo y se registra la compra
  if (semana === 1) {
    eventos.push({
      hora: '09:15',
      hacer: () => {
        let costo = 0;
        const precios = new Map(db.all<{ articulo_id: number; precio: number }>('SELECT articulo_id, precio FROM productos WHERE articulo_id IS NOT NULL').map((p) => [p.articulo_id, p.precio]));
        for (const a of inventario.listarArticulos(admin)) {
          if (a.categoria !== 'Frigobar' || a.stock > 24) continue;
          const unitario = redondo((precios.get(a.id) ?? 5000) * 0.55, 100);
          inventario.registrarMovimientoStock(admin, a.id, { tipo: 'entrada', cantidad: 48, costo_unitario: unitario, motivo: 'Compra semanal' });
          costo += 48 * unitario;
        }
        if (costo > 0) gasto(fecha, 'Compras de frigobar', costo, 'Reposición semanal de bebidas y snacks', 'Distribuidora del Este');
      },
    });
  }
  // Domingo: lo que se usó en las habitaciones durante la semana
  if (semana === 0) {
    eventos.push({
      hora: '16:30',
      hacer: () => {
        const uso: Record<string, number> = { 'Jabón de tocador': entre(30, 55), 'Shampoo en sachet': entre(30, 55), 'Papel higiénico': entre(22, 36), Detergente: entre(2, 4), Lavandina: entre(2, 4), 'Bolsas de residuos': entre(1, 3) };
        for (const a of inventario.listarArticulos(admin)) {
          const cantidad = Math.min(uso[a.nombre] ?? 0, a.stock);
          if (cantidad > 0) inventario.registrarMovimientoStock(admin, a.id, { tipo: 'salida', cantidad, motivo: 'Uso de la semana en habitaciones' });
        }
      },
    });
  }
  // Días 1 y 15: compra de artículos de limpieza y amenities
  if (dia === 1 || dia === 15) {
    eventos.push({
      hora: '09:40',
      hacer: () => {
        const compra: Record<string, [number, number]> = { 'Jabón de tocador': [150, 900], 'Shampoo en sachet': [150, 700], 'Papel higiénico': [96, 1800], Detergente: [10, 9000], Lavandina: [10, 6500], 'Bolsas de residuos': [8, 12000] };
        let costo = 0;
        for (const a of inventario.listarArticulos(admin)) {
          const [cantidad, unitario] = compra[a.nombre] ?? [0, 0];
          if (!cantidad || a.stock > cantidad) continue;
          inventario.registrarMovimientoStock(admin, a.id, { tipo: 'entrada', cantidad, costo_unitario: unitario, motivo: 'Compra quincenal' });
          costo += cantidad * unitario;
        }
        if (costo > 0) gasto(fecha, 'Limpieza', costo, 'Artículos de limpieza y amenities', 'Mayorista El Constructor');
      },
    });
  }
  return eventos;
}

console.log(`Generando ${DIAS} días de operación, del ${inicio} al ${hoyReal}…`);
const t0 = Date.now();
let errores = 0;
simulacion: for (const fecha of rangoFechas(inicio, sumarDias(hoyReal, 1))) {
  for (const evento of eventosDelDia(fecha)) {
    if (fecha === hoyReal && evento.hora > horaReal) break simulacion;
    reloj.poner(`${fecha}T${evento.hora}:00`);
    try {
      db.tx(evento.hacer);
    } catch (e) {
      errores++;
      if (errores <= 5) console.warn(`  ${fecha} ${evento.hora}: ${e instanceof Error ? e.message : e}`);
    }
  }
}

// Estado de hoy: algo de todo para ver el tablero completo
reloj.poner(isoLocal(ahoraReal));
const libres = db.all<{ id: number; numero: string }>(
  `SELECT h.id, h.numero FROM habitaciones h WHERE h.estado = 'libre'
   AND NOT EXISTS (SELECT 1 FROM estadias e WHERE e.habitacion_id = h.id AND e.estado = 'activa')
   AND NOT EXISTS (SELECT 1 FROM reservas r WHERE r.habitacion_id = h.id AND r.estado = 'pendiente' AND r.fecha_entrada <= ?) ORDER BY h.numero DESC`,
  sumarDias(hoyReal, 4),
);
db.tx(() => {
  if (libres[0]) cambiarEstadoHabitacion(admin, libres[0].id, 'fuera_servicio', 'Aire acondicionado en reparación');
  if (libres[1]) cambiarEstadoHabitacion(ctx, libres[1].id, 'limpieza', null);
  if (libres[2]) cambiarEstadoHabitacion(ctx, libres[2].id, 'limpieza', 'Falta reponer toallas');
  for (const h of libres.slice(3, 5)) {
    try {
      reservas.crearReserva(ctx, {
        cliente_id: titularLibre(),
        habitacion_id: h.id,
        fecha_entrada: hoyReal,
        fecha_salida: sumarDias(hoyReal, entre(1, 3)),
        personas: 1,
        confirmar_no_deseado: true,
        sena: ctx.caja() ? [{ forma_pago: 'transferencia', monto: 100000, referencia: 'OP-48213' }] : undefined,
      });
    } catch {
      // sin disponibilidad
    }
  }
  // Lista negra y cumpleaños de la semana
  const [a, b, ...resto] = idsClientes.slice(20);
  if (a) clientes.marcarNoDeseado(admin, a, true, 'Se retiró sin pagar los consumos del frigobar');
  if (b) clientes.marcarNoDeseado(admin, b, true, 'Daños en la habitación y trato agresivo con el personal');
  // un huésped alojado cumple años hoy, para ver el aviso en el tablero
  const enCasa = [...alojados()].filter((id) => idsClientes.includes(id));
  if (enCasa[0]) db.run("UPDATE clientes SET fecha_nacimiento = '1984-' || ? WHERE id = ?", hoyReal.slice(5), enCasa[0]);
});

// Inventario de hoy: algunos artículos por reponer, para ver los avisos
db.tx(() => {
  const dejarEn: Record<string, number> = { 'Maní salado': 5, 'Bebida energizante': 0, Lavandina: 4, 'Bolsas de residuos': 3 };
  for (const a of inventario.listarArticulos(admin)) {
    const objetivo = dejarEn[a.nombre];
    if (objetivo == null || a.stock <= objetivo) continue;
    inventario.registrarMovimientoStock(admin, a.id, { tipo: 'ajuste', cantidad: objetivo - a.stock, motivo: 'Conteo físico de fin de mes' });
  }
});

const total = (tabla: string) => db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${tabla}`)!.n;
console.log(
  `Listo en ${((Date.now() - t0) / 1000).toFixed(1)} s: ${total('clientes')} clientes, ${total('estadias')} estadías, ${total('reservas')} reservas, ` +
    `${total('movimientos')} movimientos de caja, ${total('cajas')} turnos de caja, ${total('gastos')} gastos.${errores ? ` (${errores} operaciones omitidas)` : ''}`,
);
console.log('Usuarios: admin / admin123 · recepcion / recepcion123');
db.cerrar();
