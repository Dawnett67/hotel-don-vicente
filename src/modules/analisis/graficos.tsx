/**
 * Gráficos del análisis, dibujados a mano en SVG.
 * Reglas: una sola escala por gráfico, columnas finas con la punta redondeada y la base recta,
 * grilla de líneas finas, leyenda siempre visible, textos en los tonos de texto (nunca en el color de la serie)
 * y los mismos valores disponibles en la tabla de al lado, sin depender del cursor.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { gs, nombreMes, nombreMesCorto, num } from '../../formato';
import type { MesSerie } from './tipos';

/** Paleta validada para daltonismo y contraste sobre blanco (bordó, ocre y azul; gris para la referencia). */
export const COLOR = {
  ingresos: '#92303e',
  gastos: '#b8791e',
  resultado: '#2670ab',
  referencia: '#8c827e',
} as const;

const decimal = new Intl.NumberFormat('es-PY', { maximumFractionDigits: 1 });
export const porcentaje = (n: number) => `${decimal.format(n)} %`;
const mayuscula = (texto: string) => texto.replace(/^./, (l) => l.toUpperCase());

function useAncho<T extends HTMLElement>(inicial = 760) {
  const ref = useRef<T>(null);
  const [ancho, setAncho] = useState(inicial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setAncho(Math.max(340, Math.round(el.clientWidth)));
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, []);
  return [ref, ancho] as const;
}

/** Marcas redondas para el eje (0 · 25 M · 50 M…): el paso "lindo" más chico que cubre el rango en pocos tramos. */
export function marcas(min: number, max: number, tramos = 5): number[] {
  if (max <= min) return [0, 1];
  const potencia = 10 ** Math.floor(Math.log10((max - min) / tramos));
  const pasos = [1, 2, 2.5, 5, 10, 20, 25, 50].map((m) => m * potencia);
  const cubre = (paso: number) => Math.ceil(max / paso) - Math.floor(min / paso) <= tramos;
  const paso = pasos.find(cubre) ?? pasos[pasos.length - 1];
  const lista: number[] = [];
  for (let v = Math.floor(min / paso) * paso; v <= Math.ceil(max / paso) * paso + paso / 2; v += paso) lista.push(Math.round(v));
  return lista;
}

/** Un solo estilo por eje: todo en millones, todo en miles o todo completo. */
function formatoEje(maximo: number): (v: number) => string {
  if (maximo >= 1_000_000) return (v) => (v === 0 ? '0' : `${decimal.format(v / 1_000_000)} M`);
  if (maximo >= 10_000) return (v) => (v === 0 ? '0' : `${decimal.format(v / 1_000)} mil`);
  return (v) => num(v);
}

/** Columna con la punta redondeada y la base recta. */
function columna(x: number, y: number, ancho: number, alto: number, radio = 4): string {
  if (alto <= 0) return '';
  const r = Math.min(radio, ancho / 2, alto);
  return `M${x},${y + alto}V${y + r}Q${x},${y} ${x + r},${y}H${x + ancho - r}Q${x + ancho},${y} ${x + ancho},${y + r}V${y + alto}Z`;
}

interface Margen {
  arriba: number;
  derecha: number;
  abajo: number;
  izquierda: number;
}

interface PropsMarco {
  ancho: number;
  alto: number;
  margen: Margen;
  marcasY: number[];
  y: (v: number) => number;
  rotuloY: (v: number) => string;
  meses: MesSerie[];
  activo: number | null;
  alActivar: (i: number | null) => void;
  descripcion: (i: number) => string;
  titulo: string;
  children: ReactNode;
}

