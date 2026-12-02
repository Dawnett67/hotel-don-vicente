import ExcelJS from 'exceljs';
import { FORMAS_PAGO, NOMBRE_FORMA_PAGO, type FormaPago } from '../../shared/tipos';
import { diasEntre, sumarDias, sumarMeses } from '../domain/fechas';
import type { Ctx } from '../nucleo/contexto';
import { invalido } from '../nucleo/errores';

// ───────────────────────── Períodos de comparación (RF-46)

export interface Periodo {
  desde: string;
  hasta: string;
}

const dd = (n: number) => String(n).padStart(2, '0');

function ultimoDiaMes(fecha: string): string {
  return sumarDias(sumarMeses(fecha, 1), -1);
}

const esPrimerDia = (fecha: string) => fecha.slice(8) === '01';
const esUltimoDia = (fecha: string) => fecha === ultimoDiaMes(fecha);

/** Misma fecha en otro mes, sin pasarse del último día de ese mes. */
function mismoDiaEn(mes: string, dia: number): string {
  const ultimo = Number(ultimoDiaMes(mes).slice(8));
  return `${mes.slice(0, 7)}-${dd(Math.min(dia, ultimo))}`;
}

function mesesEntre(desde: string, hasta: string): number {
  return (Number(hasta.slice(0, 4)) - Number(desde.slice(0, 4))) * 12 + Number(hasta.slice(5, 7)) - Number(desde.slice(5, 7)) + 1;
}

/**
 * Período con el que se compara "contra el anterior":
 *  - meses completos (un mes, un trimestre, un año): los mismos meses inmediatamente anteriores
 *  - un mes en curso (del 1 a un día cualquiera): los mismos días del mes anterior
 *  - del 1 de enero a un día cualquiera: el mismo tramo del año anterior
 *  - cualquier otro rango: el rango del mismo largo que termina el día anterior
 */
export function periodoAnterior(desde: string, hasta: string): Periodo {
  if (esPrimerDia(desde) && esUltimoDia(hasta)) {
    const meses = mesesEntre(desde, hasta);
    return { desde: sumarMeses(desde, -meses), hasta: sumarDias(desde, -1) };
  }
  if (esPrimerDia(desde) && desde.slice(0, 7) === hasta.slice(0, 7)) {
    const mes = sumarMeses(desde, -1);
    return { desde: mes, hasta: mismoDiaEn(mes, Number(hasta.slice(8))) };
  }
  if (desde.slice(5) === '01-01' && desde.slice(0, 4) === hasta.slice(0, 4)) return mismoPeriodoAnioAnterior(desde, hasta);
  const dias = diasEntre(desde, hasta) + 1;
  return { desde: sumarDias(desde, -dias), hasta: sumarDias(desde, -1) };
}

/** Las mismas fechas un año antes. Un mes completo sigue siendo completo (febrero de 28 o 29 días). */
export function mismoPeriodoAnioAnterior(desde: string, hasta: string): Periodo {
  const atras = (fecha: string) => {
    const mes = `${Number(fecha.slice(0, 4)) - 1}-${fecha.slice(5, 7)}-01`;
    return esUltimoDia(fecha) ? ultimoDiaMes(mes) : mismoDiaEn(mes, Number(fecha.slice(8)));
  };
  return { desde: atras(desde), hasta: atras(hasta) };
}

// ───────────────────────── Cifras de un período (RF-44)

export interface Cifras extends Periodo {
  dias: number;
  /** Días del período que ya ocurrieron: la ocupación se mide sobre ellos. */
  dias_transcurridos: number;
  habitaciones: number;
  clientes: number;
  huespedes: number;
  estadias: number;
  noches: number;
  /** Noches vendidas sobre habitaciones disponibles, en porcentaje con un decimal. */
  ocupacion: number;
  /** Ingresos devengados: cargos de la cuenta según la fecha a la que corresponden. */
  ingresos: number;
  gastos: number;
  resultado: number;
  /** Dinero efectivamente recibido en el período, por cualquier forma de pago. */
  cobrado: number;
  /** Ingreso de alojamiento por noche vendida. */
  tarifa_media: number;
}

const CONCEPTOS_ALOJAMIENTO = "('alojamiento', 'persona_adicional', 'dia_adicional')";
const CONCEPTOS_NOCHE = "('alojamiento', 'dia_adicional')";

