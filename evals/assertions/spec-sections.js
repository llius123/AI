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
  const text = typeof output === "string" ? output : JSON.stringify(output);

  const missing = SECTIONS.filter(
    (name) =>
      !new RegExp(`(^|\\n)\\s*(#{1,6}\\s*|\\*\\*)${name}\\b`, "i").test(text),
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
