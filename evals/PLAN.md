# Plan: evals para la skill `to-spec`

> **Estado:** implementado. El harness, los adaptadores de OpenCode y Copilot, el escenario,
> el juez informativo y el reporting viven en `evals/`. Se ejecuta con
> `node evals/run.mjs`. Este documento queda como diseño y referencia de las decisiones; los
> resultados de las ejecuciones no se versionan.

## 1. Objetivo

Medir si la skill `skills/engineering/to-spec` hace bien su trabajo, pudiendo ejecutarla con
distintos CLIs de agentes y distintos modelos. En la v1 se configuran **OpenCode** y
**GitHub Copilot CLI**; la arquitectura permite añadir Claude Code, Gemini CLI o Codex después
sin tocar el núcleo.

La eval responde a una pregunta simple:

> Dada una petición, ¿la skill pide ejecutar el setup cuando no hay tracker configurado?

Principios:

- **Provider-agnostic por diseño**: el núcleo no sabe qué es Anthropic, Google u OpenAI. Solo
  habla con "runners" (adaptadores finos de CLI).
- **Config-driven**: modelo y tamaño se eligen en un único fichero de configuración.
- **Simple**: Node estándar, sin frameworks, sin base de datos, sin DSL propio. Un comando.
- **Se evalúa el comportamiento real**: se lanza el CLI real, con la skill instalada como lo
  estaría en un proyecto, y se observan los artefactos (issue creado, diff, transcripción).

El harness está en `evals/`; las rutas que aparecen abajo ya existen salvo `.work/` y
`results/`, que se generan en cada ejecución.

## 2. Por qué un harness propio y no un framework

Alternativas consideradas y descartadas para la v1:

| Alternativa | Por qué no |
| --- | --- |
| promptfoo / Braintrust / LangSmith | Añaden su propia capa de proveedores y configuración. Justo lo que queremos evitar. |
| Inspect / DeepEval / pytest | Python y más infraestructura de la necesaria para una skill. |
| Golden files / snapshots | Las specs varían legítimamente entre ejecuciones. Generan ruido y falsos fallos. |
| "Eval como skill" (el agente se autoevalúa) | No hay aserciones deterministas y el evaluador comparte sesgo con el evaluado. |
| Llamar a la API del modelo directamente | No prueba la skill como se usa: descubrimiento, permisos, herramientas y publicación en el tracker. |

El harness propio son ~300 líneas y hace exactamente lo que necesitamos. Si en el futuro hace
falta algo más, se puede migrar sin perder los escenarios ni las rúbricas.

## 3. Arquitectura

### 3.1 Capas

Estructura implementada:

```
run.mjs                orquesta una ejecución (CLI + fichero de resultados)
  lib/config.mjs       carga y valida evals/config.json
  lib/runner.mjs       resuelve el adaptador y lanza el proceso
  lib/grade.mjs        ejecuta checks deterministas + juez
  lib/report.mjs       resumen en consola y summary.md
  runners/<cli>.mjs    adaptadores (opencode, copilot)
  lib/mockbin/gh       tracker falso para los escenarios
```

El núcleo solo conoce el contrato de runner. Añadir un CLI nuevo = un fichero de adaptador y
una entrada en la config. No se toca nada más.

### 3.2 Contrato de runner

Cada adaptador implementa lo mínimo:

```js
export default {
  name: "opencode",
  // Dónde espera este CLI encontrar las skills dentro del workspace.
  skillsDir: ".agents/skills",
  // Prefijo que fuerza la invocación de la skill (varía por CLI).
  skillPrefix: "Usa la skill to-spec.",
  version() {
    /* devuelve la versión del CLI, para trazabilidad */
  },
  async run({ cwd, prompt, model, size, timeoutMs, env }) {
    // construye argv, lanza el proceso, captura stdout/stderr/exitCode/duración
  },
  // Opcional: extrae la respuesta final del agente de stdout (sin salidas de tools).
  finalText({ stdout }) {
    // si no se define, se usa stdout tal cual
  },
};
```

`size` es el **esfuerzo de razonamiento** (`low` / `medium` / `high`) y es opcional. Cada
adaptador lo traduce a su mecanismo nativo si existe; si no, se ignora y se reporta como
"size no soportado" (no se inventa una emulación).

