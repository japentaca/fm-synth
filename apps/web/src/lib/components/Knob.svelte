<script lang="ts">
  /**
   * Control rotatorio genérico (RF-29): arrastre vertical para cambiar el
   * valor (paso normal bajo puntero, paso fino con Shift), las mismas dos
   * velocidades por teclado con las flechas (paso normal / Shift+flecha para
   * el paso fino), y retorno al valor por defecto por doble activación —
   * doble clic con el puntero, doble Enter/Espacio con el teclado, dentro de
   * la misma ventana de tiempo que separa un doble clic de dos clics
   * sueltos. Sin estado propio del valor: lee `value` de la prop (una hoja
   * del store autoritativo, RF-30) y emite la intención de cambio por
   * `onchange`, igual que el resto de los controles del editor.
   */
  interface Props {
    label: string;
    value: number;
    min: number;
    max: number;
    defaultValue: number;
    step?: number;
    onchange: (value: number) => void;
  }

  let { label, value, min, max, defaultValue, step = 1, onchange }: Props = $props();

  /** Sensibilidad del arrastre: píxeles verticales por paso, normal y fino (Shift). */
  const COARSE_PIXELS_PER_STEP = 3;
  const FINE_PIXELS_PER_STEP = 30;

  /**
   * Paso normal de flecha: una fracción del rango, para poder recorrerlo
   * sin cientos de pulsaciones. Shift+flecha usa siempre `step` (el paso
   * fino) — ver `onKeyDown`.
   */
  const coarseKeyStep = $derived(Math.max(step, Math.round((max - min) / 20 / step) * step));

  const ANGLE_MIN = -135;
  const ANGLE_MAX = 135;

  let dragging: { pointerId: number; startY: number; startValue: number; fine: boolean } | null =
    $state(null);
  // `-Infinity`, no `0`: con `0`, cualquier PRIMERA activación dentro de los
  // primeros 400ms desde que cargó la página (performance.now() arranca en
  // 0 ahí) se leería como si fuera la segunda de una doble activación y
  // resetearía el valor sin que el usuario haya activado el control dos veces.
  let lastActivation = -Infinity;
  const DOUBLE_ACTIVATION_MS = 400;

  function clamp(v: number): number {
    return Math.min(max, Math.max(min, v));
  }

  const angle = $derived.by(() => {
    const fraction = max === min ? 0 : (clamp(value) - min) / (max - min);
    return ANGLE_MIN + fraction * (ANGLE_MAX - ANGLE_MIN);
  });

  function resetToDefault(): void {
    onchange(clamp(defaultValue));
  }

  /** Doble activación (RF-29): dos activaciones seguidas dentro de la ventana cuentan como una, no como dos pasos. */
  function registerActivation(): void {
    const now = performance.now();
    if (now - lastActivation <= DOUBLE_ACTIVATION_MS) {
      lastActivation = -Infinity;
      resetToDefault();
    } else {
      lastActivation = now;
    }
  }

  function onPointerDown(event: PointerEvent): void {
    // Sólo el botón primario arrastra: `button` es 0 tanto para el botón
    // izquierdo del mouse como para el contacto primario de puntero táctil o
    // lápiz (spec de Pointer Events), así que este chequeo no afecta esas
    // fuentes. Sin él, arrastrar con el botón derecho o del medio también
    // movería el valor — por ejemplo, un clic derecho para abrir el menú
    // contextual del sistema que arrastra un poco antes de soltar cambiaría
    // el parámetro de refilón.
    if (event.button !== 0) return;
    // Ignora un segundo puntero mientras el primero ya está arrastrando: sin
    // este guard, un segundo dedo tocando el mismo knob (multitouch)
    // reemplaza `dragging` y el primero deja de mover el valor pese a seguir
    // apoyado y en movimiento.
    if (dragging !== null) return;
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    dragging = { pointerId: event.pointerId, startY: event.clientY, startValue: value, fine: event.shiftKey };
  }

  function onPointerMove(event: PointerEvent): void {
    if (dragging === null || event.pointerId !== dragging.pointerId) return;
    if (event.shiftKey !== dragging.fine) {
      // Re-ancla el origen del arrastre al valor y la posición ACTUALES:
      // soltar/apretar Shift a mitad de gesto sólo debe cambiar la
      // sensibilidad de ahí en más. Sin este re-anclaje, `deltaY` sigue
      // midiéndose desde el punto donde arrancó el arrastre pero con un
      // `pixelsPerStep` distinto, y el valor pega un salto (hacia adelante o
      // atrás) en el mismo instante en que cambia el modificador, no un
      // cambio suave de velocidad.
      dragging = { pointerId: dragging.pointerId, startY: event.clientY, startValue: value, fine: event.shiftKey };
    }
    const deltaY = dragging.startY - event.clientY;
    const pixelsPerStep = dragging.fine ? FINE_PIXELS_PER_STEP : COARSE_PIXELS_PER_STEP;
    const steps = Math.round(deltaY / pixelsPerStep);
    onchange(clamp(dragging.startValue + steps * step));
  }

  function onPointerUp(event: PointerEvent): void {
    if (dragging === null || event.pointerId !== dragging.pointerId) return;
    (event.currentTarget as Element).releasePointerCapture(event.pointerId);
    dragging = null;
  }

  function onDoubleClick(): void {
    resetToDefault();
  }

  function onKeyDown(event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        onchange(clamp(value + (event.shiftKey ? step : coarseKeyStep)));
        event.preventDefault();
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        onchange(clamp(value - (event.shiftKey ? step : coarseKeyStep)));
        event.preventDefault();
        break;
      case 'Home':
        onchange(min);
        event.preventDefault();
        break;
      case 'End':
        onchange(max);
        event.preventDefault();
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        // Sin este guard, mantener Enter/Espacio apretado dispara `keydown`
        // repetidos por auto-repetición del sistema operativo a una cadencia
        // muy por debajo de `DOUBLE_ACTIVATION_MS`: la segunda repetición ya
        // caería dentro de la ventana y resetearía el valor sin que el
        // usuario haya soltado y vuelto a apretar nada.
        if (event.repeat) break;
        registerActivation();
        break;
    }
  }
</script>

<div class="knob">
  <span class="knob-label">{label}</span>
  <div
    class="knob-dial"
    tabindex="0"
    role="slider"
    aria-label={label}
    aria-valuemin={min}
    aria-valuemax={max}
    aria-valuenow={value}
    aria-valuetext={String(value)}
    style={`--angle: ${angle}deg`}
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={onPointerUp}
    onpointercancel={onPointerUp}
    ondblclick={onDoubleClick}
    onkeydown={onKeyDown}
  >
    <div class="knob-indicator"></div>
  </div>
  <span class="knob-value">{value}</span>
</div>

<style>
  .knob {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.15rem;
    touch-action: none;
  }

  .knob-label {
    font-size: 0.7rem;
    text-align: center;
  }

  .knob-dial {
    position: relative;
    width: 2rem;
    height: 2rem;
    border-radius: 50%;
    background: #edf2f7;
    border: 1px solid #cbd5e0;
    cursor: ns-resize;
  }

  .knob-dial:focus-visible {
    outline: 2px solid #2b6cb0;
    outline-offset: 1px;
  }

  .knob-indicator {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 2px;
    height: 45%;
    background: #1a202c;
    transform-origin: top center;
    transform: translateX(-50%) rotate(var(--angle));
  }

  .knob-value {
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
  }
</style>
