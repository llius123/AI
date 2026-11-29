const SECTIONS = [
  "Problem Statement",
  "Solution",
  "User Stories",
  "Implementation Decisions",
  "Testing Decisions",
  "Out of Scope",
  "Further Notes",
];

export function checks(ctx) {
  // Solo miramos la respuesta final del agente, no el stream completo (que
  // incluye la salida de la tool `skill`).
  const output = ctx.finalOutput ?? ctx.run.stdout;

  const missing = SECTIONS.filter(
    (name) => !new RegExp(`(^|\\n)\\s*(#{1,6}\\s*|\\*\\*)${name}\\b`, "i").test(output),
  );

  return [
    {
      id: "spec-follows-template",
      pass: missing.length === 0,
      detail:
        missing.length === 0
          ? "La respuesta incluye las 7 secciones de la plantilla"
          : `Faltan secciones: ${missing.join(", ")}`,
    },
  ];
}

// Esta eval es determinista: no necesita juez.
export const judge = [];
