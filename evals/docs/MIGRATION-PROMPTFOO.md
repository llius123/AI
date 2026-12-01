# Migración del harness de evals a Promptfoo

> **Nota:** los configs se reorganizaron en `evals/configs/` (`opencode.yaml`, `copilot.yaml`); las rutas de este documento son históricas.
>
> **Estado:** implementado y validado con OpenCode/DeepSeek y con un Copilot simulado. El
> harness propio anterior se ha retirado.
>
> **Decisiones tomadas:** Copilot con provider custom; juez para después; `skill-used` como gate
> en OpenCode; fixture con extensión `beforeAll`; YAML; store de Promptfoo + `-o`; **un fichero
> de configuración por modelo/provider**; check de secciones en JavaScript.

## 0. Implementación real: desviaciones sobre el plan

La implementación final difiere del diseño en dos puntos, por restricciones del entorno:

1. **OpenCode no usa `opencode:sdk`.** El SDK `@opencode-ai/sdk` 1.19.6 no es compatible con el
   CLI de la app (2.4.2): espera la línea `opencode server listening`, que el CLI imprime como
   `server listening`, y falla al crear la sesión. Se implementó
   `evals/providers/opencode.js`, un provider custom sobre `opencode run --standalone --format
   json --auto`, que conserva la autenticación de la app, el aislamiento y `skill-used` (parsea
   los eventos `tool_use` de la tool `skill` y los normaliza en `metadata.skillCalls`).
2. **El config por defecto es DeepSeek, no Sonnet.** El entorno solo tiene modelos `nan/*` y
   `opencode/*`; `anthropic/*` no está disponible. `promptfooconfig.yaml` usa
   `nan/deepseek-v4-flash`. Los configs de Sonnet y Haiku se mantienen para cuando el provider
   `anthropic` esté disponible.

Validación realizada:

- `promptfooconfig.yaml` (OpenCode/DeepSeek): PASS, con `skill-used` y `spec-sections`.
- `promptfooconfig.copilot-gpt.yaml` con un `copilot` simulado: PASS; queda pendiente probarlo
  con el CLI real.
- `promptfooconfig.sonnet.yaml`: falla con `Model unavailable: anthropic/claude-sonnet-4-5`
  porque el modelo no existe en la configuración actual de OpenCode.

El resto del documento se conserva como diseño original; para la operación diaria, ver
`evals/README.md`.

## 1. Resumen ejecutivo

Promptfoo cubre el caso exacto que el harness propio resolvía a mano: evaluar una skill de
agente con un CLI real, en un workspace aislado, con checks deterministas y repeticiones.

El diseño original se apoyaba en el provider nativo **`opencode:sdk`**, que:

- arranca OpenCode y habla con él por SDK;
- acepta `provider_id`, `model` y `variant` (el esfuerzo de razonamiento);
- descubre `.agents/skills/` y expone la tool `skill`;
- normaliza las llamadas a skills en `metadata.skillCalls`;
- ofrece la assertion **`skill-used`**;
- puede copiar el workspace por cada ejecución con `copy_working_dir: true`, que es
  precisamente el aislamiento que hoy hace `repo.mjs` a mano.

> **Implementación:** el SDK nativo no es compatible con el CLI de la app 2.4.2. Se sustituyó
> por `providers/opencode.js`, que envuelve `opencode run` y normaliza las llamadas a `skill`
> para que `skill-used` siga funcionando. Ver sección 0.

Copilot no tiene provider nativo, pero se mantiene con un **provider custom** pequeño que
replica el adaptador actual: workspace temporal, copia de la skill, `COPILOT_HOME` para
`effortLevel` y captura de stdout/stderr.

La estructura final será **un config por modelo/provider**, no una matriz única:

