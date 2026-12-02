/**
 * Recorrido de extremo a extremo sobre la aplicación compilada, en un navegador real.
 * Levanta el servidor con una base nueva, hace un turno completo como recepción y verifica cada paso.
 *
 *   npm run build && npm run e2e
 */
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');

const PUERTO = 4390;
const BASE = `http://127.0.0.1:${PUERTO}`;

async function esperarServidor() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${BASE}/api/salud`)).ok) return;
    } catch {
      // todavía no escucha
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('El servidor no respondió');
}

(async () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'hdv-e2e-'));
  const servidor = spawn(process.execPath, ['--no-warnings', 'dist/server/standalone.cjs'], {
    env: { ...process.env, HOTEL_DB: join(carpeta, 'hotel.db'), PORT: String(PUERTO) },
    stdio: 'ignore',
  });
  const navegador = await chromium.launch({ args: ['--lang=es'] });
  let fallo = null;
  try {
    await esperarServidor();
    const p = await navegador.newPage({ viewport: { width: 1440, height: 900 }, locale: 'es-PY' });
    p.setDefaultTimeout(10_000);
    const erroresDePagina = [];
    p.on('pageerror', (e) => erroresDePagina.push(e.message));

    const paso = async (nombre, fn) => {
      process.stdout.write(`  · ${nombre} … `);
      await fn();
      console.log('ok');
    };
    const ingresar = async (usuario, clave) => {
      await p.goto(BASE);
      await p.getByLabel('Usuario').fill(usuario);
      await p.getByLabel('Contraseña').fill(clave);
      await p.getByRole('button', { name: 'Ingresar' }).click();
      await p.waitForSelector('.app');
    };
    const celda = (numero) => p.locator(`button[aria-label^="Habitación ${numero},"]`);

    console.log('Recorrido de un turno en la aplicación compilada');

    await paso('rechaza una contraseña incorrecta', async () => {
      await p.goto(BASE);
      await p.getByLabel('Usuario').fill('recepcion');
      await p.getByLabel('Contraseña').fill('equivocada');
      await p.getByRole('button', { name: 'Ingresar' }).click();
      await p.getByText('Usuario o contraseña incorrectos').waitFor();
    });

    await paso('recepción ingresa y no ve la administración', async () => {
      await ingresar('recepcion', 'recepcion123');
      await p.getByRole('heading', { name: 'Tablero' }).waitFor();
      assert.equal(await p.getByRole('link', { name: 'Configuración' }).count(), 0);
      assert.equal(await celda('106').count(), 1);
      await p.goto(`${BASE}/configuracion`);
      await p.waitForURL(`${BASE}/`);
    });

    await paso('abre la caja del turno con 200.000', async () => {
      await p.goto(`${BASE}/caja`);
      await p.getByLabel('Monto inicial en guaraníes').fill('200000');
      await p.getByRole('button', { name: 'Abrir caja' }).click();
      await p.getByText('Efectivo esperado en caja').waitFor();
    });

    await paso('hace el check-in en la 106 registrando un cliente nuevo', async () => {
      await p.goto(BASE);
      await celda('106').click();
      await p.locator('.cajon').getByRole('button', { name: 'Check-in', exact: true }).click();
      const buscador = p.locator('.cajon .buscador-cliente input').first();
      await buscador.fill('Ana Benítez');
      await p.locator('.buscador-lista .crear').click();
      const ficha = p.locator('.dialogo');
      assert.equal(await ficha.getByLabel('Nombre').inputValue(), 'Ana');
      assert.equal(await ficha.getByLabel('Apellido').inputValue(), 'Benítez');
      await ficha.getByLabel('Número de cédula').fill('1234567');
      await ficha.getByLabel('Fecha de nacimiento').fill('1985-05-05');
      await ficha.getByRole('button', { name: 'Guardar' }).click();
      await p.locator('.cajon .ficha-cliente').getByText('Ana Benítez').waitFor();
      await p.getByText('Estimado a cobrar').waitFor();
      await p.getByRole('button', { name: 'Confirmar check-in' }).click();
      await p.waitForURL(/\/estadias\/\d+$/);
      await p.getByRole('heading', { name: /Habitación 106/ }).waitFor();
      // Doble para una persona: 150.000 por noche
      await p.locator('.est-totales .saldo dd').getByText('150.000').waitFor();
    });

    await paso('carga dos cervezas a la cuenta', async () => {
      await p.getByRole('button', { name: 'Cargar consumo' }).click();
      const cerveza = p.locator('.est-producto', { hasText: 'Cerveza lata' });
      await cerveza.getByRole('button', { name: 'Agregar uno' }).click();
      await cerveza.getByRole('button', { name: 'Agregar uno' }).click();
      await p.getByRole('button', { name: 'Cargar a la cuenta' }).click();
      await p.locator('.est-totales .saldo dd').getByText('170.000').waitFor();
    });

    await paso('no deja superar la capacidad de la habitación', async () => {
      await p.getByRole('button', { name: 'Agregar persona' }).click();
      for (const nombre of ['Luis Rojas', 'Marta Gómez']) {
        await p.locator('.est-pie-panel .buscador-cliente input').fill(nombre);
        await p.locator('.buscador-lista .crear').click();
        await p.locator('.dialogo').getByLabel('Fecha de nacimiento').fill('1990-01-01');
        await p.locator('.dialogo').getByRole('button', { name: 'Guardar' }).click();
        if (nombre === 'Luis Rojas') {
          await p.locator('.est-lista').getByText('Luis Rojas').waitFor();
          await p.getByRole('button', { name: 'Agregar persona' }).click();
        }
      }
      await p.locator('.notificacion.error').getByText(/admite hasta 2 personas/).waitFor();
      // con dos personas la doble pasa a 200.000
      await p.locator('.est-totales .saldo dd').getByText('220.000').waitFor();
    });

    await paso('hace el check-out con cobro mixto y ve el comprobante', async () => {
      await p.getByRole('button', { name: 'Check-out', exact: true }).click();
      const salida = p.locator('.dialogo');
      await salida.getByText('Sin recargo por horario').waitFor();
      await salida.getByLabel('Monto').first().fill('120000');
      await salida.getByRole('button', { name: 'Agregar otra forma de pago' }).click();
      await salida.locator('.pago-linea').nth(1).getByRole('button', { name: 'Transferencia' }).click();
      assert.equal(await salida.locator('.pago-linea').nth(1).getByLabel('Monto').inputValue(), '100.000');
      await salida.locator('.pago-linea').nth(1).getByLabel('Referencia').fill('TRX-991');
      await salida.getByRole('button', { name: /Cobrar Gs\. 220\.000 y cerrar/ }).click();
      await p.getByRole('heading', { name: 'Check-out registrado' }).waitFor();
      await p.getByText('Comprobante interno').first().waitFor();
      await p.getByRole('button', { name: 'Listo' }).click();
      await p.waitForURL(`${BASE}/`);
    });

    await paso('la habitación queda en limpieza y se marca como lista', async () => {
      await celda('106').getByText('En limpieza').waitFor();
      await celda('106').click();
      await p.getByRole('button', { name: 'Marcar como lista' }).click();
      await celda('106').getByText('Libre').waitFor();
    });

    await paso('el comprobante impreso muestra la cuenta completa', async () => {
      await p.goto(`${BASE}/imprimir/comprobante/1?formato=ticket`);
      const ticket = p.locator('.imp-ticket');
      await ticket.getByText('220.000').first().waitFor();
      for (const texto of ['Cerveza lata', 'Efectivo', 'Transferencia', 'Ana Benítez']) await ticket.getByText(texto).first().waitFor();
      await p.waitForFunction(() => window.__listoParaImprimir === true);
    });

    await paso('la caja espera 320.000 en efectivo y cierra con la diferencia', async () => {
      await p.goto(`${BASE}/caja`);
      await p.locator('.cifra', { hasText: 'Efectivo esperado en caja' }).getByText('320.000').waitFor();
      await p.locator('.cifra', { hasText: 'Transferencia' }).getByText('100.000').waitFor();
      await p.getByRole('button', { name: 'Cerrar caja' }).click();
      const cierre = p.locator('.dialogo');
      await cierre.locator('input.entrada-num').first().fill('315000');
      await cierre.getByText('5.000').first().waitFor();
      await cierre.getByRole('button', { name: /Cerrar caja/ }).click();
      await p.getByRole('heading', { name: 'Caja cerrada' }).waitFor();
    });

    const pedirApi = (ruta) =>
      p.evaluate(async (r) => {
        const respuesta = await fetch('/api' + r, { headers: { Authorization: 'Bearer ' + localStorage.getItem('hdv.token') } });
        const tipo = respuesta.headers.get('content-type') ?? '';
        return { status: respuesta.status, tipo, cuerpo: tipo.includes('json') ? await respuesta.json() : (await respuesta.arrayBuffer()).byteLength };
      }, ruta);

    await paso('el administrador cambia una regla de negocio y queda guardada', async () => {
      await p.evaluate(() => localStorage.clear());
      await ingresar('admin', 'admin123');
      await p.getByRole('link', { name: 'Configuración' }).click();
      await p.getByRole('link', { name: 'Reglas de negocio' }).click();
      await p.getByLabel('Recargo por hora extra').fill('12000');
      await p.getByRole('button', { name: 'Guardar cambios' }).click();
      await p.locator('.notificacion.exito').first().waitFor();
      assert.equal((await pedirApi('/config')).cuerpo.negocio.recargo_hora_extra, 12000);
    });

    await paso('las tarifas se ven por tipo de habitación y cantidad de personas', async () => {
      await p.getByRole('link', { name: 'Tarifas', exact: true }).click();
      for (const tipo of ['Single', 'Matrimonial', 'Doble para 4', 'Triple']) await p.getByText(tipo, { exact: true }).first().waitFor();
      const tarifas = (await pedirApi('/tarifas')).cuerpo;
      assert.ok(tarifas.tarifas.length >= 13 && tarifas.temporadas.length === 2);
    });

    await paso('registra un gasto y aparece en la lista del mes', async () => {
      await p.getByRole('link', { name: 'Gastos' }).click();
      await p.getByRole('button', { name: 'Registrar gasto' }).first().click();
      const gasto = p.locator('.dialogo');
      await gasto.getByLabel('Descripción').fill('Factura de luz');
      await gasto.getByLabel('Categoría').selectOption({ label: 'Servicios' });
      await gasto.getByLabel('Monto').fill('350000');
      await gasto.getByRole('button', { name: 'Registrar gasto' }).click();
      await p.locator('table').getByText('Factura de luz').waitFor();
      await p.locator('table').getByText('350.000').first().waitFor();
    });

    await paso('el consumo descontó el inventario y una entrada lo repone', async () => {
      await p.getByRole('link', { name: 'Inventario' }).click();
      const fila = p.locator('tr', { hasText: 'Cerveza lata' });
      await fila.getByText('46', { exact: true }).waitFor(); // 48 iniciales menos las 2 del consumo
      await fila.getByRole('button', { name: 'Entrada' }).click();
      const entrada = p.locator('.dialogo');
      await entrada.getByLabel(/Cantidad/).fill('24');
      await entrada.getByRole('button', { name: 'Registrar entrada' }).click();
      await fila.getByText('70', { exact: true }).waitFor();
    });

    await paso('el análisis del mes refleja el cobro y el gasto, y exporta a Excel', async () => {
      await p.getByRole('link', { name: 'Análisis' }).click();
      await p.getByRole('heading', { name: 'Análisis' }).waitFor();
      const hoy = await p.evaluate(() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      });
      const resumen = (await pedirApi(`/reportes/resumen?desde=${hoy}&hasta=${hoy}`)).cuerpo;
      const texto = JSON.stringify(resumen);
      assert.ok(texto.includes('220000'), 'los ingresos del día deben ser 220.000');
      assert.ok(texto.includes('350000'), 'los gastos del día deben ser 350.000');
      const excel = await pedirApi(`/reportes/excel?desde=${hoy}&hasta=${hoy}`);
      assert.equal(excel.status, 200);
      assert.ok(excel.tipo.includes('spreadsheetml') && excel.cuerpo > 5000, 'el Excel debe tener contenido');
    });

    await paso('la auditoría registró el cambio de regla con valor anterior y nuevo', async () => {
      await p.getByRole('link', { name: 'Auditoría' }).click();
      await p.getByRole('heading', { name: 'Auditoría' }).waitFor();
      const { filas } = (await pedirApi('/auditoria?entidad=config')).cuerpo;
      const cambio = filas.find((r) => r.valor_nuevo?.recargo_hora_extra === 12000);
      assert.ok(cambio, 'debe existir el registro del cambio');
      assert.equal(cambio.valor_anterior.recargo_hora_extra, 10000);
      assert.equal(cambio.usuario, 'Administrador');
      await p.getByText('Configuración').first().waitFor();
    });

    await paso('recepción no accede a las rutas de administración', async () => {
      await p.evaluate(() => localStorage.clear());
      await ingresar('recepcion', 'recepcion123');
      for (const ruta of ['/gastos', '/articulos', '/auditoria', '/reportes/serie', '/usuarios']) {
        assert.equal((await pedirApi(ruta)).status, 403, `${ruta} debe estar prohibida para recepción`);
      }
    });

    assert.deepEqual(erroresDePagina, [], 'No debe haber errores de JavaScript en el recorrido');
    console.log('Recorrido completo sin errores.');
  } catch (e) {
    fallo = e;
  } finally {
    await navegador.close();
    servidor.kill();
    rmSync(carpeta, { recursive: true, force: true });
  }
  if (fallo) {
    console.log('FALLÓ');
    console.error(fallo.message);
    process.exit(1);
  }
})();
