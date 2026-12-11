import type { EstadoHabitacion } from '../../shared/tipos';
import { estadoHabitacion, ocupacionPorDia } from '../domain/disponibilidad';
import { sumarDias } from '../domain/fechas';
import type { Ctx } from '../nucleo/contexto';
import { conflicto, invalido, noEncontrado } from '../nucleo/errores';
import { cumpleanos } from './clientes';
import { cargarOcupaciones } from './estadias';
import { cotizacionVigente } from './monedas';
import { verificarPassword } from '../nucleo/password';

/** Contraseñas con las que se instala el sistema. Mientras sigan activas, el tablero se lo recuerda al administrador. */
const CLAVES_INICIALES: Record<string, string> = { admin: 'admin123', recepcion: 'recepcion123' };
const yaVerificadas = new Map<string, boolean>();

function contrasenasIniciales(ctx: Ctx): string[] {
  if (!ctx.esAdmin) return [];
  const usuarios = ctx.db.all<{ usuario: string; password_hash: string }>(
    `SELECT usuario, password_hash FROM usuarios WHERE activo = 1 AND usuario IN (${Object.keys(CLAVES_INICIALES).map(() => '?').join(',')}) ORDER BY usuario`,
    ...Object.keys(CLAVES_INICIALES),
  );
  return usuarios
    .filter((u) => {
      // verificar una contraseña es costoso a propósito: el resultado se recuerda por cada hash
      let inicial = yaVerificadas.get(u.password_hash);
      if (inicial === undefined) {
        inicial = verificarPassword(CLAVES_INICIALES[u.usuario.toLowerCase()], u.password_hash);
        yaVerificadas.set(u.password_hash, inicial);
      }
      return inicial;
    })
    .map((u) => u.usuario);
}

interface FilaHabitacion {
  id: number;
  numero: string;
  piso: string | null;
  tipo_id: number;
  tipo: string;
  capacidad_max: number;
  camas: string | null;
  estado: 'libre' | 'limpieza' | 'fuera_servicio';
  estado_nota: string | null;
}

