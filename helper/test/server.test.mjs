import assert from "node:assert/strict";
import { chmod, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { loadConfig } from "../config.mjs";
import { createServer } from "../server.mjs";
import { parseReply } from "../tailor.mjs";

// Stand-ins for Claude Code and Tectonic, so the tests need neither.
const EXTENSION = "chrome-extension://test";
const GOOD = "COMPANY: Acme, Inc.\nROLE: Dev / Ops\n\\documentclass{article}\n\\begin{document}hi\\end{document}";
let dir, config, server, port;

async function script(name, body) {
  const file = path.join(dir, name);
  await writeFile(file, `#!${process.execPath}\n${body}`);
  await chmod(file, 0o755);
  return file;
}

const fakeClaude = (replies) =>
  script(
    "claude.cjs",
    `const fs = require("fs"); const log = ${JSON.stringify(path.join(dir, "prompts.json"))};
     const seen = fs.existsSync(log) ? JSON.parse(fs.readFileSync(log)) : [];
     seen.push({ prompt: fs.readFileSync(0, "utf8"), args: process.argv.slice(2) });
     fs.writeFileSync(log, JSON.stringify(seen));
     const replies = ${JSON.stringify(replies)};
     process.stdout.write(replies[Math.min(seen.length, replies.length) - 1]);`,
  );

const prompts = async () => JSON.parse(await readFile(path.join(dir, "prompts.json"), "utf8"));

function call(method, url, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, method, path: url, headers }, async (res) => {
      let text = "";
      for await (const chunk of res) text += chunk;
      resolve({ status: res.statusCode, text, json: () => JSON.parse(text) });
    });
    req.on("error", reject);
    req.end(body);
  });
}

const post = (jobDescription, origin = EXTENSION) =>
  call("POST", "/jobs", { body: JSON.stringify({ jobDescription }), headers: { origin } });

async function finish(jobDescription) {
  const { id } = (await post(jobDescription)).json();
  for (;;) {
    const job = (await call("GET", `/jobs/${id}`)).json();
    if (job.status !== "running") return { id, ...job };
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

before(async () => {
  const sample = path.join(import.meta.dirname, "../sample");
  const file = path.join(await mkdtemp(path.join(tmpdir(), "resume-test-")), "config.json");
  await writeFile(
    file,
    JSON.stringify({
      cv: path.join(sample, "cv.md"),
      template: path.join(sample, "resume.tex"),
      rules: [path.join(sample, "rules.md")],
      outputDir: ".",
    }),
  );
  config = loadConfig(file);
  server = createServer(config);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;
});
after(() => {
  server.close();
  server.closeAllConnections();
});

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "resume-test-"));
  config.outputDir = await mkdtemp(path.join(dir, "out-"));
  config.claudeCommand = await fakeClaude([GOOD]);
  // Fails on "BROKEN"; reports 2 pages on "LONG".
  config.tectonicCommand = await script(
    "tectonic.cjs",
    `const fs = require("fs"); const tex = fs.readFileSync("resume.tex", "utf8");
     if (tex.includes("BROKEN")) { fs.writeFileSync("resume.log", "! Undefined control sequence."); process.exit(1); }
     fs.writeFileSync("resume.pdf", "%PDF-fake");
     fs.writeFileSync("resume.log", "Output written on resume.xdv (" + (tex.includes("LONG") ? "2 pages" : "1 page") + ", 9 bytes).");`,
  );
});

test("saves a PDF named after the company and role, without overwriting", async () => {
  const first = await finish("Backend role");
  assert.equal(first.status, "done", first.error);
  assert.ok(first.elapsedMs >= 0);
  assert.equal(path.basename(first.file), "Resume_Acme-Inc_Dev-Ops.pdf");
  assert.equal((await call("GET", `/jobs/${first.id}/pdf`)).text, "%PDF-fake");
  const second = await finish("Backend role");
  assert.equal(path.basename(second.file), "Resume_Acme-Inc_Dev-Ops-2.pdf");
  assert.equal((await readdir(config.outputDir)).length, 2);
});

test("gives Claude the local files and the job description, but no tools", async () => {
  await finish("Needs COBOL");
  const [{ prompt, args }] = await prompts();
  assert.match(prompt, /Sam Sample/);
  assert.match(prompt, /strong past-tense verb/);
  assert.match(prompt, /<job_page_text>\nNeeds COBOL\n/);
  assert.equal(args[args.indexOf("--tools") + 1], "");
});

test("retries with the LaTeX log when the document doesn't compile", async () => {
  config.claudeCommand = await fakeClaude([GOOD.replace("hi", "BROKEN"), GOOD]);
  assert.equal((await finish("x")).status, "done");
  assert.match((await prompts())[1].prompt, /Undefined control sequence/);
});

test("fails with the LaTeX error after three broken attempts", async () => {
  config.claudeCommand = await fakeClaude([GOOD.replace("hi", "BROKEN")]);
  const job = await finish("x");
  assert.equal(job.status, "failed");
  assert.match(job.error, /after 3 attempts[^]*Undefined control sequence/);
});

test("still saves a resume that stays too long, with a warning", async () => {
  config.claudeCommand = await fakeClaude([GOOD.replace("hi", "LONG")]);
  const job = await finish("x");
  assert.equal(job.status, "done");
  assert.match(job.warnings[0], /2 pages/);
});

test("reports a missing job description and a missing Claude Code", async () => {
  config.claudeCommand = await fakeClaude(["NO_JOB_DESCRIPTION"]);
  assert.match((await finish("cookie banner")).error, /No job description found/);
  config.claudeCommand = "no-such-claude";
  assert.match((await finish("x")).error, /isn't installed/);
});

test("rejects websites, rebinding hosts, and bad input", async () => {
  assert.equal((await post("x", "https://evil.example")).status, 403);
  assert.equal((await call("POST", "/jobs", { body: "{}" })).status, 403);
  assert.equal((await call("GET", "/jobs/x", { headers: { host: "evil.example:8765" } })).status, 403);
  assert.equal((await post("  ")).status, 400);
  assert.equal((await call("POST", "/jobs", { body: "null", headers: { origin: EXTENSION } })).status, 400);
  assert.equal((await post("x".repeat(300_000))).status, 413);
  assert.equal((await call("GET", "/jobs/unknown")).status, 404);
});

test("parseReply drops code fences and commentary", () => {
  const { tex, company } = parseReply(`${GOOD.replace("\\documentclass", "```latex\n\\documentclass")}\n\`\`\`\nDone!`);
  assert.equal(company, "Acme, Inc.");
  assert.ok(tex.startsWith("\\documentclass") && tex.endsWith("\\end{document}\n"));
});
