import { createDefaultPatch, OPERATOR_COUNT, validatePatch, type Patch } from '@fm/core';
import { createEngine, gainToOutputLevel, outputLevelToGain, type Engine, type EngineMetrics } from '@fm/engine';
import { GainSmootherBank } from './gain-smoother';
import type { HostToWorkletMessage } from './messages';
import { setPatchParam, type PatchParamValue } from './patch-param';

export interface FmWorkletCoreOptions {
  sampleRate: number;
  blockSize?: number;
  polyphony?: number;
}

type PendingPatchMessage =
  | { kind: 'patch'; patch: Patch }
  | { kind: 'param'; path: string; value: PatchParamValue };

interface PendingNote {
  on: boolean;
  note: number;
  velocity: number;
  // Absoluto (reloj del `AudioContext`), sin resolver todavía: el bloque en
  // el que este evento va a caer recién se conoce en `process()`, no acá.
  atFrame: number | undefined;
}

function clampFrameOffset(frameOffset: number, blockSize: number): number {
  if (!Number.isInteger(frameOffset) || frameOffset < 0 || frameOffset >= blockSize) return 0;
  return frameOffset;
}

// Horizonte máximo de diferimiento, en bloques: un `atFrame` que caiga más
// allá de esto se trata como si ya le tocara a ESTE bloque en vez de quedar
// diferido para siempre. `host-message-validation.ts` exige que `atFrame` sea
// un entero finito, pero "finito" incluye valores absurdos (p.ej. `1e15`) que
// ningún llamador real (`NoteRouter.computeAtFrame` usa `context.currentTime`
// real) podría producir — sin este tope, un valor así nunca cumpliría
// `relative < blockSize` y se reencolaría en `stillPending` para siempre,
// bloqueando además (vía `blockedNotes`) cualquier evento posterior de la
// MISMA nota.
const MAX_DEFERRAL_BLOCKS = 64;

/**
 * `algorithm` reordena por completo qué operador modula a cuál — no es un
 * parámetro continuo que un filtro de un polo pueda interpolar, es un cambio
 * de topología. Aplicarlo como `param` en vivo produciría exactamente la
 * discontinuidad que RF-24 prohíbe, sin que AD-18 tenga cómo suavizarlo: un
 * cambio de topología es un reemplazo de voz (como un `patch` completo), no
 * un ajuste en vivo, y por eso sólo se acepta por esa vía.
 */
const STRUCTURAL_PARAM_PATHS = new Set(['algorithm']);

/**
 * Núcleo del host, sin ninguna dependencia de `AudioWorkletProcessor` ni de
 * globals del worklet: se puede instanciar y probar directo en Node. El
 * archivo que sí hereda de `AudioWorkletProcessor` (`fm-processor.ts`) es un
 * envoltorio delgado alrededor de esto.
 *
 * Aplica los mensajes recibidos en el límite del bloque (RT-3, AD-17): nunca
 * a mitad de un `process()`, siempre al principio del siguiente. Los cambios
 * de nivel de salida puntuales (`param` sobre `operators.N.outputLevel`) se
 * suavizan con un filtro de un polo por bloque en vez de aplicarse como
 * escalón (RF-24, AD-18); una carga de patch completo (`patch`) es un
 * reemplazo de voz, no un ajuste en vivo, y salta directo sin rampa.
 *
 * El suavizado corre en el dominio de la ganancia lineal, no en el del
 * `outputLevel` crudo: la curva de `outputLevelToGain` es logarítmica (dB
 * por paso), así que un paso parejo en el parámetro crudo cerca del tope de
 * la escala todavía puede ser un salto de varios dB — justo la
 * discontinuidad audible que RF-24 prohíbe. `gainToOutputLevel` hace el
 * camino de vuelta al `outputLevel` que el patch del motor necesita.
 */
export class FmWorkletCore {
  readonly engine: Engine;

  private logicalPatch: Patch;
  private readonly gains: GainSmootherBank;

