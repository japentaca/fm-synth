import { expect, test } from '@playwright/test';

/**
 * RF-26: los seis paneles de operador, cada uno con el conjunto completo de
 * parámetros, colgados del store autoritativo único (RF-30, AD-20). Ningún
 * control guarda su propio valor: lo que se ve después de una edición es lo
 * que el store aceptó y volvió a bajar por props, no un eco del input.
 */
test.describe('/edit — panel de edición por operador', () => {
  test('presenta seis paneles de operador con los valores de la voz de inicialización', async ({
    page
  }) => {
    await page.goto('/edit');

    const panels = page.locator('.operator-panel');
    await expect(panels).toHaveCount(6);

    for (let i = 0; i < 6; i += 1) {
      await expect(panels.nth(i)).toContainText(`Operador ${i + 1}`);
    }

    // Voz de inicialización: sólo el operador 1 suena (outputLevel 99), el
    // resto arranca en silencio (outputLevel 0) — createDefaultPatch().
    await expect(
      panels.nth(0).getByRole('slider', { name: 'Nivel de salida, operador 1', exact: true })
    ).toHaveAttribute('aria-valuenow', '99');
    await expect(
      panels.nth(1).getByRole('slider', { name: 'Nivel de salida, operador 2', exact: true })
    ).toHaveAttribute('aria-valuenow', '0');
  });

  test('editar un control pasa por el store y vuelve a bajar por props (sin estado propio)', async ({
    page
  }) => {
    await page.goto('/edit');

    const firstPanel = page.locator('.operator-panel').first();
    const outputLevel = firstPanel.getByRole('slider', { name: 'Nivel de salida, operador 1', exact: true });

    await expect(outputLevel).toHaveAttribute('aria-valuenow', '99');
    await outputLevel.focus();
    await page.keyboard.press('ArrowDown');

    await expect(outputLevel).toHaveAttribute('aria-valuenow', '94');
  });

  test('cambiar el modo de un operador se refleja en el select (enum no numérico)', async ({
    page
  }) => {
    await page.goto('/edit');

    const firstPanel = page.locator('.operator-panel').first();
    const mode = firstPanel.getByLabel('Modo');

    await expect(mode).toHaveValue('ratio');
    await mode.selectOption('fixed');

    await expect(mode).toHaveValue('fixed');
  });

  test('desactivar un operador se refleja en su casilla (booleano)', async ({ page }) => {
    await page.goto('/edit');

    const firstPanel = page.locator('.operator-panel').first();
    const enabled = firstPanel.locator('h3 input[type="checkbox"]');

    await expect(enabled).toBeChecked();
    await enabled.uncheck();

    await expect(enabled).not.toBeChecked();
  });
});
