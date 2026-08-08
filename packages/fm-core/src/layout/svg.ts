/**
 * Serializador de una `AlgorithmScene` a una cadena SVG — RT-5, AD-2.
 *
 * Cadena de texto armada con concatenación, sin `document.createElementNS` ni
 * ninguna otra API del DOM: es lo que permite que el mismo código emita el
 * SVG tanto en el render de servidor como en el cliente del editor (RT-5).
 * `scripts/check-isolation.ts` verifica que fm-core no importe el navegador;
 * el arnés de paridad de `apps/web/test-browser` verifica que la cadena que
 * produce esta función sea, byte a byte, la misma dentro y fuera del
 * navegador.
 */

import { FEEDBACK_LOOP_RISE, NODE_RADIUS, type AlgorithmScene } from './scene';

const CARRIER_FILL = '#2b6cb0';
const MODULATOR_FILL = '#ffffff';
const STROKE = '#1a202c';
const LABEL_FILL_ON_CARRIER = '#ffffff';
const LABEL_FILL_ON_MODULATOR = '#1a202c';

function nodeById(scene: AlgorithmScene, operator: number) {
  const node = scene.nodes.find((n) => n.operator === operator);
  if (node === undefined) {
    throw new RangeError(`renderAlgorithmSceneToSvg: la escena no tiene un nodo para el operador ${operator}`);
  }
  return node;
}

/** Extremos de la arista acortados al borde de cada círculo, para que la punta de flecha quede visible. */
function edgeSegment(from: { x: number; y: number }, to: { x: number; y: number }) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
  const ux = dx / length;
  const uy = dy / length;
  return {
    x1: from.x + ux * NODE_RADIUS,
    y1: from.y + uy * NODE_RADIUS,
    x2: to.x - ux * NODE_RADIUS,
    y2: to.y - uy * NODE_RADIUS
  };
}

/** Lazo de realimentación (RF-13): un arco que sale y vuelve a la parte superior del nodo. */
function feedbackLoopPath(x: number, y: number): string {
  const startX = x - NODE_RADIUS * 0.6;
  const startY = y - NODE_RADIUS * 0.85;
  const endX = x + NODE_RADIUS * 0.6;
  const endY = y - NODE_RADIUS * 0.85;
  const controlY = y - FEEDBACK_LOOP_RISE;
  return `M ${startX} ${startY} C ${startX} ${controlY}, ${endX} ${controlY}, ${endX} ${endY}`;
}

/** Serializa una escena a una cadena SVG completa y autocontenida. */
export function renderAlgorithmSceneToSvg(scene: AlgorithmScene): string {
  const arrowId = `algo-${scene.algorithmNumber}-arrow`;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${scene.width} ${scene.height}" width="${scene.width}" height="${scene.height}" role="img" aria-label="Topología ${scene.algorithmNumber}">`
  );
  parts.push(`<title>Topología ${scene.algorithmNumber}</title>`);
  parts.push('<defs>');
  parts.push(
    `<marker id="${arrowId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">` +
      `<path d="M0 0 L10 5 L0 10 z" fill="${STROKE}" /></marker>`
  );
  parts.push('</defs>');

  parts.push(`<g fill="none" stroke="${STROKE}" stroke-width="1.5">`);
  for (const edge of scene.edges) {
    const from = nodeById(scene, edge.from);
    const to = nodeById(scene, edge.to);
    const { x1, y1, x2, y2 } = edgeSegment(from, to);
    parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-end="url(#${arrowId})" />`);
  }
  parts.push('</g>');

  parts.push(`<g stroke="${STROKE}" stroke-width="1.5">`);
  for (const node of scene.nodes) {
    if (!node.isFeedback) continue;
    parts.push(
      `<path d="${feedbackLoopPath(node.x, node.y)}" fill="none" marker-end="url(#${arrowId})" data-feedback-loop="true" />`
    );
  }
  parts.push('</g>');

  parts.push('<g font-family="sans-serif" font-size="12" text-anchor="middle">');
  for (const node of scene.nodes) {
    const fill = node.isCarrier ? CARRIER_FILL : MODULATOR_FILL;
    const labelFill = node.isCarrier ? LABEL_FILL_ON_CARRIER : LABEL_FILL_ON_MODULATOR;
    parts.push(
      `<g transform="translate(${node.x}, ${node.y})">` +
        `<circle r="${NODE_RADIUS}" fill="${fill}" stroke="${STROKE}" stroke-width="1.5" />` +
        `<text x="0" y="0" dy="0.35em" fill="${labelFill}">${node.label}</text>` +
        `</g>`
    );
  }
  parts.push('</g>');

  parts.push('</svg>');
  return parts.join('');
}
