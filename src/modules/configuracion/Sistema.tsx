import { useCallback, useEffect, useState } from 'react';
import type { ConfigFacturacion } from '../../../shared/tipos';
import { mensajeDe } from '../../api';
import { enEscritorio, escritorio, imprimir, type Impresora, type Respaldo as ArchivoRespaldo } from '../../escritorio';
import { Aviso, Boton, Campo, CampoTexto, Cargando, Contador, Entrada, Etiqueta, Segmentos, Selector, Vacio, useAvisar } from '../../design/ui';
import { fechaHora } from '../../formato';
import { Bloque, PieGuardar, Seccion, useSeccionConfig } from './comunes';

function ErrorDeSeccion({ error }: { error: string }) {
  if (!error) return null;
  return (
    <div className="panel-cuerpo" style={{ paddingTop: 0 }}>
      <Aviso tono="error">{error}</Aviso>
    </div>
  );
}

// ───────────────────────── RNF-03: impresión

export function ConfigImpresion() {
  const s = useSeccionConfig('impresion');
  const avisar = useAvisar();
  const [impresoras, setImpresoras] = useState<Impresora[] | null>(null);
  const [probando, setProbando] = useState<'ticket' | 'a4' | null>(null);

  useEffect(() => {
    escritorio
      ?.impresoras()
      .then(setImpresoras)
      .catch(() => setImpresoras([]));
  }, []);

  const v = s.valores;
  if (s.cargando || !v) return <Cargando />;

  const probar = async (formato: 'ticket' | 'a4') => {
    setProbando(formato);
    try {
      await imprimir('/imprimir/prueba', formato);
      if (enEscritorio) avisar.exito('Prueba enviada a la impresora');
    } catch (e) {
      avisar.error(mensajeDe(e));
    } finally {
      setProbando(null);
    }
  };

  const campoImpresora = (rotulo: string, valor: string, alCambiar: (nombre: string) => void, ayuda: string) => (
    <Campo rotulo={rotulo} ayuda={ayuda}>
      {(id) =>
        impresoras ? (
          <Selector id={id} value={valor} onChange={(e) => alCambiar(e.target.value)}>
            <option value="">Impresora predeterminada de Windows</option>
            {valor && !impresoras.some((i) => i.nombre === valor) && <option value={valor}>{valor} (no conectada)</option>}
            {impresoras.map((i) => (
              <option key={i.nombre} value={i.nombre}>
                {i.nombre}
                {i.predeterminada ? ' (predeterminada)' : ''}
              </option>
            ))}
          </Selector>
        ) : (
          <Entrada id={id} value={valor} onChange={(e) => alCambiar(e.target.value)} placeholder="Vacío: usa la predeterminada de Windows" />
        )
      }
    </Campo>
  );

  return (
    <Seccion titulo="Impresión" descripcion="Impresora térmica para tickets y, si hace falta, una impresora común para hojas A4." angosta>
      {!enEscritorio && (
        <Aviso tono="info">
          <strong>Está usando el sistema desde un navegador.</strong>
          <div>
            La lista de impresoras y la impresión sin diálogo funcionan en la aplicación de escritorio instalada en la PC de recepción. Desde aquí puede escribir el nombre exacto de la impresora tal
            como figura en Windows; al imprimir se abre el diálogo del navegador.
          </div>
        </Aviso>
      )}
      <div className="panel">
        <Bloque titulo="Ticket térmico" ayuda="Se imprime sin diálogo y el largo del papel se ajusta al contenido.">
          {campoImpresora('Impresora de tickets', v.impresora_ticket, (impresora_ticket) => s.cambiar({ impresora_ticket }), 'La impresora térmica conectada a la PC de recepción')}
          <div className="rejilla-2">
            <Campo rotulo="Ancho del papel">
              <div>
                <Segmentos
                  valor={String(v.ancho_mm) as '80' | '58'}
                  alCambiar={(a) => s.cambiar({ ancho_mm: Number(a) as 80 | 58 })}
                  opciones={[
                    { valor: '80', rotulo: '80 mm' },
                    { valor: '58', rotulo: '58 mm' },
                  ]}
                />
              </div>
            </Campo>
            <Campo rotulo="Copias por comprobante">
              <div>
                <Contador valor={v.copias} min={1} max={5} alCambiar={(copias) => s.cambiar({ copias })} />
              </div>
            </Campo>
          </div>
        </Bloque>
        <Bloque titulo="Hoja A4" ayuda="Para facturas y reportes en hoja completa.">
          {campoImpresora('Impresora A4', v.impresora_a4, (impresora_a4) => s.cambiar({ impresora_a4 }), 'Cualquier impresora de tinta o láser')}
        </Bloque>
        <Bloque titulo="Formato predeterminado" ayuda="Con qué se imprime un comprobante cuando no se elige otra cosa.">
          <div>
            <Segmentos
              valor={v.formato}
              alCambiar={(formato) => s.cambiar({ formato })}
              opciones={[
                { valor: 'ticket', rotulo: 'Ticket térmico', icono: 'gastos' },
                { valor: 'a4', rotulo: 'Hoja A4', icono: 'factura' },
              ]}
            />
          </div>
        </Bloque>
        <ErrorDeSeccion error={s.error} />
        <PieGuardar
          sucio={s.sucio}
          guardando={s.guardando}
          alGuardar={s.guardar}
          alDescartar={s.descartar}
          extra={
            !s.sucio && (
              <span className="fila" style={{ marginRight: 'auto' }}>
                <Boton icono="imprimir" ocupado={probando === 'ticket'} onClick={() => probar('ticket')}>
                  Imprimir ticket de prueba
                </Boton>
                <Boton icono="imprimir" ocupado={probando === 'a4'} onClick={() => probar('a4')}>
                  Imprimir hoja de prueba
                </Boton>
              </span>
            )
          }
        />
      </div>
      {s.sucio && (
        <span className="tenue" style={{ fontSize: 'var(--t-12)' }}>
          Guarde los cambios para poder imprimir una prueba con la configuración nueva.
        </span>
      )}
    </Seccion>
  );
}