### 3.3 Matriz de adaptadores (v1)

| Runner | Invocación base | Skills | Auto-aprobación | Modelo / tamaño |
| --- | --- | --- | --- | --- |
| `opencode` | `opencode run --standalone --format json --auto -m <modelo>#<size> "<prompt>"` (el `cwd` y el `git init` del workspace fijan el proyecto) | `.agents/skills` o `.opencode/skills` | `--auto` | `#low/medium/high` (variant) |
| `copilot` | `copilot -p "<prompt>" --allow-all-tools --no-ask-user --trust-folder -s --model <modelo>` | `.agents/skills` o `.github/skills` | `--allow-all-tools` | `--model` + `effortLevel` en settings |

Notas:

- Ambos leen `.agents/skills`, así que **una sola copia de la skill sirve para los dos**.
  Copilot también acepta `.github/skills`; OpenCode también acepta `.opencode/skills`.
- La invocación explícita varía: OpenCode entiende "Usa la skill to-spec" (o `@to-spec`);
  Copilot documenta `/to-spec` dentro del prompt. El adaptador expone `skillPrefix`.
- Copilot necesita `--no-ask-user` para que no se quede esperando una respuesta interactiva y
  `--trust-folder` para no preguntar por la confianza del directorio en el primer run.
- `effortLevel` de Copilot vive en `~/.copilot/settings.json`, no en un flag. El adaptador lo
  inyecta en un `COPILOT_HOME` temporal por run. Si la versión instalada no lo permite sin
  romper la autenticación, se marca `size` como no soportado en ese runner.
- Los flags exactos se verifican contra `--help` de cada versión al implementar el adaptador.
  El adaptador es el único sitio que cambia si un CLI mueve un flag.
- `--dry-run` imprime el argv final sin lanzar nada; es la herramienta de diagnóstico.

### 3.4 Configuración

Un único `evals/config.json` (JSON para no meter un parser de YAML/TOML):

```json
{
  "scenarios": ["to-spec/setup-required"],
  "defaultModel": "opencode/sonnet-medium",
  "judgeModel": "opencode/sonnet-medium",
  "timeoutMinutes": 10,
  "models": {
    "opencode/sonnet-medium": {
      "runner": "opencode",
      "model": "anthropic/claude-sonnet-4-5",
      "size": "medium"
    },
    "copilot/gpt-high": {
      "runner": "copilot",
      "model": "gpt-5.4",
      "size": "high"
    }
  }
}
```

- La clave (`opencode/sonnet-medium`) es el alias que se usa en CLI y resultados.
- `model` es el identificador concreto del proveedor.
- `size` es opcional y representa esfuerzo de razonamiento (`low` / `medium` / `high`), no el
  tier del modelo. El modelo se elige con `model`.
- `judgeModel` puede apuntar a otro CLI/modelo distinto del evaluado. Recomendado que sea de
  otra familia/proveedor para reducir el sesgo de auto-preferencia (aunque, al ser informativo,
  el riesgo es menor).
- Overrides por CLI: `--model`, `--judge`, `--scenario`, `--repeat`, `--no-judge`, `--dry-run`.

### 3.5 Escenarios

Un escenario es una carpeta:

```
evals/scenarios/to-spec/setup-required/
  scenario.md   # petición del usuario
  eval.mjs      # checks deterministas + criterios del juez
```

`scenario.md` contiene la petición que la skill debe convertir en spec. No hace falta una
conversación previa: el escenario es una única petición. En este caso **no se menciona el
tracker ni la label**, a propósito: así se comprueba que la skill detecta que falta el setup.

`eval.mjs` exporta:

```js
export function checks(ctx) {
  // ctx = { tracker, spec, run, runDir, env }
  // devuelve [{ id, pass, detail }]
}

export const judge = []; // este escenario es determinista
```

No se inventa un DSL declarativo: una función JS pequeña es menos código y más flexible.

### 3.6 Workspace y aislamiento

- **No hay repo de ejemplo.** La skill evalúa una petición, no una app concreta. Cada run
  usa un workspace vacío para que el modelo no dependa de código que no está en el seed.
