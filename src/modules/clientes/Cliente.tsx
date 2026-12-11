import { descuentoDe, textoDescuento } from '../../../shared/tipos';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { NOMBRE_CONCEPTO, type ConceptoCargo } from '../../../shared/tipos';
import { api, mensajeDe } from '../../api';
import { useRefrescar } from '../../datos';
import { Icono } from '../../design/Icono';
import { Area, Aviso, Boton, Campo, CampoTexto, Cargando, Dialogo, Etiqueta, Pestanas, Vacio, useAvisar, useConfirmar } from '../../design/ui';
import { edad, fecha, fechaCorta, fechaHora, gs, hora, nombreCompleto, num } from '../../formato';
import { Pagina } from '../../layout/Shell';
import { useSesion } from '../../sesion';
import { DialogoCliente } from './DialogoCliente';
import './clientes.css';

interface Vehiculo {
  id: number;
  chapa: string;
  modelo: string | null;
  color: string | null;
}

interface Historial {
  cliente: {
    id: number;
    nombre: string;
    apellido: string;
    documento: string | null;
    telefono: string | null;
    fecha_nacimiento: string | null;
    email: string | null;
    ruc: string | null;
    razon_social: string | null;
    tipo_cliente_id: number | null;
    tipo_cliente: string | null;
    descuento_pct: number | null;
    descuento_modo: string | null;
    descuento_monto: number | null;
    observaciones: string | null;
    no_deseado: number;
    no_deseado_motivo: string | null;
    no_deseado_en: string | null;
    creado_en: string;
  };
  vehiculos: Vehiculo[];
  notas: { id: number; fecha: string; texto: string; estadia_id: number | null; usuario: string | null }[];
  estadias: {
    id: number;
    entrada: string;
    salida: string | null;
    salida_prevista: string;
    estado: 'activa' | 'finalizada';
    habitacion: string;
    tipo: string;
    es_titular: number;
    total: number;
    calculado: number;
    consumos: number;
    danos: number;
  }[];
  reservas: { id: number; fecha_entrada: string; fecha_salida: string; estado: 'pendiente' | 'checkin' | 'cancelada' | 'no_show'; tipo: string; habitacion: string | null }[];
  ajustes: {
    id: number;
    estadia_id: number;
    fecha: string;
    concepto: ConceptoCargo;
    descripcion: string;
    monto_calculado: number;
    monto_final: number;
    ajuste_motivo: string | null;
    ajuste_en: string | null;
    ajuste_por: string | null;
  }[];
  danos: { id: number; estadia_id: number; fecha: string; descripcion: string; monto_final: number }[];
  consumos: { producto: string; cantidad: number; monto: number }[];
  acompanantes: { id: number; nombre: string; apellido: string; documento: string | null; fecha_nacimiento: string | null; veces: number; no_deseado: number; edad: number | null; sin_costo: boolean }[];
  resumen: {
    estadias: number;
    ultima_visita: string | null;
    primera_visita: string | null;
    total_cobrado: number;
    total_consumos: number;
    total_danos: number;
    diferencia: number;
  };
}

type Pestana = 'estadias' | 'reservas' | 'vehiculos' | 'acompanantes' | 'observaciones' | 'ajustes' | 'consumos';

const ESTADO_RESERVA = {
  pendiente: { rotulo: 'Pendiente', tono: 'ambar' },
  checkin: { rotulo: 'Con check-in', tono: 'verde' },
  cancelada: { rotulo: 'Cancelada', tono: 'gris' },
  no_show: { rotulo: 'No se presentó', tono: 'rojo' },
} as const;

const anios = (n: number) => `${n} ${n === 1 ? 'año' : 'años'}`;

