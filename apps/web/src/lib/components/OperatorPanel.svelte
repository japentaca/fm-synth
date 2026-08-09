<script lang="ts">
  import { createDefaultOperator, type Curve, type Operator } from '@fm/core';
  import EnvelopeGraph from './EnvelopeGraph.svelte';
  import Knob from './Knob.svelte';

  /**
   * Panel de edición de un operador (RF-26): expone RF-3 a RF-9 y RF-14 a
   * RF-17. Nunca guarda copia propia de ningún valor — lee todo de `operator`
   * (una hoja del store autoritativo, RF-30) y emite intención de cambio por
   * `onparamchange` con el path con puntos que espera `PatchStore.setParam`
   * (AD-20), igual que `AlgorithmPicker`. Recargar el store desde un preset
   * reemplaza `operator` entero y el panel se redibuja solo, sin estado
   * local que pueda quedar desincronizado.
   *
   * Los parámetros numéricos son controles rotatorios (RF-29): `Knob` lee su
   * valor por defecto de `createDefaultOperator`, la misma función que arma
   * la voz de inicialización, para que "doble activación" vuelva al mismo
   * valor con el que arranca el editor, no a uno inventado acá.
   */
  interface Props {
    operator: Operator;
    index: number;
    onparamchange: (path: string, value: number | string | boolean) => void;
  }

  let { operator, index, onparamchange }: Props = $props();

  const defaults = $derived(createDefaultOperator(index));

  const CURVES: readonly Curve[] = ['lin-', 'exp-', 'exp+', 'lin+'];
  const STAGES = [0, 1, 2, 3] as const;

  function path(...segments: (string | number)[]): string {
    return ['operators', index, ...segments].join('.');
  }

  function onKnobChange(segments: (string | number)[], value: number): void {
    onparamchange(path(...segments), value);
  }

  function onModeChange(event: Event): void {
    const target = event.currentTarget as HTMLSelectElement;
    onparamchange(path('mode'), target.value);
  }

  function onCurveChange(field: 'leftCurve' | 'rightCurve', event: Event): void {
    const target = event.currentTarget as HTMLSelectElement;
    onparamchange(path('levelScaling', field), target.value);
  }

  function onEnabledChange(event: Event): void {
    const target = event.currentTarget as HTMLInputElement;
    onparamchange(path('enabled'), target.checked);
  }
</script>

