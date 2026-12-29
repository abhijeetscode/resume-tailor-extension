import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const here = import.meta.dirname;

const DEFAULTS = {
  outputDir: "~/Downloads",
  latex: "pdflatex",
  maxPages: 1,
  model: null,
  keepTex: false,
  claudeCommand: "claude",
};

const SAMPLE = { cv: "sample/cv.md", template: "sample/resume.tex", rules: ["sample/rules.md"] };

export function loadConfig(file = path.join(here, "config.json")) {
  const sample = !existsSync(file);
  const config = { ...DEFAULTS, ...(sample ? SAMPLE : JSON.parse(readFileSync(file, "utf8"))), sample };
  const base = sample ? here : path.dirname(file);
  const resolve = (p) => path.resolve(base, p.replace(/^~(?=\/|$)/, homedir()));

  if (!config.cv || !config.template) throw new Error(`${file} must set "cv" and "template"`);
  // lualatex is left out on purpose: it lets a document run code.
  if (!["pdflatex", "xelatex"].includes(config.latex)) throw new Error('"latex" must be "pdflatex" or "xelatex"');

  config.cv = resolve(config.cv);
  config.template = resolve(config.template);
  config.rules = (config.rules ?? []).map(resolve);
  config.outputDir = resolve(config.outputDir);
  for (const p of [config.cv, config.template, ...config.rules, config.outputDir]) {
    if (!existsSync(p)) throw new Error(`Not found: ${p}`);
  }
  return config;
}
