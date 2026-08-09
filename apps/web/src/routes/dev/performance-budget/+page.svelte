<script lang="ts">
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>fm-synth — presupuesto de rendimiento</title>
</svelte:head>

<main>
  <h1>Presupuesto de rendimiento</h1>
  <p>
    Línea base versionada en el repositorio (RNF-5): CI falla si el coste medido regresa más de
    {(data.performance.allowedRegressionRatio * 100).toFixed(0)}% respecto de esta cifra.
  </p>
  <dl>
    <dt>Coste por voz y por bloque</dt>
    <dd>{data.performance.nsPerVoicePerBlock.toFixed(0)} ns</dd>
    <dt>Referencia absoluta ({data.performance.referencePolyphony} voces × {data.performance.referenceOperatorsPerVoice} operadores)</dt>
    <dd>{data.performance.referenceCpuFractionPercent.toFixed(1)}% de un núcleo</dd>
    <dt>Máquina de referencia</dt>
    <dd>{data.performance.referenceMachine}</dd>
    <dt>Medida el</dt>
    <dd>{data.performance.referenceMeasuredAt}</dd>
  </dl>
</main>