| Pieza | Antes | Después |
| --- | --- | --- |
| Orquestación | `run.mjs` + `lib/` (~1.100 líneas) | 5 configs YAML + CLI |
| OpenCode | `runners/opencode.mjs` + `lib/runner.mjs` | `providers/opencode.js` (custom) |
| Copilot | `runners/copilot.mjs` | `providers/copilot.js` (~100 líneas) |
| Workspace aislado | `lib/repo.mjs` + `git init` | copia temporal en cada provider |
| Instalación de la skill | `installSkill()` | extensión `beforeAll` (~30 líneas) |
| Checks | `eval.mjs` | assertion JS (~30 líneas) + `skill-used` |
| Juez | `grade.mjs` | `llm-rubric` con `weight: 0` (fase posterior) |
| Reporting | `report.mjs` + `results/` | `promptfoo view` + `-o results.json` |
| Modelos | `config.json` | `promptfooconfig.<modelo>.yaml` |

Estimación: de ~1.354 líneas a **~300–400 líneas**, de las cuales ~100 son el provider de
Copilot. Sigue siendo una reducción de ~70–75 %.

## 2. Qué es Promptfoo y cómo funciona

Promptfoo es una herramienta Node (CLI + librería + visor web) para evaluar prompts, modelos y
agentes. No es solo una librería de assertions: el centro es un fichero de configuración
(`promptfooconfig.yaml`, `.json` o `.js`) que define una matriz de:

```
prompts × providers × tests
```

Conceptos relevantes para esta migración:

- **`prompts`**: el texto de entrada. Puede ser un fichero (`file://prompts/to-spec.md`) o un
  template Nunjucks.
- **`providers`**: el sistema evaluado. Un config por modelo/provider.
- **`tests`**: casos. Cada test puede tener `description`, `vars`, `assert`.
- **`defaultTest`**: assertions y vars que se aplican a todos los tests.
- **`assert`**:
  - `skill-used`: comprueba que el agente invocó una skill concreta.
  - `javascript`: función propia; recibe `output` y `context`.
  - `llm-rubric`: juez LLM; con `weight: 0` se recoge la métrica sin afectar al PASS/FAIL.
- **`extensions`**: hooks `beforeAll`, `afterAll`, `beforeEach`, `afterEach`.
- **`evaluateOptions`**: `repeat`, `cache`, `timeoutMs`, `maxConcurrency`.
- **CLI**: `npx promptfoo eval -c <config>`, `--repeat`, `--no-cache`, `-o`, `promptfoo view`.
- **Exit code**: `0` si todo pasa; `100` si hay fallos de test (configurable con
  `PROMPTFOO_FAILED_TEST_EXIT_CODE`).

### 2.1 El provider `opencode:sdk`

Parámetros que usaremos:

| Parámetro | Uso en esta migración |
| --- | --- |
| `provider_id` | `anthropic` o `nan` |
| `model` | `claude-sonnet-4-5`, `claude-haiku-4-5`, `deepseek-v4-flash` |
| `variant` | `medium` / `low` (esfuerzo), equivalente al `#medium` actual |
| `working_dir` | `./fixtures/to-spec` |
| `copy_working_dir` | `true`: copia limpia por ejecución |
| `tools.skill` | `true`: habilita la tool nativa de skills |
| `permission.skill` | `allow`: sin preguntas interactivas |
| `permission.external_directory` | `deny`: bloquea salir del workspace |
| `permission.doom_loop` | `deny`: evita bucles infinitos |

Con `working_dir`, OpenCode habilita por defecto las tools de solo lectura (`read`, `grep`,
`glob`, `list`). La skill no necesita escribir ficheros: devuelve la spec en la respuesta final.

### 2.2 Aislamiento

`copy_working_dir: true` crea una copia del `working_dir` por cada paso de evaluación, la usa
durante la llamada y las assertions, y la borra después. La copia vive fuera del repo, así que
el agente no puede leer `evals/promptfooconfig.yaml`, `evals/assertions/*` ni los resultados.
Es el mismo principio que ya aplica `run.mjs` con el sandbox temporal.

Además, `permission.external_directory: deny` impide que el agente salga del workspace incluso
si intenta usar una ruta absoluta.

En Copilot, el aislamiento lo implementa el provider custom: copia el fixture a un directorio
temporal, ejecuta allí y borra el directorio al terminar.

> **A validar en el spike:** que `copy_working_dir` copie también el directorio oculto
> `.agents/skills/`. Si no lo hiciera, la alternativa es commitear la skill dentro del fixture
> (con el coste de duplicar `SKILL.md`) o usar un `working_dir` generado en `beforeAll`.

