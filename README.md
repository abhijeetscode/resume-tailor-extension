# Resume Tailor Extension

A Chrome extension that turns a LinkedIn job posting into a tailored resume in one click.

> Status: proof of concept. Nothing is built yet; this README defines the problem and the proposed approach.

## Problem statement

Applying for jobs with a tailored resume means repeating the same manual steps for every posting:

1. Find a relevant job on LinkedIn.
2. Copy the job description.
3. Paste it into Claude Code / Career Ops.
4. Ask it to generate a resume using a predefined template, content rules and styling rules.

Finding jobs is fine. Steps 2 to 4 are the problem: the template and rules never change, and only the job description does. Over a months-long job search, that copy-paste loop adds up.

## Goal

Replace steps 2 to 4 with a single click on the job posting page.

## Proposed approach

1. The user opens a LinkedIn job posting and clicks the extension.
2. The extension reads the job description from the page.
3. It sends the description, together with the saved resume template and rules, to Claude.
4. The user gets back a tailored resume as a PDF.

## POC scope

**In scope**

- Chrome only
- LinkedIn job posting pages only
- One saved resume template with its content and styling rules
- PDF output

**Out of scope for now**

- Other job boards and browsers
- Finding jobs or submitting applications automatically
- Multiple users or accounts

## Open questions

- Where does the Claude call run: directly from the extension with the user's own API key, or through a small backend?
- What format is the existing template in, and how should the PDF be rendered from it?
- Should the user review and edit the resume before downloading it?
- How do we make sure the resume only uses real experience and never invents any?
