import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import type { Producto } from '../../datos';
import type { NombreIcono } from '../../design/Icono';
import { Aviso, Campo, CampoTexto, Entrada, EntradaMonto, Selector } from '../../design/ui';
import { gs } from '../../formato';
import { Catalogo, EntradaHora, siguienteOrden } from './comunes';

// ───────────────────────── RF-03: turnos

interface Turno {
  id: number;
  nombre: string;
  hora_inicio: string;
  hora_fin: string;
  orden: number;
  activo: number;
}

interface ValoresTurno {
  nombre: string;
  hora_inicio: string;
  hora_fin: string;
  orden: number;
  activo: boolean;
}

const minutos = (hora: string) => {
  const [h, m] = hora.split(':').map(Number);
  return h * 60 + (m || 0);
};
const duracion = (t: { hora_inicio: string; hora_fin: string }) => {
  const d = minutos(t.hora_fin) - minutos(t.hora_inicio);
  return d > 0 ? d : d + 1440;
};
const horas = (min: number) => (min % 60 === 0 ? `${min / 60} h` : `${Math.floor(min / 60)} h ${min % 60} min`);

/** Revisa si los turnos activos cubren el día entero sin superponerse. */
function coberturaDe(turnos: Turno[]): { sinCubrir: number; superpuestos: number } {
  const veces = new Array<number>(1440).fill(0);
  for (const t of turnos.filter((x) => x.activo)) {
    const inicio = minutos(t.hora_inicio);
    for (let i = 0; i < duracion(t); i++) veces[(inicio + i) % 1440]++;
  }
  return { sinCubrir: veces.filter((v) => v === 0).length, superpuestos: veces.filter((v) => v > 1).length };
}

function AvisoCobertura() {
  const turnos = useQuery({ queryKey: ['turnos'], queryFn: () => api.get<Turno[]>('/turnos') });
  if (!turnos.data || turnos.data.filter((t) => t.activo).length === 0) return null;
  const { sinCubrir, superpuestos } = coberturaDe(turnos.data);
  if (sinCubrir === 0 && superpuestos === 0) return null;
  return (
    <Aviso tono="alerta">
      {sinCubrir > 0 && <div>Los turnos activos dejan {horas(sinCubrir)} del día sin cubrir. Una caja abierta en ese horario queda como "Sin turno".</div>}
      {superpuestos > 0 && <div>Hay {horas(superpuestos)} en que dos turnos se superponen. Al abrir la caja se propone el primero.</div>}
    </Aviso>
  );
}

export function Turnos() {
  return (
    <Catalogo<Turno, ValoresTurno>
      ruta="/turnos"
      titulo="Turnos"
      descripcion="Horario de cada turno de recepción. Al abrir la caja, el sistema propone el turno que corresponde a la hora."
      rotuloNuevo="Nuevo turno"
      rotuloEditar="Editar turno"
      iconoVacio="reloj"
      angosta
      antes={<AvisoCobertura />}
      nombreDe={(t) => `Turno ${t.nombre}`}
      columnas={[
        { titulo: 'Turno', celda: (t) => <span className="cfg-nombre">{t.nombre}</span> },
        {
          titulo: 'Horario',
          celda: (t) => (
            <span className="num">
              {t.hora_inicio} a {t.hora_fin}
              {minutos(t.hora_fin) <= minutos(t.hora_inicio) && <span className="cfg-sub"> · termina al día siguiente</span>}
            </span>
          ),
        },
        { titulo: 'Duración', num: true, celda: (t) => horas(duracion(t)) },
      ]}
      vacio={(filas) => ({ nombre: '', hora_inicio: '06:00', hora_fin: '14:00', orden: siguienteOrden(filas), activo: true })}
      deFila={(t) => ({ nombre: t.nombre, hora_inicio: t.hora_inicio, hora_fin: t.hora_fin, orden: t.orden, activo: !!t.activo })}
      aCuerpo={(v) => ({ ...v, nombre: v.nombre.trim() })}
      valido={(v) => !!v.nombre.trim() && !!v.hora_inicio && !!v.hora_fin && v.hora_inicio !== v.hora_fin}
      formulario={(v, cambiar) => (
        <>
          <CampoTexto rotulo="Nombre" valor={v.nombre} alCambiar={(nombre) => cambiar({ nombre })} autoFocus placeholder="Mañana" />
          <div className="rejilla-2">
            <Campo rotulo="Empieza" ayuda="Formato de 24 horas">
              {(id) => <EntradaHora id={id} valor={v.hora_inicio} alCambiar={(hora_inicio) => cambiar({ hora_inicio })} />}
            </Campo>
            <Campo rotulo="Termina" ayuda={v.hora_fin && v.hora_inicio && v.hora_fin < v.hora_inicio ? 'Termina al día siguiente' : undefined}>
              {(id) => <EntradaHora id={id} valor={v.hora_fin} alCambiar={(hora_fin) => cambiar({ hora_fin })} />}
            </Campo>
          </div>
        </>
      )}
    />
  );
}

