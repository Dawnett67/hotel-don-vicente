import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Config } from '../../../shared/tipos';
import { api, mensajeDe } from '../../api';
import { useConfig, useRefrescar } from '../../datos';
import { Icono, type NombreIcono } from '../../design/Icono';
import { Aviso, Boton, Cargando, Dialogo, Entrada, Etiqueta, Interruptor, Vacio, useAvisar } from '../../design/ui';

// ───────────────────────── Estructura de una sección

export function Seccion({ titulo, descripcion, acciones, children, angosta }: { titulo: string; descripcion?: ReactNode; acciones?: ReactNode; children: ReactNode; angosta?: boolean }) {
  return (
    <div className={`cfg-seccion ${angosta ? 'cfg-angosta' : ''}`}>
      <header className="cfg-seccion-cabecera">
        <div className="crece">
          <h2>{titulo}</h2>
          {descripcion && <p>{descripcion}</p>}
        </div>
        {acciones && <div className="fila">{acciones}</div>}
      </header>
      {children}
    </div>
  );
}

/** Bloque de formulario: título y explicación a la izquierda, campos a la derecha. */
export function Bloque({ titulo, ayuda, children }: { titulo: string; ayuda?: ReactNode; children: ReactNode }) {
  return (
    <div className="cfg-bloque">
      <div className="cfg-bloque-titulo">
        <h3>{titulo}</h3>
        {ayuda && <p>{ayuda}</p>}
      </div>
      <div className="columna" style={{ gap: 14 }}>
        {children}
      </div>
    </div>
  );
}

export function PieGuardar({ sucio, guardando, alGuardar, alDescartar, extra }: { sucio: boolean; guardando: boolean; alGuardar: () => void; alDescartar: () => void; extra?: ReactNode }) {
  return (
    <div className="cfg-pie">
      {sucio && (
        <span className="cfg-sin-guardar">
          <Icono nombre="alerta" tam={15} />
          Hay cambios sin guardar
        </span>
      )}
      {extra}
      {sucio && (
        <Boton variante="fantasma" icono="x" onClick={alDescartar}>
          Descartar
        </Boton>
      )}
      <Boton variante="primario" icono="check" ocupado={guardando} disabled={!sucio} onClick={alGuardar}>
        Guardar cambios
      </Boton>
    </div>
  );
}

// ───────────────────────── Secciones que guardan un objeto de `config`

/** Copia editable de una sección de la configuración, con guardado y aviso de cambios pendientes. */
export function useSeccionConfig<K extends keyof Config>(clave: K) {
  const config = useConfig();
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const original = config.data?.[clave];
  const huella = original ? JSON.stringify(original) : '';
  const [valores, setValores] = useState<Config[K] | null>(null);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (huella) setValores(JSON.parse(huella));
  }, [huella]);

  const cambiar = (cambios: Partial<Config[K]>) => setValores((v) => (v ? { ...v, ...cambios } : v));
  const sucio = !!valores && JSON.stringify(valores) !== huella;

  const guardar = async (): Promise<boolean> => {
    if (!valores) return false;
    setError('');
    setGuardando(true);
    try {
      await api.put(`/config/${clave}`, valores);
      await refrescar();
      avisar.exito('Cambios guardados');
      return true;
    } catch (e) {
      setError(mensajeDe(e));
      return false;
    } finally {
      setGuardando(false);
    }
  };

  const descartar = () => {
    setError('');
    if (huella) setValores(JSON.parse(huella));
  };

  return { valores, cambiar, sucio, guardar, guardando, error, descartar, cargando: config.isLoading };
}

// ───────────────────────── Catálogo genérico: tabla, alta, edición y activar o desactivar

export interface Columna<F> {
  titulo: string;
  celda: (fila: F) => ReactNode;
  num?: boolean;
  ancho?: number | string;
}

