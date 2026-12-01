import emblema from '../assets/logo/emblema.svg?raw';
import horizontal from '../assets/logo/logo-horizontal.svg?raw';
import vertical from '../assets/logo/logo.svg?raw';

const VARIANTES = { emblema, horizontal, vertical };

/** Logo del hotel. El color es el bordó de marca; se puede cambiar con la propiedad CSS `color`. */
export function Logo({ variante = 'horizontal', alto = 40, className }: { variante?: keyof typeof VARIANTES; alto?: number; className?: string }) {
  return (
    <span
      className={`logo ${className ?? ''}`}
      style={{ height: alto }}
      role="img"
      aria-label="Hotel Don Vicente"
      dangerouslySetInnerHTML={{ __html: VARIANTES[variante] }}
    />
  );
}