/** Ejes, grilla y bandas de interacción compartidos por los gráficos mensuales. */
function Marco({ ancho, alto, margen, marcasY, y, rotuloY, meses, activo, alActivar, descripcion, titulo, children }: PropsMarco) {
  const interior = ancho - margen.izquierda - margen.derecha;
  const banda = interior / 12;
  const base = alto - margen.abajo;
  return (
    <svg viewBox={`0 0 ${ancho} ${alto}`} role="group" aria-label={titulo} className="ana-svg" style={{ aspectRatio: `${ancho} / ${alto}` }}>
      {activo != null && <rect x={margen.izquierda + banda * activo} y={margen.arriba} width={banda} height={base - margen.arriba} fill="var(--fondo-2)" />}
      {marcasY.map((v) => (
        <g key={v}>
          <line x1={margen.izquierda} x2={ancho - margen.derecha} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--linea-fuerte)' : 'var(--linea)'} strokeWidth={1} />
          <text x={margen.izquierda - 8} y={y(v)} dy="0.32em" textAnchor="end" className="ana-eje">
            {rotuloY(v)}
          </text>
        </g>
      ))}
      {meses.map((m, i) => (
        <text key={m.mes} x={margen.izquierda + banda * (i + 0.5)} y={base + 17} textAnchor="middle" className={`ana-eje ${m.futuro ? 'ana-eje-tenue' : ''}`}>
          {banda < 40 ? nombreMesCorto(m.mes).slice(0, 1).toUpperCase() : nombreMesCorto(m.mes)}
        </text>
      ))}
      {children}
      {meses.map((m, i) => (
        <rect
          key={m.mes}
          className="ana-banda"
          x={margen.izquierda + banda * i}
          y={margen.arriba}
          width={banda}
          height={base - margen.arriba + margen.abajo}
          fill="transparent"
          tabIndex={0}
          role="img"
          aria-label={descripcion(i)}
          onPointerEnter={() => alActivar(i)}
          onPointerLeave={() => alActivar(null)}
          onFocus={() => alActivar(i)}
          onBlur={() => alActivar(null)}
        />
      ))}
    </svg>
  );
}

interface FilaAyuda {
  clave: 'caja' | 'linea';
  color: string;
  nombre: string;
  valor: string;
}

/** Un solo recuadro con todas las series del mes: el valor manda y el nombre acompaña. */
function Ayuda({ x, ancho, titulo, filas, nota }: { x: number; ancho: number; titulo: string; filas: FilaAyuda[]; nota?: string }) {
  const aLaIzquierda = x > ancho / 2;
  return (
    <div className="ana-ayuda" style={aLaIzquierda ? { right: ancho - x + 14 } : { left: x + 14 }} role="status">
      <div className="ana-ayuda-titulo">{titulo}</div>
      {filas.map((f) => (
        <div className="ana-ayuda-fila" key={f.nombre}>
          <span className={`ana-clave ana-clave-${f.clave}`} style={{ background: f.color }} />
          <span className="ana-ayuda-nombre">{f.nombre}</span>
          <strong className="num">{f.valor}</strong>
        </div>
      ))}
      {nota && <div className="ana-ayuda-nota">{nota}</div>}
    </div>
  );
}

export function Leyenda({ items }: { items: { clave: 'caja' | 'linea'; color: string; nombre: string }[] }) {
  return (
    <div className="ana-leyenda">
      {items.map((i) => (
        <span key={i.nombre}>
          <span className={`ana-clave ana-clave-${i.clave}`} style={{ background: i.color }} />
          {i.nombre}
        </span>
      ))}
    </div>
  );
}

interface PropsMensual {
  anio: number;
  meses: MesSerie[];
  anterior: MesSerie[];
  /** Mes en curso (1 a 12) si el año mostrado es el actual. */
  mesEnCurso: number | null;
}