interface PropsCatalogo<F extends { id: number; activo: number }, V extends { activo: boolean }> {
  /** Ruta de la API, por ejemplo '/tipos-habitacion'. */
  ruta: string;
  titulo: string;
  descripcion?: ReactNode;
  /** 'Nuevo tipo', 'Nueva habitación'… */
  rotuloNuevo: string;
  /** Título del diálogo al editar: 'Editar tipo de habitación'. */
  rotuloEditar: string;
  iconoVacio: NombreIcono;
  columnas: Columna<F>[];
  nombreDe: (fila: F) => string;
  vacio: (filas: F[]) => V;
  deFila: (fila: F) => V;
  /** Cuerpo completo que se envía al servidor. Siempre van todos los campos. */
  aCuerpo: (valores: V) => Record<string, unknown>;
  formulario: (valores: V, cambiar: (cambios: Partial<V>) => void, editando: F | null, filas: F[]) => ReactNode;
  valido?: (valores: V) => boolean;
  /** Texto sobre el que busca el filtro. Si se indica, aparece un buscador. */
  buscar?: (fila: F) => string;
  dialogoAncho?: boolean;
  /** Contenido entre la cabecera y la tabla. */
  antes?: ReactNode;
  /** Acciones adicionales por fila, antes de "Editar". */
  accionesFila?: (fila: F) => ReactNode;
  angosta?: boolean;
}

/**
 * Los catálogos no se borran (RNF-06): cada fila se activa o desactiva.
 * Al guardar siempre se envía la fila completa.
 */
