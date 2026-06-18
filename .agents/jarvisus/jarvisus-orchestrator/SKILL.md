---
name: jarvisus-orchestrator
description: Use when routing Jarvisus commands; maps explicit phrases like "jarvisus verificar plan ...", "jarvisus write product spec", "jarvisus write tech spec", "jarvisus spec driven development", and "jarvisus implement specs" to the correct skill.
---

# Jarvisus Orchestrator

Router simple para decidir qué skill de Jarvisus ejecutar.

## Comandos de activación (prioridad máxima)

Si el mensaje del usuario coincide con uno de estos comandos, enruta **directamente** sin heurísticas adicionales:

1. `jarvisus verificar plan '<nombre del archivo>'` → `grill-me`
2. `jarvisus grill me` → `grill-me`
3. `jarvisus write product spec` → `write-product-spec`
4. `jarvisus write tech spec` → `write-tech-spec`
5. `jarvisus spec driven development` → `spec-driven-development`
6. `jarvisus implement specs` → `implement-specs`

Alias aceptados:
- `jarvisus gm` → `grill-me`
- `jarvisus writte product spec` → `write-product-spec`
- `jarvisus wps` → `write-product-spec`
- `jarvisus writte tech spec` → `write-tech-spec`
- `jarvisus wts` → `write-tech-spec`
- `jarvisus spec driven dev` → `spec-driven-development`
- `jarvisus sdd` → `spec-driven-development`
- `jarvisus implement spec` → `implement-specs`
- `jarvisus is` → `implement-specs`

## Reglas de detección

- Ignorar mayúsculas/minúsculas.
- Ignorar espacios extra entre palabras.
- Para `verificar plan`, aceptar comillas simples o dobles en el nombre de archivo.
- Si viene `jarvisus verificar plan` sin archivo, igualmente enrutar a `grill-me` y pedir el archivo faltante.

Patrones esperados (referencia):

- `^jarvisus\s+verificar\s+plan(?:\s+['\"].+['\"])?\s*$`
- `^jarvisus\s+grill\s+me\s*$`
- `^jarvisus\s+gm\s*$`
- `^jarvisus\s+write\s+product\s+spec\s*$`
- `^jarvisus\s+writte\s+product\s+spec\s*$`
- `^jarvisus\s+wps\s*$`
- `^jarvisus\s+write\s+tech\s+spec\s*$`
- `^jarvisus\s+writte\s+tech\s+spec\s*$`
- `^jarvisus\s+wts\s*$`
- `^jarvisus\s+spec\s+driven\s+development\s*$`
- `^jarvisus\s+spec\s+driven\s+dev\s*$`
- `^jarvisus\s+sdd\s*$`
- `^jarvisus\s+implement\s+specs\s*$`
- `^jarvisus\s+implement\s+spec\s*$`
- `^jarvisus\s+is\s*$`

## Mapeo de skills

### `grill-me`
- Se activa con: `jarvisus verificar plan '<archivo>'` o `jarvisus grill me` (alias: `gm`)
- Objetivo: entrevistar y tensionar el plan/diseño con preguntas una por una hasta cerrar huecos.

### `write-product-spec`
- Se activa con: `jarvisus write product spec` (alias: `writte`, `wps`)
- Objetivo: redactar `PRODUCT.md` con comportamiento, invariantes y edge cases desde perspectiva de usuario.

### `write-tech-spec`
- Se activa con: `jarvisus write tech spec` (alias: `writte`, `wts`)
- Objetivo: redactar `TECH.md` con plan de implementación, arquitectura, validación y secuenciación.

### `spec-driven-development`
- Se activa con: `jarvisus spec driven development` (alias: `spec driven dev`, `sdd`)
- Objetivo: ejecutar flujo spec-first (cuándo crear `PRODUCT.md`/`TECH.md`, en qué orden, y cómo mantenerlos actualizados durante implementación).

### `implement-specs`
- Se activa con: `jarvisus implement specs` (alias: `implement spec`, `is`)
- Objetivo: implementar una feature aprobada desde specs, manteniendo código y specs sincronizados durante la ejecución.

## Fallback (si no hay comando explícito)

- Intención de stress-test por preguntas → `grill-me`
- Intención de escribir PRD/PRODUCT spec → `write-product-spec`
- Intención de escribir tech spec/implementation plan → `write-tech-spec`
- Intención de orquestar flujo spec-first end-to-end → `spec-driven-development`
- Intención de ejecutar implementación desde specs aprobadas → `implement-specs`

## Política de ejecución

1. Detecta si hay comando explícito `jarvisus ...`.
2. Si coincide, invoca la skill mapeada inmediatamente.
3. Si no coincide, usa fallback por intención.
4. Si hay ambigüedad, pregunta una sola aclaración corta.
