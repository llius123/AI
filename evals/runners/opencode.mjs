import { spawnCapture } from "../lib/runner.mjs";

export default {
  name: "opencode",
  defaultCommand: "opencode",
  versionArgs: ["--version"],
  skillsDir: ".agents/skills",
  skillPrefix: "@to-spec",

  build({ prompt, model, size, sizeMode = "suffix", command }) {
    const args = ["run", "--standalone", "--format", "json", "--auto"];
    const effectiveModel = size && sizeMode === "suffix" ? `${model}#${size}` : model;

    args.push("--model", effectiveModel);

    if (size && sizeMode === "flag") {
      args.push("--variant", size);
    }

    args.push(prompt);
    return { command, args };
  },

  // El stream JSON incluye la salida de las tools (por ejemplo, el texto completo de
  // la skill). Para evaluar la respuesta solo nos interesan las partes de texto del
  // último mensaje del asistente.
  finalText({ stdout }) {
    const messages = [];
    for (const line of stdout.split("\n")) {
      if (!line.trim()) continue;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      if (event?.type !== "text" || typeof event.part?.text !== "string") continue;

      const messageID = event.part.messageID ?? null;
      const last = messages[messages.length - 1];
      if (last && messageID && last.messageID === messageID) {
        last.text.push(event.part.text);
      } else {
        messages.push({ messageID, text: [event.part.text] });
      }
    }

    return messages[messages.length - 1]?.text.join("") ?? "";
  },

  run({ command, args, cwd, env, timeoutMs }) {
    return spawnCapture({ command, args, cwd, env, timeoutMs });
  },
};
