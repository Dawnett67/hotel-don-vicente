import type { BaseDatos } from './conexion';
import { CONFIG_INICIAL } from '../../shared/tipos';
import { hashPassword } from '../nucleo/password';
import { fechaLocal, isoLocal } from '../nucleo/reloj';

/**
 * Datos iniciales de ejemplo. Se cargan una sola vez, cuando la base está vacía.
 * Todo lo que se carga aquí se edita después desde Configuración.
 */
export function sembrar(db: BaseDatos, ahora = new Date()): boolean {
  const hay = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM usuarios');
  if (hay && hay.n > 0) return false;
  const ts = isoLocal(ahora);
  const hoy = fechaLocal(ahora);

  db.tx(() => {
    // Usuarios iniciales. Las contraseñas se cambian en el primer uso.
    db.insertar('usuarios', {
      usuario: 'admin',
      nombre: 'Administrador',
      rol: 'admin',
      password_hash: hashPassword('admin123'),
      creado_en: ts,
    });
    db.insertar('usuarios', {
      usuario: 'recepcion',
      nombre: 'Recepción',
      rol: 'recepcionista',
      password_hash: hashPassword('recepcion123'),
      creado_en: ts,
    });

    for (const [clave, valor] of Object.entries(CONFIG_INICIAL)) {
      db.run('INSERT INTO config (clave, valor) VALUES (?, ?)', clave, JSON.stringify(valor));
    }

    // RF-03: tres turnos por defecto
    [
      ['Mañana', '06:00', '14:00'],
      ['Tarde', '14:00', '22:00'],
      ['Noche', '22:00', '06:00'],
    ].forEach(([nombre, hora_inicio, hora_fin], i) =>
      db.insertar('turnos_config', { nombre, hora_inicio, hora_fin, orden: i + 1 }),
    );

    // RF-04: monedas y una cotización de ejemplo
    const monedas: [string, string, string, number, number][] = [
      ['PYG', 'Guaraní', 'Gs.', 0, 1],
      ['USD', 'Dólar', 'US$', 2, 0],
      ['BRL', 'Real', 'R$', 2, 0],
      ['ARS', 'Peso argentino', 'AR$', 2, 0],
    ];
    monedas.forEach(([codigo, nombre, simbolo, decimales, es_base], i) =>
      db.insertar('monedas', { codigo, nombre, simbolo, decimales, es_base, orden: i + 1 }),
    );
    [
      ['USD', 7300],
      ['BRL', 1300],
      ['ARS', 5],
    ].forEach(([moneda, valor]) => db.insertar('cotizaciones', { moneda, fecha: hoy, valor, creado_en: ts }));

    // RF-06: tipos de habitación
    //            nombre           mín máx  camas                          tarifas por personas                adicional
    const tipos: [string, number, number, string, Record<number, number>, number][] = [
      ['Single', 1, 1, '1 cama individual', { 1: 120000 }, 0],
      ['Matrimonial', 1, 2, '1 cama matrimonial', { 1: 150000, 2: 180000 }, 50000],
      ['Doble', 1, 2, '2 camas individuales', { 1: 150000, 2: 200000 }, 50000],
      ['Doble para 3', 1, 3, '1 cama matrimonial y 1 individual', { 2: 220000, 3: 270000 }, 60000],
      ['Doble para 4', 1, 4, '2 camas matrimoniales', { 2: 240000, 3: 290000, 4: 340000 }, 60000],
      ['Triple', 3, 6, '3 camas matrimoniales', { 3: 330000, 4: 390000, 5: 450000, 6: 500000 }, 60000],
    ];

    // RF-10: temporadas de ejemplo con tarifa propia (25 % sobre la base, redondeado a 10.000)
    const anio = ahora.getFullYear();
    const temporadas = [
      db.insertar('temporadas', {
        nombre: 'Fiestas de fin de año',
        fecha_inicio: `${anio}-12-24`,
        fecha_fin: `${anio + 1}-01-01`,
      }),
      db.insertar('temporadas', {
        nombre: 'Semana Santa',
        fecha_inicio: `${anio + 1}-03-21`,
        fecha_fin: `${anio + 1}-03-28`,
      }),
    ];
    const alta = (precio: number) => Math.round((precio * 1.25) / 10000) * 10000;

    const idTipo: Record<string, number> = {};
    tipos.forEach(([nombre, capacidad_min, capacidad_max, camas, precios, adicional], i) => {
      const id = db.insertar('tipos_habitacion', { nombre, capacidad_min, capacidad_max, descripcion: camas, orden: i + 1 });
      idTipo[nombre] = id;
      for (const [personas, precio] of Object.entries(precios)) {
        db.insertar('tarifas', { tipo_id: id, temporada_id: null, personas: Number(personas), precio });
        for (const temporada_id of temporadas) {
          db.insertar('tarifas', { tipo_id: id, temporada_id, personas: Number(personas), precio: alta(precio) });
        }
      }
      db.insertar('tarifas_adicional', { tipo_id: id, temporada_id: null, precio: adicional });
      for (const temporada_id of temporadas) {
        db.insertar('tarifas_adicional', { tipo_id: id, temporada_id, precio: alta(adicional) });
      }
    });

    // RF-05: 24 habitaciones en dos plantas
    const distribucion = [
      'Single', 'Single', 'Matrimonial', 'Matrimonial', 'Matrimonial', 'Doble',
      'Doble', 'Doble', 'Doble para 3', 'Doble para 3', 'Doble para 4', 'Triple',
    ];
    const plantaAlta = [
      'Single', 'Matrimonial', 'Matrimonial', 'Matrimonial', 'Doble', 'Doble',
      'Doble', 'Doble para 3', 'Doble para 3', 'Doble para 4', 'Doble para 4', 'Triple',
    ];
    let orden = 0;
    [distribucion, plantaAlta].forEach((planta, p) =>
      planta.forEach((nombreTipo, i) => {
        const tipo = tipos.find((t) => t[0] === nombreTipo)!;
        db.insertar('habitaciones', {
          numero: String((p + 1) * 100 + i + 1),
          tipo_id: idTipo[nombreTipo],
          piso: p === 0 ? 'Planta baja' : 'Planta alta',
          capacidad_min: tipo[1],
          capacidad_max: tipo[2],
          camas: tipo[3],
          orden: ++orden,
        });
      }),
    );

    // RF-12
    [
      ['Particular', 0],
      ['Frecuente', 10],
      ['Empresa', 15],
    ].forEach(([nombre, descuento_pct]) => db.insertar('tipos_cliente', { nombre, descuento_pct }));

    // RF-41: artículos de inventario, y RF-31: productos del frigobar ligados a su artículo
    const articulo = (nombre: string, categoria: string, unidad: string, stock_minimo: number, inicial: number) => {
      const id = db.insertar('articulos', { nombre, categoria, unidad, stock_minimo });
      if (inicial > 0) {
        db.insertar('movimientos_stock', {
          articulo_id: id,
          tipo: 'entrada',
          cantidad: inicial,
          motivo: 'Stock inicial',
          fecha: ts,
        });
      }
      return id;
    };
    const productos: [string, string, number, number][] = [
      ['Agua mineral 500 ml', 'Bebidas', 5000, 48],
      ['Agua con gas 500 ml', 'Bebidas', 6000, 24],
      ['Gaseosa lata', 'Bebidas', 8000, 48],
      ['Jugo en caja', 'Bebidas', 8000, 24],
      ['Bebida energizante', 'Bebidas', 15000, 12],
      ['Cerveza lata', 'Cervezas', 10000, 48],
      ['Cerveza botella 1 L', 'Cervezas', 18000, 24],
      ['Papas fritas', 'Snacks', 10000, 20],
      ['Maní salado', 'Snacks', 6000, 20],
      ['Chocolate', 'Snacks', 8000, 20],
      ['Galletitas', 'Snacks', 6000, 20],
    ];
    productos.forEach(([nombre, categoria, precio, stock], i) => {
      const articulo_id = articulo(nombre, 'Frigobar', 'unidad', 6, stock);
      db.insertar('productos', { nombre, categoria, precio, articulo_id, orden: i + 1 });
    });
    articulo('Jabón de tocador', 'Amenities', 'unidad', 40, 200);
    articulo('Shampoo en sachet', 'Amenities', 'unidad', 40, 200);
    articulo('Papel higiénico', 'Limpieza', 'rollo', 30, 120);
    articulo('Detergente', 'Limpieza', 'litro', 5, 20);
    articulo('Lavandina', 'Limpieza', 'litro', 5, 20);
    articulo('Bolsas de residuos', 'Limpieza', 'paquete', 4, 15);

    // RF-26: objetos que se entregan al huésped
    [
      'Llave de la habitación',
      'Control remoto del televisor',
      'Control del aire acondicionado',
      'Almohada extra',
      'Toalla extra',
      'Frazada extra',
      'Secador de pelo',
      'Plancha',
    ].forEach((nombre) => db.insertar('objetos_catalogo', { nombre }));

    // RF-42: categorías de gasto
    ['Servicios', 'Limpieza', 'Mantenimiento', 'Sueldos', 'Lavandería', 'Compras de frigobar', 'Impuestos', 'Otros'].forEach(
      (nombre) => db.insertar('categorias_gasto', { nombre }),
    );
  });
  return true;
}
