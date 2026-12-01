/**
 * Herramienta de desarrollo: abre la aplicación en un navegador real, inicia sesión y guarda capturas.
 *
 *   node e2e/captura.cjs <salida.png> <ruta> [usuario] [ancho] [alto] [acciones...]
 *
 * Cada acción es "click:Texto", "clickrol:button:Nombre", "escribir:Selector=Texto", "esperar:ms" o "tecla:Enter".
 */
const { chromium } = require('playwright');

(async () => {
  const [, , salida, ruta = '/', usuario = 'admin', ancho = '1440', alto = '900', ...acciones] = process.argv;
  const base = process.env.BASE ?? 'http://localhost:5173';
  const navegador = await chromium.launch({ args: ['--lang=es-419'] });
  const pagina = await navegador.newPage({ viewport: { width: +ancho, height: +alto }, deviceScaleFactor: Number(process.env.ESCALA ?? 1), locale: 'es-PY' });
  const errores = [];
  pagina.on('pageerror', (e) => errores.push(`pageerror: ${e.message}`));
  pagina.on('console', (m) => m.type() === 'error' && errores.push(`console: ${m.text()}`));

  await pagina.goto(base + '/');
  if (usuario !== 'ninguno') {
    await pagina.getByLabel('Usuario').fill(usuario);
    await pagina.getByLabel('Contraseña').fill(usuario === 'admin' ? 'admin123' : 'recepcion123');
    await pagina.getByRole('button', { name: 'Ingresar' }).click();
    await pagina.waitForSelector('.app');
    if (ruta !== '/') await pagina.goto(base + ruta);
  }
  await pagina.waitForLoadState('networkidle');
  await pagina.waitForTimeout(350);

  for (const accion of acciones) {
    const [tipo, ...resto] = accion.split(':');
    const valor = resto.join(':');
    if (tipo === 'click') await pagina.getByText(valor, { exact: false }).first().click();
    else if (tipo === 'clickrol') {
      const [rol, ...nombre] = valor.split(':');
      await pagina.getByRole(rol, { name: nombre.join(':') }).first().click();
    } else if (tipo === 'clickcss') await pagina.locator(valor).first().click();
    else if (tipo === 'escribir') {
      const [selector, ...texto] = valor.split('=');
      await pagina.locator(selector).first().fill(texto.join('='));
    } else if (tipo === 'rotulo') {
      const [rotulo, ...texto] = valor.split('=');
      await pagina.getByLabel(rotulo).first().fill(texto.join('='));
    } else if (tipo === 'elegir') {
      const [rotulo, ...texto] = valor.split('=');
      await pagina.getByLabel(rotulo).first().selectOption({ label: texto.join('=') });
    } else if (tipo === 'tecla') await pagina.keyboard.press(valor);
    else if (tipo === 'esperar') await pagina.waitForTimeout(Number(valor));
    await pagina.waitForTimeout(250);
  }
  await pagina.waitForLoadState('networkidle').catch(() => {});
  await pagina.screenshot({ path: salida, fullPage: process.env.COMPLETA === '1' });
  if (errores.length) console.log(errores.slice(0, 8).join('\n'));
  await navegador.close();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