  // `patch` y `param` viven en la MISMA cola, en el orden de llegada: si un
  // `param` llega después de un `patch` en el mismo bloque, tiene que ganar
  // sobre lo que el patch trajo (está ajustando la voz ya cargada), y si
  // llega antes, el patch siguiente lo descarta (estaba ajustando la voz
  // vieja, que ya no existe). Dos colas separadas perdían ese orden.
  private readonly pendingPatchMessages: PendingPatchMessage[] = [];
  private readonly pendingNotes: PendingNote[] = [];

  // Reloj de respaldo cuando quien llama a `process()` no conoce el frame
  // absoluto real (Node, RNF-6: el motor corre sin adaptador del navegador).
  // En el worklet real, `fm-processor.ts` pasa el `currentFrame` verdadero
  // del `AudioWorkletGlobalScope` y este contador nunca se usa.
  private fallbackBlockStartFrame = 0;

  constructor(options: FmWorkletCoreOptions) {
    this.engine = createEngine({
      sampleRate: options.sampleRate,
      blockSize: options.blockSize,
      polyphony: options.polyphony
    });

    this.logicalPatch = createDefaultPatch();
    const blockDurationSeconds = this.engine.blockSize / this.engine.sampleRate;
    this.gains = new GainSmootherBank(
      this.logicalPatch.operators.map((operator) => outputLevelToGain(operator.outputLevel)),
      blockDurationSeconds
    );
  }

  /**
   * Encola un mensaje del hilo principal. No toca el motor: eso ocurre en el
   * próximo `process()`, en el límite del bloque.
   */
  handleMessage(message: HostToWorkletMessage): void {
    switch (message.type) {
      case 'patch':
        this.pendingPatchMessages.push({ kind: 'patch', patch: message.patch });
        break;
      case 'param':
        this.pendingPatchMessages.push({ kind: 'param', path: message.path, value: message.value });
        break;
      case 'note':
        // No se resuelve a offset de bloque acá: a esta altura no se sabe
        // todavía en qué bloque va a caer (el mensaje puede llegar entre dos
        // `process()`). Se resuelve en `process()`, con el frame de arranque
        // del bloque que de verdad lo va a procesar.
        this.pendingNotes.push({
          on: message.on,
          note: message.note,
          velocity: message.velocity,
          atFrame: message.atFrame
        });
        break;
      default:
        // Mensaje de forma desconocida: se ignora en vez de arriesgar el
        // camino de audio (defensa de límite, mismo principio que §4.1).
        break;
    }
  }

