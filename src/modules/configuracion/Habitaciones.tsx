import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, mensajeDe } from '../../api';
import { useRefrescar, useTiposHabitacion, type TipoHabitacion } from '../../datos';
import { Aviso, Boton, Campo, CampoTexto, Cargando, Contador, Dialogo, Entrada, Selector, useAvisar } from '../../design/ui';
import { personas } from '../../formato';
import { Catalogo, siguienteOrden } from './comunes';

interface Habitacion {
  id: number;
  numero: string;
  tipo_id: number;
  tipo: string;
  piso: string | null;
  capacidad_min: number;
  capacidad_max: number;
  camas: string | null;
  orden: number;
  activo: number;
}

const capacidad = (min: number, max: number) => (min === max ? personas(max) : `${min} a ${max} personas`);

function useHabitaciones() {
  return useQuery({ queryKey: ['habitaciones'], queryFn: () => api.get<Habitacion[]>('/habitaciones') });
}

function CamposCapacidad({ min, max, alCambiar }: { min: number; max: number; alCambiar: (c: { capacidad_min?: number; capacidad_max?: number }) => void }) {
  return (
    <div className="rejilla-2">
      <Campo rotulo="Capacidad mínima">
        <div>
          <Contador valor={min} min={1} max={max} alCambiar={(v) => alCambiar({ capacidad_min: v })} />
        </div>
      </Campo>
      <Campo rotulo="Capacidad máxima" ayuda="El sistema no deja registrar más personas">
        <div>
          <Contador valor={max} min={min} max={12} alCambiar={(v) => alCambiar({ capacidad_max: v })} />
        </div>
      </Campo>
    </div>
  );
}

// ───────────────────────── RF-06: tipos de habitación

interface ValoresTipo {
  nombre: string;
  capacidad_min: number;
  capacidad_max: number;
  descripcion: string;
  orden: number;
  activo: boolean;
}

export function TiposHabitacion() {
  const habitaciones = useHabitaciones();
  const cuantas = (tipoId: number) => (habitaciones.data ?? []).filter((h) => h.tipo_id === tipoId && h.activo).length;

  return (
    <Catalogo<TipoHabitacion, ValoresTipo>
      ruta="/tipos-habitacion"
      titulo="Tipos de habitación"
      descripcion="Cada tipo tiene su capacidad y su tarifa. La capacidad del tipo es la que se propone al crear una habitación; después se puede ajustar en cada una."
      rotuloNuevo="Nuevo tipo"
      rotuloEditar="Editar tipo de habitación"
      iconoVacio="cama"
      nombreDe={(t) => t.nombre}
      columnas={[
        {
          titulo: 'Tipo',
          celda: (t) => (
            <>
              <div className="cfg-nombre">{t.nombre}</div>
              {t.descripcion && <div className="cfg-sub">{t.descripcion}</div>}
            </>
          ),
        },
        { titulo: 'Capacidad', celda: (t) => capacidad(t.capacidad_min, t.capacidad_max) },
        { titulo: 'Habitaciones', num: true, celda: (t) => cuantas(t.id) },
      ]}
      vacio={(filas) => ({ nombre: '', capacidad_min: 1, capacidad_max: 2, descripcion: '', orden: siguienteOrden(filas), activo: true })}
      deFila={(t) => ({ nombre: t.nombre, capacidad_min: t.capacidad_min, capacidad_max: t.capacidad_max, descripcion: t.descripcion ?? '', orden: t.orden, activo: !!t.activo })}
      aCuerpo={(v) => ({ ...v, nombre: v.nombre.trim() })}
      valido={(v) => !!v.nombre.trim() && v.capacidad_max >= v.capacidad_min}
      formulario={(v, cambiar) => (
        <>
          <CampoTexto rotulo="Nombre" valor={v.nombre} alCambiar={(nombre) => cambiar({ nombre })} autoFocus placeholder="Doble para 3" />
          <CamposCapacidad min={v.capacidad_min} max={v.capacidad_max} alCambiar={cambiar} />
          <CampoTexto rotulo="Distribución de camas" valor={v.descripcion} alCambiar={(descripcion) => cambiar({ descripcion })} placeholder="1 cama matrimonial y 1 individual" />
        </>
      )}
    />
  );
}

// ───────────────────────── RF-05 y RF-07: habitaciones

interface ValoresHabitacion {
  numero: string;
  tipo_id: number | '';
  piso: string;
  capacidad_min: number;
  capacidad_max: number;
  camas: string;
  orden: number;
  activo: boolean;
}