/** RF-08: tablero de habitaciones con su estado y lo necesario para actuar desde cada una. */
export function tablero(ctx: Ctx) {
  const hoy = ctx.hoy();
  const habitaciones = ctx.db.all<FilaHabitacion>(
    `SELECT h.id, h.numero, h.piso, h.tipo_id, t.nombre AS tipo, h.capacidad_max, h.camas, h.estado, h.estado_nota
     FROM habitaciones h JOIN tipos_habitacion t ON t.id = h.tipo_id WHERE h.activo = 1 ORDER BY h.orden, h.numero`,
  );

  const estadias = ctx.db.all<{
    id: number;
    habitacion_id: number;
    entrada: string;
    salida_prevista: string;
    nombre: string;
    apellido: string;
    personas: number;
    total: number;
    pagado: number;
    chapa: string | null;
    modelo: string | null;
    color: string | null;
  }>(
    `SELECT e.id, e.habitacion_id, e.entrada, e.salida_prevista, c.nombre, c.apellido, v.chapa, v.modelo, v.color,
       (SELECT COUNT(*) FROM estadia_huespedes eh WHERE eh.estadia_id = e.id AND eh.anulado = 0 AND eh.hasta IS NULL) AS personas,
       COALESCE((SELECT SUM(monto_final) FROM cargos g WHERE g.estadia_id = e.id AND g.anulado = 0), 0) AS total,
       COALESCE((SELECT SUM(CASE WHEN m.tipo = 'ingreso' THEN m.monto_gs ELSE -m.monto_gs END) FROM movimientos m
                 WHERE m.anulado = 0 AND (m.estadia_id = e.id OR (m.estadia_id IS NULL AND m.reserva_id IS NOT NULL AND m.reserva_id = e.reserva_id))), 0) AS pagado
     FROM estadias e JOIN clientes c ON c.id = e.titular_id LEFT JOIN vehiculos v ON v.id = e.vehiculo_id WHERE e.estado = 'activa'`,
  );
  const porHabitacion = new Map(estadias.map((e) => [e.habitacion_id, e]));

  const reservas = ctx.db.all<{
    id: number;
    habitacion_id: number | null;
    tipo_id: number;
    tipo: string;
    fecha_entrada: string;
    fecha_salida: string;
    personas: number;
    ninos: number;
    nombre: string;
    apellido: string;
    telefono: string | null;
    no_deseado: number;
    sena: number;
  }>(
    `SELECT r.id, r.habitacion_id, r.tipo_id, t.nombre AS tipo, r.fecha_entrada, r.fecha_salida, r.personas, r.ninos,
            c.nombre, c.apellido, c.telefono, c.no_deseado,
            COALESCE((SELECT SUM(CASE WHEN m.tipo = 'ingreso' THEN m.monto_gs ELSE -m.monto_gs END)
                      FROM movimientos m WHERE m.reserva_id = r.id AND m.estadia_id IS NULL AND m.anulado = 0), 0) AS sena
     FROM reservas r JOIN clientes c ON c.id = r.cliente_id JOIN tipos_habitacion t ON t.id = r.tipo_id
     WHERE r.estado = 'pendiente' AND r.fecha_salida > ? ORDER BY r.fecha_entrada, r.id`,
    hoy,
  );
  const reservaDeHoy = new Map<number, (typeof reservas)[number]>();
  const proxima = new Map<number, (typeof reservas)[number]>();
  for (const r of reservas) {
    if (r.habitacion_id == null) continue;
    if (r.fecha_entrada <= hoy && !reservaDeHoy.has(r.habitacion_id)) reservaDeHoy.set(r.habitacion_id, r);
    else if (r.fecha_entrada > hoy && !proxima.has(r.habitacion_id)) proxima.set(r.habitacion_id, r);
  }

  const lista = habitaciones.map((h) => {
    const estadia = porHabitacion.get(h.id) ?? null;
    const reserva = reservaDeHoy.get(h.id) ?? null;
    const estado = estadoHabitacion({ estado: h.estado, ocupada: !!estadia, reservada: !!reserva });
    return {
      ...h,
      estado_visible: estado,
      estadia: estadia && {
        id: estadia.id,
        titular: `${estadia.nombre} ${estadia.apellido}`.trim(),
        personas: estadia.personas,
        entrada: estadia.entrada,
        salida_prevista: estadia.salida_prevista,
        sale_hoy: estadia.salida_prevista <= hoy,
        saldo: estadia.total - estadia.pagado,
        vehiculo: estadia.chapa ? [estadia.chapa, estadia.modelo, estadia.color].filter(Boolean).join(' · ') : null,
      },
      reserva: reserva && {
        id: reserva.id,
        cliente: `${reserva.nombre} ${reserva.apellido}`.trim(),
        personas: reserva.personas + reserva.ninos,
        fecha_entrada: reserva.fecha_entrada,
        fecha_salida: reserva.fecha_salida,
      },
      proxima_reserva: proxima.get(h.id) ? { id: proxima.get(h.id)!.id, fecha_entrada: proxima.get(h.id)!.fecha_entrada } : null,
    };
  });

  const conteo = { libre: 0, ocupada: 0, reservada: 0, limpieza: 0, fuera_servicio: 0 } as Record<EstadoHabitacion, number>;
  for (const h of lista) conteo[h.estado_visible]++;
  const enServicio = lista.length - conteo.fuera_servicio;

  const monedas = ctx.db.all<{ codigo: string; nombre: string }>('SELECT codigo, nombre FROM monedas WHERE activa = 1 AND es_base = 0 ORDER BY orden');
  const cotizaciones = monedas.map((m) => {
    const c = cotizacionVigente(ctx.db, m.codigo, hoy);
    return { moneda: m.codigo, nombre: m.nombre, valor: c?.valor ?? null, fecha: c?.fecha ?? null, al_dia: c?.fecha === hoy };
  });

  // Con muchos clientes hay cumpleaños todos los días: aquí van los de hoy y los de quienes están alojados
  const semana = cumpleanos(ctx, 7);
  const destacados = semana
    .filter((c) => c.es_hoy || c.alojado)
    .sort((a, b) => Number(b.alojado) - Number(a.alojado) || Number(b.es_hoy) - Number(a.es_hoy) || b.estadias - a.estadias)
    .slice(0, 6);

  return {
    fecha: hoy,
    habitaciones: lista,
    conteo,
    ocupacion: {
      ocupadas: conteo.ocupada,
      total: enServicio,
      porcentaje: enServicio > 0 ? Math.round((conteo.ocupada / enServicio) * 100) : 0,
      personas: estadias.reduce((s, e) => s + e.personas, 0),
    },
    llegadas: reservas
      .filter((r) => r.fecha_entrada <= hoy)
      .map((r) => ({
        id: r.id,
        cliente: `${r.nombre} ${r.apellido}`.trim(),
        telefono: r.telefono,
        tipo: r.tipo,
        habitacion_id: r.habitacion_id,
        habitacion: lista.find((h) => h.id === r.habitacion_id)?.numero ?? null,
        personas: r.personas + r.ninos,
        fecha_entrada: r.fecha_entrada,
        fecha_salida: r.fecha_salida,
        sena: r.sena,
        no_deseado: r.no_deseado,
        atrasada: r.fecha_entrada < hoy,
      })),
    salidas: lista
      .filter((h) => h.estadia?.sale_hoy)
      .map((h) => ({ estadia_id: h.estadia!.id, habitacion: h.numero, titular: h.estadia!.titular, saldo: h.estadia!.saldo, salida_prevista: h.estadia!.salida_prevista })),
    cumpleanos: destacados,
    cumpleanos_semana: semana.length,
    contrasenas_iniciales: contrasenasIniciales(ctx),
    cotizaciones,
  };
}