// ───────────────────────── RF-40: facturación electrónica por proveedor

const PROVEEDORES: { valor: ConfigFacturacion['proveedor']; titulo: string; detalle: string }[] = [
  { valor: 'interno', titulo: 'Comprobante interno', detalle: 'No se envía nada. El sistema numera e imprime un comprobante interno, sin validez fiscal.' },
  { valor: 'simulador', titulo: 'Simulador de prueba', detalle: 'Devuelve un CDC y un código QR de prueba para verificar el flujo y la impresión del KuDE. Sin validez fiscal.' },
  { valor: 'http', titulo: 'Proveedor externo por API', detalle: 'Envía cada factura a la dirección del proveedor y guarda su respuesta: CDC, QR y estado.' },
];

const tresDigitos = (texto: string) => /^\d{3}$/.test(texto);

export function Facturacion() {
  const s = useSeccionConfig('facturacion');
  const [verClave, setVerClave] = useState(false);
  const v = s.valores;
  if (s.cargando || !v) return <Cargando />;

  const numeracionBien = tresDigitos(v.establecimiento) && tresDigitos(v.punto_expedicion) && v.siguiente_numero >= 1 && v.siguiente_interno >= 1;
  const proximaFactura = `${v.establecimiento}-${v.punto_expedicion}-${String(v.siguiente_numero || 1).padStart(7, '0')}`;
  const soloDigitos = (texto: string, largo: number) => texto.replace(/\D/g, '').slice(0, largo);

  return (
    <Seccion
      titulo="Facturación electrónica"
      descripcion="El sistema arma el documento de cada cobro y lo entrega al proveedor elegido. Mientras no haya proveedor, emite un comprobante interno."
      angosta
    >
      <div className="panel">
        <Bloque titulo="Proveedor" ayuda="Se puede cambiar en cualquier momento. Los comprobantes ya emitidos no cambian.">
          <div className="cfg-proveedor" role="radiogroup" aria-label="Proveedor de facturación">
            {PROVEEDORES.map((p) => (
              <label key={p.valor} className={`cfg-opcion ${v.proveedor === p.valor ? 'elegida' : ''}`}>
                <input type="radio" name="cfg-proveedor" checked={v.proveedor === p.valor} onChange={() => s.cambiar({ proveedor: p.valor })} />
                <div>
                  <strong>{p.titulo}</strong>
                  <span>{p.detalle}</span>
                </div>
              </label>
            ))}
          </div>
          {v.proveedor !== 'interno' && <Aviso>Si un envío falla, el comprobante queda pendiente de envío y se puede reintentar sin volver a cobrar.</Aviso>}
        </Bloque>

        {v.proveedor === 'http' && (
          <Bloque titulo="Conexión" ayuda="Los datos los entrega el proveedor al contratar el servicio.">
            <CampoTexto rotulo="Dirección de la API" type="url" valor={v.url} alCambiar={(url) => s.cambiar({ url })} placeholder="https://api.proveedor.com.py/v1/facturas" error={!v.url.trim() ? 'Falta la dirección del proveedor' : undefined} />
            <Campo rotulo="Clave de la API" ayuda="Se guarda en esta PC. Solo la ve el administrador.">
              {(id) => (
                <div className="fila">
                  <Entrada id={id} type={verClave ? 'text' : 'password'} value={v.api_key} onChange={(e) => s.cambiar({ api_key: e.target.value })} autoComplete="off" />
                  <Boton icono="ojo" onClick={() => setVerClave((x) => !x)}>
                    {verClave ? 'Ocultar' : 'Ver'}
                  </Boton>
                </div>
              )}
            </Campo>
          </Bloque>
        )}

        <Bloque titulo="Timbrado y numeración" ayuda="Datos fiscales que van impresos en la factura.">
          <div className="rejilla-2">
            <CampoTexto rotulo="Número de timbrado" valor={v.timbrado} alCambiar={(t) => s.cambiar({ timbrado: soloDigitos(t, 12) })} inputMode="numeric" />
            <CampoTexto rotulo="Vigencia del timbrado" type="date" valor={v.timbrado_vigencia} alCambiar={(timbrado_vigencia) => s.cambiar({ timbrado_vigencia })} />
            <CampoTexto
              rotulo="Establecimiento"
              valor={v.establecimiento}
              alCambiar={(t) => s.cambiar({ establecimiento: soloDigitos(t, 3) })}
              inputMode="numeric"
              error={tresDigitos(v.establecimiento) ? undefined : 'Deben ser 3 dígitos'}
            />
            <CampoTexto
              rotulo="Punto de expedición"
              valor={v.punto_expedicion}
              alCambiar={(t) => s.cambiar({ punto_expedicion: soloDigitos(t, 3) })}
              inputMode="numeric"
              error={tresDigitos(v.punto_expedicion) ? undefined : 'Deben ser 3 dígitos'}
            />
            <Campo rotulo="Próximo número de factura" ayuda={`Se emitirá como ${proximaFactura}`}>
              {(id) => <Entrada id={id} type="number" min={1} className="entrada-num" value={v.siguiente_numero || ''} onChange={(e) => s.cambiar({ siguiente_numero: Math.floor(Number(e.target.value)) || 0 })} />}
            </Campo>
            <Campo rotulo="Próximo comprobante interno" ayuda={`Se emitirá como ${String(v.siguiente_interno || 1).padStart(7, '0')}`}>
              {(id) => <Entrada id={id} type="number" min={1} className="entrada-num" value={v.siguiente_interno || ''} onChange={(e) => s.cambiar({ siguiente_interno: Math.floor(Number(e.target.value)) || 0 })} />}
            </Campo>
          </div>
          <Aviso tono="alerta">Cambie la numeración solo si sabe que no se repite un número ya emitido.</Aviso>
        </Bloque>
        <ErrorDeSeccion error={s.error} />
        <PieGuardar sucio={s.sucio && numeracionBien} guardando={s.guardando} alGuardar={s.guardar} alDescartar={s.descartar} />
      </div>
    </Seccion>
  );
}

