# Especificación — Sintetizador FM de 6 operadores con editor web

## 1. Resumen

Sintetizador de modulación de fase de 6 operadores, compatible en arquitectura y sonido
con la familia Yamaha DX7, ejecutable íntegramente en el navegador. Incluye un editor
gráfico de patches y una biblioteca de presets con persistencia en servidor.

El sistema tiene tres partes separables:

- **Motor de síntesis** — DSP puro, sin dependencias del entorno de ejecución.
- **Editor** — aplicación cliente que edita patches y los escucha en tiempo real.
- **Biblioteca** — aplicación con render de servidor que almacena, busca y comparte patches.

## 2. Alcance

**Dentro:** síntesis FM/PM, edición de patches, reproducción polifónica, entrada MIDI,
almacenamiento y búsqueda de presets, importación de bancos SysEx del DX7.

**Fuera:** secuenciador, grabación de audio, efectos de tiempo (reverb, chorus, delay),
automatización, cuentas de usuario y permisos, exportación a SysEx, colaboración en
tiempo real.

---

## 3. Requisitos funcionales

### 3.1 Operador

**RF-1.** El sistema implementa 6 operadores idénticos. Cada operador es un oscilador
sinusoidal con una envolvente de amplitud propia.

**RF-2.** La modulación entre operadores es **modulación de fase**: la señal del modulador
se suma al índice de fase del portador antes de la lectura de la forma de onda. No se
admite modulación de frecuencia lineal, que produce desviación de afinación bajo
envolventes profundas y no reproduce el timbre de referencia.

**RF-3.** Cada operador opera en uno de dos modos de frecuencia:

| Modo | Comportamiento | Rango |
|---|---|---|
| `ratio` | Múltiplo de la frecuencia de la nota | 0.50 – 61.69, en pasos gruesos (0–31) y finos (0–99) |
| `fixed` | Frecuencia absoluta, independiente de la nota | ~1 Hz – 9.772 kHz, escala logarítmica de 4 décadas |

En modo `ratio` el paso grueso 0 vale 0.5 y el resto es el entero correspondiente. El paso
fino es **multiplicativo sobre el grueso**, no una centésima absoluta: el múltiplo efectivo
es `grueso × (1 + fino/100)`. Con grueso 2 y fino 50 el múltiplo es 3.00, no 2.50; el
máximo es 31 × 1.99 = 61.69. Es el comportamiento del instrumento de referencia, y de él
depende el timbre de los bancos SysEx importados: una lectura aditiva del paso fino
desafina todo patch con `fino ≠ 0` y `grueso ≥ 2`.

**RF-4.** Cada operador admite un desafinado (`detune`) de −7 a +7 pasos, con una
desviación del orden de pocos cents por paso.

**RF-5.** Cada operador tiene un nivel de salida de 0 a 99, mapeado a ganancia mediante
una curva no lineal en dB.

### 3.2 Envolvente

**RF-6.** Cada operador tiene una envolvente de **4 etapas rate/level**. Cada etapa define
una velocidad (0–99) y un nivel objetivo (0–99). El nivel corriente avanza hacia el
objetivo de la etapa activa; al alcanzarlo, la envolvente pasa a la siguiente.

**RF-7.** La etapa 3 sostiene indefinidamente mientras la nota esté pulsada. El note-off
transfiere el control a la etapa 4 desde el nivel corriente, cualquiera sea.

**RF-8.** La envolvente puede ser ascendente en cualquier etapa, incluida la de release.
Un nivel 4 superior al nivel 3 produce una envolvente que crece al soltar la tecla; es un
comportamiento válido y esperado.

**RF-9.** La interrupción de una etapa por note-off no produce discontinuidad en la señal.

**RF-10.** El sistema provee una envolvente de tono adicional, global a la voz, con la
misma estructura de 4 etapas, bipolar respecto del centro.

### 3.3 Topologías

**RF-11.** El sistema implementa las 32 topologías de interconexión de operadores del
DX7. Cada topología define, para cada operador, sus moduladores, si es portador, y la
posición del lazo de realimentación.

**RF-12.** Exactamente un operador por topología admite realimentación, con profundidad de
0 a 7.

**RF-13.** El lazo de realimentación tiene un retardo de **una muestra**, y realimenta el
promedio de las dos últimas salidas del operador. El promediado es funcional, no
cosmético: acota el lazo a profundidades altas y determina el carácter ruidoso
característico del operador realimentado.

### 3.4 Escalado y sensibilidad

**RF-14.** *Escalado de nivel por tecla.* Cada operador define un punto de quiebre en el
teclado y, a cada lado, una curva (lineal o exponencial, positiva o negativa) y una
profundidad de 0 a 99. El nivel efectivo del operador varía con la nota según esa función.

**RF-15.** *Escalado de velocidad por tecla.* Cada operador define un factor de 0 a 7 que
acelera su envolvente en las notas agudas.

