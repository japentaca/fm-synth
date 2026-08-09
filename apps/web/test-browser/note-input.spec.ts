import { expect, test } from '@playwright/test';

/**
 * RF-23: entrada MIDI, teclado en pantalla y teclado físico. Sin acceso a
 * hardware MIDI real en CI, lo verificable en navegador es: el teclado en
 * pantalla y el teclado físico de la computadora tocan el único worklet de
 * la página (mismo criterio observable que spectrum-analyzer.spec.ts — el
 * lienzo del analizador deja de estar vacío con la salida audible real), y
 * que la ausencia de un dispositivo MIDI no produce ningún error visible
 * (RNF-8).
 */
async function waitForSpectrumToDraw(page: import('@playwright/test').Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[aria-label="Espectro de la salida"] canvas') as HTMLCanvasElement | null;
      const context = el?.getContext('2d');
      if (!el || !context) return false;
      const { data } = context.getImageData(0, 0, el.width, el.height);
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] !== 0) return true;
      }
      return false;
    },
    undefined,
    { timeout: 5_000 }
  );
}

test.describe('/edit — entrada de notas', () => {
  test('el editor arranca sin errores visibles, sin depender de MIDI (RNF-8)', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (error) => pageErrors.push(error));

    await page.goto('/edit');
    await expect(page.getByRole('group', { name: 'Teclado en pantalla' })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('presenta un teclado en pantalla tocable, con etiquetas de nota', async ({ page }) => {
    await page.goto('/edit');

    await expect(page.getByRole('button', { name: 'Tecla C4' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tecla C#4' })).toBeVisible();
  });

  test('tocar una tecla en pantalla suena en el único worklet de la página', async ({ page }) => {
    await page.goto('/edit');

    const key = page.getByRole('button', { name: 'Tecla C4' });
    await key.scrollIntoViewIfNeeded();
    const box = await key.boundingBox();
    if (!box) throw new Error('la tecla en pantalla no tiene caja delimitadora');

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    try {
      await waitForSpectrumToDraw(page);
    } finally {
      await page.mouse.up();
    }
  });

  test('tocar el teclado físico de la computadora suena en el mismo worklet', async ({ page }) => {
    await page.goto('/edit');

    // Un click inicial habilita el AudioContext (gesto de usuario), igual que
    // exige cualquier reproducción de audio del navegador.
    await page.locator('h1').click();

    await page.keyboard.down('a');
    try {
      await waitForSpectrumToDraw(page);
    } finally {
      await page.keyboard.up('a');
    }
  });

  // RF-29: toda funcionalidad del editor es alcanzable por teclado, y el
  // teclado en pantalla no es la excepción — enfocar una tecla con Tab y
  // sostener Enter/Espacio debe sonar igual que sostenerla con el puntero.
  test('una tecla en pantalla enfocada por teclado suena con Enter, sin usar el puntero', async ({ page }) => {
    await page.goto('/edit');

    const key = page.getByRole('button', { name: 'Tecla C4' });
    await key.focus();

    await page.keyboard.down('Enter');
    try {
      await waitForSpectrumToDraw(page);
    } finally {
      await page.keyboard.up('Enter');
    }
  });
});