/** Solo cuentan los cargos vigentes de estadías no anuladas, y nunca los de noches que todavía no ocurrieron. */
const CARGOS_VALIDOS = "c.anulado = 0 AND e.estado <> 'anulada'";

const NETO_COBRADO = `CASE WHEN m.tipo = 'ingreso' AND m.concepto IN ('cobro_estadia', 'sena') THEN m.monto_gs
       WHEN m.tipo = 'egreso' AND m.concepto IN ('vuelto', 'devolucion') THEN -m.monto_gs ELSE 0 END`;

const redondear1 = (n: number) => Math.round(n * 10) / 10;

function habitacionesActivas(ctx: Ctx): number {
  return ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM habitaciones WHERE activo = 1')!.n;
}

function validarRango(desde: string, hasta: string) {
  if (hasta < desde) throw invalido('La fecha "hasta" no puede ser anterior a la fecha "desde"');
  if (diasEntre(desde, hasta) > 366 * 6) throw invalido('El rango de fechas es demasiado amplio');
}

/** Último día del período que ya ocurrió, o null si el período es todo futuro. */
function topeDe(ctx: Ctx, desde: string, hasta: string): string | null {
  const hoy = ctx.hoy();
  const tope = hasta < hoy ? hasta : hoy;
  return tope < desde ? null : tope;
}

function ocupacionDe(noches: number, habitaciones: number, dias: number): number {
  return habitaciones > 0 && dias > 0 ? redondear1((noches / (habitaciones * dias)) * 100) : 0;
}

export function cifras(ctx: Ctx, desde: string, hasta: string): Cifras {
  const { db } = ctx;
  const tope = topeDe(ctx, desde, hasta);
  const habitaciones = habitacionesActivas(ctx);
  const dias_transcurridos = tope ? diasEntre(desde, tope) + 1 : 0;

  const cargos = db.get<{ ingresos: number; noches: number; alojamiento: number }>(
    `SELECT COALESCE(SUM(c.monto_final), 0) AS ingresos,
            COALESCE(SUM(CASE WHEN c.concepto IN ${CONCEPTOS_NOCHE} THEN 1 ELSE 0 END), 0) AS noches,
            COALESCE(SUM(CASE WHEN c.concepto IN ${CONCEPTOS_ALOJAMIENTO} THEN c.monto_final ELSE 0 END), 0) AS alojamiento
     FROM cargos c JOIN estadias e ON e.id = c.estadia_id
     WHERE ${CARGOS_VALIDOS} AND c.fecha BETWEEN ? AND ?`,
    desde,
    tope ?? sumarDias(desde, -1),
  )!;
  const estadias = db.get<{ estadias: number; clientes: number }>(
    `SELECT COUNT(*) AS estadias, COUNT(DISTINCT titular_id) AS clientes FROM estadias
     WHERE estado <> 'anulada' AND substr(entrada, 1, 10) BETWEEN ? AND ?`,
    desde,
    hasta,
  )!;
  const huespedes = db.get<{ n: number }>(
    `SELECT COUNT(DISTINCT eh.cliente_id) AS n FROM estadia_huespedes eh JOIN estadias e ON e.id = eh.estadia_id
     WHERE eh.anulado = 0 AND e.estado <> 'anulada' AND substr(e.entrada, 1, 10) BETWEEN ? AND ?`,
    desde,
    hasta,
  )!.n;
  const gastos = db.get<{ total: number }>(
    'SELECT COALESCE(SUM(monto), 0) AS total FROM gastos WHERE anulado = 0 AND substr(fecha, 1, 10) BETWEEN ? AND ?',
    desde,
    hasta,
  )!.total;
  const cobrado = db.get<{ total: number }>(
    `SELECT COALESCE(SUM(${NETO_COBRADO}), 0) AS total FROM movimientos m WHERE m.anulado = 0 AND substr(m.fecha, 1, 10) BETWEEN ? AND ?`,
    desde,
    hasta,
  )!.total;

  return {
    desde,
    hasta,
    dias: diasEntre(desde, hasta) + 1,
    dias_transcurridos,
    habitaciones,
    clientes: estadias.clientes,
    huespedes,
    estadias: estadias.estadias,
    noches: cargos.noches,
    ocupacion: ocupacionDe(cargos.noches, habitaciones, dias_transcurridos),
    ingresos: cargos.ingresos,
    gastos,
    resultado: cargos.ingresos - gastos,
    cobrado,
    tarifa_media: cargos.noches > 0 ? Math.round(cargos.alojamiento / cargos.noches) : 0,
  };
}

