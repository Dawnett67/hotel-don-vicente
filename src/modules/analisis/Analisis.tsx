import { Vacio } from '../../design/ui';
import { Pagina } from '../../layout/Shell';

export function Analisis() {
  return (
    <Pagina titulo="Análisis">
      <div className="panel">
        <Vacio icono="reloj" titulo="Pantalla en construcción">
          Este módulo todavía no está disponible.
        </Vacio>
      </div>
    </Pagina>
  );
}
