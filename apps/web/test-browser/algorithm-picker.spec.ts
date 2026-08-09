import { expect, test } from '@playwright/test';

/**
 * RF-25 (selector de topología) + RF-29 (alcanzable sin puntero): los 32
 * algoritmos son botones nativos (`role="option"` sobre `<button>`), así que
 * Tab los enfoca y Enter/Espacio los activa sin ningún manejo de teclado a
 * medida — este test confirma que ese camino nativo efectivamente selecciona
 * el algoritmo en el store autoritativo (RF-30), no sólo que el DOM lo
 * permite en abstracto.
 */
test.describe('/edit — selector de topología', () => {
  test('seleccionar un algoritmo con Enter, sin puntero, actualiza el store', async ({ page }) => {
    await page.goto('/edit');

    const options = page.getByRole('option');
    await expect(options.first()).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Algoritmo seleccionado: 1')).toBeVisible();

    await options.nth(1).focus();
    await page.keyboard.press('Enter');

    await expect(page.getByText('Algoritmo seleccionado: 2')).toBeVisible();
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(options.first()).toHaveAttribute('aria-selected', 'false');
  });
});
