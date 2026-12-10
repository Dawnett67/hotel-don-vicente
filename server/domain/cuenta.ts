import type { ConceptoCargo, Descuento } from '../../shared/tipos';
import { soloFecha } from './fechas';
import { paga, presentesEnNoche } from './personas';
import { nochesCobradas, recargoSalida, type ReglasSalida } from './salida';
import { adicionalNoche, aplicarDescuento, precioNoche, type Tarifario } from './tarifas';

export interface ReglasCuenta extends ReglasSalida {
  edad_nino_sin_costo: number;
  precio_desayuno: number;
}

export interface HuespedEstadia {
  cliente_id: number;
  fecha_nacimiento: string | null;
  desde: string;
  hasta: string | null;
}

export interface TramoHabitacion {
  habitacion_id: number;
  numero: string;
  tipo_id: number;
  tipo_nombre: string;
  desde: string;
  hasta: string | null;
}

/** Los hechos de una estadía de los que sale la cuenta. */
export interface DatosEstadia {
  entrada: string;
  /** Fecha hasta la que se cobran noches (exclusiva): la salida real, o la prevista si sigue alojado. */
  fin: string;
  /** Fecha y hora de salida real. Solo con ella se calcula el recargo de salida. */
  salida: string | null;
  /** Personas que pagan registradas al check-in. Las que superan este número son "adicionales". */
  personas_base: number;
  /** Descuento de la estadía: porcentaje sobre el alojamiento o monto fijo por noche. */
  descuento: Descuento | null;
  huespedes: HuespedEstadia[];
  habitaciones: TramoHabitacion[];
  desayunos: { fecha: string; cantidad: number }[];
}

export interface CargoCalculado {
  /** Identifica la línea dentro de la estadía: 'aloj:2026-12-01', 'hextra'… */
  clave: string;
  concepto: ConceptoCargo;
  fecha: string;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  monto: number;
  habitacion_id: number | null;
  /** Datos que definen la línea. Si no cambian, el precio ya registrado se conserva. */
  firma: string;
}

function tramoDeNoche(tramos: TramoHabitacion[], fecha: string): TramoHabitacion {
  const ordenados = [...tramos].sort((a, b) => a.desde.localeCompare(b.desde));
  const vigentes = ordenados.filter((t) => soloFecha(t.desde) <= fecha);
  return vigentes[vigentes.length - 1] ?? ordenados[0];
}

const personasTexto = (n: number) => (n === 1 ? '1 persona' : `${n} personas`);

/** Cargos automáticos de una estadía: noches, personas adicionales, desayunos y recargo de salida. */
export function calcularCargos(e: DatosEstadia, tarifario: Tarifario, reglas: ReglasCuenta): CargoCalculado[] {
  const cargos: CargoCalculado[] = [];
  const firmaDescuento = e.descuento && e.descuento.valor > 0 ? `${e.descuento.modo}:${e.descuento.valor}` : '0';

  const pagantesEn = (fecha: string) =>
    presentesEnNoche(e.huespedes, fecha).filter((h) => paga(h.fecha_nacimiento, fecha, reglas.edad_nino_sin_costo))
      .length;

  const noche = (fecha: string) => {
    const tramo = tramoDeNoche(e.habitaciones, fecha);
    const pagantes = Math.max(1, pagantesEn(fecha));
    const base = Math.min(pagantes, e.personas_base);
    const extras = Math.max(0, pagantes - e.personas_base);
    const tarifa = precioNoche(tarifario, tramo.tipo_id, base, fecha);
    const alojamiento = aplicarDescuento(tarifa.precio, e.descuento);
    // un monto fijo se descuenta una sola vez por noche; un porcentaje alcanza también a las personas adicionales
    const adicionalBase = adicionalNoche(tarifario, tramo.tipo_id, fecha);
    const adicional = e.descuento?.modo === 'porcentaje' ? aplicarDescuento(adicionalBase, e.descuento) : adicionalBase;
    return { tramo, base, extras, tarifa, alojamiento, adicional };
  };

  for (const fecha of nochesCobradas(e.entrada, e.fin)) {
    const n = noche(fecha);
    const temporada = n.tarifa.temporada ? ` · ${n.tarifa.temporada}` : '';
    cargos.push({
      clave: `aloj:${fecha}`,
      concepto: 'alojamiento',
      fecha,
      descripcion: `Hab. ${n.tramo.numero} · ${n.tramo.tipo_nombre} · ${personasTexto(n.base)}${temporada}`,
      cantidad: 1,
      precio_unitario: n.alojamiento,
      monto: n.alojamiento,
      habitacion_id: n.tramo.habitacion_id,
      firma: `${n.tramo.tipo_id}|${n.base}|${firmaDescuento}`,
    });
    if (n.extras > 0) {
      cargos.push({
        clave: `adic:${fecha}`,
        concepto: 'persona_adicional',
        fecha,
        descripcion: `Hab. ${n.tramo.numero} · ${n.extras === 1 ? 'persona adicional' : 'personas adicionales'}`,
        cantidad: n.extras,
        precio_unitario: n.adicional,
        monto: n.extras * n.adicional,
        habitacion_id: n.tramo.habitacion_id,
        firma: `${n.tramo.tipo_id}|${n.extras}|${firmaDescuento}`,
      });
    }
  }

  for (const d of e.desayunos) {
    if (d.cantidad <= 0) continue;
    cargos.push({
      clave: `desa:${d.fecha}`,
      concepto: 'desayuno',
      fecha: d.fecha,
      descripcion: `Desayuno · ${personasTexto(d.cantidad)}`,
      cantidad: d.cantidad,
      precio_unitario: reglas.precio_desayuno,
      monto: d.cantidad * reglas.precio_desayuno,
      habitacion_id: null,
      firma: String(d.cantidad),
    });
  }

  if (e.salida) {
    const recargo = recargoSalida(e.entrada, e.salida, reglas);
    const fecha = soloFecha(e.salida);
    if (recargo.tipo === 'horas_extra') {
      cargos.push({
        clave: 'hextra',
        concepto: 'hora_extra',
        fecha,
        descripcion: `Salida a las ${e.salida.slice(11, 16)} · ${recargo.horas === 1 ? '1 hora extra' : `${recargo.horas} horas extra`}`,
        cantidad: recargo.horas,
        precio_unitario: reglas.recargo_hora_extra,
        monto: recargo.monto,
        habitacion_id: null,
        firma: String(recargo.horas),
      });
    } else if (recargo.tipo === 'dia_adicional') {
      const n = noche(fecha);
      const monto = n.alojamiento + n.extras * n.adicional;
      cargos.push({
        clave: 'diaextra',
        concepto: 'dia_adicional',
        fecha,
        descripcion: `Salida a las ${e.salida.slice(11, 16)}, después de las ${reglas.hora_corte_dia} · Hab. ${n.tramo.numero}`,
        cantidad: 1,
        precio_unitario: monto,
        monto,
        habitacion_id: n.tramo.habitacion_id,
        firma: `${n.tramo.tipo_id}|${n.base}|${n.extras}|${firmaDescuento}`,
      });
    }
  }

  return cargos;
}