// ───────────────────────── Desgloses (RF-45)

/** Conceptos del reporte: el día adicional se informa junto con las horas extra. */
export const CONCEPTOS_REPORTE = [
  ['alojamiento', 'Alojamiento'],
  ['persona_adicional', 'Personas adicionales'],
  ['desayuno', 'Desayunos'],
  ['hora_extra', 'Horas extra y día adicional'],
  ['consumo', 'Consumos'],
  ['dano', 'Daños y pérdidas'],
  ['ajuste', 'Ajustes'],
] as const;

export type ConceptoReporte = (typeof CONCEPTOS_REPORTE)[number][0];

function montosPorConcepto(ctx: Ctx, p: Periodo): Record<string, number> {
  const tope = topeDe(ctx, p.desde, p.hasta);
  if (!tope) return {};
  const filas = ctx.db.all<{ concepto: string; monto: number }>(
    `SELECT CASE WHEN c.concepto = 'dia_adicional' THEN 'hora_extra' ELSE c.concepto END AS concepto, SUM(c.monto_final) AS monto
     FROM cargos c JOIN estadias e ON e.id = c.estadia_id
     WHERE ${CARGOS_VALIDOS} AND c.fecha BETWEEN ? AND ? GROUP BY 1`,
    p.desde,
    tope,
  );
  return Object.fromEntries(filas.map((f) => [f.concepto, f.monto]));
}

function montosPorFormaPago(ctx: Ctx, p: Periodo): Record<string, number> {
  const filas = ctx.db.all<{ forma_pago: string; monto: number }>(
    `SELECT m.forma_pago, SUM(${NETO_COBRADO}) AS monto FROM movimientos m
     WHERE m.anulado = 0 AND substr(m.fecha, 1, 10) BETWEEN ? AND ? GROUP BY m.forma_pago`,
    p.desde,
    p.hasta,
  );
  return Object.fromEntries(filas.map((f) => [f.forma_pago, f.monto]));
}

function gastosPorCategoria(ctx: Ctx, p: Periodo): { categoria: string; monto: number }[] {
  return ctx.db.all(
    `SELECT cg.nombre AS categoria, SUM(g.monto) AS monto FROM gastos g JOIN categorias_gasto cg ON cg.id = g.categoria_id
     WHERE g.anulado = 0 AND substr(g.fecha, 1, 10) BETWEEN ? AND ? GROUP BY cg.id ORDER BY monto DESC`,
    p.desde,
    p.hasta,
  );
}

export interface Resumen {
  /** El período todavía no terminó: las comparaciones se hacen contra los mismos días transcurridos. */
  en_curso: boolean;
  periodo: Cifras;
  anterior: Cifras;
  anio_anterior: Cifras;
  por_concepto: { concepto: ConceptoReporte; nombre: string; monto: number; anterior: number; anio_anterior: number }[];
  por_forma_pago: { forma_pago: FormaPago; nombre: string; monto: number; anterior: number; anio_anterior: number }[];
  gastos_por_categoria: { categoria: string; monto: number }[];
}

export function resumen(ctx: Ctx, desde: string, hasta: string): Resumen {
  validarRango(desde, hasta);
  const hoy = ctx.hoy();
  const en_curso = desde <= hoy && hoy < hasta;
  // un período en curso se compara contra lo mismo que lleva transcurrido, para no enfrentar 3 días con un mes entero
  const comparable = en_curso ? hoy : hasta;
  const anterior = periodoAnterior(desde, comparable);
  const anioAnterior = mismoPeriodoAnioAnterior(desde, comparable);
  const periodo = { desde, hasta };

  const conceptos = [periodo, anterior, anioAnterior].map((p) => montosPorConcepto(ctx, p));
  const formas = [periodo, anterior, anioAnterior].map((p) => montosPorFormaPago(ctx, p));

  return {
    en_curso,
    periodo: cifras(ctx, desde, hasta),
    anterior: cifras(ctx, anterior.desde, anterior.hasta),
    anio_anterior: cifras(ctx, anioAnterior.desde, anioAnterior.hasta),
    por_concepto: CONCEPTOS_REPORTE.map(([concepto, nombre]) => ({
      concepto,
      nombre,
      monto: conceptos[0][concepto] ?? 0,
      anterior: conceptos[1][concepto] ?? 0,
      anio_anterior: conceptos[2][concepto] ?? 0,
    })),
    por_forma_pago: FORMAS_PAGO.map((forma_pago) => ({
      forma_pago,
      nombre: NOMBRE_FORMA_PAGO[forma_pago],
      monto: formas[0][forma_pago] ?? 0,
      anterior: formas[1][forma_pago] ?? 0,
      anio_anterior: formas[2][forma_pago] ?? 0,
    })),
    gastos_por_categoria: gastosPorCategoria(ctx, periodo),
  };
}

