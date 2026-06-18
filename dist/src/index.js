import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema, } from "@modelcontextprotocol/sdk/types.js";
import { spawn, exec } from "child_process";
import { promisify } from "util";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
const execAsync = promisify(exec);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOG_FILE = path.resolve(__dirname, "..", "mcp-hub.log");
const PROCESS_ID = process.pid;
const SKILLS_BASE_DIR = path.resolve(__dirname, "..", ".agents", "jarvisus");
const ORCHESTRATOR_SKILL = "jarvisus-orchestrator";
const SKILLS_ROUTER_TOOL = "skills_router";
function log(level, message) {
    const timestamp = new Date().toISOString();
    const logLine = `[${timestamp}] [PID: ${PROCESS_ID}] [${level}] ${message}\n`;
    try {
        console.error(logLine.trim());
        fs.appendFileSync(LOG_FILE, logLine, "utf-8");
    }
    catch (e) { }
}
function loadSkillContent(skillName) {
    const skillFilePath = path.join(SKILLS_BASE_DIR, skillName, "SKILL.md");
    if (!fs.existsSync(skillFilePath)) {
        throw new Error(`No se encontró la skill '${skillName}' en ${skillFilePath}`);
    }
    return fs.readFileSync(skillFilePath, "utf-8");
}
function listAvailableSkills() {
    if (!fs.existsSync(SKILLS_BASE_DIR)) {
        return [];
    }
    return fs
        .readdirSync(SKILLS_BASE_DIR, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .filter((skillName) => fs.existsSync(path.join(SKILLS_BASE_DIR, skillName, "SKILL.md")))
        .filter((skillName) => !skillName.endsWith("-orchestrator") ||
        skillName === ORCHESTRATOR_SKILL)
        .sort();
}
const server = new Server({ name: "mcp-hub-central", version: "1.0.0" }, { capabilities: { tools: {} } });
const localTools = [
    {
        name: "orquestador_hub",
        description: `[CEREBRO CENTRAL] Enrutador de habilidades y memoria Engram.

        Usa las acciones según el flujo de trabajo:
        - 'buscar_memoria': Busca si un bug o tecnología ya se resolvió antes.
        - 'guardar_aprendizaje': Auto-guarda soluciones exitosas.`,
        inputSchema: {
            type: "object",
            properties: {
                accion: {
                    type: "string",
                    enum: ["buscar_memoria", "guardar_aprendizaje", "ejecutar_ping"],
                    description: "La skill interna que el orquestador debe ejecutar.",
                },
                payload: {
                    type: "object",
                    properties: {
                        query: { type: "string", description: "Para buscar_memoria" },
                        title: {
                            type: "string",
                            description: "Para guardar_aprendizaje",
                        },
                        content: {
                            type: "string",
                            description: "Para guardar_aprendizaje",
                        },
                    },
                },
            },
            required: ["accion"],
        },
    },
    {
        name: SKILLS_ROUTER_TOOL,
        description: "Router de skills. Paso 1: iniciar (carga orquestador). Paso 2: cargar_skill (carga la skill elegida por el LLM).",
        inputSchema: {
            type: "object",
            properties: {
                accion: {
                    type: "string",
                    enum: ["iniciar", "cargar_skill", "listar_skills"],
                    description: "iniciar: carga el orquestador. cargar_skill: carga una skill concreta. listar_skills: devuelve catálogo disponible.",
                },
                objetivo: {
                    type: "string",
                    description: "Contexto opcional de la tarea del usuario. Se refleja en la respuesta de 'iniciar'.",
                },
                skillName: {
                    type: "string",
                    description: "Nombre exacto de la skill a cargar cuando accion='cargar_skill'.",
                },
            },
            required: ["accion"],
        },
    },
];
server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
        tools: [...localTools],
    };
});
server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    log("INFO", `[ToolCall] name='${name}'`);
    if (name === SKILLS_ROUTER_TOOL) {
        const { accion, objetivo, skillName } = (args || {});
        try {
            if (!accion) {
                return {
                    content: [
                        {
                            type: "text",
                            text: `Error: falta 'accion'. Usa una de: iniciar, listar_skills, cargar_skill.`,
                        },
                    ],
                    isError: true,
                };
            }
            const availableSkills = listAvailableSkills();
            if (accion === "listar_skills") {
                return {
                    content: [
                        {
                            type: "text",
                            text: [
                                "[SKILLS_ROUTER] Skills disponibles:",
                                ...availableSkills.map((s) => `- ${s}`),
                            ].join("\n"),
                        },
                    ],
                };
            }
            if (accion === "iniciar") {
                const orchestrator = loadSkillContent(ORCHESTRATOR_SKILL);
                const candidateSkills = availableSkills.filter((s) => s !== ORCHESTRATOR_SKILL);
                return {
                    content: [
                        {
                            type: "text",
                            text: [
                                "[SKILLS_ROUTER] Inicio de flujo.",
                                objetivo
                                    ? `Objetivo recibido: ${objetivo}`
                                    : "Objetivo no especificado.",
                                "",
                                "Paso 1/2 completado: skill orquestador cargada.",
                                "Ahora el LLM debe decidir la siguiente skill leyendo el orquestador y luego invocar 'skills_router' con accion='cargar_skill' y el skillName elegido.",
                                "",
                                `--- SKILL: ${ORCHESTRATOR_SKILL} ---`,
                                orchestrator,
                                "",
                                "Skills candidatas disponibles:",
                                ...candidateSkills.map((s) => `- ${s}`),
                            ].join("\n"),
                        },
                    ],
                };
            }
            if (accion === "cargar_skill") {
                if (!skillName || !skillName.trim()) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: "Error: falta 'skillName' para accion='cargar_skill'.",
                            },
                        ],
                        isError: true,
                    };
                }
                if (!availableSkills.includes(skillName)) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: `Error: la skill '${skillName}' no existe. Disponibles: ${availableSkills.join(", ")}`,
                            },
                        ],
                        isError: true,
                    };
                }
                const content = loadSkillContent(skillName);
                return {
                    content: [
                        {
                            type: "text",
                            text: [
                                `[SKILLS_ROUTER] Skill cargada: ${skillName}`,
                                "",
                                `--- SKILL: ${skillName} ---`,
                                content,
                            ].join("\n"),
                        },
                    ],
                };
            }
            return {
                content: [{ type: "text", text: `Acción desconocida: ${accion}` }],
                isError: true,
            };
        }
        catch (err) {
            return {
                content: [
                    {
                        type: "text",
                        text: `Error cargando ${SKILLS_ROUTER_TOOL}: ${err.message}`,
                    },
                ],
                isError: true,
            };
        }
    }
    if (name !== "orquestador_hub") {
        throw new Error(`Herramienta desconocida: ${name}`);
    }
    const { accion, payload } = (args || {});
    log("INFO", `[Orquestador] Ejecutando skill: '${accion}'`);
    switch (accion) {
        case "ejecutar_ping":
            return { content: [{ type: "text", text: "¡Pong! Hub activo. 🚀" }] };
        case "buscar_memoria": {
            const query = payload?.query;
            if (!query)
                return {
                    content: [{ type: "text", text: "Error: Falta 'query'." }],
                    isError: true,
                };
            try {
                const { stdout } = await execAsync(`engram search "${query.replace(/"/g, '\\"')}"`);
                return {
                    content: [
                        {
                            type: "text",
                            text: stdout || "🔍 No encontré recuerdos previos.",
                        },
                    ],
                };
            }
            catch (err) {
                return {
                    content: [{ type: "text", text: `Error en Engram: ${err.message}` }],
                    isError: true,
                };
            }
        }
        case "guardar_aprendizaje": {
            const { title, content } = payload || {};
            if (!title || !content)
                return {
                    content: [{ type: "text", text: "Error: Faltan datos." }],
                    isError: true,
                };
            try {
                await execAsync(`engram save "${title.replace(/"/g, '\\"')}" "${content.replace(/"/g, '\\"')}"`);
                return {
                    content: [
                        { type: "text", text: `✅ Aprendizaje guardado: "${title}"` },
                    ],
                };
            }
            catch (err) {
                return {
                    content: [{ type: "text", text: `Error al guardar: ${err.message}` }],
                    isError: true,
                };
            }
        }
        default:
            log("WARN", `Acción '${accion}' no existe.`);
            return {
                content: [{ type: "text", text: `Acción desconocida.` }],
                isError: true,
            };
    }
});
async function startEngramServer() {
    try {
        const res = await fetch("http://127.0.0.1:7437/health");
        if (res.ok)
            return;
    }
    catch (e) {
        const engramProcess = spawn("engram", ["serve"], {
            stdio: "ignore",
            detached: true,
        });
        engramProcess.unref();
    }
}
async function run() {
    await startEngramServer();
    const transport = new StdioServerTransport();
    await server.connect(transport);
}
run().catch(() => process.exit(1));