**RF-16.** *Sensibilidad a la velocidad de pulsación.* Cada operador define un factor de 0
a 7 que vincula la velocidad MIDI a su nivel de salida.

**RF-17.** *Sensibilidad a la modulación de amplitud.* Cada operador define un factor de 0
a 3 que determina cuánto lo afecta el LFO.

### 3.5 Modulación global

**RF-18.** El sistema provee un LFO por voz con formas triangular, diente ascendente,
diente descendente, cuadrada, senoidal y sample & hold; velocidad y retardo de 0 a 99; y
profundidades independientes de modulación de tono y de amplitud.

**RF-19.** El LFO puede sincronizarse al inicio de nota o correr libre.

**RF-20.** La sensibilidad a la modulación de tono es global a la voz, de 0 a 7.

### 3.6 Reproducción

**RF-21.** Polifonía de 16 voces, configurable. La asignación de voces roba primero la voz
más antigua en fase de release; si no hay ninguna, la más antigua sonando.

**RF-22.** Los eventos de nota se disparan con precisión de muestra dentro del bloque de
proceso, no alineados al inicio del bloque.

**RF-23.** El sistema acepta entrada MIDI por Web MIDI API cuando el navegador la expone,
y entrada por teclado en pantalla y teclado físico de la computadora en todos los casos.

**RF-24.** Un cambio de parámetro durante la reproducción no produce clicks ni
discontinuidades audibles.

### 3.7 Editor

**RF-25.** El editor presenta las 32 topologías como diagramas de grafo seleccionables,
generados a partir de la definición de datos de las topologías.

**RF-26.** El editor presenta un panel por operador con todos los parámetros de RF-3 a
RF-9 y RF-14 a RF-17.

**RF-27.** El editor presenta un editor gráfico de envolvente con cuatro puntos de
quiebre manipulables directamente, sobre un eje de tiempo logarítmico. La curva mostrada
es la que genera el motor, no una aproximación.

**RF-28.** El editor presenta un analizador de espectro en tiempo real de la salida.

**RF-29.** Todo control es operable por teclado además de por puntero. Los controles
rotatorios responden a arrastre vertical, con ajuste fino bajo modificador y retorno al
valor por defecto por doble activación.

**RF-30.** El estado del patch tiene una única representación autoritativa. La interfaz y
el motor no mantienen copias independientes que puedan divergir.

### 3.8 Biblioteca

**RF-31.** Un patch puede guardarse, renombrarse, duplicarse y eliminarse.

**RF-32.** Los patches se listan filtrados por topología y se buscan por texto sobre
nombre y etiquetas.

**RF-33.** Cada patch tiene una URL propia estable que muestra su metadata y el diagrama
de su topología, y desde la que puede abrirse en el editor.

**RF-34.** Las operaciones de la biblioteca funcionan sin JavaScript en el cliente. El
editor no.

### 3.9 Importación

**RF-35.** El sistema importa archivos SysEx de banco del DX7 (32 voces, 128 bytes
empaquetados por voz) y los convierte a su representación de patch, resolviendo el
empaquetado de campos múltiples por byte.

---

## 4. Modelo de datos

### 4.1 Patch

```ts
type Curve = 'lin-' | 'exp-' | 'exp+' | 'lin+';

interface Operator {
  enabled: boolean;
  mode: 'ratio' | 'fixed';
  coarse: number;        // 0..31
  fine: number;          // 0..99
  detune: number;        // -7..7
  outputLevel: number;   // 0..99
  envelope: {
    rates: [number, number, number, number];   // 0..99
    levels: [number, number, number, number];  // 0..99
  };
  levelScaling: {
    breakpoint: number;  // nota MIDI
    leftCurve: Curve;  leftDepth: number;   // 0..99
    rightCurve: Curve; rightDepth: number;  // 0..99
  };
  rateScaling: number;      // 0..7
  velocitySens: number;     // 0..7
  amplitudeModSens: number; // 0..3
}

interface Patch {
  version: 1;
  name: string;
  algorithm: number;   // 1..32
  feedback: number;    // 0..7
  transpose: number;   // semitonos
  oscillatorSync: boolean;
  pitchEnvelope: {
    rates: [number, number, number, number];
    levels: [number, number, number, number];
  };
  lfo: {
    speed: number; delay: number;          // 0..99
    pitchModDepth: number;                 // 0..99
    amplitudeModDepth: number;             // 0..99
    wave: 'triangle' | 'saw-down' | 'saw-up' | 'square' | 'sine' | 'sample-hold';
    sync: boolean;
    pitchModSens: number;                  // 0..7
  };
  operators: [Operator, Operator, Operator, Operator, Operator, Operator];
}
```