// ───────────────────────── RF-31: productos

interface ValoresProducto {
  nombre: string;
  categoria: string;
  precio: number | null;
  iva: number;
  articulo_id: number | null;
  orden: number;
  activo: boolean;
}

interface Articulo {
  id: number;
  nombre: string;
  activo?: number;
}

/** Artículos de inventario para asociar al producto. Si el módulo de inventario no responde, el campo no se muestra. */
function useArticulos() {
  const consulta = useQuery({ queryKey: ['articulos'], queryFn: () => api.get<unknown>('/articulos'), retry: false, staleTime: 60_000 });
  const crudo = consulta.data as { articulos?: Articulo[] } | Articulo[] | undefined;
  const lista: Articulo[] = Array.isArray(crudo) ? crudo : Array.isArray(crudo?.articulos) ? crudo.articulos : [];
  return { disponible: consulta.isSuccess, lista };
}

export function Productos() {
  const articulos = useArticulos();
  const nombreArticulo = (id: number | null) => (id == null ? null : (articulos.lista.find((a) => a.id === id)?.nombre ?? null));

  return (
    <Catalogo<Producto, ValoresProducto>
      ruta="/productos"
      titulo="Productos"
      descripcion="Lo que se carga a la cuenta del huésped: frigobar, bebidas y snacks. El precio de un consumo ya cargado no cambia si después se edita el producto."
      rotuloNuevo="Nuevo producto"
      rotuloEditar="Editar producto"
      iconoVacio="botella"
      nombreDe={(p) => p.nombre}
      buscar={(p) => `${p.nombre} ${p.categoria}`}
      columnas={[
        { titulo: 'Producto', celda: (p) => <span className="cfg-nombre">{p.nombre}</span> },
        { titulo: 'Categoría', celda: (p) => p.categoria },
        { titulo: 'Precio', num: true, celda: (p) => gs(p.precio) },
        { titulo: 'IVA', num: true, celda: (p) => (p.iva ? `${p.iva} %` : 'Exento') },
        ...(articulos.disponible
          ? [
              {
                titulo: 'Descuenta del inventario',
                celda: (p: Producto) => nombreArticulo(p.articulo_id) ?? <span className="tenue">No</span>,
              },
            ]
          : []),
      ]}
      vacio={(filas) => ({ nombre: '', categoria: filas[filas.length - 1]?.categoria ?? 'Bebidas', precio: null, iva: 10, articulo_id: null, orden: siguienteOrden(filas), activo: true })}
      deFila={(p) => ({ nombre: p.nombre, categoria: p.categoria, precio: p.precio, iva: p.iva, articulo_id: p.articulo_id, orden: p.orden, activo: !!p.activo })}
      aCuerpo={(v) => ({ ...v, nombre: v.nombre.trim(), categoria: v.categoria.trim(), precio: v.precio ?? 0 })}
      valido={(v) => !!v.nombre.trim() && !!v.categoria.trim() && v.precio != null}
      formulario={(v, cambiar, _editando, filas) => {
        const categorias = [...new Set(filas.map((p) => p.categoria))].sort();
        return (
          <>
            <CampoTexto rotulo="Nombre" valor={v.nombre} alCambiar={(nombre) => cambiar({ nombre })} autoFocus placeholder="Cerveza lata" />
            <div className="rejilla-2">
              <Campo rotulo="Categoría">
                {(id) => (
                  <>
                    <Entrada id={id} list="cfg-categorias-producto" value={v.categoria} onChange={(e) => cambiar({ categoria: e.target.value })} />
                    <datalist id="cfg-categorias-producto">
                      {categorias.map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                  </>
                )}
              </Campo>
              <Campo rotulo="Precio">{(id) => <EntradaMonto id={id} valor={v.precio} alCambiar={(precio) => cambiar({ precio })} />}</Campo>
              <Campo rotulo="IVA" ayuda="Incluido en el precio">
                {(id) => (
                  <Selector id={id} value={v.iva} onChange={(e) => cambiar({ iva: Number(e.target.value) })}>
                    <option value={10}>10 %</option>
                    <option value={5}>5 %</option>
                    <option value={0}>Exento</option>
                  </Selector>
                )}
              </Campo>
              {articulos.disponible && (
                <Campo rotulo="Artículo de inventario" ayuda="Cada consumo descuenta una unidad de su stock">
                  {(id) => (
                    <Selector id={id} value={v.articulo_id ?? ''} onChange={(e) => cambiar({ articulo_id: e.target.value ? Number(e.target.value) : null })}>
                      <option value="">No descuenta stock</option>
                      {articulos.lista
                        .filter((a) => a.activo !== 0 || a.id === v.articulo_id)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.nombre}
                          </option>
                        ))}
                    </Selector>
                  )}
                </Campo>
              )}
            </div>
          </>
        );
      }}
    />
  );
}

