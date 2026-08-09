<script lang="ts">
  import type { Curve, Operator } from '@fm/core';
  import EnvelopeGraph from './EnvelopeGraph.svelte';

  /**
   * Panel de edición de un operador (RF-26): expone RF-3 a RF-9 y RF-14 a
   * RF-17. Nunca guarda copia propia de ningún valor — lee todo de `operator`
   * (una hoja del store autoritativo, RF-30) y emite intención de cambio por
   * `onparamchange` con el path con puntos que espera `PatchStore.setParam`
   * (AD-20), igual que `AlgorithmPicker`. Recargar el store desde un preset
   * reemplaza `operator` entero y el panel se redibuja solo, sin estado
   * local que pueda quedar desincronizado.
   */
  interface Props {
    operator: Operator;
    index: number;
    onparamchange: (path: string, value: number | string | boolean) => void;
  }

  let { operator, index, onparamchange }: Props = $props();

  const CURVES: readonly Curve[] = ['lin-', 'exp-', 'exp+', 'lin+'];
  const STAGES = [0, 1, 2, 3] as const;

  function path(...segments: (string | number)[]): string {
    return ['operators', index, ...segments].join('.');
  }

  function onNumberInput(segments: (string | number)[], event: Event): void {
    const target = event.currentTarget as HTMLInputElement;
    const value = Number(target.value);
    if (Number.isFinite(value)) onparamchange(path(...segments), value);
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
    <label>
      Grueso
      <input
        type="number"
        min="0"
        max="31"
        step="1"
        value={operator.coarse}
        oninput={(event) => onNumberInput(['coarse'], event)}
      />
    </label>
    <label>
      Fino
      <input
        type="number"
        min="0"
        max="99"
        step="1"
        value={operator.fine}
        oninput={(event) => onNumberInput(['fine'], event)}
      />
    </label>
    <label>
      Desafinado
      <input
        type="number"
        min="-7"
        max="7"
        step="1"
        value={operator.detune}
        oninput={(event) => onNumberInput(['detune'], event)}
      />
    </label>
  </fieldset>

  <fieldset>
    <legend>Nivel</legend>
    <label>
      Nivel de salida
      <input
        type="number"
        min="0"
        max="99"
        step="1"
        value={operator.outputLevel}
        oninput={(event) => onNumberInput(['outputLevel'], event)}
      />
    </label>
  </fieldset>

  <fieldset>
    <legend>Envolvente</legend>
    <EnvelopeGraph envelope={operator.envelope} {index} {onparamchange} />
    {#each STAGES as stage (stage)}
      <div class="stage">
        <span>Etapa {stage + 1}</span>
        <label>
          Velocidad
          <input
            type="number"
            min="0"
            max="99"
            step="1"
            value={operator.envelope.rates[stage]}
            oninput={(event) => onNumberInput(['envelope', 'rates', stage], event)}
          />
        </label>
        <label>
          Nivel
          <input
            type="number"
            min="0"
            max="99"
            step="1"
            value={operator.envelope.levels[stage]}
            oninput={(event) => onNumberInput(['envelope', 'levels', stage], event)}
          />
        </label>
      </div>
    {/each}
  </fieldset>

  <fieldset>
    <legend>Escalado por tecla</legend>
    <label>
      Punto de quiebre
      <input
        type="number"
        min="0"
        max="127"
        step="1"
        value={operator.levelScaling.breakpoint}
        oninput={(event) => onNumberInput(['levelScaling', 'breakpoint'], event)}
      />
    </label>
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
    <label>
      Profundidad izquierda
      <input
        type="number"
        min="0"
        max="99"
        step="1"
        value={operator.levelScaling.leftDepth}
        oninput={(event) => onNumberInput(['levelScaling', 'leftDepth'], event)}
      />
    </label>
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
    <label>
      Profundidad derecha
      <input
        type="number"
        min="0"
        max="99"
        step="1"
        value={operator.levelScaling.rightDepth}
        oninput={(event) => onNumberInput(['levelScaling', 'rightDepth'], event)}
      />
    </label>
  </fieldset>

  <fieldset>
    <legend>Sensibilidad</legend>
    <label>
      Escalado de velocidad por tecla
      <input
        type="number"
        min="0"
        max="7"
        step="1"
        value={operator.rateScaling}
        oninput={(event) => onNumberInput(['rateScaling'], event)}
      />
    </label>
    <label>
      Sensibilidad a velocidad de pulsación
      <input
        type="number"
        min="0"
        max="7"
        step="1"
        value={operator.velocitySens}
        oninput={(event) => onNumberInput(['velocitySens'], event)}
      />
    </label>
    <label>
      Sensibilidad a modulación de amplitud
      <input
        type="number"
        min="0"
        max="3"
        step="1"
        value={operator.amplitudeModSens}
        oninput={(event) => onNumberInput(['amplitudeModSens'], event)}
      />
    </label>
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

  input[type='number'] {
    width: 4rem;
  }
</style>