El patch tiene un esquema de validación único, aplicado tanto en el cliente como en el
servidor. Un patch inválido que alcance el motor produce valores no numéricos y silencio
irrecuperable sin recarga; la validación en el límite del servidor es obligatoria, no
defensiva.

### 4.2 Almacenamiento

```sql
CREATE TABLE presets (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  author      TEXT,
  algorithm   INTEGER NOT NULL,   -- desnormalizado desde data, para filtrado
  data        TEXT NOT NULL,      -- Patch serializado
  tags        TEXT,
  is_public   INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE INDEX idx_presets_algorithm ON presets(algorithm);
CREATE INDEX idx_presets_updated   ON presets(updated_at DESC);

CREATE VIRTUAL TABLE presets_fts USING fts5(
  name, tags, content=presets, content_rowid=rowid
);
```

Base SQLite en modo WAL, con claves foráneas activas.

### 4.3 Superficie HTTP

| Ruta | Render | Contenido |
|---|---|---|
| `/` | servidor | Presets públicos recientes |
| `/browse` | servidor | Listado con filtro por topología y búsqueda |
| `/p/[id]` | servidor | Ficha del preset, diagrama de topología en SVG |
| `/edit` | cliente | Editor |
| `/api/presets` | — | `GET` listar · `POST` crear |
| `/api/presets/[id]` | — | `GET` · `PUT` · `DELETE` |

Las mutaciones originadas en la biblioteca usan envío de formulario; la API existe para
el consumo del editor.

---

## 5. Requisitos no funcionales

**RNF-1. Corrección espectral.** Para una configuración de dos operadores con portador de
frecuencia `fc`, modulador `fm` e índice de modulación `I`, el espectro de salida presenta
componentes en `fc ± n·fm` con amplitud `|J_n(I)|`, donde `J_n` es la función de Bessel de
primera especie. La desviación admisible es de ±0.5 dB en las primeras seis bandas
laterales, para `I` entre 0.5 y 5.

**RNF-2. Estabilidad numérica.** Ninguna combinación de parámetros válidos produce valores
no numéricos ni excursión superior a ±4.0 en la salida de una voz.

**RNF-3. Precisión de fase.** La acumulación de fase no se degrada en notas sostenidas de
duración arbitraria.

**RNF-4. Determinismo del camino de audio.** El proceso de audio no reserva memoria ni
depende de la recolección de basura. Todos los buffers, voces y estructuras auxiliares se
reservan en la inicialización.

**RNF-5. Rendimiento.** 16 voces con los 6 operadores activos consumen menos del 40% de un
núcleo en hardware portátil contemporáneo. El sistema expone la medición.

**RNF-6. Aislamiento del motor.** El motor de síntesis es ejecutable fuera del navegador,
sin adaptadores ni sustitutos de API. No depende de Svelte, del DOM ni del entorno de
ejecución del framework.

**RNF-7. Accesibilidad.** Toda funcionalidad del editor es alcanzable por teclado. Los
controles exponen nombre accesible y valor.

**RNF-8. Compatibilidad.** Navegadores con soporte de AudioWorklet. La entrada MIDI es
opcional y su ausencia no degrada el resto.

---

## 6. Restricciones técnicas

**RT-1.** El motor se ejecuta dentro de un `AudioWorkletProcessor`. El grafo de nodos
nativos de Web Audio no es una implementación admisible: impone un retardo mínimo de un
bloque de proceso en cualquier ciclo, lo que hace irrealizable el requisito RF-13.

**RT-2.** Existe una única instancia de worklet, con asignación interna de voces. No se
instancia un worklet por voz.

**RT-3. **Los parámetros del patch se transmiten al motor por mensajería, no como
parámetros de audio automatizables. Su cantidad y su naturaleza de tasa de control lo
justifican.

**RT-4.** El editor no admite render de servidor: depende de API de audio inexistentes
fuera del navegador.

**RT-5.** El código de disposición de los diagramas de topología es compartido entre el
render de servidor y el cliente, y por lo tanto independiente del DOM.

**RT-6.** El despliegue requiere un proceso persistente con acceso a sistema de archivos.
Los entornos sin estado no son compatibles con el almacenamiento especificado.

---

## 7. Criterios de aceptación

1. La verificación de Bessel de RNF-1 pasa, con idénticos resultados ejecutando el motor
   fuera del navegador y dentro del worklet.
2. Las 32 topologías, con todos los operadores al máximo, satisfacen RNF-2.
3. Un banco SysEx de referencia importa completo, y sus 32 voces satisfacen RNF-2.
4. Una envolvente interrumpida por note-off en cualquier etapa no presenta saltos
   superiores a 0.1 entre muestras consecutivas.
5. Los tiempos de ataque son monótonos respecto del parámetro de velocidad de etapa.
6. Un intento de importar en el motor código que dependa del navegador o del framework
   falla la verificación de RNF-6.
7. Un patch que no satisface el esquema es rechazado en el límite del servidor.