  /**
   * Escribe exactamente `blockSize` muestras en `output` y devuelve las
   * métricas vigentes. `blockStartFrame` es el frame absoluto (reloj del
   * `AudioContext`) del primer sample de este bloque — en el worklet real,
   * `fm-processor.ts` pasa el `currentFrame` del `AudioWorkletGlobalScope`;
   * sin él (Node, RNF-6), se usa un contador propio que avanza `blockSize`
   * por llamada.
   */
  process(output: Float32Array, blockStartFrame?: number): EngineMetrics {
    const startFrame = blockStartFrame ?? this.fallbackBlockStartFrame;

    const patchChanged = this.applyPendingMessages();
    const enginePatch = this.buildEnginePatch(patchChanged);
    if (enginePatch !== null) {
      this.engine.setPatch(enginePatch);
    }

    // Un evento sin `atFrame` (fuente que no pudo referenciar el reloj del
    // `AudioContext`, p.ej. antes de que exista un `preview` activo) cae en
    // el frame 0 de este bloque, igual que antes de RF-22. Uno CON `atFrame`
    // se resuelve relativo a ESTE bloque, no al que estaba activo cuando se
    // armó el mensaje en el hilo principal — y si todavía no le toca a este
    // bloque (cae en uno futuro), se deja en la cola en vez de aplicarlo ya:
    // sin esto, cualquier atFrame fuera del rango [0, blockSize) del bloque
    // ACTUAL colapsaría a 0 y sonaría un bloque entero antes de tiempo.
    const stillPending: PendingNote[] = [];
    // Una nota bloqueada (diferida) no puede dejar pasar un evento SUYO más
    // nuevo por delante: si el `on` de la nota 60 todavía no le toca a este
    // bloque pero el `off` encolado después de él sí, aplicar el `off`
    // primero sería apagar una voz que ni siquiera se encendió todavía — y
    // cuando el `on` finalmente se aplique, unos bloques después, ya no
    // queda ningún `off` pendiente que lo pare: la nota queda sonando para
    // siempre. Preservar el orden de llegada por nota (no sólo el atFrame de
    // cada evento en aislado) es lo que evita eso.
    const blockedNotes = new Set<number>();
    for (const note of this.pendingNotes) {
      const relativeRaw = note.atFrame === undefined ? 0 : note.atFrame - startFrame;
      // Más allá del horizonte de diferimiento, se trata como si ya le
      // tocara a este bloque (mejor esfuerzo ahora) en vez de diferirlo para
      // siempre — ver comentario de `MAX_DEFERRAL_BLOCKS`.
      const relative = relativeRaw >= this.engine.blockSize * MAX_DEFERRAL_BLOCKS ? 0 : relativeRaw;
      const dueThisBlock = relative < this.engine.blockSize;

      if (!dueThisBlock || blockedNotes.has(note.note)) {
        stillPending.push(note);
        blockedNotes.add(note.note);
        continue;
      }

      const frameOffset = clampFrameOffset(relative, this.engine.blockSize);

      // Un ítem que falla (p.ej. la cola de eventos del motor llena, RF-22)
      // no puede dejar la cola sin vaciar: eso repetiría el mismo fallo en
      // cada bloque futuro para siempre — silencio irrecuperable sin
      // recarga, el fallo de límite que §4.1 existe para evitar.
      try {
        if (note.on) {
          this.engine.noteOn(note.note, note.velocity, frameOffset);
        } else {
          this.engine.noteOff(note.note, frameOffset);
        }
      } catch {
        // Se descarta este evento; los demás y los bloques futuros siguen.
      }
    }
    this.pendingNotes.length = 0;
    this.pendingNotes.push(...stillPending);

    this.engine.process(output);
    this.fallbackBlockStartFrame = startFrame + this.engine.blockSize;
    return this.engine.metrics();
  }

  /** Aplica los mensajes acumulados al patch lógico, en orden de llegada. Devuelve si algo cambió. */
  private applyPendingMessages(): boolean {
    let patch = this.logicalPatch;
    let sawFullPatch = false;
    let sawAnyChange = false;

    for (const message of this.pendingPatchMessages) {
      // Un mensaje que falla de forma inesperada no puede dejar la cola sin
      // vaciar (ver el mismo razonamiento en el bucle de notas de `process`):
      // se descarta y se sigue con el resto.
      try {
        if (message.kind === 'patch') {
          if (validatePatch(message.patch).valid) {
            patch = message.patch;
            sawFullPatch = true;
            sawAnyChange = true;
          }
        } else if (!STRUCTURAL_PARAM_PATHS.has(message.path)) {
          const updated = setPatchParam(patch, message.path, message.value);
          if (updated !== null && validatePatch(updated).valid) {
            patch = updated;
            sawAnyChange = true;
          }
        }
      } catch {
        // Se descarta este mensaje; los demás y los bloques futuros siguen.
      }
    }
    this.pendingPatchMessages.length = 0;

    if (!sawAnyChange) return false;

    this.logicalPatch = patch;

    for (let i = 0; i < OPERATOR_COUNT; i += 1) {
      const gain = outputLevelToGain(patch.operators[i].outputLevel);
      if (sawFullPatch) {
        this.gains.snapTo(i, gain);
      } else {
        this.gains.setTarget(i, gain);
      }
    }

    return true;
  }

  /**
   * Devuelve el patch que hay que aplicarle al motor este bloque, con la
   * ganancia por operador tomada del suavizador, o `null` si el patch
   * vigente en el motor ya es el correcto y no hace falta reafinar voces.
   */
  private buildEnginePatch(patchChanged: boolean): Patch | null {
    const wasRamping = this.gains.anyUnsettled();
    if (!patchChanged && !wasRamping) return null;

    this.gains.stepAll();

    const operators = this.logicalPatch.operators.map((operator, i) => ({
      ...operator,
      outputLevel: gainToOutputLevel(this.gains.valueOf(i))
    })) as Patch['operators'];

    return { ...this.logicalPatch, operators };
  }
}