/** Cambio manual de estado: lista, en limpieza o fuera de servicio. */
export function cambiarEstadoHabitacion(ctx: Ctx, id: number, estado: 'libre' | 'limpieza' | 'fuera_servicio', nota: string | null): void {
  const h = ctx.db.get<{ numero: string; estado: string; estado_nota: string | null }>(
    'SELECT numero, estado, estado_nota FROM habitaciones WHERE id = ? AND activo = 1',
    id,
  );
  if (!h) throw noEncontrado('La habitación');
  if (estado === 'fuera_servicio') {
    if (!nota?.trim()) throw invalido('Indique el motivo por el que queda fuera de servicio');
    if (ctx.db.get("SELECT 1 FROM estadias WHERE habitacion_id = ? AND estado = 'activa'", id)) {
      throw conflicto('La habitación está ocupada. Cambie al huésped de habitación antes de sacarla de servicio.');
    }
  }
  ctx.db.run('UPDATE habitaciones SET estado = ?, estado_nota = ? WHERE id = ?', estado, estado === 'libre' ? null : nota?.trim() || null, id);
  ctx.auditar({
    accion: 'cambiar_estado',
    entidad: 'habitacion',
    entidad_id: id,
    descripcion: `Habitación ${h.numero}`,
    antes: { estado: h.estado, nota: h.estado_nota },
    despues: { estado, nota },
  });
}

