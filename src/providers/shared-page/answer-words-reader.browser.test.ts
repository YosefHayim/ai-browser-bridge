// Runs the real page reader in a headless Chrome, on pages built like the
// answers of Claude and ChatGPT. The tests skip when Chrome is not installed.

import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { listChromeExecutablePaths } from "@/browser/chrome-doctor.ts";
import { installAnswerWordsReader } from "./answer-words-reader.ts";

const chromePath = listChromeExecutablePaths(
  process.platform,
  process.env,
).find(function isInstalled(candidate) {
  return existsSync(candidate);
});
const hasChrome = chromePath != null;

// Claude: the label and Copy button sit beside the pre, in the block's group.
const claudeCodeBlock = `
  <div data-not-prose=""><div role="group" aria-label="json code">
    <div><button type="button" aria-label="Copy to clipboard">Copy</button></div>
    <div data-chrome="">json</div>
    <div><pre><code data-highlight="final">[
  {"color": "Red"}
]</code></pre></div>
  </div></div>`;

// ChatGPT: the label is a header above the scroll area, and the code has a language class.
const chatGptCodeBlock = `
  <div data-code-block="true">
    <div><div>JSON</div><div><button aria-label="Copy code">Copy</button></div></div>
    <div><div><div><pre><code class="language-json">[
  {"color": "Red"}
]</code></pre></div></div></div>
  </div>`;

describe.skipIf(hasChrome == false)("bridgeReadAnswerWords in Chrome", () => {
  let browser: Awaited<ReturnType<typeof chromium.launch>>;

  beforeAll(async () => {
    if (chromePath == null) {
      throw new Error("Chrome is not installed.");
    }

    browser = await chromium.launch({ executablePath: chromePath });
  });

  afterAll(async () => {
    await browser.close();
  });

  async function readAnswer(answerHtml: string): Promise<string> {
    const page = await browser.newPage();

    try {
      await page.setContent(`<main id="answer">${answerHtml}</main>`);
      await page.evaluate(installAnswerWordsReader);

      return await page.evaluate(function readAnswerNode() {
        const answerNode = document.querySelector("#answer");

        if (answerNode == null) {
          return "";
        }

        return window.bridgeReadAnswerWords(answerNode);
      });
    } finally {
      await page.close();
    }
  }

  test("fences a Claude code block and drops its label and Copy button", async () => {
    const words = await readAnswer(
      `<p>Here it is:</p>${claudeCodeBlock}<p>Done.</p>`,
    );

    expect(words).toBe(
      'Here it is:\n\n```json\n[\n  {"color": "Red"}\n]\n```\n\nDone.',
    );
  });

  test("fences a ChatGPT code block with the language from its class", async () => {
    const words = await readAnswer(
      `<p>Here it is:</p>${chatGptCodeBlock}<p>Done.</p>`,
    );

    expect(words).toBe(
      'Here it is:\n\n```json\n[\n  {"color": "Red"}\n]\n```\n\nDone.',
    );
  });

  test("fences ChatGPT's code widget that has no pre, and drops its Code label", async () => {
    const words = await readAnswer(
      `<p>run npm test.</p><div data-client-defined-widget="code_block"><div data-code-block="true"><div><div>Code</div><div><button aria-label="Copy code"></button></div></div><div data-code-block-source="true"><code style="display:block;white-space:pre"><span>npm </span><span>test</span></code></div></div></div><p>run npm test again.</p>`,
    );

    expect(words).toBe(
      "run npm test.\n\n```\nnpm test\n```\n\nrun npm test again.",
    );
  });

  test("takes the language from the class before the label", async () => {
    const words = await readAnswer(
      `<div><div>python</div><pre><code class="language-ruby">puts 1</code></pre></div>`,
    );

    expect(words).toBe("```ruby\nputs 1\n```");
  });

  test("does not fence prose that repeats the code text", async () => {
    const words = await readAnswer(
      `<p>Run npm test first.</p><p>npm test</p><div><pre><code>npm test</code></pre></div><p>Then run npm test again.</p>`,
    );

    expect(words).toBe(
      "Run npm test first.\n\nnpm test\n\n```\nnpm test\n```\n\nThen run npm test again.",
    );
  });

  test("keeps a line of the answer that only looks like a language label", async () => {
    const words = await readAnswer(`<div>json</div><pre><code>{}</code></pre>`);

    expect(words).toBe("json\n```\n{}\n```");
  });

  test("leaves no marker in the page or the answer", async () => {
    const page = await browser.newPage();

    try {
      await page.setContent(
        `<main id="answer"><pre><code>one</code></pre><pre><code>two</code></pre></main>`,
      );
      await page.evaluate(installAnswerWordsReader);

      const result = await page.evaluate(function readAndLook() {
        const answerNode = document.querySelector("#answer");

        if (answerNode == null) {
          return null;
        }

        const words = window.bridgeReadAnswerWords(answerNode);

        return { words, html: answerNode.innerHTML };
      });

      expect(result?.words).toBe("```\none\n```\n```\ntwo\n```");
      expect(result?.html).toBe(
        "<pre><code>one</code></pre><pre><code>two</code></pre>",
      );
    } finally {
      await page.close();
    }
  });

  test("never takes a Copy button in another language as the code language", async () => {
    const frenchCodeBlock = `
  <div data-code-block="true">
    <div><div><button aria-label="Copier le code">Copier</button></div><div>json</div></div>
    <div><pre><code>[1, 2]</code></pre></div>
  </div>`;
    const words = await readAnswer(`<p>Voici:</p>${frenchCodeBlock}`);

    expect(words).toBe("Voici:\n\n```json\n[1, 2]\n```");
  });
});
