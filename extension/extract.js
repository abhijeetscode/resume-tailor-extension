// Injected into the current page when the popup opens. The value of the last
// expression is returned to the popup.
(() => {
  const MAX_CHARS = 40000;
  const MIN_CHARS = 200;

  const clean = (text) =>
    text
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/ ?\n ?/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  const result = (source, text) => ({ source, text: clean(text).slice(0, MAX_CHARS) });

  // DOMParser documents are inert: no scripts run and no images load.
  const htmlToText = (html) => {
    const parse = (s) => new DOMParser().parseFromString(s, "text/html").body;
    let body = parse(html);
    // Some sites escape the HTML twice.
    if (!body.children.length && /<\w+[^>]*>/.test(body.textContent)) body = parse(body.textContent);
    body.querySelectorAll("script, style").forEach((el) => el.remove());
    body.querySelectorAll("li").forEach((el) => el.prepend("- "));
    body.querySelectorAll("br, p, div, li, ul, ol, h1, h2, h3, h4, h5, h6").forEach((el) => el.append("\n"));
    return body.textContent;
  };

  const findJobPostings = (node, found = []) => {
    if (Array.isArray(node)) node.forEach((n) => findJobPostings(n, found));
    else if (node && typeof node === "object") {
      if ([].concat(node["@type"]).includes("JobPosting")) found.push(node);
      else Object.values(node).forEach((n) => findJobPostings(n, found));
    }
    return found;
  };

  // 1. Text the user selected.
  const selection = window.getSelection().toString();
  if (selection.trim().length >= MIN_CHARS) return result("selection", selection);

  // 2. schema.org JobPosting data. Skipped when it is ambiguous (several jobs)
  //    or stale (the site moved to another job without reloading the page).
  const postings = [];
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      findJobPostings(JSON.parse(script.textContent), postings);
    } catch {
      // Malformed data on the page: fall through to the visible text.
    }
  }
  if (postings.length === 1 && typeof postings[0].description === "string") {
    const { title = "", description, hiringOrganization } = postings[0];
    const company = typeof hiringOrganization === "string" ? hiringOrganization : hiringOrganization?.name;
    const text = htmlToText(description);
    const visible = `${document.title}\n${document.body.innerText}`.toLowerCase();
    if (text.trim().length >= MIN_CHARS && visible.includes(htmlToText(title).trim().toLowerCase())) {
      return result("structured data", `Role: ${htmlToText(title)}\nCompany: ${company ?? "not stated"}\n\n${text}`);
    }
  }

  // 3. Visible text. LinkedIn shows a list of other jobs beside the open one,
  //    so its description panel is tried first.
  const longest = (selector) =>
    [...document.querySelectorAll(selector)]
      .map((el) => el.innerText ?? "")
      .sort((a, b) => b.length - a.length)[0] ?? "";
  const candidates = [
    longest("#job-details, .jobs-description__content, .show-more-less-html__markup"),
    longest("main, [role=main], article"),
    document.body.innerText,
  ];
  const text = candidates.find((t) => t.trim().length >= MIN_CHARS) ?? "";

  // The extension cannot read a job board embedded from another site, but the
  // popup can offer to open it.
  const embedded = [...document.querySelectorAll("iframe[src]")]
    .map((frame) => frame.src)
    .find((src) => /^https:\/\/([\w-]+\.)*(greenhouse\.io|ashbyhq\.com|lever\.co|workable\.com|smartrecruiters\.com|jobvite\.com|icims\.com)\//.test(src));

  return { ...result("page text", text && `Page title: ${document.title}\n\n${text}`), embedded };
})();