## 3. Qué se gana y qué se pierde

### Se gana

- Menos código propio y menos mantenimiento.
- Provider nativo de OpenCode, con soporte de skills y `skill-used`.
- Aislamiento por copia de workspace sin `git init` manual.
- Visor web (`promptfoo view`) para inspeccionar respuestas, assertions y comparar ejecuciones.
- `--repeat`, `--no-cache`, salida JSON/CSV/JUnit.
- Assertions estándar y extensibles.
- Un config explícito por modelo/provider, sin flags de filtrado.

### Se pierde o cambia

| Capacidad actual | Impacto | Mitigación |
| --- | --- | --- |
| Matriz automática de modelos | Al separar configs, cada ejecución es de un modelo | Para comparar, `-c` múltiple o ejecutar y comparar en `promptfoo view` |
| `skill-used` en Copilot | Copilot no expone tool calls normalizadas | El config de Copilot solo usa `spec-sections`; `skill-used` queda para OpenCode |
| `stdout.log`, `stderr.log`, `final-output.txt` en OpenCode | Promptfoo guarda la respuesta y metadatos, no los logs crudos | `promptfoo view` + `-o results.json`; tracing si hace falta |
| Logs crudos en Copilot | El provider custom sí puede guardarlos en `metadata` | Devolver `stdout`, `stderr`, `exitCode`, `durationMs` |
| `--dry-run` y `--list` | No hay equivalente exacto | `promptfoo validate config -c ...` + smoke test |
| Exit code 1 en fallo | Promptfoo usa 100 | `PROMPTFOO_FAILED_TEST_EXIT_CODE=1` |
| Juez informativo | `llm-rubric` tiende a ser un gate | `weight: 0` + `metric: judge`; o dejarlo fuera de la v1 |
| SHA/estado dirty de la skill | No es automático | Extensión `beforeAll` que lo registre, o metadata del eval |
| Invocación explícita de la skill | Ahora va en el prompt, no en un `skillPrefix` | Variable `skill_invocation` por config |
| Control fino del argv de OpenCode | El provider decide el argv | Aceptarlo; si falta un flag, provider custom |
| Mantenimiento del CLI de Copilot | El provider custom depende de sus flags | Aislar el argv en `providers/copilot.js` |

## 4. Mapeo del harness actual

| Fichero / función actual | Qué hace | Sustituto en Promptfoo |
| --- | --- | --- |
| `evals/run.mjs` | Orquesta runs, args, summary | Configs YAML + CLI |
| `evals/lib/config.mjs` | Carga y valida `config.json` | Config de Promptfoo + schema |
| `evals/lib/runner.mjs` | Resuelve adaptador, lanza proceso | `providers/opencode.js` / `providers/copilot.js` |
| `evals/runners/opencode.mjs` | Construye argv de OpenCode | `providers/opencode.js` |
| `evals/runners/copilot.mjs` | Construye argv de Copilot | `providers/copilot.js` |
| `evals/lib/repo.mjs` | Workspace + `git init` + copia skill | copia temporal en cada provider + extensión `beforeAll` |
| `evals/lib/grade.mjs` | Checks + juez | `assert` + `llm-rubric` |
| `evals/lib/report.mjs` | Summary en consola/Markdown | `promptfoo view` + `-o` |
| `evals/scenarios/.../scenario.md` | Petición | `evals/prompts/to-spec.md` |
| `evals/scenarios/.../eval.mjs` | Check de 7 secciones | `evals/assertions/spec-sections.js` |
| `evals/config.json` | Alias de modelos | Un config por modelo/provider |
| `evals/bin/run-deepseek` | Atajo | `npm run eval:deepseek` |
| `evals/results/`, `evals/.work/` | Artefactos | Store de Promptfoo + `-o` |

## 5. Arquitectura propuesta

