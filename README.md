# `to-spec`

Repositorio de la skill `to-spec` y de sus evals.

## Qué hace la skill

`to-spec` convierte la conversación actual (y lo que ya se sabe del repositorio) en una spec.
No entrevista al usuario: sintetiza el contexto y devuelve la spec completa en la respuesta
final.

Vive en [`skills/engineering/to-spec/SKILL.md`](skills/engineering/to-spec/SKILL.md) y genera
estas secciones:

- Problem Statement
- Solution
- User Stories
- Implementation Decisions
- Testing Decisions
- Out of Scope
- Further Notes

## Ejecutar las evals

Las evals usan Promptfoo y lanzan OpenCode (o Copilot) con la skill instalada en un workspace
temporal. Hay un config por CLI en `evals/configs/` (los modelos se eligen con `--filter-providers`).

```sh
# Instalar dependencias
npm install

# Modelo por defecto: OpenCode / DeepSeek
npm run eval

# Otros modelos de OpenCode
npm run eval:sonnet
npm run eval:haiku

# Copilot
npm run eval:copilot
npm run eval:copilot-sonnet

# Repeticiones frescas y visor de resultados
npm run eval -- --repeat 3 --no-cache
npm run view
```

Notas:

- `npm run eval` usa `nan/deepseek-v4-flash`.
- `npm run eval:sonnet` y `npm run eval:haiku` requieren el provider `anthropic` en OpenCode.
- `npm run eval:copilot` y `npm run eval:copilot-sonnet` requieren el CLI `copilot`.

La guía completa (requisitos, estructura, cómo añadir modelos y troubleshooting) está en
[`evals/README.md`](evals/README.md).