// ───────────────────────── RNF-05: respaldo

const megas = (bytes: number) => `${new Intl.NumberFormat('es-PY', { maximumFractionDigits: 1 }).format(bytes / 1024 / 1024)} MB`;

export function Respaldo() {
  const s = useSeccionConfig('respaldo');
  const avisar = useAvisar();
  const [estado, setEstado] = useState<{ carpeta: string; lista: ArchivoRespaldo[] } | null>(null);
  const [respaldando, setRespaldando] = useState(false);

  const cargar = useCallback(() => {
    escritorio
      ?.respaldos()
      .then(setEstado)
      .catch(() => setEstado(null));
  }, []);
  useEffect(cargar, [cargar]);

  const v = s.valores;
  if (s.cargando || !v) return <Cargando />;

  const respaldarAhora = async () => {
    if (!escritorio) return;
    setRespaldando(true);
    try {
      const r = await escritorio.respaldarAhora();
      if (r.ok) avisar.exito('Respaldo hecho');
      else avisar.error(r.error ?? 'No se pudo hacer el respaldo');
      cargar();
    } catch (e) {
      avisar.error(mensajeDe(e));
    } finally {
      setRespaldando(false);
    }
  };

  const elegirCarpeta = async () => {
    const carpeta = await escritorio?.elegirCarpeta();
    if (carpeta) s.cambiar({ carpeta_secundaria: carpeta });
  };

  const ultimo = estado?.lista[0]?.fecha ?? v.ultimo;

  return (
    <Seccion titulo="Respaldo" descripcion="Copia de seguridad diaria y automática de la base de datos. Sirve para recuperar todo si la PC se rompe o se pierde." angosta>
      {!enEscritorio && (
        <Aviso tono="info">
          <strong>El respaldo lo hace la aplicación de escritorio.</strong>
          <div>
            Con el sistema abierto en la PC del hotel se guarda una copia por día, sin que nadie tenga que acordarse. Desde el navegador puede ver y cambiar esta configuración, pero no hacer ni
            abrir respaldos.
          </div>
        </Aviso>
      )}

      <div className="panel">
        <div className="panel-cuerpo fila-entre" style={{ flexWrap: 'wrap' }}>
          <div>
            <div className="rotulo">Último respaldo</div>
            <div className="fila" style={{ marginTop: 3 }}>
              <strong className="num" style={{ fontSize: 'var(--t-16)' }}>
                {ultimo ? fechaHora(ultimo) : 'Todavía no se hizo ninguno'}
              </strong>
              {ultimo ? <Etiqueta tono="verde" icono="check">Hecho</Etiqueta> : <Etiqueta tono="ambar">Pendiente</Etiqueta>}
            </div>
            {estado?.carpeta && <div className="cfg-sub" style={{ marginTop: 3 }}>Carpeta: {estado.carpeta}</div>}
          </div>
          <div className="fila">
            <Boton icono="externo" disabled={!enEscritorio} onClick={() => escritorio?.abrirCarpetaRespaldos()}>
              Abrir carpeta
            </Boton>
            <Boton variante="primario" icono="respaldo" disabled={!enEscritorio} ocupado={respaldando} onClick={respaldarAhora}>
              Respaldar ahora
            </Boton>
          </div>
        </div>
      </div>

      <div className="panel">
        <Bloque titulo="Segunda carpeta" ayuda="Un disco externo o una carpeta sincronizada con la nube. Protege si se rompe el disco de la PC.">
          <Campo rotulo="Carpeta" ayuda="Vacío: se respalda solo en la carpeta principal">
            {(id) => (
              <div className="fila">
                <Entrada id={id} value={v.carpeta_secundaria} onChange={(e) => s.cambiar({ carpeta_secundaria: e.target.value })} placeholder="D:\Respaldos del hotel" />
                {enEscritorio && (
                  <Boton icono="externo" onClick={elegirCarpeta}>
                    Elegir carpeta
                  </Boton>
                )}
              </div>
            )}
          </Campo>
        </Bloque>
        <Bloque titulo="Copias a conservar" ayuda="Las más viejas se eliminan solas. Con 30 se puede volver hasta un mes atrás.">
          <Campo rotulo="Cantidad de respaldos diarios" error={v.conservar < 3 || v.conservar > 365 ? 'Entre 3 y 365' : undefined}>
            {(id) => (
              <Entrada id={id} type="number" min={3} max={365} className="entrada-num" style={{ width: 120 }} value={v.conservar || ''} onChange={(e) => s.cambiar({ conservar: Math.floor(Number(e.target.value)) || 0 })} />
            )}
          </Campo>
        </Bloque>
        <ErrorDeSeccion error={s.error} />
        <PieGuardar sucio={s.sucio && v.conservar >= 3 && v.conservar <= 365} guardando={s.guardando} alGuardar={s.guardar} alDescartar={s.descartar} />
      </div>

      {enEscritorio && (
        <div className="panel">
          <header className="panel-cabecera">
            <h3>Respaldos guardados</h3>
            <span className="tenue num">{estado?.lista.length ?? 0}</span>
          </header>
          {!estado || estado.lista.length === 0 ? (
            <Vacio icono="respaldo" titulo="Todavía no hay respaldos">
              El primero se hace solo, dentro del día.
            </Vacio>
          ) : (
            <table className="tabla tabla-compacta">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Archivo</th>
                  <th className="num">Tamaño</th>
                </tr>
              </thead>
              <tbody>
                {estado.lista.map((r) => (
                  <tr key={r.archivo}>
                    <td className="num">{fechaHora(r.fecha)}</td>
                    <td>{r.archivo}</td>
                    <td className="num">{megas(r.bytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </Seccion>
  );
}
