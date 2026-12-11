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
      // el vehículo ya no se pide en el check-in: se carga después, desde la estadía
      assert.equal(await p.locator('.cajon').getByText(/veh[ií]culo|chapa/i).count(), 0);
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

    await paso('carga el vehículo después del check-in, desde la estadía, y se ve en el tablero', async () => {
      const panel = p.locator('.est-columna .panel', { hasText: 'Vehículo' });
      await panel.getByText('Todavía no se cargó el vehículo.').waitFor();
      await panel.getByRole('button', { name: 'Cargar', exact: true }).click();
      const vehiculo = p.locator('.dialogo');
      await vehiculo.getByLabel('Número de chapa').fill('hbx 482');
      await vehiculo.getByLabel('Modelo').fill('Toyota Hilux');
      await vehiculo.getByLabel('Color').fill('Gris');
      await vehiculo.getByRole('button', { name: 'Guardar vehículo' }).click();
      await panel.getByText('HBX 482').waitFor();
      await panel.getByText('Toyota Hilux · Gris').waitFor();
      await panel.getByRole('button', { name: 'Cambiar', exact: true }).waitFor();

      // en el tablero, la habitación muestra el vehículo cargado
      await p.goto(BASE);
      await celda('106').click();
      await p.locator('.cajon').getByText('HBX 482 · Toyota Hilux · Gris').waitFor();
      await p.locator('.cajon').getByRole('button', { name: 'Abrir estadía y cuenta' }).click();
      await p.waitForURL(/\/estadias\/\d+$/);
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

    await paso('aplica el descuento de vendedor a la estadía de un cliente cualquiera', async () => {
      await p.locator('.est-columna').getByText('Sin descuento').waitFor();
      await p.getByRole('button', { name: 'Aplicar', exact: true }).click();
      const descuento = p.locator('.dialogo');
      await descuento.getByLabel('Descuento').selectOption({ label: 'Vendedor · Gs. 20.000 por noche' });
      await descuento.getByRole('button', { name: 'Guardar descuento' }).click();
      // 200.000 de la doble menos 20.000 por noche, más los 20.000 de consumo
      await p.locator('.est-totales .saldo dd').getByText('200.000').waitFor();
      await p.locator('.est-columna').getByText('Gs. 20.000 por noche').first().waitFor();
    });

    await paso('hace el check-out con cobro mixto y ve el comprobante', async () => {
      await p.getByRole('button', { name: 'Check-out', exact: true }).click();
      const salida = p.locator('.dialogo');
      await salida.getByText('Sin recargo por horario').waitFor();
      await salida.getByLabel('Monto').first().fill('120000');
      await salida.getByRole('button', { name: 'Agregar otra forma de pago' }).click();
      await salida.locator('.pago-linea').nth(1).getByRole('button', { name: 'Transferencia' }).click();
      assert.equal(await salida.locator('.pago-linea').nth(1).getByLabel('Monto').inputValue(), '80.000');
      await salida.locator('.pago-linea').nth(1).getByLabel('Referencia').fill('TRX-991');
      await salida.getByRole('button', { name: /Cobrar Gs\. 200\.000 y cerrar/ }).click();
      await p.getByRole('heading', { name: 'Check-out registrado' }).waitFor();
      await p.getByText('Comprobante interno').first().waitFor();
    });

    await paso('muestra los datos para la factura con el IVA ya calculado', async () => {
      await p.locator('.dialogo').getByRole('button', { name: 'Datos para la factura' }).click();
      const factura = p.locator('.dialogo');
      await factura.getByRole('heading', { name: 'Datos para la factura' }).waitFor();
      await factura.getByText('Guaraníes doscientos mil').waitFor();
      await factura.getByText('Ana Benítez').waitFor();
      await factura.getByText('1234567').waitFor();
      // todo va al 10 %: 200.000 / 11 = 18.182
      assert.equal((await factura.locator('.fac-subtotal td.num').allInnerTexts()).join(' | '), '0 | 0 | 200.000');
      assert.equal((await factura.locator('.fac-liquidacion strong').allInnerTexts()).join(' | '), '0 | 18.182 | 18.182');
      await factura.getByRole('button', { name: 'Listo' }).click();
      await p.getByRole('heading', { name: 'Check-out registrado' }).waitFor();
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
      await ticket.getByText('200.000').first().waitFor();
      for (const texto of ['Cerveza lata', 'Efectivo', 'Transferencia', 'Ana Benítez', 'Guaraníes doscientos mil']) await ticket.getByText(texto).first().waitFor();
      await p.waitForFunction(() => window.__listoParaImprimir === true);
    });

    await paso('retira 100.000 de la caja para el banco y queda el registro', async () => {
      await p.goto(`${BASE}/caja`);
      await p.locator('.cifra', { hasText: 'Efectivo esperado en caja' }).getByText('320.000').waitFor();
      await p.locator('.cifra', { hasText: 'Transferencia' }).getByText('80.000').waitFor();
      await p.getByRole('button', { name: 'Retiro para el banco' }).click();
      const retiro = p.locator('.dialogo');
      // no deja retirar más de lo que hay en el cajón
      await retiro.getByLabel('Monto a retirar').fill('900000');
      await retiro.getByLabel('Banco o cuenta de destino').fill('Banco Continental');
      await retiro.getByText(/No se puede retirar más de lo que hay/).waitFor();
      assert.equal(await retiro.getByRole('button', { name: 'Registrar retiro' }).isDisabled(), true);
      await retiro.getByLabel('Monto a retirar').fill('100000');
      await retiro.getByRole('button', { name: 'Registrar retiro' }).click();
      await p.getByRole('heading', { name: 'Retiro registrado' }).waitFor();
      await p.locator('.dialogo').getByRole('button', { name: 'Listo' }).click();
      await p.locator('.cifra', { hasText: 'Efectivo esperado en caja' }).getByText('220.000').waitFor();
      await p.locator('.cifra', { hasText: 'Al banco' }).getByText('100.000').waitFor();
      // el retiro no es un egreso: los egresos del turno siguen en cero
      assert.equal(await p.locator('.cifra', { hasText: 'Egresos' }).locator('.valor').innerText(), '0');

      await p.getByRole('tab', { name: 'Retiros al banco' }).click();
      const fila = p.locator('tr', { hasText: 'Banco Continental' });
      await fila.getByText('Falta cargar').waitFor();
      await fila.getByRole('button', { name: 'Cargar boleta' }).click();
      await p.locator('.dialogo').getByLabel('N.º de boleta de depósito').fill('4500123');
      await p.locator('.dialogo').getByRole('button', { name: 'Guardar boleta' }).click();
      await fila.getByText('4500123').waitFor();
    });

    await paso('la caja espera 220.000 en efectivo y cierra con la diferencia', async () => {
      await p.getByRole('tab', { name: 'Turno actual' }).click();
      await p.getByRole('button', { name: 'Cerrar caja' }).click();
      const cierre = p.locator('.dialogo');
      await cierre.locator('input.entrada-num').first().fill('215000');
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

    await paso('cambia el monto del descuento de vendedores', async () => {
      await p.getByRole('link', { name: 'Descuentos' }).click();
      const fila = p.locator('tr', { hasText: 'Vendedor' });
      await fila.getByText('Gs. 20.000 por noche').waitFor();
      await fila.getByRole('button', { name: 'Editar' }).click();
      const descuento = p.locator('.dialogo');
      await descuento.getByLabel('Monto que se descuenta por noche').fill('25000');
      await descuento.getByRole('button', { name: 'Guardar' }).click();
      await fila.getByText('Gs. 25.000 por noche').waitFor();
      assert.equal(await p.getByText('Particular', { exact: true }).count(), 0, 'ya no existe el tipo Particular');
    });

    await paso('edita el número y el tipo de una habitación desde el tablero', async () => {
      await p.getByRole('link', { name: 'Tablero', exact: true }).click();
      await celda('108').waitFor();
      assert.equal(await p.locator('button.hab').count(), 24);
      await celda('108').click();
      await p.getByRole('button', { name: 'Editar número y tipo' }).click();
      const habitacion = p.locator('.dialogo');
      await habitacion.getByLabel('Número').fill('110');
      await habitacion.getByLabel('Tipo de habitación').selectOption({ label: 'Matrimonial' });
      await habitacion.getByRole('button', { name: 'Guardar cambios' }).click();
      await celda('110').locator('.hab-tipo', { hasText: 'Matrimonial' }).waitFor();
      assert.equal(await celda('108').count(), 0);
      await p.keyboard.press('Escape');
      await p.getByRole('link', { name: 'Configuración', exact: true }).click();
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

    await paso('edita el gasto: corrige el monto y la descripción', async () => {
      await p.locator('tr', { hasText: 'Factura de luz' }).getByRole('button', { name: 'Editar' }).click();
      const gasto = p.locator('.dialogo');
      await gasto.getByRole('heading', { name: 'Editar gasto' }).waitFor();
      await gasto.getByLabel('Descripción').fill('Factura de luz de noviembre');
      await gasto.getByLabel('Monto').fill('365000');
      await gasto.getByRole('button', { name: 'Guardar cambios' }).click();
      await p.locator('table').getByText('Factura de luz de noviembre').waitFor();
      await p.locator('table').getByText('365.000').first().waitFor();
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
      assert.equal(resumen.periodo.ingresos, 200000, 'los ingresos del día deben ser 200.000');
      assert.equal(resumen.periodo.gastos, 365000, 'los gastos del día deben ser 365.000');
      // el retiro de 100.000 para el banco no resta: resultado = ingresos − gastos
      assert.equal(resumen.periodo.resultado, 200000 - 365000, 'el retiro para el banco no debe restar de la ganancia');
      assert.ok(texto.includes('200000'));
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

    await paso('reserva una habitación: la lista muestra Total, Seña y Saldo y entra en una pantalla chica', async () => {
      await p.getByRole('link', { name: 'Reservas', exact: true }).click();
      await p.getByRole('button', { name: 'Nueva reserva' }).first().click();
      const cajon = p.locator('.cajon');
      await cajon.locator('.buscador-cliente input').first().fill('Ana Benítez');
      await p.locator('.buscador-lista [role="option"]', { hasText: 'Ana Benítez' }).first().click();
      await cajon.locator('.ficha-cliente').getByText('Ana Benítez').waitFor();
      await cajon.getByRole('radio', { name: /Matrimonial/ }).click();
      await cajon.getByRole('button', { name: 'Confirmar reserva' }).click();

      const fila = p.locator('.res-panel tbody tr', { hasText: 'Ana Benítez' });
      await fila.waitFor();
      const encabezados = (await p.locator('.res-panel thead th').allInnerTexts()).map((t) => t.trim());
      assert.deepEqual(encabezados.slice(0, 7), ['Entrada y salida', 'Cliente', 'Habitación', 'Total', 'Seña', 'Saldo', 'Estado']);
      const [total, sena, saldo] = (await fila.locator('td.res-monto').allInnerTexts()).map((t) => t.trim());
      assert.match(total, /^\d{1,3}(\.\d{3})+$/, 'el total de la reserva se muestra en guaraníes');
      assert.equal(sena, '—');
      assert.equal(saldo, total, 'sin seña, el saldo es el total');

      // En las pantallas habituales de recepción la tabla entra completa: nada se corta ni se desplaza
      for (const [ancho, alto] of [[1366, 768], [1280, 720]]) {
        await p.setViewportSize({ width: ancho, height: alto });
        await p.waitForTimeout(200);
        const sobra = await p.evaluate(() => {
          const panel = document.querySelector('.res-panel');
          return { tabla: panel.scrollWidth - panel.clientWidth, pagina: document.documentElement.scrollWidth - window.innerWidth };
        });
        assert.ok(sobra.tabla <= 1 && sobra.pagina <= 1, `a ${ancho} px la tabla de reservas no debe desbordar (sobran ${sobra.tabla} y ${sobra.pagina} px)`);
      }
      await p.setViewportSize({ width: 1440, height: 900 });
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
