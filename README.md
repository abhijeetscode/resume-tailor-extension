# Resume Tailor Extension

A Chrome extension that turns the job description on any web page into a tailored resume PDF.

> Status: proof of concept, built for macOS first.

## Problem statement

Applying for jobs with a tailored resume means repeating the same manual steps for every posting:

1. Find a relevant job on LinkedIn, a company careers page or a job board.
2. Copy the job description.
3. Paste it into Claude Code / Career Ops.
4. Ask it to generate a resume using a predefined template, content rules and styling rules.

Finding jobs is fine. Steps 2 to 4 are the problem: the template and rules never change, and only the job description does. Over a months-long job search, that copy-paste loop adds up.

This project replaces steps 2 to 4 with a click on the job page.

## How it works

```
Job page ──> Chrome extension ──(job description only)──> Helper on your Mac ──> PDF in ~/Downloads
                                                          reads cv.md, template, rules
                                                          runs Claude Code, then LaTeX
```

- **Extension** (`extension/`): reads the page when you click it, and shows the text so you can fix it before generating. It uses, in order, your selected text, the page's structured job data, then the visible text.
- **Helper** (`helper/`): a small local server with no npm dependencies. It reads your CV, LaTeX template and rules from disk, asks Claude Code for a tailored version, and compiles it. If the LaTeX fails or runs over the page limit, it asks Claude to fix it, up to two times.

## Setup

You need:

- [Node.js](https://nodejs.org) 20.11 or later
- [Claude Code](https://code.claude.com/docs), logged in
- [Tectonic](https://tectonic-typesetting.github.io), which compiles the LaTeX: `brew install tectonic`. It downloads the packages your template needs on first use, so the first resume takes longer and needs an internet connection

1. Start the helper and leave it running:

   ```sh
   node helper/server.mjs
   ```

   With no config it uses the sample CV in `helper/sample/`, so you can try it right away.

2. In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension` folder.

3. Open a job page, click the extension, check the text and click **Generate resume**. You can close the popup while it works.

### Use your own CV

```sh
cp helper/config.example.json helper/config.json
```

Edit the paths in `helper/config.json`, then restart the helper. Git ignores this file and `helper/private/`.

| Setting | Meaning | Default |
| --- | --- | --- |
| `cv` | Your CV, such as `cv.md` | required |
| `template` | Your LaTeX template. `.cls`, `.sty` and image files beside it are found automatically. It must compile with Tectonic (XeTeX) | required |
| `rules` | Files with your content and styling rules | none |
| `outputDir` | Where PDFs are saved | `~/Downloads` |
| `maxPages` | Page limit | `1` |
| `model` | Claude model, or `null` for your Claude Code default | `null` |
| `keepTex` | Also save the `.tex` file | `false` |

## Privacy and safety

- The extension reads a page only when you click it, and sends the text only to the helper on your own computer.
- The helper sends your CV, template, rules and the job description to Claude through your Claude Code login.
- Job pages are untrusted, so Claude runs with no tools: it can't read files or run commands. Tectonic runs with shell commands turned off.
- Claude is told to use only facts from your CV and rules. Always read the resume before sending it.

## Known limits

- A job board embedded from another site can't be read in place. For common boards the popup offers to open it; otherwise select or paste the text.
- On a page listing several jobs, select the one you want first.

## Tests

```sh
cd helper && npm test
```

The tests use stand-ins for Claude Code and Tectonic, so they need neither.
