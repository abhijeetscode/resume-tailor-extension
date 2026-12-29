import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import http from "node:http";
import { loadConfig } from "./config.mjs";
import { tailor } from "./tailor.mjs";

// Also set in extension/popup.js.
const PORT = 8765;
const MAX_BODY_BYTES = 200_000;
const MAX_RUNNING = 3;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    // Keep reading past the limit: stopping early resets the connection, and
    // the popup would never see the error.
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (size > MAX_BODY_BYTES) throw new HttpError(413, "That text is too long.");
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Invalid JSON.");
  }
}

export function createServer(config) {
  const jobs = new Map();
  const startTimes = new Map();

  function start(jobDescription) {
    const id = randomUUID();
    const job = { status: "running", step: "Starting", sample: config.sample, warnings: [] };
    jobs.set(id, job);
    startTimes.set(id, Date.now());
    tailor(jobDescription, config, (step) => (job.step = step)).then(
      (result) => {
        Object.assign(job, result, { status: "done" });
        console.log(`Saved ${result.file}`);
      },
      (error) => {
        Object.assign(job, { status: "failed", error: error.message });
        console.error(`Failed: ${error.message}`);
      },
    );
    return id;
  }

  async function handle(req, res) {
    // Stops a website from reaching the helper by pointing its domain at 127.0.0.1.
    if (!/^127\.0\.0\.1(:\d+)?$/.test(req.headers.host ?? "")) throw new HttpError(403, "Forbidden.");

    if (req.method === "POST" && req.url === "/jobs") {
      // Browsers set Origin themselves, so a website can't pass as an extension.
      if (!req.headers.origin?.startsWith("chrome-extension://")) throw new HttpError(403, "Forbidden.");
      const body = await readJson(req);
      const jobDescription = typeof body?.jobDescription === "string" ? body.jobDescription.trim() : "";
      if (!jobDescription) throw new HttpError(400, "The job description is empty.");
      if ([...jobs.values()].filter((job) => job.status === "running").length >= MAX_RUNNING) {
        throw new HttpError(429, `${MAX_RUNNING} resumes are already in progress. Try again shortly.`);
      }
      return sendJson(res, 202, { id: start(jobDescription) });
    }

    const [, id, pdf] = req.url.match(/^\/jobs\/([\w-]+)(\/pdf)?$/) ?? [];
    const job = jobs.get(id);
    if (req.method !== "GET" || !job) throw new HttpError(404, "Not found. The helper may have restarted; generate again.");
    if (!pdf) return sendJson(res, 200, { ...job, elapsedMs: Date.now() - startTimes.get(id) });
    if (job.status !== "done") throw new HttpError(409, "The PDF isn't ready.");
    const data = await readFile(job.file).catch(() => {
      throw new HttpError(404, "The PDF was moved or deleted.");
    });
    res.writeHead(200, { "Content-Type": "application/pdf" }).end(data);
  }

  function sendJson(res, status, body) {
    res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (!error.status) console.error(error);
      sendJson(res, error.status ?? 500, { error: error.status ? error.message : "The helper hit an unexpected error." });
    });
  });
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const config = loadConfig();
  createServer(config).listen(PORT, "127.0.0.1", () => {
    console.log(`Resume helper running on http://127.0.0.1:${PORT}`);
    console.log(`CV: ${config.cv}`);
    console.log(`PDFs go to: ${config.outputDir}`);
    if (config.sample) console.warn("Using the SAMPLE CV. Copy config.example.json to config.json to use yours.");
  });
}
