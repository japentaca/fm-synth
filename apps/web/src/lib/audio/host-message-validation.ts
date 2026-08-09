import type { HostToWorkletMessage } from './messages';

/**
 * Valida la forma completa del mensaje, no sólo `type`: es el límite real
 * entre lo que llega por `postMessage` —potencialmente cualquier cosa— y lo
 * que el motor puede recibir. Un `param` con `path` no-string o `value` no
 * numérico, colado más allá de un chequeo superficial, corrompería la cola
 * de mensajes pendientes de `FmWorkletCore` de forma permanente (§4.1). Sin
 * dependencia del `AudioWorkletGlobalScope` (a diferencia de
 * `fm-processor.ts`, que sí la tiene): testeable directo en Node.
 */
export function isHostToWorkletMessage(value: unknown): value is HostToWorkletMessage {
  if (typeof value !== 'object' || value === null || !('type' in value)) return false;

  switch (value.type) {
    case 'patch':
      return 'patch' in value && typeof value.patch === 'object' && value.patch !== null;
    case 'param':
      return (
        'path' in value &&
        typeof value.path === 'string' &&
        'value' in value &&
        typeof value.value === 'number'
      );
    case 'note':
      // `note`/`velocity` no finitos (NaN/Infinity) no tienen ninguna barrera
      // aguas abajo — a diferencia de `patch`/`param`, que `validatePatch`
      // rechaza — y llegan intactos hasta `noteToFrequency` en el motor,
      // donde contaminan con NaN el buffer de salida MEZCLADO de todas las
      // voces activas mientras esa voz esté sonando: exactamente el
      // "silencio irrecuperable sin recarga" que este límite existe para
      // evitar. `atFrame` es opcional, pero SI viene tiene que ser un entero
      // finito (no sólo finito): un `Infinity` deja el evento reencolándose
      // para siempre en `FmWorkletCore.process` (nunca `relative <
      // blockSize`) — cola sin límite y, si es un `noteOff`, una nota que
      // nunca se libera; un no-finito o no-entero colapsa en cambio
      // silenciosamente a offset 0 vía `clampFrameOffset` en vez de sonar
      // cerca de la muestra pedida.
      return (
        'on' in value &&
        typeof value.on === 'boolean' &&
        'note' in value &&
        typeof value.note === 'number' &&
        Number.isFinite(value.note) &&
        'velocity' in value &&
        typeof value.velocity === 'number' &&
        Number.isFinite(value.velocity) &&
        (!('atFrame' in value) ||
          value.atFrame === undefined ||
          (typeof value.atFrame === 'number' && Number.isInteger(value.atFrame)))
      );
    default:
      return false;
  }
}