<section class="operator-panel" aria-label={`Operador ${index + 1}`}>
  <h3>
    <label>
      <input type="checkbox" checked={operator.enabled} onchange={onEnabledChange} />
      Operador {index + 1}
    </label>
  </h3>

  <fieldset>
    <legend>Frecuencia</legend>
    <label>
      Modo
      <select value={operator.mode} onchange={onModeChange}>
        <option value="ratio">Ratio</option>
        <option value="fixed">Fija</option>
      </select>
    </label>
    <Knob
      label={`Grueso, operador ${index + 1}`}
      value={operator.coarse}
      min={0}
      max={31}
      defaultValue={defaults.coarse}
      onchange={(value) => onKnobChange(['coarse'], value)}
    />
    <Knob
      label={`Fino, operador ${index + 1}`}
      value={operator.fine}
      min={0}
      max={99}
      defaultValue={defaults.fine}
      onchange={(value) => onKnobChange(['fine'], value)}
    />
    <Knob
      label={`Desafinado, operador ${index + 1}`}
      value={operator.detune}
      min={-7}
      max={7}
      defaultValue={defaults.detune}
      onchange={(value) => onKnobChange(['detune'], value)}
    />
  </fieldset>

  <fieldset>
    <legend>Nivel</legend>
    <Knob
      label={`Nivel de salida, operador ${index + 1}`}
      value={operator.outputLevel}
      min={0}
      max={99}
      defaultValue={defaults.outputLevel}
      onchange={(value) => onKnobChange(['outputLevel'], value)}
    />
  </fieldset>

  <fieldset>
    <legend>Envolvente</legend>
    <EnvelopeGraph envelope={operator.envelope} {index} {onparamchange} />
    {#each STAGES as stage (stage)}
      <div class="stage">
        <span>Etapa {stage + 1}</span>
        <Knob
          label={`Velocidad, operador ${index + 1}, etapa ${stage + 1}`}
          value={operator.envelope.rates[stage]}
          min={0}
          max={99}
          defaultValue={defaults.envelope.rates[stage]}
          onchange={(value) => onKnobChange(['envelope', 'rates', stage], value)}
        />
        <Knob
          label={`Nivel, operador ${index + 1}, etapa ${stage + 1}`}
          value={operator.envelope.levels[stage]}
          min={0}
          max={99}
          defaultValue={defaults.envelope.levels[stage]}
          onchange={(value) => onKnobChange(['envelope', 'levels', stage], value)}
        />
      </div>
    {/each}
  </fieldset>

  <fieldset>
    <legend>Escalado por tecla</legend>
    <Knob
      label={`Punto de quiebre, operador ${index + 1}`}
      value={operator.levelScaling.breakpoint}
      min={0}
      max={127}
      defaultValue={defaults.levelScaling.breakpoint}
      onchange={(value) => onKnobChange(['levelScaling', 'breakpoint'], value)}
    />
    <label>
      Curva izquierda
      <select
        value={operator.levelScaling.leftCurve}
        onchange={(event) => onCurveChange('leftCurve', event)}
      >
        {#each CURVES as curve (curve)}
          <option value={curve}>{curve}</option>
        {/each}
      </select>
    </label>
    <Knob
      label={`Profundidad izquierda, operador ${index + 1}`}
      value={operator.levelScaling.leftDepth}
      min={0}
      max={99}
      defaultValue={defaults.levelScaling.leftDepth}
      onchange={(value) => onKnobChange(['levelScaling', 'leftDepth'], value)}
    />
    <label>
      Curva derecha
      <select
        value={operator.levelScaling.rightCurve}
        onchange={(event) => onCurveChange('rightCurve', event)}
      >
        {#each CURVES as curve (curve)}
          <option value={curve}>{curve}</option>
        {/each}
      </select>
    </label>
    <Knob
      label={`Profundidad derecha, operador ${index + 1}`}
      value={operator.levelScaling.rightDepth}
      min={0}
      max={99}
      defaultValue={defaults.levelScaling.rightDepth}
      onchange={(value) => onKnobChange(['levelScaling', 'rightDepth'], value)}
    />
  </fieldset>

  <fieldset>
    <legend>Sensibilidad</legend>
    <Knob
      label={`Escalado de velocidad por tecla, operador ${index + 1}`}
      value={operator.rateScaling}
      min={0}
      max={7}
      defaultValue={defaults.rateScaling}
      onchange={(value) => onKnobChange(['rateScaling'], value)}
    />
    <Knob
      label={`Sensibilidad a velocidad de pulsación, operador ${index + 1}`}
      value={operator.velocitySens}
      min={0}
      max={7}
      defaultValue={defaults.velocitySens}
      onchange={(value) => onKnobChange(['velocitySens'], value)}
    />
    <Knob
      label={`Sensibilidad a modulación de amplitud, operador ${index + 1}`}
      value={operator.amplitudeModSens}
      min={0}
      max={3}
      defaultValue={defaults.amplitudeModSens}
      onchange={(value) => onKnobChange(['amplitudeModSens'], value)}
    />
  </fieldset>
</section>

<style>
  .operator-panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    border: 1px solid #cbd5e0;
    border-radius: 4px;
    padding: 0.5rem;
  }

  .operator-panel h3 {
    margin: 0;
    font-size: 1rem;
  }

  fieldset {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    border: 1px solid #e2e8f0;
    border-radius: 4px;
  }

  .stage {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    border: 1px solid #e2e8f0;
    border-radius: 4px;
    padding: 0.25rem;
  }

  label {
    display: flex;
    flex-direction: column;
    font-size: 0.8rem;
    gap: 0.15rem;
  }
</style>