/** RF-13 a RF-18: ficha del cliente con su historial completo. */
export function Cliente() {
  const id = Number(useParams().id);
  const navegar = useNavigate();
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const confirmar = useConfirmar();
  const { esAdmin } = useSesion();
  const { data, isLoading, error } = useQuery({ queryKey: ['clientes', id], queryFn: () => api.get<Historial>(`/clientes/${id}`), enabled: Number.isInteger(id) && id > 0 });
  const [pestana, setPestana] = useState<Pestana>('estadias');
  const [editando, setEditando] = useState(false);

  if (isLoading) return <Cargando />;
  if (error || !data) {
    return (
      <Pagina titulo="Cliente" volver={{ a: '/clientes', rotulo: 'Clientes' }}>
        <Aviso tono="error">{error ? mensajeDe(error) : 'El cliente no existe.'}</Aviso>
      </Pagina>
    );
  }

  const { cliente: c, resumen } = data;
  const edadActual = edad(c.fecha_nacimiento);
  const alojado = data.estadias.find((e) => e.estado === 'activa');

  const marcarNoDeseado = async () => {
    const r = await confirmar({
      titulo: `Marcar a ${nombreCompleto(c)} como no deseado`,
      mensaje: 'El sistema mostrará una alerta cada vez que se intente reservarle o registrarlo en un check-in.',
      conMotivo: 'Motivo',
      confirmar: 'Marcar como no deseado',
      peligro: true,
    });
    if (!r.ok) return;
    try {
      await api.put(`/clientes/${id}/no-deseado`, { marcar: true, motivo: r.motivo });
      await refrescar();
      avisar.exito('Cliente marcado como no deseado');
    } catch (e) {
      avisar.error(mensajeDe(e));
    }
  };

  const quitarMarca = async () => {
    const r = await confirmar({
      titulo: 'Quitar la marca de no deseado',
      mensaje: `${nombreCompleto(c)} volverá a registrarse y reservar sin alerta. El cambio queda en la auditoría.`,
      confirmar: 'Quitar la marca',
    });
    if (!r.ok) return;
    try {
      await api.put(`/clientes/${id}/no-deseado`, { marcar: false });
      await refrescar();
      avisar.exito('Se quitó la marca de no deseado');
    } catch (e) {
      avisar.error(mensajeDe(e));
    }
  };

  const linea = [c.documento ? `C.I. ${c.documento}` : 'Sin documento', c.telefono, edadActual != null ? anios(edadActual) : null].filter(Boolean).join(' · ');

  return (
    <Pagina
      volver={{ a: '/clientes', rotulo: 'Clientes' }}
      titulo={
        <span className="cli-titulo">
          {nombreCompleto(c)}
          {c.tipo_cliente && (
            <Etiqueta contorno>
              {c.tipo_cliente}
              {descuentoDe(c) ? ` · ${textoDescuento(descuentoDe(c))}` : ''}
            </Etiqueta>
          )}
          {alojado && (
            <Etiqueta tono="bordo" icono="cama">
              Alojado en la {alojado.habitacion}
            </Etiqueta>
          )}
          {!!c.no_deseado && (
            <Etiqueta tono="rojo" icono="bloqueo">
              No deseado
            </Etiqueta>
          )}
        </span>
      }
      subtitulo={linea}
      acciones={
        <>
          {c.no_deseado ? (
            esAdmin && (
              <Boton icono="check-circulo" onClick={quitarMarca}>
                Quitar la marca
              </Boton>
            )
          ) : (
            <Boton variante="peligro" icono="bloqueo" onClick={marcarNoDeseado}>
              Marcar como no deseado
            </Boton>
          )}
          <Boton icono="editar" onClick={() => setEditando(true)}>
            Editar
          </Boton>
          <Boton variante="primario" icono="reserva" onClick={() => navegar(`/reservas?nueva=1&cliente=${id}`)}>
            Nueva reserva
          </Boton>
        </>
      }
    >
      {!!c.no_deseado && (
        <Aviso tono="error" icono="bloqueo" className="cli-aviso">
          <strong>Cliente no deseado.</strong> {c.no_deseado_motivo ?? 'Sin motivo registrado.'}
          {c.no_deseado_en && <div>Marcado el {fechaHora(c.no_deseado_en)}.{!esAdmin && ' Solo un administrador puede quitar la marca.'}</div>}
        </Aviso>
      )}

      <section className="panel cli-cifras">
        <div className="cifras">
          <div className="cifra">
            <div className="rotulo">Estadías</div>
            <div className="valor">{resumen.estadias}</div>
            <div className="nota">{resumen.primera_visita ? `desde ${fecha(resumen.primera_visita)}` : 'como titular'}</div>
          </div>
          <div className="cifra">
            <div className="rotulo">Última visita</div>
            <div className="valor cli-valor-fecha">{resumen.ultima_visita ? fecha(resumen.ultima_visita) : '—'}</div>
            <div className="nota">{resumen.ultima_visita ? fechaCorta(resumen.ultima_visita) : 'sin estadías registradas'}</div>
          </div>
          <div className="cifra">
            <div className="rotulo">Total cobrado</div>
            <div className="valor">{num(resumen.total_cobrado)}</div>
            <div className="nota">guaraníes, como titular</div>
          </div>
          <div className="cifra">
            <div className="rotulo">Consumos</div>
            <div className="valor">{num(resumen.total_consumos)}</div>
            <div className="nota">frigobar y compras</div>
          </div>
          <div className="cifra">
            <div className="rotulo">Daños y pérdidas</div>
            <div className="valor">{num(resumen.total_danos)}</div>
            <div className="nota">{data.danos.length === 1 ? '1 registro' : `${data.danos.length} registros`}</div>
          </div>
          <div className="cifra">
            <div className="rotulo">Calculado y cobrado</div>
            <div className="valor">
              {resumen.diferencia === 0 ? '0' : `${resumen.diferencia < 0 ? '−' : '+'} ${num(Math.abs(resumen.diferencia))}`}
            </div>
            <div className="nota">{resumen.diferencia < 0 ? 'cobrado de menos (descuentos)' : resumen.diferencia > 0 ? 'cobrado de más' : 'sin diferencias'}</div>
          </div>
        </div>
      </section>

      <div className="cli-detalle">
        <aside className="panel">
          <header className="panel-cabecera">
            <h3>
              <Icono nombre="documento" tam={17} className="suave" />
              Ficha
            </h3>
          </header>
          <div className="panel-cuerpo">
            <dl className="datos cli-ficha">
              <dt>Cédula</dt>
              <dd>{c.documento ?? '—'}</dd>
              <dt>Teléfono</dt>
              <dd>{c.telefono ?? '—'}</dd>
              <dt>Nacimiento</dt>
              <dd>{c.fecha_nacimiento ? fecha(c.fecha_nacimiento) : '—'}</dd>
              {c.fecha_nacimiento && edadActual != null && (
                <>
                  <dt>Edad</dt>
                  <dd>{anios(edadActual)}</dd>
                </>
              )}
              <dt>Correo</dt>
              <dd className="cortar">{c.email ?? '—'}</dd>
              <dt>Tipo de cliente</dt>
              <dd>{c.tipo_cliente ? `${c.tipo_cliente}${descuentoDe(c) ? ` (${textoDescuento(descuentoDe(c))})` : ''}` : 'Sin tipo'}</dd>
              <dt>RUC</dt>
              <dd>{c.ruc ?? '—'}</dd>
              <dt>Razón social</dt>
              <dd>{c.razon_social ?? '—'}</dd>
              <dt>Cliente desde</dt>
              <dd>{fecha(c.creado_en)}</dd>
            </dl>
            {c.observaciones && (
              <div className="cli-observacion">
                <span className="rotulo">Observaciones</span>
                <p>{c.observaciones}</p>
              </div>
            )}
          </div>
        </aside>

        <section className="panel cli-historial">
          <div className="cli-pestanas">
            <Pestanas<Pestana>
              valor={pestana}
              alCambiar={setPestana}
              opciones={[
                { valor: 'estadias', rotulo: <ConCuenta n={data.estadias.length}>Estadías</ConCuenta> },
                { valor: 'reservas', rotulo: <ConCuenta n={data.reservas.length}>Reservas</ConCuenta> },
                { valor: 'vehiculos', rotulo: <ConCuenta n={data.vehiculos.length}>Vehículos</ConCuenta> },
                { valor: 'acompanantes', rotulo: <ConCuenta n={data.acompanantes.length}>Acompañantes</ConCuenta> },
                { valor: 'observaciones', rotulo: <ConCuenta n={data.notas.length}>Observaciones</ConCuenta> },
                { valor: 'ajustes', rotulo: <ConCuenta n={data.ajustes.length + data.danos.length}>Ajustes y daños</ConCuenta> },
                { valor: 'consumos', rotulo: 'Consumos' },
              ]}
            />
          </div>
          {pestana === 'estadias' && <TablaEstadias datos={data} />}
          {pestana === 'reservas' && <TablaReservas datos={data} />}
          {pestana === 'vehiculos' && <Vehiculos clienteId={id} vehiculos={data.vehiculos} />}
          {pestana === 'acompanantes' && <Acompanantes datos={data} />}
          {pestana === 'observaciones' && <Observaciones clienteId={id} notas={data.notas} />}
          {pestana === 'ajustes' && <AjustesYDanos datos={data} />}
          {pestana === 'consumos' && <Consumos datos={data} />}
        </section>
      </div>

      {editando && <DialogoCliente cliente={c} alCerrar={() => setEditando(false)} alGuardar={() => setEditando(false)} />}
    </Pagina>
  );
}

