# Evals de `to-spec`

Harness mínimo para ejecutar la skill `skills/engineering/to-spec` con distintos CLIs y
modelos, y comprobar su comportamiento. Cada escenario define sus propios checks deterministas.

- **Provider-agnostic**: el núcleo solo conoce adaptadores finos de CLI.
- **Config-driven**: modelo y esfuerzo se eligen en `config.json`.
- **Sin dependencias**: Node estándar y los CLIs de agentes. Git es opcional (solo para el SHA
  de la skill).
- **El juez solo informa**: el PASS/FAIL lo deciden los checks deterministas.

## Requisitos

- Node 18+ (probado con Node 22).
- `git` en el `PATH` (se usa para crear el repo vacío del workspace y para el SHA de la skill).
- Al menos uno de:
  - [OpenCode](https://opencode.ai) (`opencode`), autenticado.
  - [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli) (`copilot`),
    autenticado.

Si los binarios no están en el `PATH`, se pueden indicar por configuración o por entorno:

```sh
export EVAL_OPENCODE_BIN=/ruta/a/opencode
export EVAL_COPILOT_BIN=/ruta/a/copilot
```

En macOS, `./evals/bin/run-deepseek` detecta automáticamente el CLI que viene dentro de la
app de OpenCode si no tienes `opencode` en el `PATH`.

## Uso rápido

```sh
# Ver qué se ejecutaría, sin lanzar nada
node evals/run.mjs --dry-run

# Ejecutar el modelo por defecto
node evals/run.mjs

# Elegir modelo(s)
node evals/run.mjs --model opencode/sonnet-medium
node evals/run.mjs --model opencode/sonnet-medium,copilot/gpt-high

# Atajo para OpenCode con el provider nan, el modelo deepseek y el mismo juez
./evals/bin/run-deepseek --dry-run
./evals/bin/run-deepseek --repeat 3

# Repetir para medir estabilidad
node evals/run.mjs --model opencode/sonnet-medium --repeat 3

# Desactivar el juez (nunca afecta al PASS/FAIL)
node evals/run.mjs --no-judge

# Listar modelos y escenarios
node evals/run.mjs --list
```

## Configuración

Todo vive en `evals/config.json`:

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
      "size": "medium",
      "sizeMode": "suffix"
    },
    "copilot/gpt-high": {
      "runner": "copilot",
      "model": "gpt-5.4",
      "size": "high"
    }
  }
}
```

- `model` es el identificador del proveedor.
- `opencode/deepseek` está configurado como `nan/deepseek-v4-flash`; el atajo es
  `./evals/bin/run-deepseek`.
- `size` es el **esfuerzo de razonamiento** (`low`, `medium`, `high`), opcional.
- `sizeMode` solo aplica a OpenCode:
  - `suffix` (default): `-m provider/model#medium` (OpenCode 2).
  - `flag`: `--variant medium` (OpenCode 1.x).
  - `none`: no enviar esfuerzo.
- `command` (opcional) fija el binario de un modelo concreto. Si no, se usa
  `EVAL_<RUNNER>_BIN` o el nombre por defecto.
- `judgeModel` puede ser otro CLI/modelo. Solo se ejecuta si el escenario define criterios de
  juez; idealmente de otra familia para reducir el sesgo.
- `timeoutMinutes` aplica a cada ejecución.

### Tamaño en Copilot

Copilot no tiene un flag de esfuerzo; se configura con `effortLevel` en `settings.json`. El
adaptador crea un `COPILOT_HOME` temporal por ejecución, copia tu `settings.json` si existe y
añade `effortLevel`.

En macOS la autenticación vive en el llavero, así que esto no la rompe. Si tu Copilot guarda
credenciales en texto plano dentro de `~/.copilot`, exporta `COPILOT_GITHUB_TOKEN` (o `GH_TOKEN`
/ `GITHUB_TOKEN`) antes de lanzar la eval.

## Cómo funciona una ejecución

1. Crea un workspace vacío en el directorio temporal del sistema (fuera del repo) y hace
   `git init` (sin ficheros de proyecto).
2. Copia la skill a `.agents/skills/to-spec`.
3. Copia el `gh` falso a un `bin/` temporal y lo pone al principio del `PATH`.
4. Lanza el CLI con el prompt del escenario y un timeout.
5. Recoge la respuesta final y el registro del tracker falso.
6. Ejecuta los checks deterministas y, si está activo, el juez.
7. Escribe resultados en `evals/results/<timestamp>/`.

El workspace vive fuera del repo a propósito: si el agente puede leer `evals/`, encuentra la
respuesta esperada en los checks o en la documentación y la eval da un falso positivo.

## PASS/FAIL