- Cada ejecución:
  1. Crea un workspace en el directorio temporal del sistema (fuera del repo) y hace `git init`
     + commit vacío. La ruta no incluye el nombre del escenario ni del modelo.
  2. Copia `skills/engineering/to-spec` a `.agents/skills/to-spec` (sirve para OpenCode y Copilot).
  3. Copia `lib/mockbin/gh` a un `bin/` temporal y lo pone al principio del `PATH`.
- El `git init` no añade código: solo marca la raíz del proyecto para que el CLI no suba al
  repo padre. No se recogen `git status`/`git diff` ni se comprueban cambios de código. El
  escenario solo mira la respuesta final del agente.
- **Aislamiento del harness**: el agente no debe poder leer `evals/`. Si el workspace está
  dentro del repo, el modelo puede hacer `grep`/`cat` sobre `eval.mjs`, `README.md` o los
  resultados y copiar de ahí la respuesta esperada. Por eso el workspace, el `gh` falso y
  `tracker.jsonl` viven en un sandbox temporal, y las variables `EVAL_*` no se pasan al
  agente. Los artefactos del harness siguen en `evals/.work` y `evals/results`.
- Cada run tiene su propio sandbox, sin estado compartido.

### 3.7 Tracker falso

`evals/lib/mockbin/gh` es un ejecutable que:

- Registra cada invocación en `$TRACKER_FILE` (JSON lines): argumentos, `--title`,
  `--body`, `--body-file` y stdin.
- Simula un repo **sin tracker**: `auth status`, `label list`, `issue list` e `issue create`
  fallan con exit code 1. Así el entorno es coherente con el escenario y la skill no puede
  creer que el setup ya está hecho.
- Si la skill intenta `issue create`, queda registrado con `ok: false` para inspección.

Ventajas: offline, determinista, sin credenciales, y funciona igual para OpenCode y Copilot. El
`scenario.md` no menciona el tracker; el `gh` falso solo existe para que el agente no use el
`gh` real y para dejar rastro de los intentos.

### 3.8 Grading en dos capas

**Capa 1 — check determinista (el gate):**

- La respuesta final del agente menciona `/setup-matt-pocock-skills`.

Si el CLI falla o no termina, no hay respuesta final y el check falla.

**Capa 2 — juez LLM (no aplica a este escenario):**

Este escenario exporta `judge = []`, así que el juez no se ejecuta. El harness mantiene el
soporte de juez para escenarios que sí lo necesiten: cuando `judge` tiene criterios, se lanza
con el mismo contrato de runner y `judgeModel`, escribe `verdict.json` y se reporta como
información. Si no existe o no es válido, el run se marca con `judge_error`, pero **no falla**.

Política por defecto: **solo los checks deterministas deciden PASS/FAIL y el exit code**. El
juez, cuando existe, se reporta aparte y nunca cambia el resultado. `--no-judge` lo desactiva.

#### ¿Quién valida qué?

| Capa | Quién lo ejecuta | Qué decide | Ejemplo |
| --- | --- | --- | --- |
| Checks | `eval.mjs` (código nuestro) | PASS/FAIL y exit code | pide ejecutar el setup |
| Juez | LLM configurado en `judgeModel` | Nada: solo informa | calidad de una spec |
| Humano | tú, leyendo el summary | Si se cambia la skill | comparar OpenCode vs Copilot |

El agregado es una línea: `passed = checks.every(c => c.pass)`. Cada check devuelve
`{ id, pass, detail }`; si uno es `false`, el run falla aunque el juez dé 6/6. La skill no se
autoevalúa: los checks y el seed los escribimos nosotros y quedan versionados en el escenario.

#### ¿Binario o porcentaje?

Depende del nivel:

- **Por ejecución: binario.** Cada check es `true`/`false`; el run es PASS si todos son `true`.
- **Por repetición: porcentaje.** `--repeat 3` ejecuta el escenario 3 veces y da
  `passRate = runsQuePasan / 3`. Ejemplo: 2/3 = 66%.
- **Por check: porcentaje de runs donde ese check pasó.** Sirve para detectar checks
  inestables aunque el run entero pase a veces.
- **Juez: porcentaje de criterios** (p. ej. 5/6 = 83%), siempre informativo.

Lectura recomendada:

| Resultado de N repeticiones | Interpretación |
| --- | --- |
| N/N runs PASS | PASS: la skill cumple en esta configuración |
| 1..N-1 / N | FLAKY: mirar qué check falla y por qué antes de tocarlo |
| 0/N o error duro (timeout, crash, sin respuesta) | FAIL: roto o entorno mal configurado |