function ConCuenta({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <>
      {children}
      <span className="cli-cuenta">{n}</span>
    </>
  );
}

function EnlaceEstadia({ id }: { id: number }) {
  return (
    <Link to={`/estadias/${id}`} className="cli-enlace">
      Estadía {id}
    </Link>
  );
}

function TablaEstadias({ datos }: { datos: Historial }) {
  const navegar = useNavigate();
  if (datos.estadias.length === 0) {
    return (
      <Vacio icono="cama" titulo="Sin estadías registradas">
        Aquí aparecerá cada visita con sus fechas, habitación y lo cobrado.
      </Vacio>
    );
  }
  return (
    <table className="tabla">
      <thead>
        <tr>
          <th>Entrada</th>
          <th>Salida</th>
          <th>Habitación</th>
          <th className="num">Consumos</th>
          <th className="num">Daños</th>
          <th className="num">Total cobrado</th>
          <th>Estado</th>
        </tr>
      </thead>
      <tbody>
        {datos.estadias.map((e) => (
          <tr key={e.id} className="clic" onClick={() => navegar(`/estadias/${e.id}`)}>
            <td className="cli-fija">
              {fecha(e.entrada)}
              <div className="cli-sub">{hora(e.entrada)}</div>
            </td>
            <td className="cli-fija">
              {e.salida ? fecha(e.salida) : fecha(e.salida_prevista)}
              <div className="cli-sub">{e.salida ? hora(e.salida) : 'prevista'}</div>
            </td>
            <td>
              <span style={{ fontWeight: 620 }}>{e.habitacion}</span>
              <div className="cli-sub">{e.tipo}</div>
            </td>
            <td className="num">{e.consumos ? num(e.consumos) : <span className="tenue">—</span>}</td>
            <td className="num">{e.danos ? num(e.danos) : <span className="tenue">—</span>}</td>
            <td className="num">
              {num(e.total)}
              {e.total !== e.calculado && <div className="cli-sub num">calculado {num(e.calculado)}</div>}
            </td>
            <td>
              <div className="fila" style={{ gap: 5 }}>
                {e.estado === 'activa' ? <Etiqueta tono="bordo">En curso</Etiqueta> : <Etiqueta>Finalizada</Etiqueta>}
                {!e.es_titular && <Etiqueta contorno>Acompañante</Etiqueta>}
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TablaReservas({ datos }: { datos: Historial }) {
  const navegar = useNavigate();
  if (datos.reservas.length === 0) {
    return (
      <Vacio icono="reserva" titulo="Sin reservas">
        Este cliente no tiene reservas registradas.
      </Vacio>
    );
  }
  return (
    <table className="tabla">
      <thead>
        <tr>
          <th>Entrada</th>
          <th>Salida</th>
          <th>Tipo de habitación</th>
          <th>Habitación</th>
          <th>Estado</th>
        </tr>
      </thead>
      <tbody>
        {datos.reservas.map((r) => (
          <tr key={r.id} className="clic" onClick={() => navegar(`/reservas?ver=${r.id}`)}>
            <td>{fecha(r.fecha_entrada)}</td>
            <td>{fecha(r.fecha_salida)}</td>
            <td>{r.tipo}</td>
            <td>{r.habitacion ?? <span className="tenue">Sin asignar</span>}</td>
            <td>
              <Etiqueta tono={ESTADO_RESERVA[r.estado].tono}>{ESTADO_RESERVA[r.estado].rotulo}</Etiqueta>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** RF-15: vehículos asociados al cliente. */
function Vehiculos({ clienteId, vehiculos }: { clienteId: number; vehiculos: Vehiculo[] }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const confirmar = useConfirmar();
  const [editando, setEditando] = useState<Vehiculo | 'nuevo' | null>(null);

  const quitar = async (v: Vehiculo) => {
    const r = await confirmar({
      titulo: `Quitar el vehículo ${v.chapa}`,
      mensaje: 'Deja de aparecer en la ficha. Las estadías anteriores conservan el dato.',
      confirmar: 'Quitar vehículo',
      peligro: true,
    });
    if (!r.ok) return;
    try {
      await api.del(`/clientes/${clienteId}/vehiculos/${v.id}`);
      await refrescar();
      avisar.exito('Vehículo quitado');
    } catch (e) {
      avisar.error(mensajeDe(e));
    }
  };

  return (
    <>
      <div className="cli-barra">
        <span className="suave">Chapa, modelo y color de los vehículos con los que llega.</span>
        <Boton tam="s" icono="mas" onClick={() => setEditando('nuevo')}>
          Agregar vehículo
        </Boton>
      </div>
      {vehiculos.length === 0 ? (
        <Vacio icono="auto" titulo="Sin vehículos registrados" />
      ) : (
        <table className="tabla">
          <thead>
            <tr>
              <th>Chapa</th>
              <th>Modelo</th>
              <th>Color</th>
              <th aria-label="Acciones" />
            </tr>
          </thead>
          <tbody>
            {vehiculos.map((v) => (
              <tr key={v.id}>
                <td style={{ fontWeight: 620 }}>{v.chapa}</td>
                <td>{v.modelo ?? <span className="tenue">—</span>}</td>
                <td>{v.color ?? <span className="tenue">—</span>}</td>
                <td className="acciones">
                  <Boton tam="s" variante="fantasma" icono="editar" onClick={() => setEditando(v)}>
                    Editar
                  </Boton>
                  <Boton tam="s" variante="fantasma" icono="x" onClick={() => quitar(v)}>
                    Quitar
                  </Boton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editando && <DialogoVehiculo clienteId={clienteId} vehiculo={editando === 'nuevo' ? null : editando} alCerrar={() => setEditando(null)} />}
    </>
  );
}

function DialogoVehiculo({ clienteId, vehiculo, alCerrar }: { clienteId: number; vehiculo: Vehiculo | null; alCerrar: () => void }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const [chapa, setChapa] = useState(vehiculo?.chapa ?? '');
  const [modelo, setModelo] = useState(vehiculo?.modelo ?? '');
  const [color, setColor] = useState(vehiculo?.color ?? '');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    setError('');
    setGuardando(true);
    try {
      const cuerpo = { chapa, modelo, color };
      if (vehiculo) await api.put(`/clientes/${clienteId}/vehiculos/${vehiculo.id}`, cuerpo);
      else await api.post(`/clientes/${clienteId}/vehiculos`, cuerpo);
      await refrescar();
      avisar.exito(vehiculo ? 'Vehículo actualizado' : 'Vehículo agregado');
      alCerrar();
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo
      titulo={vehiculo ? 'Editar vehículo' : 'Agregar vehículo'}
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={guardando} disabled={!chapa.trim()}>
            Guardar
          </Boton>
        </>
      }
    >
      <div className="columna">
        <CampoTexto rotulo="Número de chapa" valor={chapa} alCambiar={(v) => setChapa(v.toUpperCase())} autoFocus />
        <div className="rejilla-2">
          <CampoTexto rotulo="Modelo" valor={modelo} alCambiar={setModelo} />
          <CampoTexto rotulo="Color" valor={color} alCambiar={setColor} />
        </div>
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}

/** RF-18: personas que se alojaron con el cliente, con su edad para validar si pagan. */
function Acompanantes({ datos }: { datos: Historial }) {
  const navegar = useNavigate();
  if (datos.acompanantes.length === 0) {
    return (
      <Vacio icono="clientes" titulo="Sin acompañantes registrados">
        Se cargan en el check-in. En la próxima visita el sistema los propone con su fecha de nacimiento.
      </Vacio>
    );
  }
  return (
    <table className="tabla">
      <thead>
        <tr>
          <th>Acompañante</th>
          <th>Cédula</th>
          <th>Nacimiento</th>
          <th className="num">Edad</th>
          <th className="num">Veces</th>
          <th>Condición</th>
        </tr>
      </thead>
      <tbody>
        {datos.acompanantes.map((a) => (
          <tr key={a.id} className="clic" onClick={() => navegar(`/clientes/${a.id}`)}>
            <td style={{ fontWeight: 620 }}>{nombreCompleto(a)}</td>
            <td>{a.documento ?? <span className="tenue">Sin documento</span>}</td>
            <td>{a.fecha_nacimiento ? fecha(a.fecha_nacimiento) : <span className="tenue">Sin cargar</span>}</td>
            <td className="num">{a.edad != null ? anios(a.edad) : <span className="tenue">—</span>}</td>
            <td className="num">{a.veces}</td>
            <td>
              <div className="fila" style={{ gap: 5 }}>
                {a.sin_costo && <Etiqueta tono="verde">Sin costo</Etiqueta>}
                {!!a.no_deseado && (
                  <Etiqueta tono="rojo" icono="bloqueo">
                    No deseado
                  </Etiqueta>
                )}
                {!a.sin_costo && !a.no_deseado && (a.fecha_nacimiento ? <span className="suave">Paga</span> : <span className="suave">Paga · falta la fecha de nacimiento</span>)}
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Observaciones({ clienteId, notas }: { clienteId: number; notas: Historial['notas'] }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const [texto, setTexto] = useState('');
  const [guardando, setGuardando] = useState(false);

  const agregar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!texto.trim()) return;
    setGuardando(true);
    try {
      await api.post(`/clientes/${clienteId}/notas`, { texto });
      setTexto('');
      await refrescar();
      avisar.exito('Observación agregada');
    } catch (err) {
      avisar.error(mensajeDe(err));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="cli-notas">
      <form className="cli-nota-nueva" onSubmit={agregar}>
        <Campo rotulo="Nueva observación" ayuda="Queda con su nombre de usuario, la fecha y la hora.">
          {(id) => <Area id={id} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Por ejemplo: prefiere habitación en planta baja" style={{ minHeight: 60 }} />}
        </Campo>
        <div>
          <Boton type="submit" icono="mas" ocupado={guardando} disabled={!texto.trim()}>
            Agregar observación
          </Boton>
        </div>
      </form>
      {notas.length === 0 ? (
        <p className="tenue">Todavía no hay observaciones.</p>
      ) : (
        <ul className="cli-lista-notas">
          {notas.map((n) => (
            <li key={n.id}>
              <div className="cli-nota-meta">
                {fechaHora(n.fecha)}
                {n.usuario && ` · ${n.usuario}`}
                {n.estadia_id && (
                  <>
                    {' · '}
                    <EnlaceEstadia id={n.estadia_id} />
                  </>
                )}
              </div>
              <p>{n.texto}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** RF-16 y RF-38: toda diferencia entre lo calculado y lo cobrado, y los daños, quedan en el historial. */
function AjustesYDanos({ datos }: { datos: Historial }) {
  if (datos.ajustes.length === 0 && datos.danos.length === 0) {
    return (
      <Vacio icono="check-circulo" titulo="Sin ajustes ni daños">
        No hay diferencias entre lo calculado y lo cobrado, ni daños o pérdidas registrados.
      </Vacio>
    );
  }
  return (
    <>
      <div className="cli-subtitulo">
        <span className="seccion-titulo">Diferencias entre lo calculado y lo cobrado</span>
      </div>
      {datos.ajustes.length === 0 ? (
        <p className="tenue cli-sin-filas">Sin ajustes de monto.</p>
      ) : (
        <table className="tabla">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Concepto</th>
              <th className="num">Calculado</th>
              <th className="num">Cobrado</th>
              <th className="num">Diferencia</th>
              <th>Motivo</th>
              <th>Autorizó</th>
            </tr>
          </thead>
          <tbody>
            {datos.ajustes.map((a) => {
              const diferencia = a.monto_final - a.monto_calculado;
              return (
                <tr key={a.id}>
                  <td>
                    {fecha(a.fecha)}
                    <div className="cli-sub">
                      <EnlaceEstadia id={a.estadia_id} />
                    </div>
                  </td>
                  <td>
                    {NOMBRE_CONCEPTO[a.concepto]}
                    {a.concepto !== 'ajuste' && <div className="cli-sub">{a.descripcion}</div>}
                  </td>
                  <td className="num">{num(a.monto_calculado)}</td>
                  <td className="num">{num(a.monto_final)}</td>
                  <td className="num" style={{ fontWeight: 620 }}>
                    {diferencia < 0 ? '−' : '+'} {num(Math.abs(diferencia))}
                  </td>
                  <td className="cli-motivo">{a.ajuste_motivo ?? <span className="tenue">—</span>}</td>
                  <td>
                    {a.ajuste_por ?? <span className="tenue">—</span>}
                    {a.ajuste_en && <div className="cli-sub">{fechaHora(a.ajuste_en)}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div className="cli-subtitulo cli-subtitulo-siguiente">
        <span className="seccion-titulo">Daños y pérdidas</span>
      </div>
      {datos.danos.length === 0 ? (
        <p className="tenue cli-sin-filas">Sin daños ni pérdidas.</p>
      ) : (
        <table className="tabla">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Descripción</th>
              <th className="num">Monto cobrado</th>
            </tr>
          </thead>
          <tbody>
            {datos.danos.map((d) => (
              <tr key={d.id}>
                <td>
                  {fecha(d.fecha)}
                  <div className="cli-sub">
                    <EnlaceEstadia id={d.estadia_id} />
                  </div>
                </td>
                <td>{d.descripcion}</td>
                <td className="num">{gs(d.monto_final)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function Consumos({ datos }: { datos: Historial }) {
  if (datos.consumos.length === 0) {
    return (
      <Vacio icono="botella" titulo="Sin consumos">
        Este cliente todavía no cargó consumos a su cuenta.
      </Vacio>
    );
  }
  const mayor = Math.max(...datos.consumos.map((c) => c.monto));
  return (
    <table className="tabla">
      <thead>
        <tr>
          <th>Producto</th>
          <th className="num">Cantidad</th>
          <th className="num">Monto</th>
          <th style={{ width: '32%' }} aria-label="Proporción" />
        </tr>
      </thead>
      <tbody>
        {datos.consumos.map((c) => (
          <tr key={c.producto}>
            <td style={{ fontWeight: 600 }}>{c.producto}</td>
            <td className="num">{num(c.cantidad)}</td>
            <td className="num">{gs(c.monto)}</td>
            <td>
              <div className="barra-progreso">
                <span style={{ width: `${Math.round((c.monto / mayor) * 100)}%` }} />
              </div>
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td>Total de los productos más consumidos</td>
          <td className="num">{num(datos.consumos.reduce((s, c) => s + c.cantidad, 0))}</td>
          <td className="num">{gs(datos.consumos.reduce((s, c) => s + c.monto, 0))}</td>
          <td />
        </tr>
      </tfoot>
    </table>
  );
}