/** RF-21a, RF-21b, RF-21c: calendario de reservas y estadías por habitación, con ocupación por día. */
export function calendario(ctx: Ctx, desde: string, dias: number) {
  const hasta = sumarDias(desde, dias);
  const hoy = ctx.hoy();
  const base = tablero(ctx);

  const estadias = ctx.db.all<{
    id: number;
    estado: string;
    entrada: string;
    salida: string | null;
    salida_prevista: string;
    nombre: string;
    apellido: string;
    personas: number;
  }>(
    `SELECT e.id, e.estado, e.entrada, e.salida, e.salida_prevista, c.nombre, c.apellido,
       (SELECT COUNT(*) FROM estadia_huespedes eh WHERE eh.estadia_id = e.id AND eh.anulado = 0) AS personas
     FROM estadias e JOIN clientes c ON c.id = e.titular_id
     WHERE e.estado <> 'anulada' AND substr(e.entrada, 1, 10) < ? AND substr(COALESCE(e.salida, e.salida_prevista), 1, 10) >= ?`,
    hasta,
    desde,
  );
  // cada tramo de habitación es una barra: un cambio de habitación se ve como dos barras
  const tramos = ctx.db.all<{ estadia_id: number; habitacion_id: number; desde: string; hasta: string | null }>(
    `SELECT eh.estadia_id, eh.habitacion_id, eh.desde, eh.hasta FROM estadia_habitaciones eh
     WHERE eh.estadia_id IN (${estadias.map(() => '?').join(',') || 'NULL'}) ORDER BY eh.desde`,
    ...estadias.map((e) => e.id),
  );
  const barras: {
    clase: 'estadia' | 'reserva';
    id: number;
    habitacion_id: number | null;
    tipo_id: number | null;
    desde: string;
    hasta: string;
    titulo: string;
    personas: number;
    estado: string;
  }[] = [];
  for (const t of tramos) {
    const e = estadias.find((x) => x.id === t.estadia_id)!;
    const finEstadia = e.salida ? e.salida.slice(0, 10) : e.salida_prevista > hoy ? e.salida_prevista : sumarDias(hoy, 1);
    const fin = t.hasta ? t.hasta.slice(0, 10) : finEstadia;
    const inicio = t.desde.slice(0, 10);
    barras.push({
      clase: 'estadia',
      id: e.id,
      habitacion_id: t.habitacion_id,
      tipo_id: null,
      desde: inicio,
      hasta: fin > inicio ? fin : sumarDias(inicio, 1),
      titulo: `${e.nombre} ${e.apellido}`.trim(),
      personas: e.personas,
      estado: e.estado,
    });
  }
  const reservas = ctx.db.all<{
    id: number;
    habitacion_id: number | null;
    tipo_id: number;
    fecha_entrada: string;
    fecha_salida: string;
    nombre: string;
    apellido: string;
    personas: number;
    ninos: number;
  }>(
    `SELECT r.id, r.habitacion_id, r.tipo_id, r.fecha_entrada, r.fecha_salida, c.nombre, c.apellido, r.personas, r.ninos
     FROM reservas r JOIN clientes c ON c.id = r.cliente_id
     WHERE r.estado = 'pendiente' AND r.fecha_entrada < ? AND r.fecha_salida > ?`,
    hasta,
    desde,
  );
  for (const r of reservas) {
    barras.push({
      clase: 'reserva',
      id: r.id,
      habitacion_id: r.habitacion_id,
      tipo_id: r.tipo_id,
      desde: r.fecha_entrada,
      hasta: r.fecha_salida,
      titulo: `${r.nombre} ${r.apellido}`.trim(),
      personas: r.personas + r.ninos,
      estado: 'pendiente',
    });
  }

  // Ocupación: días pasados con las estadías reales, días futuros con lo previsto
  const historicas = barras
    .filter((b) => b.clase === 'estadia' && b.estado === 'finalizada')
    .map((b) => ({ clase: 'estadia' as const, id: b.id, habitacion_id: b.habitacion_id, tipo_id: 0, desde: b.desde, hasta: b.hasta, personas: b.personas }));
  const ocupacion = ocupacionPorDia(
    base.habitaciones.map((h) => ({ id: h.id, tipo_id: h.tipo_id, estado: h.estado })),
    [...cargarOcupaciones(ctx), ...historicas],
    desde,
    hasta,
  );

  return {
    desde,
    hasta,
    hoy,
    habitaciones: base.habitaciones.map((h) => ({
      id: h.id,
      numero: h.numero,
      tipo_id: h.tipo_id,
      tipo: h.tipo,
      piso: h.piso,
      capacidad_max: h.capacidad_max,
      estado_visible: h.estado_visible,
    })),
    barras,
    ocupacion,
  };
}
