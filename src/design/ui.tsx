import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { Icono, type NombreIcono } from './Icono';

const unir = (...clases: (string | false | null | undefined)[]) => clases.filter(Boolean).join(' ');

// ───────────────────────── Botón

interface PropsBoton extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: 'normal' | 'primario' | 'suave' | 'fantasma' | 'peligro';
  tam?: 's' | 'm' | 'l';
  icono?: NombreIcono;
  /** Botón de solo icono. Exige `title` para que sea legible por lectores de pantalla. */
  soloIcono?: boolean;
  bloque?: boolean;
  ocupado?: boolean;
}

export const Boton = forwardRef<HTMLButtonElement, PropsBoton>(function Boton(
  { variante = 'normal', tam = 'm', icono, soloIcono, bloque, ocupado, className, children, disabled, type, title, ...resto },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      title={title}
      aria-label={soloIcono ? title : undefined}
      disabled={disabled || ocupado}
      className={unir(
        'btn',
        variante !== 'normal' && `btn-${variante}`,
        tam !== 'm' && `btn-${tam}`,
        soloIcono && 'btn-icono',
        bloque && 'btn-bloque',
        className,
      )}
      {...resto}
    >
      {ocupado ? <span className="rueda" style={{ width: 14, height: 14 }} /> : icono && <Icono nombre={icono} tam={tam === 's' ? 15 : 17} />}
      {!soloIcono && children}
    </button>
  );
});

// ───────────────────────── Campos

interface PropsCampo {
  rotulo?: ReactNode;
  ayuda?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: ReactNode | ((id: string) => ReactNode);
}

/**
 * Id del campo que rodea a un control. Los controles lo toman solos si no reciben `id` ni `aria-label`,
 * así el rótulo queda siempre asociado a su entrada (lectores de pantalla y clic en el rótulo).
 */
const IdDeCampo = createContext<string | undefined>(undefined);

function useIdDeCampo(props: { id?: string; 'aria-label'?: string }): string | undefined {
  const delCampo = useContext(IdDeCampo);
  return props.id ?? (props['aria-label'] ? undefined : delCampo);
}

export function Campo({ rotulo, ayuda, error, className, children }: PropsCampo) {
  const id = useId();
  return (
    <div className={unir('campo', className)}>
      {rotulo && <label htmlFor={id}>{rotulo}</label>}
      <IdDeCampo.Provider value={id}>{typeof children === 'function' ? children(id) : children}</IdDeCampo.Provider>
      {error ? <span className="error">{error}</span> : ayuda ? <span className="ayuda">{ayuda}</span> : null}
    </div>
  );
}

export const Entrada = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Entrada(
  { className, ...resto },
  ref,
) {
  const id = useIdDeCampo(resto);
  return <input ref={ref} className={unir('entrada', className)} {...resto} id={id} />;
});

export const Selector = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Selector(
  { className, children, ...resto },
  ref,
) {
  const id = useIdDeCampo(resto);
  return (
    <select ref={ref} className={unir('selector', className)} {...resto} id={id}>
      {children}
    </select>
  );
});

export const Area = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Area(
  { className, ...resto },
  ref,
) {
  const id = useIdDeCampo(resto);
  return <textarea ref={ref} className={unir('area', className)} {...resto} id={id} />;
});

/** Campo con rótulo y entrada en un solo componente, para los formularios comunes. */
export function CampoTexto({
  rotulo,
  ayuda,
  error,
  className,
  valor,
  alCambiar,
  ...resto
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  rotulo?: ReactNode;
  ayuda?: ReactNode;
  error?: ReactNode;
  valor: string;
  alCambiar: (v: string) => void;
}) {
  return (
    <Campo rotulo={rotulo} ayuda={ayuda} error={error} className={className}>
      {(id) => <Entrada id={id} value={valor} onChange={(e) => alCambiar(e.target.value)} {...resto} />}
    </Campo>
  );
}

const SEPARADOR_MILES = new Intl.NumberFormat('es-PY');

