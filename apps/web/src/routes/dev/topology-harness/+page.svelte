<script lang="ts">
  import { onMount } from 'svelte';
  import { computeAlgorithmScene, renderAlgorithmSceneToSvg } from '@fm/core';

  /**
   * Arnés de pruebas del layout compartido (RT-5), sólo para el banco de
   * pruebas de navegador de Playwright — no es UI de producto (el editor
   * consume `AlgorithmPicker.svelte`, no esta ruta). Expone en `window` el
   * mismo código de `fm-core/layout` que corre en Node, para que el test
   * pueda comparar la cadena SVG que produce el navegador contra la que
   * produce Node por el mismo camino que `worklet-parity.spec.ts` usa para
   * el motor de audio (AD-28).
   */
  interface TopologyHarness {
    renderSvg(algorithmNumber: number): string;
  }

  onMount(() => {
    (window as unknown as { __fmSynthTopologyHarness: TopologyHarness }).__fmSynthTopologyHarness = {
      renderSvg(algorithmNumber: number): string {
        return renderAlgorithmSceneToSvg(computeAlgorithmScene(algorithmNumber));
      }
    };
  });
</script>

<p>Arnés de paridad del layout de topologías (RT-5) — sólo para Playwright.</p>
