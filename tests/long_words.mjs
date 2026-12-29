// Text with very long words stays on the page and inside its box.
// Run by test_browser.py: node tests/long_words.mjs <address of the episode> <of its podcast> <of the podcast, filtered>
// <of the subscribe page> <of the transcript>
import { existsSync } from "node:fs";
import * as playwright from "playwright-core";

const [, , episode, podcast, filtered, subscribe, transcript] = process.argv;
const problems = [];
const done = [];

// The body clips what sticks out, so the width of the page says little. This looks at the text itself.
function textOutside() {
  const root = document.querySelector("dialog[open]") ?? document.body;
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found = new Set();
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    const element = text.parentElement;
    if (!text.data.trim() || element.closest("script, style, noscript, pre, .cr-sr, .cr-skip") || !element.checkVisibility()) {
      continue;
    }
    const range = document.createRange();
    range.selectNodeContents(text);
    const right = Math.max(...Array.from(range.getClientRects(), (line) => line.right));
    let limit = document.documentElement.clientWidth;
    for (let box = element; box !== document.body && box; box = box.parentElement) {
      const { overflowX, textOverflow } = getComputedStyle(box);
      if (textOverflow === "ellipsis") {
        limit = Infinity; // The dock shortens its second line on purpose.
        break;
      }
      if (overflowX !== "visible") {
        limit = Math.min(limit, box.getBoundingClientRect().left + box.clientWidth);
      }
    }
    if (right > limit + 1) {
      const place = element.closest("[class]");
      found.add(`${place.className} <${element.localName}> ends at ${Math.round(right)} of ${Math.round(limit)}`);
    }
  }
  return [...found];
}

async function look(page, name) {
  for (const problem of await page.evaluate(textOutside)) {
    problems.push(`${page.context().browser().browserType().name()} ${page.viewportSize().width}, ${name}: ${problem}`);
  }
}

async function openPages(page) {
  await page.goto(podcast);
  await look(page, "list");
  for (const kind of ["category", "tag"]) {
    await page.locator(`#cr-pick-${kind}`).click();
    await look(page, `list, ${kind} menu`);
    await page.keyboard.press("Escape");
  }
  await page.goto(filtered);
  await look(page, "filtered list");
  await page.goto(subscribe);
  await look(page, "subscribe page");
  await page.goto(transcript);
  await look(page, "transcript page");
  await page.goto(episode);
  await page.locator(".cr-transcript summary").click();
  await page.locator(".cr-turn-of").first().waitFor();
  await look(page, "episode");
  const time = await page.locator(".cr-who button").first().evaluate((button) => {
    const digits = document.createRange();
    digits.selectNodeContents(button);
    return digits.getClientRects().length;
  });
  if (time !== 1) {
    problems.push(`${page.viewportSize().width}, episode: the time beside a speaker breaks into ${time} lines`);
  }
  // A click before the script is there would open the picture itself.
  await page.locator(".cr-player .cr-controls:not([inert])").waitFor();
  await page.locator(".cast-gallery-link").first().click();
  await page.locator("dialog[open]").waitFor();
  await look(page, "picture viewer");
}

// One after the other: the test server has a single database connection.
for (const name of ["webkit", "chromium"]) {
  if (!existsSync(playwright[name].executablePath())) {
    continue;
  }
  const browser = await playwright[name].launch();
  for (const width of [320, 390, 768]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(10000);
    try {
      await openPages(page);
    } catch (error) {
      problems.push(`${name} ${width}: ${error.message.split("\n").slice(0, 3).join(" ")}`);
    }
    await page.close();
  }
  await browser.close();
  done.push(name);
}
console.log(JSON.stringify({ done, problems }));