/** Entrada de montos en guaraníes: muestra separador de miles mientras se escribe. */
export function EntradaMonto({
  valor,
  alCambiar,
  className,
  prefijo = 'Gs.',
  decimales = 0,
  ...resto
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  valor: number | null;
  alCambiar: (v: number | null) => void;
  prefijo?: string | null;
  decimales?: number;
}) {
  const [texto, setTexto] = useState<string | null>(null);
  const id = useIdDeCampo(resto);
  const mostrado =
    texto ??
    (valor == null
      ? ''
      : decimales > 0
        ? new Intl.NumberFormat('es-PY', { maximumFractionDigits: decimales }).format(valor)
        : SEPARADOR_MILES.format(valor));
  const entrada = (
    <input
      inputMode={decimales > 0 ? 'decimal' : 'numeric'}
      className={unir('entrada entrada-num', className)}
      value={mostrado}
      onChange={(e) => {
        const crudo = e.target.value;
        if (decimales > 0) {
          const limpio = crudo.replace(/[^\d,]/g, '');
          setTexto(limpio);
          const numero = Number(limpio.replace(',', '.'));
          alCambiar(limpio === '' || Number.isNaN(numero) ? null : numero);
        } else {
          const digitos = crudo.replace(/\D/g, '');
          setTexto(digitos === '' ? '' : SEPARADOR_MILES.format(Number(digitos)));
          alCambiar(digitos === '' ? null : Number(digitos));
        }
      }}
      onBlur={() => setTexto(null)}
      onFocus={(e) => e.target.select()}
      {...resto}
      id={id}
    />
  );
  if (!prefijo) return entrada;
  return (
    <div className="con-prefijo">
      <span className="prefijo">{prefijo}</span>
      {entrada}
    </div>
  );
}