/** Ingresos y gastos en columnas, resultado en línea, e ingresos del año anterior como marca de referencia. */
export function GraficoMensual({ anio, meses, anterior, mesEnCurso }: PropsMensual) {
  const [ref, ancho] = useAncho<HTMLDivElement>();
  const [activo, setActivo] = useState<number | null>(null);
  const alto = 300;
  const margen = { arriba: 12, derecha: 6, abajo: 26, izquierda: 52 };
  const visibles = meses.filter((m) => !m.futuro);
  const maximo = Math.max(1, ...visibles.flatMap((m) => [m.ingresos, m.gastos, m.resultado]), ...anterior.map((m) => m.ingresos));
  const minimo = Math.min(0, ...visibles.map((m) => m.resultado));
  const marcasY = marcas(minimo, maximo);
  const [y0, y1] = [marcasY[0], marcasY[marcasY.length - 1]];
  const altoInterior = alto - margen.arriba - margen.abajo;
  const y = (v: number) => margen.arriba + altoInterior - ((v - y0) / (y1 - y0)) * altoInterior;
  const banda = (ancho - margen.izquierda - margen.derecha) / 12;
  const centro = (i: number) => margen.izquierda + banda * (i + 0.5);
  const grosor = Math.max(5, Math.min(16, banda * 0.24));
  const hayAnterior = anterior.some((m) => m.ingresos > 0);
  const linea = visibles.map((m, i) => `${i === 0 ? 'M' : 'L'}${centro(m.mes - 1)},${y(m.resultado)}`).join('');

  const descripcion = (i: number) => {
    const m = meses[i];
    if (m.futuro) return `${nombreMes(m.mes)} de ${anio}: todavía sin datos`;
    return `${nombreMes(m.mes)} de ${anio}: ingresos ${gs(m.ingresos)}, gastos ${gs(m.gastos)}, resultado ${gs(m.resultado)}`;
  };

  const m = activo != null ? meses[activo] : null;
  const previo = activo != null ? anterior[activo] : null;

  return (
    <div className="ana-grafico" ref={ref}>
      <Leyenda
        items={[
          { clave: 'caja', color: COLOR.ingresos, nombre: `Ingresos ${anio}` },
          { clave: 'caja', color: COLOR.gastos, nombre: 'Gastos' },
          { clave: 'linea', color: COLOR.resultado, nombre: 'Resultado' },
          ...(hayAnterior ? [{ clave: 'linea' as const, color: COLOR.referencia, nombre: `Ingresos ${anio - 1}` }] : []),
        ]}
      />
      <div className="ana-lienzo">
        <Marco
          ancho={ancho}
          alto={alto}
          margen={margen}
          marcasY={marcasY}
          y={y}
          rotuloY={formatoEje(Math.max(Math.abs(y0), y1))}
          meses={meses}
          activo={activo}
          alActivar={setActivo}
          descripcion={descripcion}
          titulo={`Ingresos, gastos y resultado por mes de ${anio}`}
        >
          {visibles.map((v) => {
            const x = centro(v.mes - 1);
            return (
              <g key={v.mes}>
                <path d={columna(x - grosor - 1, y(v.ingresos), grosor, y(0) - y(v.ingresos))} fill={COLOR.ingresos} />
                <path d={columna(x + 1, y(v.gastos), grosor, y(0) - y(v.gastos))} fill={COLOR.gastos} />
              </g>
            );
          })}
          {anterior.map(
            (v) =>
              v.ingresos > 0 && (
                <g key={v.mes} strokeLinecap="round">
                  <line x1={centro(v.mes - 1) - grosor - 4} x2={centro(v.mes - 1) + grosor + 4} y1={y(v.ingresos)} y2={y(v.ingresos)} stroke="var(--superficie)" strokeWidth={5} />
                  <line x1={centro(v.mes - 1) - grosor - 4} x2={centro(v.mes - 1) + grosor + 4} y1={y(v.ingresos)} y2={y(v.ingresos)} stroke={COLOR.referencia} strokeWidth={2} />
                </g>
              ),
          )}
          {visibles.length > 1 && <path d={linea} fill="none" stroke={COLOR.resultado} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
          {visibles.map((v) => (
            <circle key={v.mes} cx={centro(v.mes - 1)} cy={y(v.resultado)} r={activo === v.mes - 1 ? 5 : 4} fill={COLOR.resultado} stroke="var(--superficie)" strokeWidth={2} />
          ))}
        </Marco>
        {m && !m.futuro && (
          <Ayuda
            x={centro(activo!)}
            ancho={ancho}
            titulo={mayuscula(`${nombreMes(m.mes)} de ${anio}`)}
            nota={m.mes === mesEnCurso ? 'Mes en curso' : undefined}
            filas={[
              { clave: 'caja', color: COLOR.ingresos, nombre: 'Ingresos', valor: gs(m.ingresos) },
              { clave: 'caja', color: COLOR.gastos, nombre: 'Gastos', valor: gs(m.gastos) },
              { clave: 'linea', color: COLOR.resultado, nombre: 'Resultado', valor: gs(m.resultado) },
              ...(previo && previo.ingresos > 0 ? [{ clave: 'linea' as const, color: COLOR.referencia, nombre: `Ingresos ${anio - 1}`, valor: gs(previo.ingresos) }] : []),
            ]}
          />
        )}
      </div>
    </div>
  );
}

/** Ocupación mensual en una escala fija de 0 a 100 %, con el año anterior como marca de referencia. */
export function GraficoOcupacion({ anio, meses, anterior, mesEnCurso }: PropsMensual) {
  const [ref, ancho] = useAncho<HTMLDivElement>(520);
  const [activo, setActivo] = useState<number | null>(null);
  const alto = 232;
  const margen = { arriba: 12, derecha: 6, abajo: 26, izquierda: 44 };
  const altoInterior = alto - margen.arriba - margen.abajo;
  const y = (v: number) => margen.arriba + altoInterior - (v / 100) * altoInterior;
  const banda = (ancho - margen.izquierda - margen.derecha) / 12;
  const centro = (i: number) => margen.izquierda + banda * (i + 0.5);
  const grosor = Math.max(6, Math.min(22, banda * 0.46));
  const visibles = meses.filter((m) => !m.futuro);
  const hayAnterior = anterior.some((m) => m.noches > 0);
  const m = activo != null ? meses[activo] : null;
  const previo = activo != null ? anterior[activo] : null;

  return (
    <div className="ana-grafico" ref={ref}>
      {hayAnterior && (
        <Leyenda
          items={[
            { clave: 'caja', color: COLOR.ingresos, nombre: `Ocupación ${anio}` },
            { clave: 'linea', color: COLOR.referencia, nombre: `Ocupación ${anio - 1}` },
          ]}
        />
      )}
      <div className="ana-lienzo">
        <Marco
          ancho={ancho}
          alto={alto}
          margen={margen}
          marcasY={[0, 25, 50, 75, 100]}
          y={y}
          rotuloY={(v) => `${v} %`}
          meses={meses}
          activo={activo}
          alActivar={setActivo}
          descripcion={(i) => (meses[i].futuro ? `${nombreMes(meses[i].mes)} de ${anio}: todavía sin datos` : `${nombreMes(meses[i].mes)} de ${anio}: ocupación ${porcentaje(meses[i].ocupacion)}, ${meses[i].noches} noches vendidas`)}
          titulo={`Ocupación por mes de ${anio}`}
        >
          {visibles.map((v) => (
            <path key={v.mes} d={columna(centro(v.mes - 1) - grosor / 2, y(v.ocupacion), grosor, y(0) - y(v.ocupacion))} fill={COLOR.ingresos} />
          ))}
          {anterior.map(
            (v) =>
              v.noches > 0 && (
                <g key={v.mes} strokeLinecap="round">
                  <line x1={centro(v.mes - 1) - grosor / 2 - 4} x2={centro(v.mes - 1) + grosor / 2 + 4} y1={y(v.ocupacion)} y2={y(v.ocupacion)} stroke="var(--superficie)" strokeWidth={5} />
                  <line x1={centro(v.mes - 1) - grosor / 2 - 4} x2={centro(v.mes - 1) + grosor / 2 + 4} y1={y(v.ocupacion)} y2={y(v.ocupacion)} stroke={COLOR.referencia} strokeWidth={2} />
                </g>
              ),
          )}
        </Marco>
        {m && !m.futuro && (
          <Ayuda
            x={centro(activo!)}
            ancho={ancho}
            titulo={mayuscula(`${nombreMes(m.mes)} de ${anio}`)}
            nota={`${num(m.noches)} noches vendidas${m.mes === mesEnCurso ? ' · mes en curso' : ''}`}
            filas={[
              { clave: 'caja', color: COLOR.ingresos, nombre: 'Ocupación', valor: porcentaje(m.ocupacion) },
              ...(previo && previo.noches > 0 ? [{ clave: 'linea' as const, color: COLOR.referencia, nombre: `En ${anio - 1}`, valor: porcentaje(previo.ocupacion) }] : []),
            ]}
          />
        )}
      </div>
    </div>
  );
}

interface FilaBarra {
  nombre: string;
  valor: number;
}

/**
 * Barras horizontales para comparar categorías sin orden propio: todas del mismo color,
 * con el monto y la participación escritos al lado, así no hace falta el cursor para leerlas.
 */
export function BarrasHorizontales({ filas, vacio }: { filas: FilaBarra[]; vacio: string }) {
  const total = filas.reduce((s, f) => s + f.valor, 0);
  const maximo = Math.max(0, ...filas.map((f) => f.valor));
  if (filas.every((f) => f.valor === 0)) return <p className="ana-sin-datos">{vacio}</p>;
  return (
    <div className="ana-barras" role="table" aria-label="Montos por categoría">
      {filas.map((f) => (
        <div className="ana-barra-fila" role="row" key={f.nombre}>
          <span className="ana-barra-nombre" role="cell">
            {f.nombre}
          </span>
          <span className="ana-barra-valor num" role="cell">
            {f.valor === 0 ? '—' : gs(f.valor)}
          </span>
          <span className="ana-barra-parte num" role="cell">
            {f.valor === 0 || total <= 0 ? '' : porcentaje((f.valor / total) * 100)}
          </span>
          <span className="ana-barra-pista" aria-hidden="true">
            {f.valor > 0 && <span style={{ width: `${Math.max(0.8, (f.valor / maximo) * 100)}%` }} />}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Barra fina para acompañar una cifra dentro de una tabla. */
export function MiniBarra({ parte }: { parte: number }) {
  return (
    <span className="ana-mini" aria-hidden="true">
      <span style={{ width: `${Math.max(0, Math.min(100, parte * 100))}%` }} />
    </span>
  );
}
