<script lang="ts">
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>fm-synth</title>
</svelte:head>

<main>
  <h1>fm-synth</h1>
  <p>
    Sintetizador FM de 6 operadores. El workspace está en pie; la biblioteca y el editor
    llegan en sus propias historias.
  </p>
  <dl>
    <dt>Patch por defecto</dt>
    <dd>{data.patchName}</dd>
    <dt>Topología</dt>
    <dd>{data.algorithm}</dd>
    <dt>Operadores</dt>
    <dd>{data.operatorCount}</dd>
  </dl>
</main>