export function Habitaciones() {
  const tipos = useTiposHabitacion();
  const listaTipos = tipos.data ?? [];

  return (
    <Catalogo<Habitacion, ValoresHabitacion>
      ruta="/habitaciones"
      titulo="Habitaciones"
      descripcion="Número, tipo, capacidad y camas de cada habitación. Una habitación desactivada deja de aparecer en el tablero; su historial se conserva."
      rotuloNuevo="Nueva habitación"
      rotuloEditar="Editar habitación"
      iconoVacio="puerta"
      nombreDe={(h) => `Habitación ${h.numero}`}
      buscar={(h) => `${h.numero} ${h.tipo} ${h.piso ?? ''}`}
      columnas={[
        { titulo: 'Nº', ancho: 70, celda: (h) => <span className="serif num" style={{ fontSize: 17, fontWeight: 600 }}>{h.numero}</span> },
        { titulo: 'Tipo', celda: (h) => h.tipo },
        { titulo: 'Planta', celda: (h) => h.piso ?? <span className="tenue">—</span> },
        { titulo: 'Capacidad', celda: (h) => capacidad(h.capacidad_min, h.capacidad_max) },
        { titulo: 'Camas', celda: (h) => h.camas ?? <span className="tenue">—</span> },
      ]}
      vacio={(filas) => ({ numero: '', tipo_id: '', piso: filas[filas.length - 1]?.piso ?? '', capacidad_min: 1, capacidad_max: 2, camas: '', orden: siguienteOrden(filas), activo: true })}
      deFila={(h) => ({
        numero: h.numero,
        tipo_id: h.tipo_id,
        piso: h.piso ?? '',
        capacidad_min: h.capacidad_min,
        capacidad_max: h.capacidad_max,
        camas: h.camas ?? '',
        orden: h.orden,
        activo: !!h.activo,
      })}
      aCuerpo={(v) => ({ ...v, numero: v.numero.trim(), tipo_id: Number(v.tipo_id) })}
      valido={(v) => !!v.numero.trim() && v.tipo_id !== '' && v.capacidad_max >= v.capacidad_min}
      formulario={(v, cambiar, _editando, filas) => <CamposHabitacion v={v} cambiar={cambiar} tipos={listaTipos} habitaciones={filas} />}
    />
  );
}

/** Los datos de una habitación. Lo usan la configuración y la edición rápida del tablero. */
function CamposHabitacion({
  v,
  cambiar,
  tipos,
  habitaciones,
}: {
  v: ValoresHabitacion;
  cambiar: (c: Partial<ValoresHabitacion>) => void;
  tipos: TipoHabitacion[];
  habitaciones: Habitacion[];
}) {
  const plantas = [...new Set(habitaciones.map((h) => h.piso).filter(Boolean))] as string[];
  const alElegirTipo = (id: string) => {
    const tipo = tipos.find((t) => String(t.id) === id);
    // al elegir el tipo se proponen su capacidad y sus camas; después se pueden ajustar
    cambiar(tipo ? { tipo_id: tipo.id, capacidad_min: tipo.capacidad_min, capacidad_max: tipo.capacidad_max, camas: tipo.descripcion ?? v.camas } : { tipo_id: '' });
  };
  return (
    <>
      <div className="rejilla-2">
        <CampoTexto rotulo="Número" valor={v.numero} alCambiar={(numero) => cambiar({ numero })} autoFocus placeholder="213" />
        <Campo rotulo="Planta">
          {(id) => (
            <>
              <Entrada id={id} list="cfg-plantas" value={v.piso} onChange={(e) => cambiar({ piso: e.target.value })} placeholder="Planta alta" />
              <datalist id="cfg-plantas">
                {plantas.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </>
          )}
        </Campo>
      </div>
      <Campo rotulo="Tipo de habitación">
        {(id) => (
          <Selector id={id} value={v.tipo_id} onChange={(e) => alElegirTipo(e.target.value)}>
            <option value="">Elegir tipo</option>
            {tipos
              .filter((t) => t.activo || t.id === v.tipo_id)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
          </Selector>
        )}
      </Campo>
      <CamposCapacidad min={v.capacidad_min} max={v.capacidad_max} alCambiar={cambiar} />
      <CampoTexto rotulo="Distribución de camas" valor={v.camas} alCambiar={(camas) => cambiar({ camas })} placeholder="2 camas individuales" />
    </>
  );
}

/** Edición rápida desde el tablero: número, tipo, planta, capacidad y camas de una habitación. */
export function DialogoHabitacion({ habitacionId, ocupada, alCerrar }: { habitacionId: number; ocupada?: boolean; alCerrar: () => void }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const tipos = useTiposHabitacion();
  const habitaciones = useHabitaciones();
  const actual = habitaciones.data?.find((h) => h.id === habitacionId);
  const [cambios, setCambios] = useState<Partial<ValoresHabitacion>>({});
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const v: ValoresHabitacion | null = actual
    ? {
        numero: actual.numero,
        tipo_id: actual.tipo_id,
        piso: actual.piso ?? '',
        capacidad_min: actual.capacidad_min,
        capacidad_max: actual.capacidad_max,
        camas: actual.camas ?? '',
        orden: actual.orden,
        activo: !!actual.activo,
        ...cambios,
      }
    : null;
  const valido = !!v && !!v.numero.trim() && v.tipo_id !== '' && v.capacidad_max >= v.capacidad_min;

  const guardar = async () => {
    if (!v) return;
    setError('');
    setGuardando(true);
    try {
      await api.put(`/habitaciones/${habitacionId}`, { ...v, numero: v.numero.trim(), tipo_id: Number(v.tipo_id) });
      await refrescar();
      avisar.exito(`Habitación ${v.numero.trim()} actualizada`);
      alCerrar();
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo
      titulo="Editar habitación"
      descripcion={actual ? `Habitación ${actual.numero} · ${actual.tipo}` : undefined}
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={guardando} disabled={!valido || Object.keys(cambios).length === 0}>
            Guardar cambios
          </Boton>
        </>
      }
    >
      {!v || !tipos.data ? (
        <Cargando />
      ) : (
        <div className="columna">
          {ocupada && <Aviso tono="info">La habitación está ocupada. La estadía en curso conserva el tipo y la tarifa con que ingresó; el cambio rige para las próximas.</Aviso>}
          <CamposHabitacion v={v} cambiar={(c) => setCambios((previo) => ({ ...previo, ...c }))} tipos={tipos.data} habitaciones={habitaciones.data ?? []} />
          {error && <Aviso tono="error">{error}</Aviso>}
        </div>
      )}
    </Dialogo>
  );
}