// ───────────────────────── Listas simples: un nombre y su estado

interface Nombrado {
  id: number;
  nombre: string;
  activo: number;
}

function ListaDeNombres(p: { ruta: string; titulo: string; descripcion: string; rotuloNuevo: string; rotuloEditar: string; columna: string; icono: NombreIcono; ejemplo: string }) {
  return (
    <Catalogo<Nombrado, { nombre: string; activo: boolean }>
      ruta={p.ruta}
      titulo={p.titulo}
      descripcion={p.descripcion}
      rotuloNuevo={p.rotuloNuevo}
      rotuloEditar={p.rotuloEditar}
      iconoVacio={p.icono}
      angosta
      nombreDe={(f) => f.nombre}
      columnas={[{ titulo: p.columna, celda: (f) => <span className="cfg-nombre">{f.nombre}</span> }]}
      vacio={() => ({ nombre: '', activo: true })}
      deFila={(f) => ({ nombre: f.nombre, activo: !!f.activo })}
      aCuerpo={(v) => ({ nombre: v.nombre.trim(), activo: v.activo })}
      valido={(v) => !!v.nombre.trim()}
      formulario={(v, cambiar) => <CampoTexto rotulo="Nombre" valor={v.nombre} alCambiar={(nombre) => cambiar({ nombre })} autoFocus placeholder={p.ejemplo} />}
    />
  );
}

/** RF-26: objetos que se entregan al huésped y se controlan al salir. */
export function Objetos() {
  return (
    <ListaDeNombres
      ruta="/objetos"
      titulo="Objetos entregables"
      descripcion="Lo que se entrega al huésped y se controla en el check-out: llave, controles, almohadas. Un objeto desactivado deja de ofrecerse; lo ya entregado se conserva."
      rotuloNuevo="Nuevo objeto"
      rotuloEditar="Editar objeto"
      columna="Objeto"
      icono="llave"
      ejemplo="Adaptador de enchufe"
    />
  );
}

/** RF-42: categorías con las que se clasifican los gastos del hotel. */
export function CategoriasGasto() {
  return (
    <ListaDeNombres
      ruta="/categorias-gasto"
      titulo="Categorías de gasto"
      descripcion="Clasifican los gastos del hotel y ordenan el reporte mensual. Una categoría desactivada deja de ofrecerse; los gastos ya cargados la conservan."
      rotuloNuevo="Nueva categoría"
      rotuloEditar="Editar categoría"
      columna="Categoría"
      icono="gastos"
      ejemplo="Publicidad"
    />
  );
}