// ───────────────────────── Serie mensual

export interface MesSerie {
  mes: number;
  estadias: number;
  noches: number;
  ocupacion: number;
  ingresos: number;
  gastos: number;
  resultado: number;
  /** El mes todavía no empezó. */
  futuro: boolean;
}

function mesesDe(ctx: Ctx, anio: number): MesSerie[] {
  const { db } = ctx;
  const hoy = ctx.hoy();
  const desde = `${anio}-01-01`;
  const hasta = `${anio}-12-31`;
  const tope = topeDe(ctx, desde, hasta) ?? sumarDias(desde, -1);
  const habitaciones = habitacionesActivas(ctx);

  const porMes = <T extends { mes: string }>(filas: T[]) => new Map(filas.map((f) => [Number(f.mes.slice(5, 7)), f]));
  const cargos = porMes(
    db.all<{ mes: string; ingresos: number; noches: number }>(
      `SELECT substr(c.fecha, 1, 7) AS mes, SUM(c.monto_final) AS ingresos,
              SUM(CASE WHEN c.concepto IN ${CONCEPTOS_NOCHE} THEN 1 ELSE 0 END) AS noches
       FROM cargos c JOIN estadias e ON e.id = c.estadia_id
       WHERE ${CARGOS_VALIDOS} AND c.fecha BETWEEN ? AND ? GROUP BY 1`,
      desde,
      tope,
    ),
  );
  const estadias = porMes(
    db.all<{ mes: string; n: number }>(
      `SELECT substr(entrada, 1, 7) AS mes, COUNT(*) AS n FROM estadias
       WHERE estado <> 'anulada' AND substr(entrada, 1, 10) BETWEEN ? AND ? GROUP BY 1`,
      desde,
      hasta,
    ),
  );
  const gastos = porMes(
    db.all<{ mes: string; total: number }>(
      'SELECT substr(fecha, 1, 7) AS mes, SUM(monto) AS total FROM gastos WHERE anulado = 0 AND substr(fecha, 1, 10) BETWEEN ? AND ? GROUP BY 1',
      desde,
      hasta,
    ),
  );

  return Array.from({ length: 12 }, (_, i) => {
    const mes = i + 1;
    const primero = `${anio}-${dd(mes)}-01`;
    const ultimo = ultimoDiaMes(primero);
    const futuro = primero > hoy;
    const dias = futuro ? 0 : diasEntre(primero, ultimo < hoy ? ultimo : hoy) + 1;
    const ingresos = cargos.get(mes)?.ingresos ?? 0;
    const noches = cargos.get(mes)?.noches ?? 0;
    const gasto = gastos.get(mes)?.total ?? 0;
    return {
      mes,
      estadias: estadias.get(mes)?.n ?? 0,
      noches,
      ocupacion: ocupacionDe(noches, habitaciones, dias),
      ingresos,
      gastos: gasto,
      resultado: ingresos - gasto,
      futuro,
    };
  });
}

export function serie(ctx: Ctx, anio: number) {
  const meses = mesesDe(ctx, anio);
  const anterior = mesesDe(ctx, anio - 1);
  const sumar = (lista: MesSerie[]) => ({
    estadias: lista.reduce((s, m) => s + m.estadias, 0),
    noches: lista.reduce((s, m) => s + m.noches, 0),
    ingresos: lista.reduce((s, m) => s + m.ingresos, 0),
    gastos: lista.reduce((s, m) => s + m.gastos, 0),
    resultado: lista.reduce((s, m) => s + m.resultado, 0),
  });
  return { anio, meses, anterior, total: sumar(meses), total_anterior: sumar(anterior) };
}