export function Casilla({ marcada, alCambiar, children, disabled }: { marcada: boolean; alCambiar: (v: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return (
    <label className="casilla">
      <input type="checkbox" checked={marcada} disabled={disabled} onChange={(e) => alCambiar(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export function Interruptor({ activo, alCambiar, children, disabled }: { activo: boolean; alCambiar: (v: boolean) => void; children?: ReactNode; disabled?: boolean }) {
  return (
    <label className="interruptor">
      <input type="checkbox" role="switch" checked={activo} disabled={disabled} onChange={(e) => alCambiar(e.target.checked)} />
      <span className="pista" />
      {children && <span>{children}</span>}
    </label>
  );
}

export interface OpcionSegmento<T extends string> {
  valor: T;
  rotulo: ReactNode;
  icono?: NombreIcono;
  cuenta?: number;
}

export function Segmentos<T extends string>({ opciones, valor, alCambiar }: { opciones: OpcionSegmento<T>[]; valor: T; alCambiar: (v: T) => void }) {
  return (
    <div className="segmentos" role="group">
      {opciones.map((o) => (
        <button key={o.valor} type="button" aria-pressed={o.valor === valor} onClick={() => alCambiar(o.valor)}>
          {o.icono && <Icono nombre={o.icono} tam={15} />}
          {o.rotulo}
          {o.cuenta != null && <span className="cuenta">{o.cuenta}</span>}
        </button>
      ))}
    </div>
  );
}

export function Contador({ valor, alCambiar, min = 0, max = 99 }: { valor: number; alCambiar: (v: number) => void; min?: number; max?: number }) {
  return (
    <div className="contador">
      <button type="button" aria-label="Quitar uno" disabled={valor <= min} onClick={() => alCambiar(valor - 1)}>
        <Icono nombre="menos" tam={15} />
      </button>
      <output>{valor}</output>
      <button type="button" aria-label="Agregar uno" disabled={valor >= max} onClick={() => alCambiar(valor + 1)}>
        <Icono nombre="mas" tam={15} />
      </button>
    </div>
  );
}

// ───────────────────────── Superficies y estado

export function Panel({ titulo, icono, acciones, children, className, sinRelleno }: { titulo?: ReactNode; icono?: NombreIcono; acciones?: ReactNode; children: ReactNode; className?: string; sinRelleno?: boolean }) {
  return (
    <section className={unir('panel', className)}>
      {(titulo || acciones) && (
        <header className="panel-cabecera">
          <h3>
            {icono && <Icono nombre={icono} tam={17} className="suave" />}
            {titulo}
          </h3>
          {acciones && <div className="fila">{acciones}</div>}
        </header>
      )}
      {sinRelleno ? children : <div className="panel-cuerpo">{children}</div>}
    </section>
  );
}

export function Etiqueta({ tono, icono, children, contorno }: { tono?: 'verde' | 'ambar' | 'azul' | 'bordo' | 'rojo' | 'gris'; icono?: NombreIcono; children: ReactNode; contorno?: boolean }) {
  return (
    <span className={unir('etiqueta', tono && tono !== 'gris' && tono, contorno && 'contorno')}>
      {icono && <Icono nombre={icono} tam={13} grosor={2} />}
      {children}
    </span>
  );
}

export function Aviso({ tono = 'neutro', icono, children, className }: { tono?: 'neutro' | 'error' | 'alerta' | 'exito' | 'info'; icono?: NombreIcono; children: ReactNode; className?: string }) {
  const predeterminado: NombreIcono = tono === 'error' ? 'x-circulo' : tono === 'alerta' ? 'alerta' : tono === 'exito' ? 'check-circulo' : 'info';
  return (
    <div className={unir('aviso', tono !== 'neutro' && tono, className)} role={tono === 'error' ? 'alert' : undefined}>
      <Icono nombre={icono ?? predeterminado} tam={17} />
      <div className="crece">{children}</div>
    </div>
  );
}

export function Vacio({ icono, titulo, children, accion }: { icono: NombreIcono; titulo: string; children?: ReactNode; accion?: ReactNode }) {
  return (
    <div className="vacio">
      <div className="icono-vacio">
        <Icono nombre={icono} tam={22} />
      </div>
      <strong>{titulo}</strong>
      {children && <span>{children}</span>}
      {accion}
    </div>
  );
}

export function Cargando({ texto = 'Cargando' }: { texto?: string }) {
  return (
    <div className="cargando" role="status">
      <span className="rueda" />
      {texto}
    </div>
  );
}

export interface OpcionPestana<T extends string> {
  valor: T;
  rotulo: ReactNode;
  icono?: NombreIcono;
}

export function Pestanas<T extends string>({ opciones, valor, alCambiar }: { opciones: OpcionPestana<T>[]; valor: T; alCambiar: (v: T) => void }) {
  return (
    <div className="pestanas" role="tablist">
      {opciones.map((o) => (
        <button key={o.valor} type="button" role="tab" aria-selected={o.valor === valor} onClick={() => alCambiar(o.valor)}>
          {o.icono && <Icono nombre={o.icono} tam={16} />}
          {o.rotulo}
        </button>
      ))}
    </div>
  );
}

// ───────────────────────── Ventanas flotantes

interface PropsFlotante {
  titulo: ReactNode;
  descripcion?: ReactNode;
  alCerrar: () => void;
  children: ReactNode;
  pie?: ReactNode;
  ancho?: 'normal' | 'ancho' | 'muy-ancho';
  /** Si el contenido es un formulario, se envía con Enter. */
  alEnviar?: () => void;
}

/** Pila de ventanas abiertas: Escape cierra solo la que está encima. */
const pilaFlotantes: symbol[] = [];

function useCierreConEscape(alCerrar: () => void) {
  const cerrar = useRef(alCerrar);
  cerrar.current = alCerrar;
  useEffect(() => {
    const yo = Symbol('flotante');
    pilaFlotantes.push(yo);
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pilaFlotantes[pilaFlotantes.length - 1] === yo) cerrar.current();
    };
    window.addEventListener('keydown', tecla);
    const previo = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', tecla);
      pilaFlotantes.splice(pilaFlotantes.indexOf(yo), 1);
      document.body.style.overflow = previo;
    };
  }, []);
}

function Flotante({ tipo, titulo, descripcion, alCerrar, children, pie, ancho = 'normal', alEnviar }: PropsFlotante & { tipo: 'dialogo' | 'cajon' }) {
  useCierreConEscape(alCerrar);
  const contenido = (
    <>
      <header className="flotante-cabecera">
        <div className="crece">
          <h2>{titulo}</h2>
          {descripcion && <p>{descripcion}</p>}
        </div>
        <Boton variante="fantasma" soloIcono icono="x" title="Cerrar" onClick={alCerrar} />
      </header>
      <div className="flotante-cuerpo">{children}</div>
      {pie && <footer className="flotante-pie">{pie}</footer>}
    </>
  );
  const clase = unir(tipo, ancho !== 'normal' && ancho);
  return createPortal(
    <div className={unir('velo', tipo === 'dialogo' ? 'velo-centro' : 'velo-lateral')} onMouseDown={(e) => e.target === e.currentTarget && alCerrar()}>
      {alEnviar ? (
        <form
          className={clase}
          role="dialog"
          aria-modal="true"
          onSubmit={(e) => {
            // los eventos de React atraviesan los portales: sin esto, enviar un diálogo enviaría también el de atrás
            e.preventDefault();
            e.stopPropagation();
            alEnviar();
          }}
        >
          {contenido}
        </form>
      ) : (
        <div className={clase} role="dialog" aria-modal="true">
          {contenido}
        </div>
      )}
    </div>,
    document.body,
  );
}

/** Ventana centrada para confirmar o editar algo corto. */
export function Dialogo(props: PropsFlotante) {
  return <Flotante tipo="dialogo" {...props} />;
}

/** Panel lateral para tareas con varios datos, sin perder de vista la pantalla de atrás. */
export function Cajon(props: PropsFlotante) {
  return <Flotante tipo="cajon" {...props} />;
}

// ───────────────────────── Confirmación y motivo

interface PedidoConfirmacion {
  titulo: string;
  mensaje?: ReactNode;
  confirmar?: string;
  peligro?: boolean;
  /** Pide un motivo obligatorio antes de confirmar. */
  conMotivo?: boolean | string;
}

type Resolver = (resultado: { ok: boolean; motivo: string }) => void;

const ContextoConfirmar = createContext<(p: PedidoConfirmacion) => Promise<{ ok: boolean; motivo: string }>>(async () => ({
  ok: false,
  motivo: '',
}));

export function ProveedorConfirmacion({ children }: { children: ReactNode }) {
  const [pedido, setPedido] = useState<(PedidoConfirmacion & { resolver: Resolver }) | null>(null);
  const [motivo, setMotivo] = useState('');
  const confirmar = useCallback(
    (p: PedidoConfirmacion) =>
      new Promise<{ ok: boolean; motivo: string }>((resolver) => {
        setMotivo('');
        setPedido({ ...p, resolver });
      }),
    [],
  );
  const cerrar = (ok: boolean) => {
    pedido?.resolver({ ok, motivo: motivo.trim() });
    setPedido(null);
  };
  return (
    <ContextoConfirmar.Provider value={confirmar}>
      {children}
      {pedido && (
        <Dialogo
          titulo={pedido.titulo}
          alCerrar={() => cerrar(false)}
          alEnviar={() => (!pedido.conMotivo || motivo.trim()) && cerrar(true)}
          pie={
            <>
              <Boton onClick={() => cerrar(false)}>Cancelar</Boton>
              <Boton type="submit" variante={pedido.peligro ? 'peligro' : 'primario'} disabled={!!pedido.conMotivo && !motivo.trim()}>
                {pedido.confirmar ?? 'Confirmar'}
              </Boton>
            </>
          }
        >
          <div className="columna">
            {pedido.mensaje && <div className="suave">{pedido.mensaje}</div>}
            {pedido.conMotivo && (
              <Campo rotulo={typeof pedido.conMotivo === 'string' ? pedido.conMotivo : 'Motivo'}>
                {(id) => <Area id={id} autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Queda registrado en la auditoría" />}
              </Campo>
            )}
          </div>
        </Dialogo>
      )}
    </ContextoConfirmar.Provider>
  );
}

/** `const confirmar = useConfirmar(); const { ok, motivo } = await confirmar({ titulo, conMotivo: true })` */
export const useConfirmar = () => useContext(ContextoConfirmar);

// ───────────────────────── Notificaciones

interface Notificacion {
  id: number;
  tipo: 'exito' | 'error';
  texto: string;
}

const ContextoAvisar = createContext<{ exito: (t: string) => void; error: (t: string) => void }>({ exito: () => {}, error: () => {} });

export function ProveedorNotificaciones({ children }: { children: ReactNode }) {
  const [lista, setLista] = useState<Notificacion[]>([]);
  const siguiente = useRef(1);
  const agregar = useCallback((tipo: Notificacion['tipo'], texto: string) => {
    const id = siguiente.current++;
    setLista((l) => [...l, { id, tipo, texto }]);
    setTimeout(() => setLista((l) => l.filter((n) => n.id !== id)), tipo === 'error' ? 6500 : 3500);
  }, []);
  const valor = useMemo(() => ({ exito: (t: string) => agregar('exito', t), error: (t: string) => agregar('error', t) }), [agregar]);
  return (
    <ContextoAvisar.Provider value={valor}>
      {children}
      {createPortal(
        <div className="notificaciones" aria-live="polite">
          {lista.map((n) => (
            <div key={n.id} className={unir('notificacion', n.tipo)}>
              <Icono nombre={n.tipo === 'exito' ? 'check-circulo' : 'x-circulo'} tam={18} />
              <span>{n.texto}</span>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ContextoAvisar.Provider>
  );
}

export const useAvisar = () => useContext(ContextoAvisar);

export { unir };
