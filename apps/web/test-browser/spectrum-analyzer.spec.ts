import { expect, test } from '@playwright/test';

/**
 * RF-28: analizador de espectro en tiempo real. El editor conecta un único
 * `AnalyserNode` en serie con el único `FmSynthNode` de la página — nada de
 * esto pasa por un segundo worklet ni por un camino de audio paralelo, así
 * que lo único observable desde afuera es el efecto: antes de reproducir
 * nada el analizador muestra el estado vacío; con una nota sostenida, el
 * lienzo deja de estar en blanco porque está dibujando la salida audible
 * real del único worklet de la página.
 */
test.describe('/edit — analizador de espectro', () => {
  test('antes de reproducir nada, el analizador muestra el estado vacío', async ({ page }) => {
    await page.goto('/edit');

    await expect(page.getByRole('img', { name: 'Espectro de la salida' })).toBeVisible();
    await expect(page.getByText('Reproduce una nota para ver el espectro.')).toBeVisible();
  });

  test('al sostener la nota de prueba, el lienzo deja de estar vacío (dibuja la salida audible real)', async ({
    page
  }) => {
    await page.goto('/edit');

    const analyzer = page.getByRole('img', { name: 'Espectro de la salida' });
    const button = page.getByRole('button', { name: 'Reproducir nota de prueba' });
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    if (!box) throw new Error('el botón de reproducción no tiene caja delimitadora');

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();

    try {
      await expect(page.getByText('Reproduce una nota para ver el espectro.')).toHaveCount(0);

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
    } finally {
      await page.mouse.up();
    }

    await expect(analyzer).toBeVisible();
  });
});