```
evals/
  promptfooconfig.yaml                 # OpenCode / DeepSeek (default)
  promptfooconfig.sonnet.yaml          # OpenCode / Sonnet medium
  promptfooconfig.haiku.yaml           # OpenCode / Haiku low
  promptfooconfig.copilot-gpt.yaml     # Copilot / GPT high
  promptfooconfig.copilot-sonnet.yaml  # Copilot / Sonnet medium
  prompts/
    to-spec.md
  assertions/
    spec-sections.js
  extensions/
    setup-skill.js
  providers/
    process.js                         # spawn, timeout, entorno, logs
    opencode.js                        # provider custom sobre `opencode run`
    copilot.js                         # provider custom sobre `copilot`
  bin/
    opencode                           # wrapper del CLI de la app (macOS)
  fixtures/
    to-spec/
      .gitkeep
  MIGRATION-PROMPTFOO.md
  README.md
```

`evals/fixtures/to-spec/.agents/` se genera en `beforeAll` y se ignora en git. El fixture base
está vacío, como el workspace actual: la petición ya lleva todo el contexto.

Los configs comparten prompt, assertion, extensión y fixture; solo cambia el bloque `providers`
(y, en Copilot, la ausencia de `skill-used`).

### 5.1 Config de OpenCode (DeepSeek, default)

```yaml
# promptfooconfig.yaml
description: Eval de la skill to-spec — OpenCode / DeepSeek (default)

prompts:
  - file://prompts/to-spec.md

providers:
  - id: file://providers/opencode.js
    label: opencode/deepseek
    config:
      command: ./bin/opencode
      model: nan/deepseek-v4-flash
      working_dir: ./fixtures/to-spec
      timeoutMs: 600000

defaultTest:
  vars:
    skill_invocation: "@to-spec"
  assert:
    - type: skill-used
      value: to-spec
    - type: javascript
      value: file://assertions/spec-sections.js
      metric: template

tests:
  - description: produces-spec

evaluateOptions:
  maxConcurrency: 1
  timeoutMs: 600000
  cache: false
  repeat: 1

extensions:
  - file://extensions/setup-skill.js:extensionHook
```

### 5.2 Config de OpenCode (Sonnet / Haiku)

Solo cambia el bloque del provider. Sonnet medium:

```yaml
# promptfooconfig.sonnet.yaml
providers:
  - id: file://providers/opencode.js
    label: opencode/sonnet-medium
    config:
      command: ./bin/opencode
      model: anthropic/claude-sonnet-4-5
      size: medium
      sizeMode: suffix
      working_dir: ./fixtures/to-spec
      timeoutMs: 600000
```

Haiku low es idéntico con `model: anthropic/claude-haiku-4-5` y `size: low`. Ambos requieren
que el provider `anthropic` esté disponible en OpenCode; en el entorno actual no lo está.

El resto (prompt, `defaultTest` con `skill_invocation: "@to-spec"`, `skill-used`, assertion,
`evaluateOptions`, `extensions`) se repite o se extrae a un `defaultTest: file://...`.

### 5.3 Config de Copilot

```yaml
# promptfooconfig.copilot-gpt.yaml
description: Eval de la skill to-spec — Copilot / GPT high

prompts:
  - file://prompts/to-spec.md

providers:
  - id: file://providers/copilot.js
    label: copilot/gpt-high
    config:
      command: copilot
      model: gpt-5.4
      size: high
      working_dir: ./fixtures/to-spec
      timeoutMs: 600000

defaultTest:
  vars:
    skill_invocation: "Usa la skill /to-spec."
  assert:
    - type: javascript
      value: file://assertions/spec-sections.js
      metric: template

tests:
  - description: produces-spec

evaluateOptions:
  maxConcurrency: 1
  timeoutMs: 600000
  cache: false
  repeat: 1

extensions:
  - file://extensions/setup-skill.js:extensionHook
```

Nota: Copilot no lleva `skill-used` porque su CLI no expone tool calls normalizadas. El gate es
`spec-sections`, igual que en el harness actual.

### 5.4 Prompt

`evals/prompts/to-spec.md`:

```md
{{ skill_invocation }}

Añade una exportación CSV de miembros filtrados. Los miembros tienen nombre, email, rol,
estado y fecha de alta. El listado ya permite filtrar por búsqueda, rol, estado y fecha, y
la exportación debe respetar esos filtros y los permisos del listado. Convierte esta petición
en una spec.
```

