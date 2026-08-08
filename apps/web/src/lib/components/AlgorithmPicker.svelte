<script lang="ts">
  import { computeAllAlgorithmScenes, renderAlgorithmSceneToSvg } from '@fm/core';

  interface Props {
    selected: number;
    onselect: (algorithmNumber: number) => void;
  }

  let { selected, onselect }: Props = $props();

  /**
   * Las 32 topologías como diagramas seleccionables (RF-25), generados a
   * partir de la definición de datos de `fm-core/algorithms` — nada de esto
   * se dibuja a mano. El SVG que devuelve `renderAlgorithmSceneToSvg` es el
   * mismo, byte a byte, que produciría un render de servidor (RT-5): no hay
   * datos ajenos a las 32 topologías fijas del motor, así que insertarlo vía
   * `{@html}` no expone una superficie de inyección.
   */
  const diagrams = computeAllAlgorithmScenes().map((scene) => ({
    number: scene.algorithmNumber,
    svg: renderAlgorithmSceneToSvg(scene)
  }));
</script>

<div class="algorithm-picker" role="listbox" aria-label="Topología del algoritmo">
  {#each diagrams as diagram (diagram.number)}
    <button
      type="button"
      role="option"
      aria-selected={diagram.number === selected}
      class:selected={diagram.number === selected}
      onclick={() => onselect(diagram.number)}
    >
      <span class="algorithm-number">{diagram.number}</span>
      {@html diagram.svg}
    </button>
  {/each}
</div>

<style>
  .algorithm-picker {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
    gap: 0.5rem;
  }

  button {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    border: 1px solid #cbd5e0;
    border-radius: 4px;
    background: white;
    padding: 0.25rem;
    cursor: pointer;
  }

  button.selected {
    border-color: #2b6cb0;
    border-width: 2px;
  }

  button :global(svg) {
    width: 100%;
    height: auto;
  }
</style>
