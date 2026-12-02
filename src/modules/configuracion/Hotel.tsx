import { useRef, useState } from 'react';
import logoSistema from '../../assets/logo/logo-negro.svg';
import { useConfig } from '../../datos';
import { Area, Aviso, Boton, Campo, CampoTexto, Cargando } from '../../design/ui';
import { Bloque, PieGuardar, Seccion, useSeccionConfig } from './comunes';

const MAXIMO_LOGO = 400 * 1024;

/** RF-01: datos del hotel para el ticket y la factura, con el logo. */
export function Hotel() {
  const s = useSeccionConfig('hotel');
  const impresion = useConfig().data?.impresion;
  const archivo = useRef<HTMLInputElement>(null);
  const [errorLogo, setErrorLogo] = useState('');
  const h = s.valores;

  if (s.cargando || !h) return <Cargando />;

  const elegirLogo = (f: File | undefined) => {
    setErrorLogo('');
    if (!f) return;
    if (!f.type.startsWith('image/')) return setErrorLogo('El archivo no es una imagen.');
    if (f.size > MAXIMO_LOGO) return setErrorLogo(`La imagen pesa ${Math.round(f.size / 1024)} KB. El máximo es 400 KB.`);
    const lector = new FileReader();
    lector.onload = () => s.cambiar({ logo: String(lector.result) });
    lector.onerror = () => setErrorLogo('No se pudo leer el archivo.');
    lector.readAsDataURL(f);
  };

  const ubicacion = [h.direccion, h.ciudad].filter(Boolean).join(' · ');

  return (
    <Seccion titulo="Hotel y ticket" descripcion="Estos datos encabezan el ticket, la factura y los reportes. Se imprimen tal como se escriben aquí.">
      <div className="cfg-dos">
        <div className="panel">
          <Bloque titulo="Identificación" ayuda="Nombre comercial y datos fiscales del emisor.">
            <CampoTexto rotulo="Nombre del hotel" valor={h.nombre} alCambiar={(v) => s.cambiar({ nombre: v })} />
            <div className="rejilla-2">
              <CampoTexto rotulo="Razón social" valor={h.razon_social} alCambiar={(v) => s.cambiar({ razon_social: v })} />
              <CampoTexto rotulo="RUC" valor={h.ruc} alCambiar={(v) => s.cambiar({ ruc: v })} placeholder="80012345-6" />
            </div>
          </Bloque>
          <Bloque titulo="Contacto" ayuda="Dirección y teléfono que ve el huésped en su comprobante.">
            <div className="rejilla-2">
              <CampoTexto rotulo="Dirección" valor={h.direccion} alCambiar={(v) => s.cambiar({ direccion: v })} />
              <CampoTexto rotulo="Ciudad" valor={h.ciudad} alCambiar={(v) => s.cambiar({ ciudad: v })} />
              <CampoTexto rotulo="Teléfono" valor={h.telefono} alCambiar={(v) => s.cambiar({ telefono: v })} inputMode="tel" />
              <CampoTexto rotulo="Correo electrónico" type="email" valor={h.email} alCambiar={(v) => s.cambiar({ email: v })} />
            </div>
          </Bloque>
          <Bloque titulo="Logo" ayuda="Para la impresora térmica conviene una imagen en negro sobre fondo blanco. Máximo 400 KB.">
            <div className="cfg-logo">
              <div className="cfg-logo-vista">
                <img src={h.logo || logoSistema} alt="Logo que se imprime" />
              </div>
              <div className="columna" style={{ gap: 8 }}>
                <span className="suave" style={{ fontSize: 'var(--t-13)' }}>
                  {h.logo ? 'Se usa una imagen propia.' : 'Se usa el logo incluido en el sistema.'}
                </span>
                <div className="fila">
                  <Boton icono="subir" onClick={() => archivo.current?.click()}>
                    Subir imagen
                  </Boton>
                  {h.logo && (
                    <Boton variante="fantasma" icono="actualizar" onClick={() => s.cambiar({ logo: '' })}>
                      Usar el logo del sistema
                    </Boton>
                  )}
                </div>
                <input
                  ref={archivo}
                  type="file"
                  accept="image/png,image/jpeg,image/svg+xml,image/webp"
                  hidden
                  onChange={(e) => {
                    elegirLogo(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>
            {errorLogo && <Aviso tono="error">{errorLogo}</Aviso>}
          </Bloque>
          <Bloque titulo="Pie del ticket" ayuda="Texto final: agradecimiento, horarios o condiciones.">
            <Campo>{(id) => <Area id={id} value={h.pie_ticket} onChange={(e) => s.cambiar({ pie_ticket: e.target.value })} aria-label="Pie del ticket" />}</Campo>
          </Bloque>
          {s.error && (
            <div className="panel-cuerpo" style={{ paddingTop: 0 }}>
              <Aviso tono="error">{s.error}</Aviso>
            </div>
          )}
          <PieGuardar sucio={s.sucio} guardando={s.guardando} alGuardar={s.guardar} alDescartar={s.descartar} />
        </div>

        <aside className="columna" style={{ gap: 10 }}>
          <span className="seccion-titulo">Vista previa del ticket</span>
          <div className="cfg-ticket-marco">
            <div className={`cfg-ticket ${impresion?.ancho_mm === 58 ? 'angosto' : ''}`}>
              <img src={h.logo || logoSistema} alt="" />
              <div className="cfg-ticket-nombre">{h.nombre || 'Nombre del hotel'}</div>
              {h.razon_social && h.razon_social !== h.nombre && <div>{h.razon_social}</div>}
              {h.ruc && <div>RUC {h.ruc}</div>}
              {ubicacion && <div>{ubicacion}</div>}
              {h.telefono && <div>Tel. {h.telefono}</div>}
              {h.email && <div>{h.email}</div>}
              <hr />
              <div className="cfg-ticket-linea">
                <span>Comprobante Nº 0000123</span>
                <span>01/12/2026</span>
              </div>
              <div className="cfg-ticket-linea">
                <span>Habitación 106 · Doble</span>
                <span>2 noches</span>
              </div>
              <hr />
              <div className="cfg-ticket-linea">
                <span>2 × Alojamiento</span>
                <span>400.000</span>
              </div>
              <div className="cfg-ticket-linea">
                <span>2 × Cerveza lata</span>
                <span>20.000</span>
              </div>
              <hr />
              <div className="cfg-ticket-linea" style={{ fontWeight: 700 }}>
                <span>TOTAL Gs.</span>
                <span>420.000</span>
              </div>
              <hr />
              <div className="cfg-ticket-pie">{h.pie_ticket || ' '}</div>
            </div>
          </div>
          <span className="tenue" style={{ fontSize: 'var(--t-12)' }}>
            Ejemplo ilustrativo en papel de {impresion?.ancho_mm ?? 80} mm. Los ítems son de muestra.
          </span>
        </aside>
      </div>
    </Seccion>
  );
}