Un solo run **no** declara que la skill esté rota: con LLMs hay varianza. Para validar un
cambio de la skill, lo razonable es `--repeat 3` y exigir 3/3 en los checks duros. "Regresión"
significa que un check que antes pasaba 3/3 ahora falla 3/3 con el mismo CLI y modelo; si
cambias de modelo o de versión del CLI, compara contra resultados de esa misma configuración.

### 3.9 Resultados y trazabilidad

Cada run escribe:

```
evals/results/<timestamp>/<scenario>__<modelo>__run-N.json
evals/results/<timestamp>/summary.json
evals/results/<timestamp>/summary.md
```

El JSON guarda: escenario, alias/modelo/size, runner y versión del CLI, SHA y estado dirty de
la skill, duración, exit code, checks, veredicto del juez y rutas a los artefactos crudos
(stdout, stderr, `final-output.txt`, `tracker.jsonl`, `spec.md`, `verdict.json`).

`final-output.txt` guarda solo el texto final del agente. Es importante para los checks de
contenido: el stream completo incluye la salida de la tool `skill`, que contiene el texto de
`SKILL.md`. Si un check busca una frase de la skill en el stream entero, puede dar un falso
PASS. Los checks deben leer `ctx.finalOutput`.

`summary.md` es una tabla:

| Escenario | Modelo | Run | Checks | Juez (info) | Resultado | Duración |
| --- | --- | --- | --- | --- | --- | --- |
| to-spec/setup-required | opencode/sonnet-medium | 1/1 | 1/1 | off | PASS | 12s |

Exit code 1 si falla algún check determinista. El juez nunca cambia el exit code. Sin
snapshots ni golden files: la varianza del LLM es esperada y se gestiona con `--repeat N`
(v1 solo reporta, no calcula significancia).

### 3.10 Aislamiento del entorno del host

Los CLIs cargan configuración global (hooks, MCP, memoria, instrucciones globales, etc.). Para
que la eval sea reproducible:

- `cwd` siempre un workspace vacío fuera del repo (sandbox temporal).
- `PATH` con el `gh` falso copiado a un `bin/` temporal delante.
- Las variables `EVAL_*` del harness **no** se pasan al agente: podrían revelar dónde está el
  repo. El tracker se pasa como `TRACKER_FILE` dentro del sandbox.
- En Copilot, `--trust-folder` evita el prompt de confianza y un `COPILOT_HOME` temporal aísla
  `settings.json` (incluido `effortLevel`) sin perder las credenciales del host.
- En OpenCode, `--auto` evita bloqueos por permisos; el `cwd` del proceso fija el proyecto
  (OpenCode 2 no acepta `--dir`).
- Documentar que la autenticación sí usa la del host: es lo que permite probar el CLI real.

## 4. Flujo de una ejecución

1. Parsear args y cargar `config.json`.
2. Resolver la entrada de modelo y su adaptador.
3. Crear el workspace vacío y copiar la skill.
4. Instalar la skill en el directorio que espera el adaptador.
5. Construir el prompt (`skillPrefix` + `scenario.md`) y lanzar el CLI con timeout.
6. Recoger artefactos: stdout, stderr, tracker, diff, transcripción si existe.
7. Ejecutar `eval.mjs` (checks) y, si aplica, el juez.
8. Escribir resultado + summary y salir con 0/1.

## 5. Fases de implementación

| Fase | Contenido | Criterio de "hecho" |
| --- | --- | --- |
| 1. Núcleo + OpenCode | `run.mjs`, config, runner, mock `gh`, escenario `setup-required`, check determinista | `node evals/run.mjs --dry-run` imprime el argv; una ejecución real pide el setup |
| 2. Copilot CLI | Adaptador `copilot` + entrada de config | El mismo escenario corre con OpenCode y Copilot, y el summary los compara |
| 3. Juez | `grade.mjs` + `judgeModel` + `verdict.json` | El juez devuelve criterios válidos y se muestran sin alterar PASS/FAIL |
| 4. Pulido | `summary.md`, `.gitignore`, README de `evals/`, `--repeat` | Documentación suficiente para añadir un escenario sin leer el código |