// ───────────────────────── Temporadas (RF-46)

export function temporadas(ctx: Ctx) {
  const hoy = ctx.hoy();
  const lista = ctx.db.all<{ id: number; nombre: string; fecha_inicio: string; fecha_fin: string; activo: number }>(
    'SELECT id, nombre, fecha_inicio, fecha_fin, activo FROM temporadas ORDER BY fecha_inicio DESC',
  );
  return lista.map((t) => {
    const c = cifras(ctx, t.fecha_inicio, t.fecha_fin);
    return {
      id: t.id,
      nombre: t.nombre,
      fecha_inicio: t.fecha_inicio,
      fecha_fin: t.fecha_fin,
      activo: t.activo,
      futura: t.fecha_inicio > hoy,
      en_curso: t.fecha_inicio <= hoy && hoy <= t.fecha_fin,
      dias: c.dias,
      estadias: c.estadias,
      huespedes: c.huespedes,
      noches: c.noches,
      ocupacion: c.ocupacion,
      ingresos: c.ingresos,
      ingreso_por_dia: c.dias_transcurridos > 0 ? Math.round(c.ingresos / c.dias_transcurridos) : 0,
      ingreso_por_noche: c.tarifa_media,
    };
  });
}

// ───────────────────────── Rankings (RF-47)

export function rankings(ctx: Ctx, desde: string, hasta: string, limite = 10) {
  validarRango(desde, hasta);
  const { db } = ctx;
  const hoy = ctx.hoy();
  const tope = topeDe(ctx, desde, hasta) ?? sumarDias(desde, -1);

  const tipos = db.all<{ tipo: string; noches: number; ingresos: number; estadias: number }>(
    `SELECT t.nombre AS tipo,
            SUM(CASE WHEN c.concepto IN ${CONCEPTOS_NOCHE} THEN 1 ELSE 0 END) AS noches,
            SUM(c.monto_final) AS ingresos,
            COUNT(DISTINCT c.estadia_id) AS estadias
     FROM cargos c
     JOIN estadias e ON e.id = c.estadia_id
     JOIN habitaciones h ON h.id = c.habitacion_id
     JOIN tipos_habitacion t ON t.id = h.tipo_id
     WHERE ${CARGOS_VALIDOS} AND c.concepto IN ${CONCEPTOS_ALOJAMIENTO} AND c.fecha BETWEEN ? AND ?
     GROUP BY t.id ORDER BY noches DESC, ingresos DESC`,
    desde,
    tope,
  );

  const clientes = db.all<{ id: number; nombre: string; documento: string | null; estadias: number; noches: number; total: number }>(
    `SELECT cl.id, trim(cl.nombre || ' ' || cl.apellido) AS nombre, cl.documento,
            COUNT(*) AS estadias,
            COALESCE(SUM((SELECT COUNT(*) FROM cargos c WHERE c.estadia_id = e.id AND c.anulado = 0 AND c.concepto IN ${CONCEPTOS_NOCHE} AND c.fecha <= ?)), 0) AS noches,
            COALESCE(SUM((SELECT SUM(c.monto_final) FROM cargos c WHERE c.estadia_id = e.id AND c.anulado = 0 AND c.fecha <= ?)), 0) AS total
     FROM estadias e JOIN clientes cl ON cl.id = e.titular_id
     WHERE e.estado <> 'anulada' AND substr(e.entrada, 1, 10) BETWEEN ? AND ?
     GROUP BY cl.id ORDER BY estadias DESC, total DESC LIMIT ?`,
    hoy,
    hoy,
    desde,
    hasta,
    limite,
  );

  const productos = db.all<{ producto: string; cantidad: number; monto: number }>(
    `SELECT COALESCE(p.nombre, c.descripcion) AS producto, SUM(c.cantidad) AS cantidad, SUM(c.monto_final) AS monto
     FROM cargos c JOIN estadias e ON e.id = c.estadia_id LEFT JOIN productos p ON p.id = c.producto_id
     WHERE ${CARGOS_VALIDOS} AND c.concepto = 'consumo' AND c.fecha BETWEEN ? AND ?
     GROUP BY COALESCE(p.nombre, c.descripcion) ORDER BY cantidad DESC, monto DESC LIMIT ?`,
    desde,
    tope,
    limite,
  );

  return { tipos, clientes, productos };
}