export function Catalogo<F extends { id: number; activo: number }, V extends { activo: boolean }>(p: PropsCatalogo<F, V>) {
  const consulta = useQuery({ queryKey: [p.ruta.slice(1)], queryFn: () => api.get<F[]>(p.ruta) });
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const [editando, setEditando] = useState<F | 'nuevo' | null>(null);
  const [valores, setValores] = useState<V | null>(null);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [texto, setTexto] = useState('');

  const filas = consulta.data ?? [];
  const visibles = useMemo(() => {
    const q = texto.trim().toLowerCase();
    if (!q || !p.buscar) return filas;
    return filas.filter((f) => p.buscar!(f).toLowerCase().includes(q));
  }, [filas, texto]); // eslint-disable-line react-hooks/exhaustive-deps

  const abrir = (fila: F | 'nuevo') => {
    setError('');
    setValores(fila === 'nuevo' ? p.vacio(filas) : p.deFila(fila));
    setEditando(fila);
  };
  const cerrar = () => {
    setEditando(null);
    setValores(null);
  };

  const guardar = async () => {
    if (!valores || !editando) return;
    setError('');
    setGuardando(true);
    try {
      if (editando === 'nuevo') await api.post(p.ruta, p.aCuerpo(valores));
      else await api.put(`${p.ruta}/${editando.id}`, p.aCuerpo(valores));
      await refrescar();
      avisar.exito(editando === 'nuevo' ? 'Agregado' : 'Cambios guardados');
      cerrar();
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setGuardando(false);
    }
  };

  const alternar = async (fila: F, activo: boolean) => {
    try {
      await api.put(`${p.ruta}/${fila.id}`, p.aCuerpo({ ...p.deFila(fila), activo }));
      await refrescar();
      avisar.exito(`${p.nombreDe(fila)}: ${activo ? 'activado' : 'desactivado'}`);
    } catch (e) {
      avisar.error(mensajeDe(e));
    }
  };

  return (
    <Seccion
      titulo={p.titulo}
      descripcion={p.descripcion}
      angosta={p.angosta}
      acciones={
        <>
          {p.buscar && (
            <div className="con-prefijo icono" style={{ width: 220 }}>
              <span className="prefijo">
                <Icono nombre="buscar" tam={16} />
              </span>
              <Entrada value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar" aria-label="Buscar" />
            </div>
          )}
          <Boton variante="primario" icono="mas" onClick={() => abrir('nuevo')}>
            {p.rotuloNuevo}
          </Boton>
        </>
      }
    >
      {p.antes}
      <div className="panel">
        {consulta.isLoading ? (
          <Cargando />
        ) : consulta.isError ? (
          <div className="panel-cuerpo">
            <Aviso tono="error">{mensajeDe(consulta.error)}</Aviso>
          </div>
        ) : visibles.length === 0 ? (
          <Vacio icono={p.iconoVacio} titulo={texto ? 'Sin resultados' : 'Todavía no hay nada cargado'}>
            {texto ? 'Ningún registro coincide con la búsqueda.' : 'Use el botón de arriba para agregar el primero.'}
          </Vacio>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                {p.columnas.map((c) => (
                  <th key={c.titulo} className={c.num ? 'num' : ''} style={{ width: c.ancho }}>
                    {c.titulo}
                  </th>
                ))}
                <th style={{ width: 132 }}>Estado</th>
                <th className="acciones" style={{ width: 1 }}>
                  <span className="solo-lectores">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((f) => (
                <tr key={f.id} className={f.activo ? '' : 'inactivo'}>
                  {p.columnas.map((c) => (
                    <td key={c.titulo} className={c.num ? 'num' : ''}>
                      {c.celda(f)}
                    </td>
                  ))}
                  <td>
                    <EstadoActivo activo={!!f.activo} alCambiar={(v) => alternar(f, v)} nombre={p.nombreDe(f)} />
                  </td>
                  <td className="acciones">
                    {p.accionesFila?.(f)}
                    <Boton tam="s" variante="fantasma" icono="editar" onClick={() => abrir(f)}>
                      Editar
                    </Boton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {editando && valores && (
        <Dialogo
          titulo={editando === 'nuevo' ? p.rotuloNuevo : p.rotuloEditar}
          ancho={p.dialogoAncho ? 'ancho' : 'normal'}
          alCerrar={cerrar}
          alEnviar={guardar}
          pie={
            <>
              <Boton onClick={cerrar}>Cancelar</Boton>
              <Boton type="submit" variante="primario" icono="check" ocupado={guardando} disabled={p.valido ? !p.valido(valores) : false}>
                Guardar
              </Boton>
            </>
          }
        >
          <div className="columna" style={{ gap: 14 }}>
            {p.formulario(valores, (cambios) => setValores((v) => (v ? { ...v, ...cambios } : v)), editando === 'nuevo' ? null : editando, filas)}
            {error && <Aviso tono="error">{error}</Aviso>}
          </div>
        </Dialogo>
      )}
    </Seccion>
  );
}

/** Interruptor con su texto: sirve para activar o desactivar un registro sin abrirlo. */
export function EstadoActivo({ activo, alCambiar, nombre, deshabilitado, rotulos = ['Activo', 'Inactivo'] }: { activo: boolean; alCambiar: (v: boolean) => void; nombre: string; deshabilitado?: boolean; rotulos?: [string, string] }) {
  return (
    <span className="cfg-estado" title={`${activo ? 'Desactivar' : 'Activar'} ${nombre}`}>
      <Interruptor activo={activo} alCambiar={alCambiar} disabled={deshabilitado} />
      {activo ? <Etiqueta tono="verde">{rotulos[0]}</Etiqueta> : <Etiqueta>{rotulos[1]}</Etiqueta>}
    </span>
  );
}

/** Siguiente número de orden para un registro nuevo. */
export function siguienteOrden(filas: { orden?: number }[]): number {
  return filas.reduce((m, f) => Math.max(m, f.orden ?? 0), 0) + 1;
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Hora en formato de 24 horas (HH:MM). Se escribe solo con números: "1730" queda "17:30".
 * No usa el campo de hora del navegador porque según la región lo muestra con a. m. y p. m.
 */
export function EntradaHora({ valor, alCambiar, id, ...resto }: { valor: string; alCambiar: (hora: string) => void; id?: string; 'aria-label'?: string; style?: React.CSSProperties }) {
  const [texto, setTexto] = useState<string | null>(null);

  const completar = (crudo: string): string | null => {
    const d = crudo.replace(/\D/g, '');
    if (d.length === 0) return null;
    const hora = d.length <= 2 ? `${d.padStart(2, '0')}:00` : d.length === 3 ? `0${d[0]}:${d.slice(1)}` : `${d.slice(0, 2)}:${d.slice(2, 4)}`;
    return HORA.test(hora) ? hora : null;
  };

  return (
    <Entrada
      id={id}
      className="num"
      inputMode="numeric"
      placeholder="HH:MM"
      maxLength={5}
      value={texto ?? valor}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const d = e.target.value.replace(/\D/g, '').slice(0, 4);
        const escrito = d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
        setTexto(escrito);
        if (HORA.test(escrito)) alCambiar(escrito);
      }}
      onBlur={() => {
        const hora = texto == null ? null : completar(texto);
        if (hora) alCambiar(hora);
        setTexto(null);
      }}
      {...resto}
    />
  );
}
