// What only real browsers show: focus, taps and sound that outlives a page. Safari's engine differs most.
// Run by test_browser.py: node tests/browser.mjs <address of the episode> <address of its podcast> <address of the sound server>
import { existsSync } from "node:fs";
import * as playwright from "playwright-core";

const [, , episode, podcast, sounds] = process.argv;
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

// The episode with other audio files; SoundHandler in test_browser.py knows the names.
const openWith = async (page, names, query) => {
  await page.request.get(`${sounds}/start`);
  const sources = names.map((name) => ({ type: "audio/wav", src: `${sounds}/${name}.wav` }));
  await page.addInitScript((sources) => {
    const parse = JSON.parse;
    JSON.parse = (...args) => {
      const value = parse(...args);
      return value?.sources ? { ...value, sources } : value;
    };
  }, sources);
  // The player waits long for data. Nobody wants to wait for that here.
  await page.addInitScript(() => {
    const wait = window.setTimeout;
    window.setTimeout = (run, delay, ...rest) => wait.call(window, run, delay >= 20000 ? delay / 10 : delay, ...rest);
  });
  await open(page, episode + query);
};
const playsFrom = (page, start) =>
  page.waitForFunction(
    (start) =>
      window.crAudio?.currentTime > start &&
      document.querySelector(".cr-player [data-cr-play]").dataset.state === "playing" &&
      !document.querySelector(".cr-trouble"),
    start,
  );
const saysTrouble = async (page) => {
  await page.locator(".cr-trouble").waitFor();
  await page.waitForTimeout(500); // It has to stay.
  const state = await page.locator(".cr-player [data-cr-play]").getAttribute("data-state");
  if (state !== "error" || !(await page.locator(".cr-trouble").isVisible())) {
    throw new Error(`the message is gone, the button says ${state}`);
  }
};

const soundChecks = {};
for (const fault of ["missing", "damaged"]) {
  soundChecks[`the second file takes over from a ${fault} one`] = async (page, press) => {
    await openWith(page, [fault, "good"], "?t=7");
    await press(".cr-player [data-cr-play]");
    await playsFrom(page, 7);
  };
}
soundChecks["no file works, then another try"] = async (page, press) => {
  await openWith(page, ["damaged", "missing"], "?t=7");
  await press(".cr-player [data-cr-play]");
  await saysTrouble(page);
  await page.request.get(`${sounds}/mend`);
  await press(".cr-player [data-cr-play]");
  await playsFrom(page, 7);
};
for (const fault of ["gone", "lost"]) {
  soundChecks[`a file is ${fault} in the middle, then another try`] = async (page, press) => {
    await openWith(page, [fault, "good"], "?t=7");
    await press(".cr-player [data-cr-play]");
    await playsFrom(page, 7);
    await page.request.get(`${sounds}/break`);
    await saysTrouble(page);
    const [stopped, source] = await page.evaluate(() => [Number(document.querySelector(".cr-seek input").value), window.crAudio.src]);
    if (stopped < 7 || !source.includes(fault)) {
      throw new Error(`stopped at ${stopped} in ${source}`);
    }
    await page.request.get(`${sounds}/mend`);
    await press(".cr-player [data-cr-play]");
    await playsFrom(page, stopped);
  };
}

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
  "a slow answer does not bring back a cleared search": async (page) => {
    await open(page, podcast);
    let release;
    const released = new Promise((resolve) => (release = resolve));
    await page.route(/search=radio/, async (route) => {
      await released;
      await route.continue();
    });
    const asked = page.waitForRequest(/search=radio/);
    await page.locator("#cr-search-field").pressSequentially("radio");
    await asked;
    await page.locator("#cr-search-field").fill("");
    await page.waitForTimeout(500); // Longer than the pause that starts a search.
    const answered = page.waitForResponse(/search=radio/);
    release();
    await (await answered).finished();
    await page.waitForTimeout(300);
    const rows = await page.locator(".cr-row [data-cr-play]").count();
    if (page.url() !== podcast || rows === 0) {
      throw new Error(`${rows} episodes at ${page.url()}`);
    }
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
  "an error page stays within the window": async (page) => {
    await page.goto(new URL("/missing/", episode).href);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (wide > 0) {
      throw new Error(`${wide} pixels too wide`);
    }
  },
  "a comment comes back after a look at another page, and is on the screen once it is sent": async (page, press) => {
    await open(page, episode);
    const field = page.locator(".cr-form textarea");
    await field.fill("Half a comment");
    await press(".cr-top a");
    await page.waitForURL(podcast);
    await page.goBack();
    await page.waitForURL(episode);
    await page.waitForFunction(() => document.querySelector(".cr-form textarea")?.value === "Half a comment");
    const text = `${Math.random()}\n\n\n\n\n\n\n\n\n\n\n\nThe end`;
    await field.fill(text);
    await page.locator(".cr-form input[type=text]").fill("Erna");
    // The heading of the form at the top of the window, so that the list is above it.
    await page.locator(".cr-form").evaluate((form) => form.scrollIntoView());
    await press(".cr-form [type=submit]");
    await page.waitForFunction(
      (start) => {
        const own = Array.from(document.querySelectorAll(".cr-note")).find((note) => note.textContent.includes(start));
        const box = own?.getBoundingClientRect();
        return box && box.top >= 0 && box.top < window.innerHeight / 2;
      },
      text.slice(0, 10),
    );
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
  for (const [title, steps] of Object.entries(soundChecks)) {
    await check(title, browser, 1280, steps);
  }
  await browser.close();
  done.push(name);
}
console.log(JSON.stringify({ done, problems }));
