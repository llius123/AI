# Evals de `to-spec` con Promptfoo

Eval de la skill `skills/engineering/to-spec` con Promptfoo. Cada modelo/provider tiene su
propio fichero de configuración; no hay un orquestador propio.

## Qué hace la skill

`to-spec` convierte la conversación actual (y lo que ya se sabe del repositorio) en una spec.
No entrevista al usuario: sintetiza el contexto y devuelve la spec completa en la respuesta
final, con las secciones Problem Statement, Solution, User Stories, Implementation Decisions,
Testing Decisions, Out of Scope y Further Notes.

La skill vive en `../skills/engineering/to-spec/SKILL.md`.

## Requisitos

- Node 22.22+ (probado con 22.23).
- `npm install`.
- OpenCode CLI. En macOS se usa el binario de la app
  (`/Applications/OpenCode.app/Contents/Resources/opencode-cli`) mediante
  `evals/bin/opencode`; también se puede apuntar otro binario con `OPENCODE_CLI_BIN` o dejar
  `opencode` en el `PATH`.
- Copilot CLI (`copilot`) solo para los configs de Copilot.

```sh
npm install
```

## Uso

```sh
# Modelo por defecto: OpenCode / DeepSeek
npm run eval

# Otros modelos de OpenCode
npm run eval:sonnet          # requiere provider anthropic en OpenCode
npm run eval:haiku           # requiere provider anthropic en OpenCode

# Copilot
npm run eval:copilot         # requiere el CLI `copilot`
npm run eval:copilot-sonnet

# Repeticiones frescas
npm run eval -- --repeat 3 --no-cache

# Validar la config sin gastar tokens
npm run eval:validate

# Visor web
npm run view
```

También se puede invocar Promptfoo directamente:

```sh
npx promptfoo eval -c evals/promptfooconfig.yaml --no-cache
npx promptfoo eval -c evals/promptfooconfig.copilot-gpt.yaml --no-cache
```

## Configs

| Fichero | Provider | Modelo | Estado |
| --- | --- | --- | --- |
| `promptfooconfig.yaml` | OpenCode | `nan/deepseek-v4-flash` | Funciona en este entorno |
| `promptfooconfig.sonnet.yaml` | OpenCode | `anthropic/claude-sonnet-4-5` | Requiere provider `anthropic` |
| `promptfooconfig.haiku.yaml` | OpenCode | `anthropic/claude-haiku-4-5` | Requiere provider `anthropic` |
| `promptfooconfig.copilot-gpt.yaml` | Copilot | `gpt-5.4` | Requiere `copilot` |
| `promptfooconfig.copilot-sonnet.yaml` | Copilot | `claude-sonnet-5.5` | Requiere `copilot` |

Cada config define su propio bloque `providers`; para añadir un modelo se copia un config y se
cambia `model`/`size`.

## Estructura

```
evals/
  promptfooconfig*.yaml     # un config por modelo/provider
  prompts/to-spec.md        # petición + invocación de la skill
  assertions/
    spec-sections.js        # check de las 7 secciones
  extensions/
    setup-skill.js          # copia la skill al fixture en beforeAll
  providers/
    process.js              # spawn con timeout, entorno y logs
    opencode.js             # provider custom sobre `opencode run`
    copilot.js              # provider custom sobre `copilot`
  bin/
    opencode                # wrapper que usa el CLI de la app en macOS
  fixtures/
    to-spec/                # workspace base (vacío)
```

`fixtures/to-spec/.agents/skills/to-spec/` se genera en `beforeAll` a partir de
`skills/engineering/to-spec` y se borra en `afterAll`. No se versiona: la skill sigue teniendo
una única fuente de verdad.

## Cómo funciona una ejecución

1. Promptfoo ejecuta el hook `beforeAll` y copia la skill al fixture.
2. El provider crea un workspace temporal y copia el contenido del fixture.
3. Ejecuta el CLI correspondiente con ese workspace como `cwd`.
4. Extrae la respuesta final del agente:
   - OpenCode: últimos eventos `text` del stream JSON.
   - Copilot: `stdout`.
5. OpenCode además normaliza las llamadas a la tool `skill` en `metadata.skillCalls`, para que
   la assertion `skill-used` funcione.
6. Promptfoo ejecuta las assertions y borra el workspace temporal.

El workspace vive fuera del repo, así que el agente no puede leer `evals/`.

## Checks

- `skill-used: to-spec` (solo OpenCode): confirma que el agente invocó la skill.
- `spec-sections` (OpenCode y Copilot): confirma que la respuesta final incluye las 7 secciones
  de la plantilla con el mismo criterio que el harness anterior.

El juez LLM no está en la v1. Si se añade, debe ir con `weight: 0` para que informe sin cambiar
el PASS/FAIL.

## Repeticiones y caché

Para medir estabilidad:

```sh
npm run eval -- --repeat 3 --no-cache
```

`evaluateOptions.cache: false` ya está en los configs, pero `--no-cache` deja la intención
explícita. Un solo run no declara que la skill esté rota.

## Resultados y CI

Promptfoo guarda los resultados en su store local. Para exportarlos:

```sh
npx promptfoo eval -c evals/promptfooconfig.yaml -o evals/results.json
npx promptfoo view
```

Promptfoo devuelve exit code `100` cuando hay fallos. Para CI se usa:

```sh
PROMPTFOO_FAILED_TEST_EXIT_CODE=1 npm run eval:ci
```

## Añadir un modelo

1. Copia `evals/promptfooconfig.yaml` a `evals/promptfooconfig.<nombre>.yaml`.
2. Cambia el bloque `providers.config` (`command`, `model`, `size`).
3. Añade un script en `package.json` si quieres un atajo.
4. Ejecuta `npx promptfoo validate config -c evals/promptfooconfig.<nombre>.yaml`.

## Troubleshooting

- **`Model unavailable`**: el modelo no existe en la configuración de OpenCode. Comprueba
  `opencode models`.
- **`copilot: command not found`**: instala y autentica Copilot CLI, o usa solo los configs de
  OpenCode.
- **La skill no se usa**: revisa que `fixtures/to-spec/.agents/skills/to-spec/SKILL.md` exista
  durante el run (lo crea `beforeAll`) y que `skill_invocation` sea `@to-spec`.
- **`skill-used` falla pero la respuesta es correcta**: revisa `metadata.skillCalls` en el JSON
  de resultados; el agente pudo responder sin invocar la tool.
- **Copilot con `size` no arranca**: revisa la autenticación con `COPILOT_HOME` temporal; el
  provider copia `settings.json` y añade `effortLevel`.

## Nota sobre el SDK nativo

Promptfoo tiene un provider `opencode:sdk`, pero el SDK 1.19.6 no es compatible con el CLI de
la app (2.4.2): falla al arrancar el servidor y al crear la sesión. Por eso se usa un provider
custom sobre `opencode run`, que conserva la autenticación de la app, el aislamiento y
`skill-used`. Si en el futuro el SDK y el CLI se alinean, se puede volver al provider nativo
cambiando solo el bloque `providers`.