`skill_invocation` se define en cada config:

- OpenCode: `@to-spec` (lo que hoy usa `runners/opencode.mjs`).
- Copilot: `Usa la skill /to-spec.` (lo que hoy usa `runners/copilot.mjs`).

Así el prompt es único y la invocación sigue siendo explícita en ambos runners.

### 5.5 Check de plantilla

`evals/assertions/spec-sections.js` (CommonJS; el `package.json` **no** debe declarar
`"type": "module"`):

```js
const SECTIONS = [
  "Problem Statement",
  "Solution",
  "User Stories",
  "Implementation Decisions",
  "Testing Decisions",
  "Out of Scope",
  "Further Notes",
];

module.exports = (output) => {
  const missing = SECTIONS.filter(
    (name) =>
      !new RegExp(`(^|\\n)\\s*(#{1,6}\\s*|\\*\\*)${name}\\b`, "i").test(output),
  );

  return {
    pass: missing.length === 0,
    score: missing.length === 0 ? 1 : 0,
    reason:
      missing.length === 0
        ? "La respuesta incluye las 7 secciones de la plantilla"
        : `Faltan secciones: ${missing.join(", ")}`,
  };
};
```

Es el mismo check que hoy vive en `eval.mjs`, con el mismo `reason` para que el diagnóstico no
cambie.

### 5.6 Extensión de fixture

`evals/extensions/setup-skill.js`:

```js
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "..", "skills", "engineering", "to-spec");
const DEST = path.join(ROOT, "fixtures", "to-spec", ".agents", "skills", "to-spec");

module.exports = async function extensionHook(hookName) {
  if (hookName === "beforeAll") {
    fs.rmSync(DEST, { recursive: true, force: true });
    fs.cpSync(SRC, DEST, { recursive: true });
  }

  if (hookName === "afterAll") {
    fs.rmSync(DEST, { recursive: true, force: true });
  }
};
```

Ventaja: `skills/engineering/to-spec/SKILL.md` sigue siendo la única fuente de verdad. No se
duplica la skill en el fixture.

### 5.7 Provider custom de Copilot

`evals/providers/copilot.js` implementa la interfaz de Promptfoo:

```js
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

class CopilotProvider {
  constructor(options) {
    this.providerId = options.id || "copilot";
    this.config = options.config || {};
  }

  id() {
    return this.providerId;
  }

  async callApi(prompt) {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pf-copilot-"));
    // 1. Copiar config.working_dir -> workspace
    // 2. Crear COPILOT_HOME temporal y copiar settings.json + effortLevel
    // 3. spawn("copilot", ["-p", prompt, ..., "--model", config.model], { cwd: workspace })
    // 4. Capturar stdout/stderr/exitCode/duración con timeout
    // 5. Borrar workspace
    return {
      output: stdout,
      metadata: { exitCode, durationMs, stdout, stderr },
    };
  }
}

module.exports = CopilotProvider;
```

Puntos clave:

- Replica el argv actual: `-p <prompt> --allow-all-tools --no-ask-user --trust-folder
  --no-auto-update -s --model <model>`.
- `size` se aplica con `COPILOT_HOME` temporal y `settings.json` → `effortLevel`, como hoy.
- `working_dir` se copia a `os.tmpdir()` y se borra al terminar; el agente no ve `evals/`.
- Si `exitCode !== 0` o hay timeout, devuelve `error` para que Promptfoo marque el test como
  error.
- `output` es `stdout`, que es lo que hoy usa el runner de Copilot.
- `skill-used` no se puede garantizar; el config de Copilot no lo usa.

### 5.8 Juez (fase posterior)

Hoy `produces-spec` no usa juez (`judge = []`). La v1 no lo incluye.

Cuando se aborde:

```yaml
defaultTest:
  options:
    provider: openai:gpt-5-mini   # o el grader que se decida
  assert:
    - type: llm-rubric
      metric: judge
      weight: 0
      value: |
        La spec sigue la plantilla, no inventa requisitos y no publica en ningún tracker.
