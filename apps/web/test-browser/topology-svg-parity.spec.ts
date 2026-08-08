import { expect, test } from '@playwright/test';
import { ALGORITHMS, computeAlgorithmScene, renderAlgorithmSceneToSvg } from '@fm/core';

declare global {
  interface Window {
    __fmSynthTopologyHarness?: { renderSvg(algorithmNumber: number): string };
  }
}

/**
 * Verifica la historia "Layout compartido y diagramas de las 32 topologías"
 * (RT-5): el SVG de una topología es idéntico servido por el servidor y
 * generado en el cliente. `fm-core/layout` no depende del DOM (lo comprueba
 * `scripts/check-isolation.ts`), así que ejecutarlo dentro de un navegador
 * real y en Node debería producir, byte a byte, la misma cadena — lo mismo
 * que `worklet-parity.spec.ts` verifica para el motor de audio (AD-28).
 */

test.beforeEach(async ({ page }) => {
  await page.goto('/dev/topology-harness');
  await page.waitForFunction(() => window.__fmSynthTopologyHarness !== undefined);
});

test('el SVG de cada una de las 32 topologías es idéntico en el navegador y en Node (RT-5)', async ({ page }) => {
  for (let algorithmNumber = 1; algorithmNumber <= ALGORITHMS.length; algorithmNumber += 1) {
    const browserSvg = await page.evaluate(
      (n) => window.__fmSynthTopologyHarness!.renderSvg(n),
      algorithmNumber
    );

    const nodeSvg = renderAlgorithmSceneToSvg(computeAlgorithmScene(algorithmNumber));

    expect(browserSvg).toBe(nodeSvg);
  }
});
