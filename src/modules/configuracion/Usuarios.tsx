import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Rol, Usuario } from '../../../shared/tipos';
import { api, mensajeDe } from '../../api';
import { useRefrescar } from '../../datos';
import { Aviso, Boton, Campo, CampoTexto, Cargando, Dialogo, Etiqueta, Selector, useAvisar } from '../../design/ui';
import { fecha, iniciales } from '../../formato';
import { useSesion } from '../../sesion';
import { EstadoActivo, Seccion } from './comunes';

interface FilaUsuario extends Usuario {
  creado_en: string;
}

const PERMISOS: Record<Rol, string> = {
  recepcionista: 'Reservas, check-in y check-out, consumos, cobros, y apertura y cierre de su turno de caja.',
  admin: 'Todo lo de recepción, más configuración, tarifas, ajuste de montos, gastos, inventario, reportes y usuarios.',
};

type Accion = { tipo: 'nuevo' } | { tipo: 'editar'; usuario: FilaUsuario } | { tipo: 'password'; usuario: FilaUsuario };

/** RNF-02: acceso con usuario y contraseña, con permisos por rol. */
export function Usuarios() {
  const consulta = useQuery({ queryKey: ['usuarios'], queryFn: () => api.get<FilaUsuario[]>('/usuarios') });
  const { usuario: yo } = useSesion();
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const [accion, setAccion] = useState<Accion | null>(null);

  const alternar = async (u: FilaUsuario, activo: boolean) => {
    try {
      await api.put(`/usuarios/${u.id}`, { activo });
      await refrescar();
      avisar.exito(`${u.nombre}: ${activo ? 'acceso habilitado' : 'acceso deshabilitado'}`);
    } catch (e) {
      avisar.error(mensajeDe(e));
    }
  };

  return (
    <Seccion
      titulo="Usuarios"
      descripcion="Cada persona entra con su propio usuario: así cada acción queda registrada a su nombre. Un usuario desactivado no puede ingresar y conserva su historial."
      acciones={
        <Boton variante="primario" icono="usuario-mas" onClick={() => setAccion({ tipo: 'nuevo' })}>
          Nuevo usuario
        </Boton>
      }
    >
      <div className="panel cfg-usuarios">
        {consulta.isLoading ? (
          <Cargando />
        ) : consulta.isError ? (
          <div className="panel-cuerpo">
            <Aviso tono="error">{mensajeDe(consulta.error)}</Aviso>
          </div>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Usuario</th>
                <th>Rol</th>
                <th className="cfg-alta">Alta</th>
                <th style={{ width: 150 }}>Estado</th>
                <th className="acciones" style={{ width: 1 }}>
                  <span className="solo-lectores">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {(consulta.data ?? []).map((u) => (
                <tr key={u.id} className={u.activo ? '' : 'inactivo'}>
                  <td>
                    <span className="fila">
                      <span className="avatar">{iniciales(u.nombre)}</span>
                      <span className="cfg-nombre">{u.nombre}</span>
                      {u.id === yo?.id && <Etiqueta contorno>Usted</Etiqueta>}
                    </span>
                  </td>
                  <td>{u.usuario}</td>
                  <td>{u.rol === 'admin' ? <Etiqueta tono="bordo">Administrador</Etiqueta> : <Etiqueta>Recepcionista</Etiqueta>}</td>
                  <td className="cfg-alta">
                    <span className="num suave">{fecha(u.creado_en)}</span>
                  </td>
                  <td>
                    <EstadoActivo activo={!!u.activo} alCambiar={(v) => alternar(u, v)} nombre={u.nombre} deshabilitado={u.id === yo?.id} />
                  </td>
                  <td className="acciones">
                    <Boton tam="s" variante="fantasma" icono="candado" onClick={() => setAccion({ tipo: 'password', usuario: u })}>
                      Contraseña
                    </Boton>
                    <Boton tam="s" variante="fantasma" icono="editar" onClick={() => setAccion({ tipo: 'editar', usuario: u })}>
                      Editar
                    </Boton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <dl className="datos panel-cuerpo" style={{ gridTemplateColumns: '150px 1fr' }}>
          <dt style={{ fontWeight: 620, color: 'var(--tinta)' }}>Recepcionista</dt>
          <dd style={{ textAlign: 'left', fontWeight: 400 }} className="suave">
            {PERMISOS.recepcionista}
          </dd>
          <dt style={{ fontWeight: 620, color: 'var(--tinta)' }}>Administrador</dt>
          <dd style={{ textAlign: 'left', fontWeight: 400 }} className="suave">
            {PERMISOS.admin}
          </dd>
        </dl>
      </div>

      {accion?.tipo === 'password' && <DialogoPassword usuario={accion.usuario} alCerrar={() => setAccion(null)} />}
      {(accion?.tipo === 'nuevo' || accion?.tipo === 'editar') && <DialogoUsuario usuario={accion.tipo === 'editar' ? accion.usuario : null} esYo={accion.tipo === 'editar' && accion.usuario.id === yo?.id} alCerrar={() => setAccion(null)} />}
    </Seccion>
  );
}

function CamposPassword({ password, repetir, alCambiar, rotulo = 'Contraseña' }: { password: string; repetir: string; alCambiar: (c: { password?: string; repetir?: string }) => void; rotulo?: string }) {
  return (
    <div className="rejilla-2">
      <CampoTexto
        rotulo={rotulo}
        type="password"
        autoComplete="new-password"
        valor={password}
        alCambiar={(v) => alCambiar({ password: v })}
        error={password && password.length < 6 ? 'Mínimo 6 caracteres' : undefined}
        ayuda="Mínimo 6 caracteres"
      />
      <CampoTexto
        rotulo="Repetir contraseña"
        type="password"
        autoComplete="new-password"
        valor={repetir}
        alCambiar={(v) => alCambiar({ repetir: v })}
        error={repetir && repetir !== password ? 'No coincide' : undefined}
      />
    </div>
  );
}

function DialogoUsuario({ usuario, esYo, alCerrar }: { usuario: FilaUsuario | null; esYo: boolean; alCerrar: () => void }) {
  const refrescar = useRefrescar();
  const avisar = useAvisar();
  const [d, setD] = useState({ usuario: usuario?.usuario ?? '', nombre: usuario?.nombre ?? '', rol: (usuario?.rol ?? 'recepcionista') as Rol, password: '', repetir: '' });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const cambiar = (c: Partial<typeof d>) => setD((x) => ({ ...x, ...c }));

  const valido = !!d.nombre.trim() && (usuario ? true : /^[\w.-]{3,}$/.test(d.usuario.trim()) && d.password.length >= 6 && d.password === d.repetir);

  const guardar = async () => {
    setError('');
    setGuardando(true);
    try {
      if (usuario) await api.put(`/usuarios/${usuario.id}`, { nombre: d.nombre.trim(), rol: d.rol });
      else await api.post('/usuarios', { usuario: d.usuario.trim(), nombre: d.nombre.trim(), rol: d.rol, password: d.password });
      await refrescar();
      avisar.exito(usuario ? 'Cambios guardados' : `Usuario ${d.usuario.trim()} creado`);
      alCerrar();
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo
      titulo={usuario ? `Editar a ${usuario.nombre}` : 'Nuevo usuario'}
      ancho="ancho"
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="check" ocupado={guardando} disabled={!valido}>
            Guardar
          </Boton>
        </>
      }
    >
      <div className="columna" style={{ gap: 14 }}>
        <div className="rejilla-2">
          <CampoTexto rotulo="Nombre y apellido" valor={d.nombre} alCambiar={(nombre) => cambiar({ nombre })} autoFocus placeholder="María Benítez" />
          <CampoTexto
            rotulo="Usuario para ingresar"
            valor={d.usuario}
            alCambiar={(v) => cambiar({ usuario: v.toLowerCase().replace(/\s/g, '') })}
            disabled={!!usuario}
            autoCapitalize="none"
            ayuda={usuario ? 'El usuario no se puede cambiar' : 'Letras, números, punto o guion. Mínimo 3.'}
            placeholder="maria"
          />
        </div>
        <Campo rotulo="Rol" ayuda={PERMISOS[d.rol]}>
          {(id) => (
            <Selector id={id} value={d.rol} onChange={(e) => cambiar({ rol: e.target.value as Rol })} disabled={esYo}>
              <option value="recepcionista">Recepcionista</option>
              <option value="admin">Administrador</option>
            </Selector>
          )}
        </Campo>
        {esYo && <Aviso>No puede cambiar su propio rol. Pídalo a otro administrador.</Aviso>}
        {!usuario && <CamposPassword password={d.password} repetir={d.repetir} alCambiar={cambiar} />}
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}

function DialogoPassword({ usuario, alCerrar }: { usuario: FilaUsuario; alCerrar: () => void }) {
  const avisar = useAvisar();
  const [d, setD] = useState({ password: '', repetir: '' });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    setError('');
    setGuardando(true);
    try {
      await api.put(`/usuarios/${usuario.id}`, { password: d.password });
      avisar.exito(`Contraseña de ${usuario.nombre} cambiada`);
      alCerrar();
    } catch (e) {
      setError(mensajeDe(e));
      setGuardando(false);
    }
  };

  return (
    <Dialogo
      titulo="Cambiar contraseña"
      descripcion={`${usuario.nombre} · usuario ${usuario.usuario}`}
      ancho="ancho"
      alCerrar={alCerrar}
      alEnviar={guardar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" variante="primario" icono="candado" ocupado={guardando} disabled={d.password.length < 6 || d.password !== d.repetir}>
            Cambiar contraseña
          </Boton>
        </>
      }
    >
      <div className="columna" style={{ gap: 14 }}>
        <CamposPassword password={d.password} repetir={d.repetir} alCambiar={(c) => setD((x) => ({ ...x, ...c }))} rotulo="Contraseña nueva" />
        <Aviso>La persona usa la contraseña nueva desde su próximo ingreso. El cambio queda en la auditoría.</Aviso>
        {error && <Aviso tono="error">{error}</Aviso>}
      </div>
    </Dialogo>
  );
}
