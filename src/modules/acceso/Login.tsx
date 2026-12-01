import { useState } from 'react';
import { mensajeDe } from '../../api';
import { Logo } from '../../design/Logo';
import { Aviso, Boton, CampoTexto } from '../../design/ui';
import { useSesion } from '../../sesion';

export function Login() {
  const { ingresar } = useSesion();
  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setOcupado(true);
    try {
      await ingresar(usuario, password);
    } catch (err) {
      setError(mensajeDe(err));
      setOcupado(false);
    }
  };

  return (
    <div className="acceso">
      <form className="acceso-panel" onSubmit={enviar}>
        <div className="acceso-logo">
          <Logo variante="vertical" alto={168} />
        </div>
        <div className="columna" style={{ gap: 14 }}>
          <CampoTexto rotulo="Usuario" valor={usuario} alCambiar={setUsuario} autoFocus autoComplete="username" autoCapitalize="none" />
          <CampoTexto rotulo="Contraseña" type="password" valor={password} alCambiar={setPassword} autoComplete="current-password" />
          {error && <Aviso tono="error">{error}</Aviso>}
          <Boton type="submit" variante="primario" tam="l" icono="entrar" bloque ocupado={ocupado} disabled={!usuario || !password}>
            Ingresar
          </Boton>
        </div>
        <p className="acceso-pie">Sistema de gestión hotelera</p>
      </form>
    </div>
  );
}
