import { useState } from 'react';
import { descuentoDe, textoDescuento } from '../../../shared/tipos';
import { api, ErrorApi, mensajeDe } from '../../api';
import { useRefrescar, useTiposCliente } from '../../datos';
import { Area, Aviso, Boton, Campo, CampoTexto, Dialogo, Selector } from '../../design/ui';

export interface ClienteResumen {
  id: number;
  nombre: string;
  apellido: string;
  documento: string | null;
  telefono: string | null;
  fecha_nacimiento: string | null;
  tipo_cliente?: string | null;
  no_deseado: number;
  no_deseado_motivo?: string | null;
  estadias?: number;
  ultima_visita?: string | null;
}

interface DatosFormulario {
  nombre: string;
  apellido: string;
  documento: string;
  telefono: string;
  fecha_nacimiento: string;
  email: string;
  ruc: string;
  razon_social: string;
  tipo_cliente_id: string;
  observaciones: string;
}

interface Props {
  /** Cliente a editar. Sin él, crea uno nuevo. */
  cliente?: Record<string, any> | null;
  /** Texto con que se precarga el nombre o el documento al crear desde un buscador. */
  inicial?: string;
  /** Formulario corto para acompañantes: nombre, documento y fecha de nacimiento. */
  breve?: boolean;
  titulo?: string;
  alCerrar: () => void;
  alGuardar: (c: ClienteResumen) => void;
}

function precargar(cliente: Props['cliente'], inicial = ''): DatosFormulario {
  const esDocumento = /^\d[\d.\-]*$/.test(inicial.trim());
  const [nombre, ...resto] = esDocumento ? [''] : inicial.trim().split(/\s+/);
  return {
    nombre: cliente?.nombre ?? nombre ?? '',
    apellido: cliente?.apellido ?? resto.join(' '),
    documento: cliente?.documento ?? (esDocumento ? inicial.trim() : ''),
    telefono: cliente?.telefono ?? '',
    fecha_nacimiento: cliente?.fecha_nacimiento ?? '',
    email: cliente?.email ?? '',
    ruc: cliente?.ruc ?? '',
    razon_social: cliente?.razon_social ?? '',
    tipo_cliente_id: cliente?.tipo_cliente_id ? String(cliente.tipo_cliente_id) : '',
    observaciones: cliente?.observaciones ?? '',
  };
}

/** RF-13: ficha del cliente. Sirve también para registrar acompañantes y niños (RF-18). */
export function DialogoCliente({ cliente, inicial, breve, titulo, alCerrar, alGuardar }: Props) {
  const tipos = useTiposCliente();
  const refrescar = useRefrescar();
  const [d, setD] = useState(() => precargar(cliente, inicial));
  const [error, setError] = useState('');
  const [existente, setExistente] = useState<number | null>(null);
  const [guardando, setGuardando] = useState(false);
  const cambiar = (campo: keyof DatosFormulario) => (valor: string) => setD((x) => ({ ...x, [campo]: valor }));

  const guardar = async () => {
    setError('');
    setExistente(null);
    setGuardando(true);
    const cuerpo = { ...d, tipo_cliente_id: d.tipo_cliente_id ? Number(d.tipo_cliente_id) : null };
    try {
      const guardado = cliente ? await api.put(`/clientes/${cliente.id}`, cuerpo) : await api.post('/clientes', cuerpo);
      await refrescar();
      alGuardar(guardado);
    } catch (e) {
      setError(mensajeDe(e));
      if (e instanceof ErrorApi && e.datos?.cliente_id) setExistente(e.datos.cliente_id);
      setGuardando(false);
    }
  };

  const usarExistente = async () => {
    if (!existente) return;
    const r = await api.get(`/clientes/${existente}`);
    alGuardar(r.cliente);
  };

  return (
    <Dialogo
      titulo={titulo ?? (cliente ? 'Editar cliente' : 'Nuevo cliente')}
      ancho="ancho"
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={guardando} disabled={!d.nombre.trim()}>
            Guardar
          </Boton>
        </>
      }
    >
      <div className="rejilla-2">
        <CampoTexto rotulo="Nombre" valor={d.nombre} alCambiar={cambiar('nombre')} autoFocus />
        <CampoTexto rotulo="Apellido" valor={d.apellido} alCambiar={cambiar('apellido')} />
        <CampoTexto rotulo="Número de cédula" valor={d.documento} alCambiar={cambiar('documento')} ayuda={breve ? 'Opcional para niños' : undefined} />
        <CampoTexto
          rotulo="Fecha de nacimiento"
          type="date"
          valor={d.fecha_nacimiento}
          alCambiar={cambiar('fecha_nacimiento')}
          ayuda="Se usa para el aviso de cumpleaños y para validar la edad de los niños"
        />
        <CampoTexto rotulo="Teléfono" valor={d.telefono} alCambiar={cambiar('telefono')} inputMode="tel" />
        {!breve && (
          <>
            <Campo rotulo="Tipo de cliente" ayuda="Si tiene descuento, se propone solo en cada check-in">
              {(id) => (
                <Selector id={id} value={d.tipo_cliente_id} onChange={(e) => cambiar('tipo_cliente_id')(e.target.value)}>
                  <option value="">Sin tipo</option>
                  {(tipos.data ?? [])
                    .filter((t) => t.activo)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nombre}
                        {descuentoDe(t) ? ` (descuento: ${textoDescuento(descuentoDe(t))})` : ''}
                      </option>
                    ))}
                </Selector>
              )}
            </Campo>
            <CampoTexto rotulo="Correo electrónico" type="email" valor={d.email} alCambiar={cambiar('email')} />
            <CampoTexto rotulo="RUC para la factura" valor={d.ruc} alCambiar={cambiar('ruc')} />
            <CampoTexto rotulo="Razón social para la factura" valor={d.razon_social} alCambiar={cambiar('razon_social')} className="ocupa-todo" />
            <Campo rotulo="Observaciones" className="ocupa-todo">
              {(id) => <Area id={id} value={d.observaciones} onChange={(e) => cambiar('observaciones')(e.target.value)} />}
            </Campo>
          </>
        )}
        {error && (
          <Aviso tono="error" className="ocupa-todo">
            {error}
            {existente && !cliente && (
              <div style={{ marginTop: 8 }}>
                <Boton tam="s" icono="usuario" onClick={usarExistente}>
                  Usar el cliente existente
                </Boton>
              </div>
            )}
          </Aviso>
        )}
      </div>
    </Dialogo>
  );
}
