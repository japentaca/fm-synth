import { expect, test } from '@playwright/test';

/**
 * RF-27: editor gráfico de envolvente con cuatro puntos de quiebre
 * manipulables directamente sobre un eje de tiempo logarítmico. Arrastrar un
 * punto de quiebre debe actualizar el parámetro correspondiente en el store
 * autoritativo (RF-30) — visible acá porque `OperatorPanel` refleja los
 * inputs numéricos del mismo store que alimenta el gráfico (AD-20).
 */
test.describe('/edit — editor gráfico de envolvente', () => {
  test('el operador 1 presenta un gráfico de envolvente con cuatro puntos de quiebre', async ({ page }) => {
    await page.goto('/edit');

    const firstPanel = page.locator('.operator-panel').first();
    const graph = firstPanel.locator('svg.envelope-graph');
    await expect(graph).toBeVisible();
    await expect(graph.locator('circle[role="slider"]')).toHaveCount(4);
  });

  test('arrastrar verticalmente un punto de quiebre actualiza el nivel en el store (y en el knob del operador)', async ({
    page
  }) => {
    await page.goto('/edit');

    const firstPanel = page.locator('.operator-panel').first();
    // El punto de quiebre de liberación (etapa 4, índice 3): en la voz de
    // inicialización es el único de los cuatro que no coincide en pantalla
    // con otro (los tres primeros comparten nivel 99 a velocidad máxima, así
    // que sus puntos se superponen — arrastrar ahí movería el que quede
    // encima en el orden de pintado, no necesariamente la etapa 1).
    const breakpoint = firstPanel.locator('svg.envelope-graph circle[role="slider"]').nth(3);
    const levelKnob = firstPanel
      .locator('.stage')
      .nth(3)
      .getByRole('slider', { name: 'Nivel, operador 1, etapa 4', exact: true });

    await expect(levelKnob).toHaveAttribute('aria-valuenow', '0');

    await breakpoint.scrollIntoViewIfNeeded();
    const box = await breakpoint.boundingBox();
    if (!box) throw new Error('el punto de quiebre no tiene caja delimitadora');

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // Subir bastante en pantalla: nivel más alto (el eje 0 está abajo).
    await page.mouse.move(box.x + box.width / 2, box.y - 60, { steps: 5 });
    await page.mouse.up();

    const updated = Number(await levelKnob.getAttribute('aria-valuenow'));
    expect(updated).toBeGreaterThan(0);
  });

  test('teclado: flecha abajo sobre un punto de quiebre enfocado baja su nivel', async ({ page }) => {
    await page.goto('/edit');

    const firstPanel = page.locator('.operator-panel').first();
    const breakpoint = firstPanel.locator('svg.envelope-graph circle[role="slider"]').first();
    const levelKnob = firstPanel
      .locator('.stage')
      .first()
      .getByRole('slider', { name: 'Nivel, operador 1, etapa 1', exact: true });

    await expect(levelKnob).toHaveAttribute('aria-valuenow', '99');
    await breakpoint.focus();
    await page.keyboard.press('ArrowDown');

    await expect(levelKnob).toHaveAttribute('aria-valuenow', '98');
  });

  test('una envolvente con release ascendente se dibuja ascendente (misma curva que el motor)', async ({
    page
  }) => {
    await page.goto('/edit');

    const firstPanel = page.locator('.operator-panel').first();

    // Etapa 3 (índice 2, decaimiento 2 / sostenido): baja el nivel de sostenido al mínimo, por teclado.
    const sustainKnob = firstPanel
      .locator('.stage')
      .nth(2)
      .getByRole('slider', { name: 'Nivel, operador 1, etapa 3', exact: true });
    await sustainKnob.focus();
    await page.keyboard.press('Home');

    // Etapa 4 (índice 3, liberación): sube el nivel de liberación al máximo, por teclado.
    const releaseKnob = firstPanel
      .locator('.stage')
      .nth(3)
      .getByRole('slider', { name: 'Nivel, operador 1, etapa 4', exact: true });
    await releaseKnob.focus();
    await page.keyboard.press('End');

    const graph = firstPanel.locator('svg.envelope-graph');
    const circles = graph.locator('circle[role="slider"]');

    const sustainCy = Number(await circles.nth(2).getAttribute('cy'));
    const releaseCy = Number(await circles.nth(3).getAttribute('cy'));

    // El eje Y de SVG crece hacia abajo: un nivel más alto (release=90 > sustain=20)
    // debe quedar en un `cy` menor (más arriba en pantalla) — la curva se ve ascendente.
    expect(releaseCy).toBeLessThan(sustainCy);
  });
});