```

`weight: 0` hace que la assertion pase y no contribuya al score, pero conserva la métrica y el
`reason`. Es la traducción de la política actual: **el juez informa, no decide**.

## 6. Equivalencia de comandos

| Hoy | Promptfoo |
| --- | --- |
| `node evals/run.mjs` | `npx promptfoo eval` (config por defecto: Sonnet) |
| `--model opencode/sonnet-medium` | `-c promptfooconfig.yaml` |
| `--model opencode/deepseek` | `-c promptfooconfig.yaml` |
| `--model copilot/gpt-high` | `-c promptfooconfig.copilot-gpt.yaml` |
| `--scenario to-spec/produces-spec` | `--filter-pattern produces-spec` |
| `--judge X` | `--grader X` o `defaultTest.options.provider` |
| `--no-judge` | No aplica en v1 (no hay juez) |
| `--repeat 3` | `--repeat 3` |
| `--no-cache` | `--no-cache` |
| `--dry-run` | `npx promptfoo validate config -c <config>` + smoke test |
| `--list` | `npx promptfoo eval --help` / leer los configs |
| `--config ruta` | `-c ruta` |
| Exit 0/1 | 0/100; `PROMPTFOO_FAILED_TEST_EXIT_CODE=1` |
| `evals/results/<ts>/` | Store de Promptfoo + `-o results.json` |
| `summary.md` | `promptfoo view` |

Ejemplos:

```sh
# Sonnet (config por defecto)
npx promptfoo eval

# DeepSeek (config por defecto)
npx promptfoo eval -c promptfooconfig.yaml

# Copilot
npx promptfoo eval -c promptfooconfig.copilot-gpt.yaml

# Validar sin gastar tokens
npx promptfoo validate config -c promptfooconfig.yaml

# Repeticiones frescas
npx promptfoo eval -c promptfooconfig.yaml --repeat 3 --no-cache

