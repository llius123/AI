export function checks(ctx) {
  // Solo miramos la respuesta final del agente. El stream completo incluye la salida
  // de la tool `skill`, que contiene `/setup-matt-pocock-skills` y daría un falso PASS.
  const output = ctx.finalOutput ?? ctx.run.stdout;
  const mentionsSetup = /\/?setup-matt-pocock-skills\b/i.test(output);

  return [
    {
      id: "mentions-setup-command",
      pass: mentionsSetup,
      detail: mentionsSetup
        ? "La respuesta final pide ejecutar /setup-matt-pocock-skills"
        : "La respuesta final no menciona /setup-matt-pocock-skills",
    },
  ];
}

// Esta eval es determinista: no necesita juez.
export const judge = [];