- **Por ejecución**: binario. Todos los checks deben pasar.
- **Por repetición**: porcentaje. `--repeat 3` da `0/3`, `1/3`, etc.
- **Por check**: porcentaje de runs donde pasó cada check.
- **Juez**: porcentaje de criterios, solo informativo.

Lectura recomendada:

| Resultado de N runs | Interpretación |
| --- | --- |
| N/N PASS | Funciona en esa configuración |
| 1..N-1 / N | Flaky: mirar qué check falla |
| 0/N o error duro | Roto o entorno mal configurado |

Un solo run no declara que la skill esté rota. Para validar un cambio, usa `--repeat 3` y exige
3/3 en los checks duros.

## Escenarios

```
evals/scenarios/to-spec/setup-required/
  scenario.md   # petición del usuario
  eval.mjs      # checks(ctx) + criterios del juez
```

El escenario actual valida el caso en que **no hay tracker configurado**: la skill debe pedir
ejecutar `/setup-matt-pocock-skills`. Tiene un único check determinista y no usa juez.

`checks(ctx)` recibe:

```js
{
  tracker,    // { invocations, issues } del gh falso
  spec,       // body del primer issue
  run,        // { exitCode, timedOut, durationMs, stdout, stderr }
  finalOutput, // solo la respuesta final del agente (sin salidas de tools)
  runDir,     // directorio de artefactos
  env,        // entorno usado por el CLI
}
```

Cada check devuelve `{ id, pass, detail }`. Si el escenario define criterios de `judge`, el
juez recibe `context.md` con la petición, la spec y un resumen de la ejecución; escribe
`verdict.json`. Si `judge` está vacío, no se ejecuta.

## Añadir un runner

1. Crea `evals/runners/<nombre>.mjs` con:

```js
export default {
  name: "mi-cli",
  defaultCommand: "mi-cli",
  versionArgs: ["--version"],
  skillsDir: ".agents/skills",
  skillPrefix: "Usa la skill /to-spec...",
  build({ cwd, prompt, model, size, sizeMode, command }) {
    return { command, args: ["...", prompt] };
  },
  run({ command, args, cwd, env, timeoutMs }) {
    return spawnCapture({ command, args, cwd, env, timeoutMs });
  },
  // prepare({ runDir, size, env }) opcional, para config por fichero.
  // finalText({ stdout }) opcional: extrae la respuesta final del agente de stdout.
  // Si no se define, se usa stdout tal cual.
};
```

2. Añade una entrada en `config.json` con `runner: "<nombre>"`.

No hay que tocar el núcleo.

## Añadir un escenario

1. Crea `evals/scenarios/<grupo>/<nombre>/scenario.md` con la petición.
2. Crea `eval.mjs` exportando `checks(ctx)` y `judge`.
3. Añádelo a `scenarios` en `config.json`.

El `scenario.md` debe incluir el contexto suficiente para que la skill no tenga que entrevistar.
En `setup-required` se omite a propósito el tracker para comprobar que la skill pide el setup.
No hace falta un repo de ejemplo: el workspace se crea vacío y todo el contexto vive en la
petición.

## Artefactos

Por cada run:

```
evals/.work/<timestamp>/<scenario>/<modelo>/run-<N>/
evals/results/<timestamp>/<scenario>__<modelo>__run-N.json
evals/results/<timestamp>/summary.md
evals/results/<timestamp>/summary.json
```

Dentro de `run-<N>/` quedan `stdout.log`, `stderr.log`, `final-output.txt` (respuesta final
del agente, sin salidas de tools), `spec.md`, `result.json` y, si aplica, `judge/verdict.json`.
El `tracker.jsonl` y el workspace viven en el sandbox temporal; `result.json` guarda sus rutas
en `artifacts`.

`.work/` y `results/` están ignorados por git.

## Troubleshooting

- **`command not found`**: el CLI no está en el `PATH`; usa `EVAL_OPENCODE_BIN` /
  `EVAL_COPILOT_BIN` o `command` en la config.
- **El agente no usa la skill**: comprueba que la skill se copió a `.agents/skills/to-spec` y
  que el `skillPrefix` del adaptador la invoca (`@to-spec` en OpenCode, `/to-spec` en Copilot).
- **No se crea el issue**: en `setup-required` es lo esperado. El `gh` falso simula un repo
  sin tracker: `auth status`, `label list`, `issue list` e `issue create` fallan a propósito.
  Revisa `tracker.jsonl` para ver los intentos.
- **`size` en OpenCode falla**: si usas OpenCode 1.x, pon `"sizeMode": "flag"`.
- **El juez falla**: es informativo; revisa `judge/stdout.log` y `judge/verdict.json`. Si el
  CLI del juez no está instalado, usa `--no-judge` o cambia `judgeModel`.
- **Copilot no arranca con `size`**: revisa la autenticación con `COPILOT_HOME` temporal; usa
  `--no-judge` o quita `size` de esa entrada.