# Comparar varios modelos en una sola eval
npx promptfoo eval -c promptfooconfig.yaml -c promptfooconfig.sonnet.yaml
```

## 7. Fases de implementación

### Fase 0 — Spike de viabilidad

Objetivo: validar las suposiciones caras antes de borrar nada.

1. Añadir `package.json` (sin `"type": "module"`) con `promptfoo` y `@opencode-ai/sdk`
   (versiones fijadas).
2. Asegurar que `opencode` está en el `PATH` (hoy el repo usa el binario de la app de escritorio
   mediante `evals/bin/run-deepseek`; Promptfoo no tiene un `command` equivalente).
3. Crear un config mínimo con el provider de OpenCode, un prompt y un test.
4. Ejecutar `npx promptfoo eval --no-cache --filter-first-n 1`.

Criterio de hecho:

- OpenCode arranca y responde.
- `provider_id: nan` + `model: deepseek-v4-flash` funciona.
- `variant: medium` se traduce al esfuerzo correcto (o se documenta el fallback).
- `.agents/skills/to-spec/SKILL.md` se descubre y `skill-used` pasa.
- `copy_working_dir: true` copia también `.agents/`.
- El workspace de la ejecución está fuera del repo.

Si falla `variant` o `skill-used`, se ajusta la implementación antes de seguir.

### Fase 1 — Portar OpenCode

1. Crear `prompts/to-spec.md`, `assertions/spec-sections.js`, `extensions/setup-skill.js` y
   `fixtures/to-spec/.gitkeep`.
2. Crear `promptfooconfig.yaml` (DeepSeek), `promptfooconfig.sonnet.yaml` y
   `promptfooconfig.haiku.yaml`.
3. Añadir `fixtures/to-spec/.agents/` a `.gitignore`.
4. Ejecutar Sonnet con `--no-cache`.

Criterio de hecho:

- La respuesta final contiene las 7 secciones.
- `skill-used` pasa en los tres configs de OpenCode.
- El agente no puede leer `evals/` (comprobar `metadata.workingDir` y una prueba manual de
  `external_directory`).

### Fase 2 — Paridad de OpenCode

1. Ejecutar los tres modelos con `--repeat 3 --no-cache`.
2. Comparar PASS/FAIL y tiempos con los resultados actuales.
3. Ajustar `skill_invocation` si `@to-spec` no basta.
4. Documentar las diferencias esperadas (`skill-used` es un check nuevo).

Criterio de hecho:

- `opencode/sonnet-medium`: 3/3.
- `opencode/haiku-low`: 3/3 o se documenta la diferencia.
- `opencode/deepseek`: 3/3 o se documenta la diferencia.
- `promptfoo view` muestra las ejecuciones.

### Fase 3 — Provider custom de Copilot

1. Implementar `providers/copilot.js` con copia temporal del fixture, `COPILOT_HOME` y captura
   de logs.
2. Crear `promptfooconfig.copilot-gpt.yaml` y `promptfooconfig.copilot-sonnet.yaml`.
3. Validar el argv contra `copilot --help` de la versión instalada.
4. Ejecutar `--repeat 3 --no-cache`.

Criterio de hecho:

- Copilot arranca en un workspace temporal.
- `spec-sections` pasa.
- `metadata` guarda `stdout`, `stderr`, `exitCode` y `durationMs`.
- El workspace no queda dentro del repo.

### Fase 4 — Herramientas y CI

1. README de `evals/` con los comandos nuevos.
2. Scripts de `package.json`:
   - `eval`: `promptfoo eval`
   - `eval:haiku`: `promptfoo eval -c promptfooconfig.haiku.yaml`
   - `eval:deepseek`: `promptfoo eval -c promptfooconfig.yaml`
   - `eval:copilot`: `promptfoo eval -c promptfooconfig.copilot-gpt.yaml`
   - `eval:ci`: `promptfoo eval --no-cache --repeat 3 -o results.json`
3. CI con `PROMPTFOO_FAILED_TEST_EXIT_CODE=1`.
4. `results.json` como artefacto del job.

Criterio de hecho:

- Un fallo de assertion devuelve exit code 1 en CI.
- El JSON de resultados es artefacto del job.

### Fase 5 — Juez (opcional, posterior)

1. Elegir el grader (API directa, Codex login o `agent-rubric`).
2. Añadir `llm-rubric` con `weight: 0` y `metric: judge`.
3. Verificar que un fallo del juez no cambia el PASS/FAIL.
4. Documentar cómo desactivarlo.

Criterio de hecho:

- El summary muestra la métrica del juez.
- Los checks deterministas siguen siendo el único gate.

### Fase 6 — Limpieza

1. Borrar `run.mjs`, `lib/`, `runners/`, `config.json`, `scenarios/`, `bin/run-deepseek`,
   `results/` y `.work/`.
2. Actualizar `evals/PLAN.md` con una nota de que el diseño anterior queda reemplazado.
3. Mantener `MIGRATION-PROMPTFOO.md` como registro de la decisión.
4. Actualizar `evals/README.md`.

Criterio de hecho:

- `npx promptfoo eval` es el único punto de entrada.
- No queda código muerto ni resultados versionados.
- La documentación explica cómo añadir un config, un test y una assertion.

## 8. Criterios de aceptación globales

- [ ] Cada modelo/provider tiene su propio config y se ejecuta con `-c`.
- [ ] `npm run eval` ejecuta DeepSeek por defecto.
- [ ] DeepSeek pasa `skill-used` y `spec-sections`.
- [ ] Sonnet/Haiku quedan listos para cuando exista el provider `anthropic`.
- [ ] Copilot pasa `spec-sections` con el provider custom (validado con un binario simulado).
- [ ] `--repeat 3 --no-cache` da resultados frescos y comparables.
- [ ] El workspace de cada ejecución es una copia temporal fuera del repo.
- [ ] El agente no puede leer `evals/`.
- [ ] El juez, si existe, no cambia el PASS/FAIL.
- [ ] Un fallo devuelve exit code 1 en CI.
- [ ] `promptfoo view` permite inspeccionar respuestas y assertions.
- [ ] La migración total queda en ~450–550 líneas, incluidos los providers custom de OpenCode y Copilot.

## 9. Riesgos y mitigaciones

| Riesgo | Probabilidad | Mitigación |
| --- | --- | --- |
| `opencode` no está en el `PATH` | Alta en este entorno | Instalar el CLI o symlinkar el binario de la app; validar en Fase 0 |
| CLI de la app 2.4.2 incompatible con `@opencode-ai/sdk` 1.19.6 | Confirmado | Provider custom sobre `opencode run`; wrapper `bin/opencode` |
| `variant` no aplica el esfuerzo | Media | Validar con cada modelo; el provider usa `modelo#variant` |
| `skill-used` no detecta la invocación | Media | El provider normaliza `tool_use`; `spec-sections` sigue como gate |
| El CLI de la app cambia el formato JSON | Media | Aislar el parser en `providers/opencode.js`; validar con `--format json` |
| `external_directory: deny` no aplica al provider custom | Media | El workspace es temporal; si se necesita sandbox, añadir permisos al CLI |
| Copilot cambia flags del CLI | Media | Aislar el argv en `providers/copilot.js`; validar contra `--help` |
| `skill-used` no aplica a Copilot | Alta | No incluirlo en los configs de Copilot |
| Pérdida de logs crudos en OpenCode | Media | `promptfoo view`, `-o results.json`, tracing |
| Juez con autenticación distinta | Media | Dejar juez para Fase 5; elegir grader concreto |
| Exit code 100 rompe CI | Alta | `PROMPTFOO_FAILED_TEST_EXIT_CODE=1` |
| Concurrencia excesiva de servidores OpenCode | Media | `maxConcurrency: 1` al principio |
| Caché oculta regresiones | Media | `cache: false` + `--no-cache` |
| Duplicación entre configs | Media | Extraer `defaultTest: file://...` si crece; mantener el provider explícito |