Estado: fases 1-4 implementadas. Para volver a validar el harness sin los CLIs reales, se
pueden usar binarios simulados con `EVAL_OPENCODE_BIN` / `EVAL_COPILOT_BIN`.

## 6. Criterios de aceptación

- Añadir un runner nuevo = 1 fichero + 1 entrada de config, sin tocar el núcleo.
- Cambiar modelo o tamaño = editar una línea de `config.json` (o `--model`).
- El mismo escenario se ejecuta con OpenCode y GitHub Copilot CLI.
- Un fallo indica qué check falló y por qué, con artefactos para depurar.
- Sin red salvo las APIs de los LLMs; sin tracker real; sin credenciales extra.
- Una ejecución completa tarda menos de ~10 minutos por escenario.

## 7. Fuera de alcance (v1)

- UI o dashboard web.
- Conversaciones multi-turno reales (responder a las preguntas del agente).
- Repeticiones con análisis estadístico, detección de flakiness o intervalos de confianza.
- Trackers reales (GitHub, GitLab, Jira).
- CI alojado, matriz en paralelo, presupuestos de coste.
- Evals de otras skills (el harness será reutilizable, pero v1 solo `to-spec`).
- Otros CLIs (Claude Code, Gemini CLI, Codex) quedan fuera de la v1; la arquitectura está
  preparada para añadirlos como adaptadores.
- Sandbox de red/sistema de ficheros más allá del `cwd` y el `PATH`.
- Golden files o snapshots.

## 8. Riesgos y mitigaciones

| Riesgo | Mitigación |
| --- | --- |
| Los flags de los CLIs cambian | Adaptador fino, `--dry-run`, versión registrada, verificación contra `--help`. |
| Un CLI se queda esperando un permiso | Flags de auto-aprobación por adaptador + timeout con kill del process group. |
| Copilot no activa la skill o pide confirmación | Invocación explícita `/to-spec`, `--no-ask-user`, `--allow-all-tools` y `--trust-folder`. `--no-ask-user` desactiva las preguntas interactivas, así que el criterio "no entrevista" se evalúa sobre el texto final, no sobre la herramienta. |
| `effortLevel` de Copilot vive en settings, no en un flag | El adaptador usa un `COPILOT_HOME` temporal por run; si eso rompe la autenticación en la versión instalada, `size` se marca como no soportado en Copilot. |
| La skill intenta publicar sin tracker | Esta eval no lo comprueba; el `gh` falso lo registra en `tracker.jsonl` para revisión manual. |
| El juez es no determinista | Criterios binarios y observables, modelo fijo, gate determinista, `--no-judge`. |
| El mock de `gh` no cubre la forma de invocación | Soportar `--body`, `--body-file` y stdin; registrar argv completo para depurar. |
| Configuración global del host contamina la eval | Settings aislados donde el CLI lo permita; documentar lo que no se puede aislar. |
| Coste/latencia | Workspace mínimo, timeout, un escenario, `--repeat` solo cuando se pida. |

## 9. Decisiones cerradas

1. **Tamaño = esfuerzo de razonamiento** (`low` / `medium` / `high`). No es el tier del modelo:
   el modelo se elige con `model` y el esfuerzo con `size`.
2. **El juez solo informa**. Nunca cambia el PASS/FAIL ni el exit code; los checks
   deterministas son el único gate.
3. **Runners v1: OpenCode y GitHub Copilot CLI**. Claude Code, Gemini CLI y Codex quedan fuera
   de la v1, pero la arquitectura de adaptadores los admite después.
4. **Un solo escenario en v1: `setup-required`**. Valida que, sin tracker configurado, la skill
   pide ejecutar `/setup-matt-pocock-skills`.

### ¿Qué es `setup-required`?

Es el caso en el que la skill no recibe el tracker ni el vocabulario de triage. La petición
no los menciona a propósito: la skill debe detectar que falta el setup y pedir
`/setup-matt-pocock-skills`. Es una eval determinista, con un solo check y sin juez.

### Nota de entorno

En este shell no están instalados `opencode` ni `copilot` (solo la app de escritorio de
OpenCode y `gh`). Para ejecutar las fases 1 y 2 hay que tener ambos CLIs en el `PATH` o
indicar su ruta en la config.
