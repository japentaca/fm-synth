import { expect, test } from '@playwright/test';

/**
 * RF-29 / RNF-7: los parámetros numéricos del operador son controles
 * rotatorios operables por puntero (arrastre vertical, con ajuste fino bajo
 * Shift) y por teclado (flechas, con el mismo ajuste fino bajo Shift), con
 * nombre accesible y valor expuestos vía ARIA, y retorno al valor por
 * defecto por doble activación (doble clic / doble Enter).
 *
 * Usa el knob "Fino" del operador 1 (rango 0..99, valor por defecto 0): al
 * arrancar en el extremo inferior del rango, cualquier movimiento hacia
 * arriba es observable sin toparse con el clamp del máximo.
 */
test.describe('/edit — control rotatorio (Knob)', () => {
  test('expone nombre accesible y valor actual vía ARIA', async ({ page }) => {
    await page.goto('/edit');

    const knob = page.getByRole('slider', { name: 'Fino, operador 1', exact: true });
    await expect(knob).toHaveAttribute('aria-valuemin', '0');
    await expect(knob).toHaveAttribute('aria-valuemax', '99');
    await expect(knob).toHaveAttribute('aria-valuenow', '0');
    await expect(knob).toHaveAttribute('aria-valuetext', '0');
  });

  test('arrastre vertical con el puntero sube el valor', async ({ page }) => {
    await page.goto('/edit');

    const knob = page.getByRole('slider', { name: 'Fino, operador 1', exact: true });
    await knob.scrollIntoViewIfNeeded();
    const box = await knob.boundingBox();
    if (!box) throw new Error('el knob no tiene caja delimitadora');

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y - 30, { steps: 5 });
    await page.mouse.up();

    const updated = Number(await knob.getAttribute('aria-valuenow'));
    expect(updated).toBeGreaterThan(0);
  });

  test('arrastre con Shift ajusta más fino que el arrastre normal para el mismo desplazamiento', async ({
    page
  }) => {
    await page.goto('/edit');

    const knob = page.getByRole('slider', { name: 'Fino, operador 1', exact: true });
    await knob.scrollIntoViewIfNeeded();
    const box = await knob.boundingBox();
    if (!box) throw new Error('el knob no tiene caja delimitadora');
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.keyboard.down('Shift');
    await page.mouse.move(cx, cy - 30, { steps: 5 });
    await page.keyboard.up('Shift');
    await page.mouse.up();

    const fineDelta = Number(await knob.getAttribute('aria-valuenow'));

    // Recentra en 0 antes de medir el arrastre normal para el mismo desplazamiento.
    await knob.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(knob).toHaveAttribute('aria-valuenow', '0');

    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx, cy - 30, { steps: 5 });
    await page.mouse.up();

    const coarseDelta = Number(await knob.getAttribute('aria-valuenow'));

    expect(fineDelta).toBeGreaterThan(0);
    expect(coarseDelta).toBeGreaterThan(fineDelta);
  });

  test('teclado: flecha sube el valor y Shift+flecha ajusta más fino', async ({ page }) => {
    await page.goto('/edit');

    const knob = page.getByRole('slider', { name: 'Fino, operador 1', exact: true });
    await knob.focus();

    await page.keyboard.press('ArrowUp');
    const afterCoarse = Number(await knob.getAttribute('aria-valuenow'));
    expect(afterCoarse).toBeGreaterThan(0);

    await page.keyboard.down('Shift');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.up('Shift');
    const afterFine = Number(await knob.getAttribute('aria-valuenow'));

    expect(afterFine - afterCoarse).toBe(1);
    expect(afterFine).toBeLessThan(afterCoarse * 2);
  });

  test('doble clic vuelve al valor por defecto', async ({ page }) => {
    await page.goto('/edit');

    const knob = page.getByRole('slider', { name: 'Fino, operador 1', exact: true });
    await knob.focus();
    await page.keyboard.press('ArrowUp');
    await expect(knob).not.toHaveAttribute('aria-valuenow', '0');

    await knob.dblclick();

    await expect(knob).toHaveAttribute('aria-valuenow', '0');
  });

  test('doble Enter (doble activación por teclado) vuelve al valor por defecto', async ({ page }) => {
    await page.goto('/edit');

    const knob = page.getByRole('slider', { name: 'Fino, operador 1', exact: true });
    await knob.focus();
    await page.keyboard.press('ArrowUp');
    await expect(knob).not.toHaveAttribute('aria-valuenow', '0');

    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');

    await expect(knob).toHaveAttribute('aria-valuenow', '0');
  });
});