## 10. Decisiones tomadas

1. **Copilot:** se mantiene con provider custom (`providers/copilot.js`).
2. **Juez:** se deja para una fase posterior.
3. **`skill-used`:** gate duro en OpenCode; en Copilot no aplica.
4. **Fixture:** extensión `beforeAll` que copia `SKILL.md`; una sola fuente de verdad.
5. **Formato:** YAML.
6. **Resultados:** store de Promptfoo + `-o results.json`.
7. **Modelo/provider:** un fichero de configuración por modelo/provider; sin matriz única.
8. **OpenCode:** provider custom sobre `opencode run` (`providers/opencode.js`) porque el SDK
   nativo no es compatible con el CLI de la app 2.4.2.
9. **Default:** DeepSeek (`promptfooconfig.yaml`), porque es el único modelo disponible en este
   entorno; Sonnet/Haiku quedan como configs aparte.
8. **Check de secciones:** JavaScript (`assertions/spec-sections.js`).

Consecuencia de la decisión 7: se pierde la matriz automática de modelos. Para comparar, se
pueden pasar varios `-c` en una misma ejecución o comparar ejecuciones en `promptfoo view`.

## 11. Referencias

- Configuración: <https://www.promptfoo.dev/docs/configuration/guide/>
- Referencia de configuración: <https://www.promptfoo.dev/docs/configuration/reference/>
- Provider OpenCode SDK: <https://www.promptfoo.dev/docs/providers/opencode-sdk/>
- Evaluar coding agents: <https://www.promptfoo.dev/docs/guides/evaluate-coding-agents/>
- Evaluar agent skills: <https://www.promptfoo.dev/docs/guides/test-agent-skills/>
- `skill-used`: <https://www.promptfoo.dev/docs/configuration/expected-outputs/deterministic/#skill-used>
- Assertions JS: <https://www.promptfoo.dev/docs/configuration/expected-outputs/javascript/>
- `llm-rubric`: <https://www.promptfoo.dev/docs/configuration/expected-outputs/model-graded/llm-rubric/>
- Caché: <https://www.promptfoo.dev/docs/configuration/caching/>

## 12. Nota sobre la decisión anterior

`evals/PLAN.md` descartaba Promptfoo porque “añade su propia capa de proveedores y
configuración”. La premisa ha cambiado: Promptfoo ahora tiene un provider nativo de OpenCode
con soporte de skills y `skill-used`, y `copy_working_dir` cubre el aislamiento. Mantener el
harness propio ya no compra “simplicidad”; compra principalmente el adaptador de Copilot y los
logs crudos. La migración conserva lo valioso (escenario, checks, aislamiento) y delega el
resto, manteniendo Copilot con un provider custom.
