import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, consulta } from '../../api';
import { Icono } from '../../design/Icono';
import { Aviso, Boton, Etiqueta } from '../../design/ui';
import { edad, fecha, nombreCompleto } from '../../formato';
import { DialogoCliente, type ClienteResumen } from './DialogoCliente';
import './clientes.css';

function useRetardo<T>(valor: T, ms = 220): T {
  const [retrasado, setRetrasado] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setRetrasado(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return retrasado;
}

interface PropsBuscador {
  alElegir: (c: ClienteResumen) => void;
  excluir?: number[];
  placeholder?: string;
  /** Formulario corto al crear: para acompañantes y niños. */
  breve?: boolean;
  autoFocus?: boolean;
}

/** Busca por nombre, cédula, teléfono o chapa, y permite crear el cliente si no existe. */
export function BuscadorCliente({ alElegir, excluir = [], placeholder, breve, autoFocus }: PropsBuscador) {
  const [texto, setTexto] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [creando, setCreando] = useState(false);
  const [activo, setActivo] = useState(0);
  const q = useRetardo(texto);
  const caja = useRef<HTMLDivElement>(null);
  const resultados = useQuery({
    queryKey: ['clientes', 'buscar', q],
    queryFn: () => api.get<ClienteResumen[]>(`/clientes${consulta({ q })}`),
    enabled: abierto,
  });
  const lista = (resultados.data ?? []).filter((c) => !excluir.includes(c.id)).slice(0, 8);

  useEffect(() => {
    const fuera = (e: MouseEvent) => {
      if (!caja.current?.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, []);

  const elegir = (c: ClienteResumen) => {
    alElegir(c);
    setTexto('');
    setAbierto(false);
  };

  return (
    <div className="buscador-cliente" ref={caja}>
      <div className="con-prefijo icono">
        <span className="prefijo">
          <Icono nombre="buscar" tam={16} />
        </span>
        <input
          className="entrada"
          value={texto}
          autoFocus={autoFocus}
          placeholder={placeholder ?? 'Buscar por nombre, cédula, teléfono o chapa'}
          onChange={(e) => {
            setTexto(e.target.value);
            setAbierto(true);
            setActivo(0);
          }}
          onClick={() => setAbierto(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              // la lista se abre al escribir, al hacer clic o con la flecha: al recibir el foco taparía el formulario
              if (!abierto) return setAbierto(true);
              setActivo((a) => Math.min(a + 1, lista.length));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActivo((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter' && abierto) {
              e.preventDefault();
              if (lista[activo]) elegir(lista[activo]);
              else setCreando(true);
            } else if (e.key === 'Escape' && abierto) {
              e.stopPropagation();
              setAbierto(false);
            }
          }}
          role="combobox"
          aria-expanded={abierto}
          aria-autocomplete="list"
        />
      </div>
      {abierto && (
        <div className="buscador-lista" role="listbox">
          {lista.map((c, i) => (
            <button key={c.id} type="button" role="option" aria-selected={i === activo} className={i === activo ? 'activo' : ''} onMouseEnter={() => setActivo(i)} onClick={() => elegir(c)}>
              <span className="crece">
                <span className="nombre">{nombreCompleto(c)}</span>
                <span className="detalle">
                  {c.documento ? `C.I. ${c.documento}` : 'Sin documento'}
                  {c.telefono && ` · ${c.telefono}`}
                  {c.ultima_visita && ` · última visita ${fecha(c.ultima_visita)}`}
                </span>
              </span>
              {!!c.no_deseado && (
                <Etiqueta tono="rojo" icono="bloqueo">
                  No deseado
                </Etiqueta>
              )}
            </button>
          ))}
          {resultados.isLoading && <div className="buscador-nota">Buscando…</div>}
          {!resultados.isLoading && lista.length === 0 && <div className="buscador-nota">{texto ? 'No se encontró ningún cliente con ese dato.' : 'Escriba para buscar.'}</div>}
          <button type="button" className={`crear ${activo === lista.length ? 'activo' : ''}`} onMouseEnter={() => setActivo(lista.length)} onClick={() => setCreando(true)}>
            <Icono nombre="usuario-mas" tam={16} />
            {texto.trim() ? `Registrar a "${texto.trim()}" como cliente nuevo` : 'Registrar un cliente nuevo'}
          </button>
        </div>
      )}
      {creando && (
        <DialogoCliente
          inicial={texto}
          breve={breve}
          titulo={breve ? 'Nuevo acompañante' : undefined}
          alCerrar={() => setCreando(false)}
          alGuardar={(c) => {
            setCreando(false);
            elegir(c);
          }}
        />
      )}
    </div>
  );
}

interface PropsFicha {
  cliente: ClienteResumen;
  alQuitar?: () => void;
  rotuloQuitar?: string;
  edadLimite?: number;
  marca?: React.ReactNode;
}

/** Renglón con los datos de un cliente ya elegido. */
export function FichaCliente({ cliente: c, alQuitar, rotuloQuitar = 'Quitar', edadLimite, marca }: PropsFicha) {
  const anios = edad(c.fecha_nacimiento);
  const sinCosto = edadLimite != null && anios != null && anios < edadLimite;
  return (
    <div className="ficha-cliente">
      <span className="avatar">{(c.nombre[0] ?? '').toUpperCase() + (c.apellido?.[0] ?? '').toUpperCase()}</span>
      <div className="crece">
        <div className="fila" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span className="nombre">{nombreCompleto(c)}</span>
          {marca}
          {c.tipo_cliente && <Etiqueta contorno>{c.tipo_cliente}</Etiqueta>}
          {sinCosto && <Etiqueta tono="verde">Sin costo</Etiqueta>}
        </div>
        <div className="detalle">
          {c.documento ? `C.I. ${c.documento}` : 'Sin documento'}
          {anios != null && ` · ${anios} ${anios === 1 ? 'año' : 'años'}`}
          {c.telefono && ` · ${c.telefono}`}
        </div>
      </div>
      {alQuitar && (
        <Boton variante="fantasma" tam="s" icono="x" onClick={alQuitar}>
          {rotuloQuitar}
        </Boton>
      )}
    </div>
  );
}

/** RF-17: aviso visible cuando se elige a alguien de la lista negra. */
export function AvisoNoDeseado({ cliente }: { cliente: ClienteResumen }) {
  if (!cliente.no_deseado) return null;
  return (
    <Aviso tono="error" icono="bloqueo">
      <strong>{nombreCompleto(cliente)} está marcado como cliente no deseado.</strong>
      <div>{cliente.no_deseado_motivo ?? 'Sin motivo registrado.'}</div>
    </Aviso>
  );
}
