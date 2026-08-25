const fs = require("node:fs/promises");
const fsSync = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const rootDir = __dirname;
const dataDir = path.join(rootDir, "data");
const stateFile = path.join(dataDir, "gooaly-state.json");
const port = Number(process.env.PORT || 4174);

// Load .env file into process.env (simple key=value parser, no dependency needed)
(function loadEnv() {
  const envPath = path.join(rootDir, ".env");
  if (!fsSync.existsSync(envPath)) return;
  const lines = fsSync.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx < 1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
})();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host}`);

    // Serve Supabase public config to the browser (no secrets here — anon key only)
    if (url.pathname === "/config.js") {
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      response.end(
        `window.SUPABASE_URL = ${JSON.stringify(supabaseUrl)};\n` +
        `window.SUPABASE_ANON_KEY = ${JSON.stringify(supabaseAnonKey)};\n`
      );
      return;
    }

    if (url.pathname === "/api/state" && request.method === "GET") {
      return sendJson(response, 200, await readState());
    }

    if (url.pathname === "/api/state" && request.method === "PUT") {
      const payload = await readRequestJson(request);
      const cleanState = sanitizeState(payload);
      await writeState(cleanState);
      return sendJson(response, 200, cleanState);
    }

    if (url.pathname.startsWith("/api/")) {
      return sendJson(response, 404, { error: "API route not found" });
    }

    return serveStatic(url.pathname, response);
  } catch (error) {
    return sendJson(response, 500, { error: error.message });
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Gooaly running at http://127.0.0.1:${port}`);
  console.log(`Data file: ${stateFile}`);
});

async function readState() {
  try {
    const raw = await fs.readFile(stateFile, "utf8");
    return sanitizeState(JSON.parse(raw));
  } catch (error) {
    if (error.code === "ENOENT") {
      return { tasks: [] };
    }
    throw error;
  }
}

async function writeState(state) {
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(stateFile, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

function sanitizeState(input) {
  const tasks = Array.isArray(input?.tasks) ? input.tasks : [];
  return {
    tasks: tasks.map((task) => ({
      id: String(task.id || `t${Date.now()}`),
      title: String(task.title || "Untitled task").slice(0, 160),
      note: String(task.note || "No note").slice(0, 500),
      category: String(task.category || "Personal").slice(0, 60),
      priority: ["High", "Medium", "Low"].includes(task.priority) ? task.priority : "Medium",
      planned: clampMinutes(task.planned),
      actual: clampMinutes(task.actual),
      status: task.status === "done" ? "done" : "todo",
      date: isDateKey(task.date) ? task.date : todayKey(),
      completedAt: task.completedAt ? String(task.completedAt).slice(0, 20) : null
    }))
  };
}

function clampMinutes(value) {
  const minutes = Math.round(Number(value) || 0);
  return Math.max(0, Math.min(minutes, 24 * 60));
}

function isDateKey(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function todayKey() {
  const date = new Date();
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function readRequestJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        request.destroy();
        reject(new Error("Request body too large"));
      }
    });
    request.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    request.on("error", reject);
  });
}

async function serveStatic(pathname, response) {
  const decodedPath = decodeURIComponent(pathname);
  const requestedPath = decodedPath === "/" ? "/index.html" : decodedPath;
  const filePath = path.normalize(path.join(rootDir, requestedPath));

  const relative = path.relative(rootDir, filePath);
  const isSafe = !relative.startsWith("..") && !path.isAbsolute(relative);
  if (!isSafe) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }

    const ext = path.extname(filePath);
    response.writeHead(200, { "Content-Type": contentTypes[ext] || "application/octet-stream" });
    response.end(await fs.readFile(filePath));
  } catch (error) {
    if (error.code === "ENOENT") {
      response.writeHead(404);
      response.end("Not found");
      return;
    }
    throw error;
  }
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}
