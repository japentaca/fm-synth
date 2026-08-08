# Instrucciones de agente — fm-synth

## Qué es este proyecto

Sintetizador FM de 6 operadores compatible en arquitectura y sonido con la familia
Yamaha DX7, ejecutable íntegramente en el navegador, con editor gráfico de patches y
biblioteca de presets con persistencia en servidor.

La especificación completa está en [`SPEC-fm-synth.md`](SPEC-fm-synth.md). **Es la fuente
de verdad del producto.** Todo item de backlog referencia sus RF/RNF/RT en `source_ref`.

El sistema tiene tres partes separables, y esa separación es un requisito, no una
sugerencia:

| Parte | Qué es | Restricción dura |
|---|---|---|
| **Motor** | DSP puro | No depende de Svelte, del DOM ni del framework. Ejecutable en Node sin adaptadores (RNF-6). |
| **Editor** | Cliente | No admite render de servidor: depende de API de audio del navegador (RT-4). |
| **Biblioteca** | Render de servidor | Funciona sin JavaScript en el cliente (RF-34). |

## APTS es la fuente de verdad operacional

El backlog, las tareas activas, los bloqueos y los registros técnicos viven en APTS
(`https://apts.informaticos.ar/mcp`), no en archivos locales. No crear listas de tareas
paralelas en el repo.

- **Project URL**: `https://github.com/japentaca/fm-synth`
- Credenciales en `.env` (fuera de control de versiones). Nunca hardcodearlas.

### Arranque — usar el lanzador, no el comando pelado

```
./scripts/with-env.ps1 claude --dangerously-skip-permissions   # PowerShell
./scripts/with-env.sh   opencode                               # sh / Git Bash
```

Los flags se pasan verbatim al comando: el lanzador no consume ninguno.

**Ningún runtime carga `.env` por su cuenta.** `.mcp.json` (Claude Code, `${VAR}`) y
`opencode.json` (OpenCode, `{env:VAR}`) expanden contra el *entorno del proceso*; si las
variables no están ahí, el servidor recibe el literal `${APTS_API_KEY}` y responde
`403 Invalid API Key`. El lanzador carga `.env` y ejecuta lo que le pases — es el punto
único, agnóstico del runtime.

Los valores en `.env` van entrecomillados: sin comillas, `APTS_AGENT_NAME=Claude Code` se
parsea en `sh` como asignación más comando.

En Claude Code, además, un `.mcp.json` de proyecto requiere aprobación explícita; acá está
concedida vía `enableAllProjectMcpServers` en `.claude/settings.local.json`.

### Ciclo de trabajo

1. `apts_next` para obtener el próximo item listo. Para orientación puntual,
   `read_project_context`; para el loop de ejecución preferir `apts_next` /
   `apts_workflow_step`.
2. `register_task` con el `backlog_item_id`. Si ya hay una tarea activa para ese item
   (`todo`, `in_progress`, `stalled`), APTS la retoma en vez de duplicarla.
3. Implementar, probar y commitear.
4. `log_agent_progress` y `heartbeat` durante la ejecución; `report_blocker` ante un
   bloqueo real.
5. `update_task_status` al cerrar.

Ante un bug, usar `search_similar_bug_reports` antes de crear un item nuevo, y confirmar
con el usuario antes de crearlo.

### Respaldo local

`.apts/agent-resilience-log.jsonl` es el respaldo local del rastro de ejecución.
**Nunca escribir credenciales en ese archivo.**

## Reglas técnicas que no se negocian

Están en el SPEC, pero se repiten acá porque son las que se violan por inercia:

- **Modulación de fase, no de frecuencia lineal** (RF-2). La FM lineal desvía la afinación
  bajo envolventes profundas y no reproduce el timbre de referencia.
- **El motor corre en un `AudioWorkletProcessor`** (RT-1). El grafo de nodos nativos de Web
  Audio no es una implementación admisible: impone un retardo mínimo de un bloque en
  cualquier ciclo, lo que hace irrealizable la realimentación de una muestra (RF-13).
- **Una sola instancia de worklet** con asignación interna de voces (RT-2). No un worklet
  por voz.
- **El promediado de las dos últimas salidas en el lazo de realimentación es funcional**
  (RF-13), no cosmético: acota el lazo a profundidades altas y define el carácter del
  operador realimentado.
- **El camino de audio no reserva memoria** ni depende del recolector de basura (RNF-4).
  Todos los buffers, voces y estructuras auxiliares se reservan en la inicialización.
- **Una única representación autoritativa del patch** (RF-30). La interfaz y el motor no
  mantienen copias independientes que puedan divergir.
- **Validación del patch en el límite del servidor, obligatoria** (§4.1). Un patch inválido
  que alcance el motor produce valores no numéricos y silencio irrecuperable sin recarga.
- **El layout de los diagramas de topología es compartido** entre servidor y cliente, y por
  lo tanto independiente del DOM (RT-5).
- **El despliegue requiere proceso persistente con acceso a sistema de archivos** (RT-6).
  Los entornos sin estado no son compatibles con el almacenamiento especificado.

## Verificación

Los criterios de aceptación del SPEC §7 son la condición de cierre. En particular:

1. La verificación de Bessel (RNF-1) pasa con resultados idénticos ejecutando el motor
   fuera del navegador y dentro del worklet.
2. Las 32 topologías con todos los operadores al máximo satisfacen RNF-2.
3. Un banco SysEx de referencia importa completo y sus 32 voces satisfacen RNF-2.
4. Una envolvente interrumpida por note-off en cualquier etapa no presenta saltos
   superiores a 0.1 entre muestras consecutivas.
5. Los tiempos de ataque son monótonos respecto del parámetro de velocidad de etapa.
6. Un intento de importar en el motor código dependiente del navegador o del framework
   falla la verificación de RNF-6.
7. Un patch que no satisface el esquema es rechazado en el límite del servidor.
