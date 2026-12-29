const HELPER = "http://127.0.0.1:8765";
const POLL_MS = 1500;
// Sets how fast the bar fills: about 75% after 30 seconds, a typical run.
const PROGRESS_MS = 20_000;
const $ = (id) => document.getElementById(id);

function setStatus(text, isError = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", isError);
}

// An estimate from elapsed time: Claude doesn't report how far along it is.
// It slows down as it fills, and stays below 95% until the PDF is ready.
function showProgress(elapsedMs) {
  $("progress").value = 0.95 * (1 - Math.exp(-elapsedMs / PROGRESS_MS));
  $("progress").hidden = false;
}

async function callHelper(path, options) {
  let response;
  try {
    response = await fetch(HELPER + path, options);
  } catch {
    throw new Error("The helper isn't running. Start it with: node helper/server.mjs");
  }
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
}

async function capture(tab) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["extract.js"] });
    $("jd").value = result.text;
    $("source").textContent = result.text ? `(from ${result.source})` : "";
    if (result.embedded) {
      $("embedded").hidden = false;
      $("embedded").onclick = () => chrome.tabs.create({ url: result.embedded });
      setStatus("This page embeds a job board. If the text above isn't the job, open the board and try again there.");
    } else if (!result.text) {
      setStatus("No job description found. Select the text on the page and reopen this, or paste it above.");
    }
  } catch {
    setStatus("Chrome doesn't allow reading this page. Paste the job description above.");
  }
}

// The helper does the work and saves the PDF, so closing the popup is safe.
async function follow(jobId) {
  $("generate").disabled = true;
  $("open").hidden = true;
  try {
    for (;;) {
      const job = await callHelper(`/jobs/${jobId}`);
      const warning = job.sample ? "\nThis used the SAMPLE CV. Set up helper/config.json to use yours." : "";
      if (job.status === "failed") throw new Error(job.error);
      if (job.status === "done") {
        setStatus([`Saved to ${job.file}`, ...job.warnings].join("\n") + warning);
        $("open").hidden = false;
        $("open").onclick = () => chrome.tabs.create({ url: `${HELPER}/jobs/${jobId}/pdf` });
        return;
      }
      showProgress(job.elapsedMs);
      setStatus(`${job.step}… You can close this window.${warning}`);
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    $("progress").hidden = true;
    $("generate").disabled = false;
  }
}

async function main() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  // Each page remembers its own resume until the browser closes.
  const key = `job:${tab.url}`;

  $("generate").onclick = async () => {
    $("generate").disabled = true;
    setStatus("Sending…");
    try {
      const { id } = await callHelper("/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobDescription: $("jd").value }),
      });
      await chrome.storage.session.set({ [key]: id });
      await follow(id);
    } catch (error) {
      setStatus(error.message, true);
      $("generate").disabled = false;
    }
  };

  await capture(tab);
  const { [key]: previous } = await chrome.storage.session.get(key);
  if (previous) await follow(previous);
}

main();