// ───────────────────────── Exportación a Excel (RF-48)

const fechaTexto = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}${iso.length > 10 ? ` ${iso.slice(11, 16)}` : ''}` : '');

const BORDO = 'FF7A1E2C';
const FORMATO_GS = '#,##0';
const FORMATO_PCT = '0.0"%"';

function encabezar(fila: ExcelJS.Row) {
  fila.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  fila.alignment = { vertical: 'middle' };
  fila.height = 20;
  fila.eachCell((celda) => {
    celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BORDO } };
  });
}

function titular(hoja: ExcelJS.Worksheet, hotel: string, titulo: string, desde: string, hasta: string) {
  hoja.addRow([hotel]).font = { bold: true, size: 14, color: { argb: BORDO } };
  hoja.addRow([titulo]).font = { bold: true, size: 11 };
  hoja.addRow([`Período: ${fechaTexto(desde)} al ${fechaTexto(hasta)}`]).font = { color: { argb: 'FF5C5350' } };
  hoja.addRow([]);
}

function tabla(hoja: ExcelJS.Worksheet, columnas: string[], filas: (string | number | null)[][], formatos: (string | undefined)[] = []) {
  encabezar(hoja.addRow(columnas));
  for (const datos of filas) {
    const fila = hoja.addRow(datos);
    formatos.forEach((formato, i) => {
      if (formato) fila.getCell(i + 1).numFmt = formato;
    });
  }
}

function anchos(hoja: ExcelJS.Worksheet, medidas: number[]) {
  medidas.forEach((ancho, i) => {
    hoja.getColumn(i + 1).width = ancho;
  });
}

export async function excel(ctx: Ctx, desde: string, hasta: string): Promise<Uint8Array> {
  const r = resumen(ctx, desde, hasta);
  const rk = rankings(ctx, desde, hasta, 20);
  const hotel = ctx.config('hotel').nombre;
  const hoy = ctx.hoy();
  const libro = new ExcelJS.Workbook();
  libro.creator = hotel;
  libro.created = new Date();

  // ── Resumen
  const hResumen = libro.addWorksheet('Resumen');
  titular(hResumen, hotel, 'Análisis histórico', desde, hasta);
  const rango = (c: Cifras) => `${fechaTexto(c.desde)} al ${fechaTexto(c.hasta)}`;
  encabezar(hResumen.addRow(['Indicador', 'Período', 'Período anterior', 'Mismo período del año anterior']));
  hResumen.addRow(['Fechas', rango(r.periodo), rango(r.anterior), rango(r.anio_anterior)]).font = { italic: true, color: { argb: 'FF5C5350' } };
  const indicadores: [string, keyof Cifras, string][] = [
    ['Clientes', 'clientes', FORMATO_GS],
    ['Huéspedes', 'huespedes', FORMATO_GS],
    ['Estadías', 'estadias', FORMATO_GS],
    ['Noches vendidas', 'noches', FORMATO_GS],
    ['Ocupación', 'ocupacion', FORMATO_PCT],
    ['Tarifa media por noche', 'tarifa_media', FORMATO_GS],
    ['Ingresos totales', 'ingresos', FORMATO_GS],
    ['Gastos totales', 'gastos', FORMATO_GS],
    ['Resultado', 'resultado', FORMATO_GS],
    ['Cobrado en el período', 'cobrado', FORMATO_GS],
  ];
  for (const [nombre, clave, formato] of indicadores) {
    const fila = hResumen.addRow([nombre, r.periodo[clave], r.anterior[clave], r.anio_anterior[clave]]);
    for (const columna of [2, 3, 4]) fila.getCell(columna).numFmt = formato;
    if (clave === 'resultado') fila.font = { bold: true };
  }
  if (r.en_curso) {
    hResumen.addRow([]);
    hResumen.addRow(['El período está en curso: las comparaciones usan los mismos días transcurridos.']).font = { italic: true, color: { argb: 'FF8C827E' } };
  }
  if (r.gastos_por_categoria.length > 0) {
    hResumen.addRow([]);
    tabla(hResumen, ['Gastos por categoría', 'Monto'], r.gastos_por_categoria.map((g) => [g.categoria, g.monto]), [undefined, FORMATO_GS]);
  }
  anchos(hResumen, [34, 24, 24, 30]);

  // ── Ingresos por concepto
  const hConceptos = libro.addWorksheet('Ingresos por concepto');
  titular(hConceptos, hotel, 'Ingresos por concepto', desde, hasta);
  const totalConceptos = r.periodo.ingresos;
  tabla(
    hConceptos,
    ['Concepto', 'Monto', 'Participación', 'Período anterior', 'Mismo período del año anterior'],
    r.por_concepto.map((c) => [c.nombre, c.monto, totalConceptos ? redondear1((c.monto / totalConceptos) * 100) : 0, c.anterior, c.anio_anterior]),
    [undefined, FORMATO_GS, FORMATO_PCT, FORMATO_GS, FORMATO_GS],
  );
  const pieConceptos = hConceptos.addRow(['Total', totalConceptos, totalConceptos ? 100 : 0, r.anterior.ingresos, r.anio_anterior.ingresos]);
  pieConceptos.font = { bold: true };
  [2, 4, 5].forEach((c) => (pieConceptos.getCell(c).numFmt = FORMATO_GS));
  pieConceptos.getCell(3).numFmt = FORMATO_PCT;
  anchos(hConceptos, [32, 18, 16, 20, 30]);

  // ── Formas de pago
  const hFormas = libro.addWorksheet('Formas de pago');
  titular(hFormas, hotel, 'Cobrado por forma de pago', desde, hasta);
  const totalFormas = r.periodo.cobrado;
  tabla(
    hFormas,
    ['Forma de pago', 'Monto', 'Participación', 'Período anterior', 'Mismo período del año anterior'],
    r.por_forma_pago.map((f) => [f.nombre, f.monto, totalFormas ? redondear1((f.monto / totalFormas) * 100) : 0, f.anterior, f.anio_anterior]),
    [undefined, FORMATO_GS, FORMATO_PCT, FORMATO_GS, FORMATO_GS],
  );
  const pieFormas = hFormas.addRow(['Total', totalFormas, totalFormas ? 100 : 0, r.anterior.cobrado, r.anio_anterior.cobrado]);
  pieFormas.font = { bold: true };
  [2, 4, 5].forEach((c) => (pieFormas.getCell(c).numFmt = FORMATO_GS));
  pieFormas.getCell(3).numFmt = FORMATO_PCT;
  hFormas.addRow([]);
  hFormas.addRow(['Incluye cobros de estadías y señas de reservas, menos vueltos y devoluciones.']).font = { italic: true, color: { argb: 'FF8C827E' } };
  anchos(hFormas, [26, 18, 16, 20, 30]);

  // ── Rankings
  const hRankings = libro.addWorksheet('Rankings');
  titular(hRankings, hotel, 'Rankings', desde, hasta);
  hRankings.addRow(['Tipos de habitación más vendidos']).font = { bold: true };
  tabla(hRankings, ['Tipo', 'Noches', 'Estadías', 'Ingresos'], rk.tipos.map((t) => [t.tipo, t.noches, t.estadias, t.ingresos]), [undefined, FORMATO_GS, FORMATO_GS, FORMATO_GS]);
  hRankings.addRow([]);
  hRankings.addRow(['Clientes más frecuentes']).font = { bold: true };
  tabla(hRankings, ['Cliente', 'Estadías', 'Noches', 'Total', 'Documento'], rk.clientes.map((c) => [c.nombre, c.estadias, c.noches, c.total, c.documento]), [undefined, FORMATO_GS, FORMATO_GS, FORMATO_GS]);
  hRankings.addRow([]);
  hRankings.addRow(['Productos más consumidos']).font = { bold: true };
  tabla(hRankings, ['Producto', 'Cantidad', 'Monto'], rk.productos.map((p) => [p.producto, p.cantidad, p.monto]), [undefined, FORMATO_GS, FORMATO_GS]);
  anchos(hRankings, [34, 14, 14, 18, 16]);

  // ── Detalle de estadías
  const hDetalle = libro.addWorksheet('Detalle de estadías', { views: [{ state: 'frozen', ySplit: 1 }] });
  const suma = (concepto: string) =>
    `COALESCE((SELECT SUM(c.monto_final) FROM cargos c WHERE c.estadia_id = e.id AND c.anulado = 0 AND c.fecha <= ? AND c.concepto IN (${concepto})), 0)`;
  const columnasMonto = ["'alojamiento'", "'persona_adicional'", "'desayuno'", "'hora_extra', 'dia_adicional'", "'consumo'", "'dano'", "'ajuste'"];
  const detalle = ctx.db.all<Record<string, string | number | null>>(
    `SELECT e.id, h.numero, t.nombre AS tipo, trim(cl.nombre || ' ' || cl.apellido) AS titular, cl.documento,
            e.entrada, COALESCE(e.salida, e.salida_prevista) AS salida, e.estado,
            (SELECT COUNT(*) FROM estadia_huespedes eh WHERE eh.estadia_id = e.id AND eh.anulado = 0) AS personas,
            (SELECT COUNT(*) FROM cargos c WHERE c.estadia_id = e.id AND c.anulado = 0 AND c.fecha <= ? AND c.concepto IN ${CONCEPTOS_NOCHE}) AS noches,
            ${columnasMonto.map((c, i) => `${suma(c)} AS m${i}`).join(',\n            ')},
            COALESCE((SELECT SUM(c.monto_final) FROM cargos c WHERE c.estadia_id = e.id AND c.anulado = 0 AND c.fecha <= ?), 0) AS total,
            COALESCE((SELECT SUM(${NETO_COBRADO}) FROM movimientos m WHERE m.anulado = 0
                      AND (m.estadia_id = e.id OR (m.estadia_id IS NULL AND m.reserva_id IS NOT NULL AND m.reserva_id = e.reserva_id))), 0) AS cobrado
     FROM estadias e
     JOIN habitaciones h ON h.id = e.habitacion_id
     JOIN tipos_habitacion t ON t.id = h.tipo_id
     JOIN clientes cl ON cl.id = e.titular_id
     WHERE e.estado <> 'anulada' AND substr(e.entrada, 1, 10) BETWEEN ? AND ?
     ORDER BY e.entrada`,
    hoy,
    ...columnasMonto.map(() => hoy),
    hoy,
    desde,
    hasta,
  );
  const encabezados = ['Estadía', 'Habitación', 'Tipo', 'Titular', 'Documento', 'Entrada', 'Salida', 'Estado', 'Personas', 'Noches', 'Alojamiento', 'Personas adicionales', 'Desayunos', 'Horas extra y día adicional', 'Consumos', 'Daños y pérdidas', 'Ajustes', 'Total', 'Cobrado'];
  encabezar(hDetalle.addRow(encabezados));
  const ESTADO: Record<string, string> = { activa: 'En curso', finalizada: 'Finalizada' };
  const totales = new Array<number>(11).fill(0);
  for (const d of detalle) {
    const montos = [d.personas, d.noches, d.m0, d.m1, d.m2, d.m3, d.m4, d.m5, d.m6, d.total, d.cobrado].map(Number);
    montos.forEach((m, i) => (totales[i] += m));
    const fila = hDetalle.addRow([
      d.id,
      String(d.numero),
      d.tipo,
      d.titular,
      d.documento,
      fechaTexto(String(d.entrada)),
      d.estado === 'activa' ? `${fechaTexto(String(d.salida))} (prevista)` : fechaTexto(String(d.salida)),
      ESTADO[String(d.estado)] ?? String(d.estado),
      ...montos,
    ]);
    for (let c = 9; c <= 19; c++) fila.getCell(c).numFmt = FORMATO_GS;
  }
  const pie = hDetalle.addRow(['Total', null, null, `${detalle.length} ${detalle.length === 1 ? 'estadía' : 'estadías'}`, null, null, null, null, ...totales]);
  pie.font = { bold: true };
  for (let c = 9; c <= 19; c++) pie.getCell(c).numFmt = FORMATO_GS;
  anchos(hDetalle, [9, 11, 16, 30, 13, 17, 26, 12, 10, 9, 15, 15, 13, 15, 13, 15, 12, 15, 15]);
  hDetalle.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: encabezados.length } };

  return new Uint8Array(await libro.xlsx.writeBuffer());
}
