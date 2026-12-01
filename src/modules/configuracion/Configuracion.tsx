import { Vacio } from '../../design/ui';
import { Pagina } from '../../layout/Shell';

export function Configuracion() {
  return (
    <Pagina titulo="Configuración">
      <div className="panel">
        <Vacio icono="reloj" titulo="Pantalla en construcción">
          Este módulo todavía no está disponible.
        </Vacio>
      </div>
    </Pagina>
  );
}
