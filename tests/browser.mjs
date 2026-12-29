// What only real browsers show: focus, taps and sound that outlives a page. Safari's engine differs most.
// Run by test_browser.py: node tests/browser.mjs <address of the episode> <address of its podcast>
import { existsSync } from "node:fs";
import * as playwright from "playwright-core";

const [, , episode, podcast] = process.argv;
const problems = [];
const done = [];

async function check(name, browser, width, steps) {
  const touch = width < 600 && browser.browserType().name() !== "firefox";
  const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: touch });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      window.crAudio = this;
      return play.call(this);
    };
  });
  const press = (selector) => (touch ? page.locator(selector).first().tap() : page.locator(selector).first().click());
  try {
    await steps(page, press);
    if (errors.length) {
      throw new Error(errors.join("; "));
    }
  } catch (error) {
    problems.push(`${browser.browserType().name()} ${width}, ${name}: ${error.message.split("\n").slice(0, 3).join(" ")}`);
  }
  await context.close();
}

const open = async (page, address) => {
  await page.goto(address);
  await page.waitForFunction(() => document.querySelector(".cr-knobs, body[data-cr-page='list'], body:not([data-cr-blog])"));
};
const time = (page) => page.evaluate(() => window.crAudio?.currentTime ?? 0);
const plays = (page) => page.waitForFunction(() => window.crAudio && !window.crAudio.paused && window.crAudio.currentTime > 0);

const checks = {
  "a month filters the list": async (page, press) => {
    await open(page, podcast);
    await press("#cr-pick-month");
    await press(".cr-years a");
    await page.waitForURL(/date_facets=/);
  },
  "a period filters the list": async (page, press) => {
    await open(page, podcast);
    await press("#cr-pick-month");
    await page.locator('input[name="date_after"][type="date"]').fill("2020-01-01");
    await press('button[form="cr-period"]');
    await page.waitForURL(/date_after=2020-01-01/);
  },
  "the play button of the list": async (page, press) => {
    await open(page, podcast);
    await press(".cr-row [data-cr-play]");
    await plays(page);
  },
  "the sound outlives a page beside the blog and the way back through the dock": async (page, press) => {
    await open(page, episode);
    await press(".cr-player [data-cr-play]");
    await plays(page);
    await page.evaluate(() => {
      window.crSamePage = true;
      document.querySelector(".cr-foot").insertAdjacentHTML("beforeend", '<a id="imprint" href="/imprint/">Imprint</a>');
    });
    await press("#imprint");
    await page.waitForURL(/imprint/);
    await press(".cr-dock-text a");
    await page.waitForURL(new RegExp(new URL(episode).pathname));
    if (!(await page.evaluate(() => window.crSamePage && !window.crAudio.paused))) {
      throw new Error("the page was loaded again and the sound ended");
    }
  },
  "the keys of the player after a press on its button": async (page, press) => {
    await open(page, episode);
    await press(".cr-player [data-cr-play]");
    await plays(page);
    const before = await time(page);
    await page.keyboard.press("l");
    await page.waitForFunction((start) => window.crAudio.currentTime > start + 10, before);
    await page.keyboard.press("k");
    await page.waitForFunction(() => window.crAudio.paused);
  },
};

// One after the other: the test server has a single database connection.
for (const name of ["webkit", "firefox", "chromium"]) {
  if (!existsSync(playwright[name].executablePath())) {
    continue;
  }
  const args = name === "chromium" ? ["--mute-audio", "--autoplay-policy=no-user-gesture-required"] : [];
  const browser = await playwright[name].launch({ args });
  for (const width of [390, 1280]) {
    for (const [title, steps] of Object.entries(checks)) {
      await check(title, browser, width, steps);
    }
  }
  await browser.close();
  done.push(name);
}
console.log(JSON.stringify({ done, problems }));