// ───────────────────────── Reconciliación con lo guardado

export interface CargoGuardado {
  id: number;
  clave: string;
  firma: string | null;
  monto_calculado: number;
}

export interface Reconciliacion {
  insertar: CargoCalculado[];
  actualizar: { id: number; cargo: CargoCalculado }[];
  anular: number[];
}

/**
 * Compara los cargos automáticos guardados con los recién calculados.
 * Una línea guardada cuya firma no cambió se deja como está: así una noche ya registrada
 * no cambia de precio porque después se editó la tarifa.
 */
export function reconciliarCargos(guardados: CargoGuardado[], calculados: CargoCalculado[]): Reconciliacion {
  const porClave = new Map(guardados.map((g) => [g.clave, g]));
  const r: Reconciliacion = { insertar: [], actualizar: [], anular: [] };
  for (const cargo of calculados) {
    const previo = porClave.get(cargo.clave);
    if (!previo) r.insertar.push(cargo);
    else if (previo.firma !== cargo.firma) r.actualizar.push({ id: previo.id, cargo });
    porClave.delete(cargo.clave);
  }
  r.anular = [...porClave.values()].map((g) => g.id);
  return r;
}

// ───────────────────────── Resumen

export interface CargoResumen {
  concepto: ConceptoCargo;
  monto_calculado: number;
  monto_final: number;
}

export interface PagoResumen {
  tipo: 'ingreso' | 'egreso';
  monto_gs: number;
  /** Pago hecho sobre la reserva antes del check-in. */
  es_sena: boolean;
}

export interface ResumenCuenta {
  por_concepto: Partial<Record<ConceptoCargo, number>>;
  total_calculado: number;
  total: number;
  /** total − total_calculado: negativo si se cobró menos de lo calculado. */
  diferencia: number;
  sena: number;
  pagado: number;
  saldo: number;
}

export function resumenCuenta(cargos: CargoResumen[], pagos: PagoResumen[]): ResumenCuenta {
  const por_concepto: Partial<Record<ConceptoCargo, number>> = {};
  let total = 0;
  let total_calculado = 0;
  for (const c of cargos) {
    por_concepto[c.concepto] = (por_concepto[c.concepto] ?? 0) + c.monto_final;
    total += c.monto_final;
    total_calculado += c.monto_calculado;
  }
  let sena = 0;
  let pagado = 0;
  for (const p of pagos) {
    const signo = p.tipo === 'ingreso' ? 1 : -1;
    if (p.es_sena) sena += signo * p.monto_gs;
    else pagado += signo * p.monto_gs;
  }
  return {
    por_concepto,
    total_calculado,
    total,
    diferencia: total - total_calculado,
    sena,
    pagado,
    saldo: total - sena - pagado,
  };
}
