/* eslint-disable no-restricted-syntax -- sequential for...of loops are clearer for browser steps */
import { test as base, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

/*
 * Smoke coverage for the static site (#544): every section page and every blog
 * post URL, the sidebar nav above the 782px breakpoint and the <details> top bar
 * below it, the passthrough-copied assets, and the #518 redirects/sitemap/404.
 */

// The sidebar/top bar nav, and the full set of section pages. Mirrors
// src/_data/nav.js; there is no software section in the rewrite.
const sections: [string, string][] = [
  ["About", "/"],
  ["Bio", "/bio/"],
  ["Blog", "/blog/"],
  ["Publications", "/publications/"],
  ["Bookshelf", "/bookshelf/"],
  ["Running", "/running/"],
  ["Hiking", "/hiking/"],
];

// Representative posts: one with tables and many code blocks, one with diagrams.
const samplePosts = [
  "/blog/20220626_titanic_dataset/",
  "/blog/20260904_learning_llms_2_architecture_variations/",
];

// Every post that gets a page, and the subset that isn't archived.
const shownPosts: { _id: string; _show: boolean; _archived: boolean }[] = JSON.parse(
  fs.readFileSync("src/blog/blog_posts_meta.json", "utf8"),
).filter((post: { _show: boolean }) => post._show);
const listedPosts = shownPosts.filter((post) => !post._archived);

const MOBILE = { width: 390, height: 844 };

// Console errors that are known and harmless. Add a substring here, with a
// comment explaining why, rather than loosening the check.
const ALLOWED_CONSOLE_ERRORS: string[] = [];

// Fails any test that logs a console error, throws an uncaught exception, or
// gets a failed response for a same-origin asset (CSS, image, PDF, ...).
const test = base.extend<{ pageProblems: string[] }>({
  pageProblems: [async ({ page, baseURL }, use) => {
    const problems: string[] = [];
    const { origin } = new URL(baseURL as string);
    const isThirdParty = (url: string) => !!url && !url.startsWith(origin);

    // Keep the tests hermetic: third-party scripts (e.g. the ClustrMaps visitor
    // counter) shouldn't be hit by CI or be able to fail the run.
    await page.route((url) => isThirdParty(url.href), (route) => route.abort());

    page.on("console", (msg) => {
      if (msg.type() !== "error") return;
      const text = msg.text();
      if (text.startsWith("Failed to load resource") && isThirdParty(msg.location().url)) return;
      if (ALLOWED_CONSOLE_ERRORS.some((allowed) => text.includes(allowed))) return;
      problems.push(`console.error: ${text} (${msg.location().url})`);
    });
    page.on("pageerror", (err) => {
      problems.push(`uncaught exception: ${err.message}`);
    });
    page.on("response", (res) => {
      if (res.url().startsWith(origin) && res.status() >= 400) {
        problems.push(`HTTP ${res.status()}: ${res.url()}`);
      }
    });
    page.on("requestfailed", (req) => {
      if (req.url().startsWith(origin)) {
        problems.push(`request failed: ${req.url()} (${req.failure()?.errorText})`);
      }
    });

    await use(problems);

    expect(problems, "page reported errors").toEqual([]);
  }, { auto: true }],
});

const horizontalOverflow = (page: import("@playwright/test").Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("the home page renders with its stylesheet", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("main h1")).toBeVisible();
  await expect(page).toHaveTitle(/Ben Rombaut/);
  await expect(page.locator(".sidebar .sidenav a")).toHaveCount(sections.length);
  const stylesheet = await page.request.get("/styles/main.css");
  expect(stylesheet.ok(), "main.css is served").toBe(true);
  await page.waitForLoadState("networkidle");
});

// Passthrough copy is easy to break silently, and every section that follows
// depends on these paths. One representative file from each copied tree.
const copiedAssets = [
  "/CNAME",
  "/favicon.ico",
  "/robots.txt",
  "/images/benrombaut.webp",
  "/fonts/albert-sans-latin.woff2",
  "/publications/Rombaut_Benjamin_J_202205_MSc.pdf",
  "/hiking-images/19_01_katahdin/19_katahdin1.webp",
  "/running-images/22fredericton_06.webp",
  "/blog-images/learning-llms-2/gqa-kv-cache-explained.svg",
  "/book_thumbnails_v2/10284614-the-clean-coder.webp",
];

test("static assets are copied to their expected paths", async ({ page }) => {
  for (const path of copiedAssets) {
    const res = await page.request.get(path);
    expect(res.ok(), `${path} is served`).toBe(true);
  }
});

test("every section page renders with a heading, a title and its nav marked", async ({ page }) => {
  for (const [label, url] of sections) {
    await page.goto(url);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page).toHaveTitle(/Ben Rombaut/);
    await expect(page.locator(`.sidebar .sidenav a[aria-current="page"]`)).toHaveText(label);
    expect(await horizontalOverflow(page), `no horizontal page scroll on ${url}`).toBeLessThanOrEqual(0);
    await page.waitForLoadState("networkidle");
  }
});

test("the sidebar nav reaches every section", async ({ page }) => {
  await page.goto("/");
  for (const [label, url] of sections) {
    await page.locator(".sidebar .sidenav a", { hasText: label }).click();
    await expect(page).toHaveURL(new RegExp(`${url.replace(/\//g, "\\/")}$`));
    await expect(page.locator("main h1")).toBeVisible();
  }
});

test("the top bar nav takes over below the breakpoint", async ({ page }) => {
  await page.setViewportSize(MOBILE);
  await page.goto("/");
  await expect(page.locator(".sidebar")).toBeHidden();
  await expect(page.locator(".topbar")).toBeVisible();

  // The menu is a <details>, so it opens with no JavaScript.
  const menu = page.locator(".topnav");
  await expect(menu.locator(".topnav__list")).toBeHidden();
  await menu.locator("summary").click();
  await expect(menu.locator("a")).toHaveCount(sections.length + 3); // + social links

  await menu.locator("a", { hasText: "Bookshelf" }).click();
  await expect(page).toHaveURL(/\/bookshelf\/$/);
  await expect(page.locator("main h1")).toHaveText("Bookshelf");
});

test("pages fit the mobile viewport", async ({ page }) => {
  await page.setViewportSize(MOBILE);
  for (const url of [...sections.map(([, u]) => u), ...samplePosts]) {
    await page.goto(url);
    await expect(page.locator("main h1")).toBeVisible();
    expect(await horizontalOverflow(page), `no horizontal page scroll on ${url}`).toBeLessThanOrEqual(0);
    await page.waitForLoadState("networkidle");
  }
});

test("the blog index lists posts and links to pages that exist", async ({ page }) => {
  await page.goto("/blog/");
  await expect(page.locator("h1")).toHaveText("Blog");

  // Only the `listed` posts appear here; the unlisted ones still get a page.
  const links = await page.locator("a.post-card__title").evaluateAll(
    (els) => els.map((el) => (el as HTMLAnchorElement).getAttribute("href") as string),
  );
  expect(links.length, "posts are listed").toBeGreaterThan(10);
  for (const href of links) {
    expect((await page.request.get(href)).ok(), `${href} is built`).toBe(true);
  }

  // Card thumbnails are pulled out of the post bodies, so a change to that
  // regex could silently drop every one of them. The images themselves are
  // same-origin, so a broken path already fails the failed-request check.
  expect(
    await page.locator(".post-card__thumb").count(),
    "cards show a thumbnail",
  ).toBeGreaterThan(3);
});

// A post page that fails to build is invisible from the index and the sitemap
// (most posts are archived), so walk every post in the metadata instead. Only
// archived posts are hidden from search engines (#562).
test("every blog post is built, and only archived ones are noindex", async ({ page }) => {
  expect(listedPosts.length, "some posts are listed").toBeGreaterThan(0);
  expect(shownPosts.length, "some posts are archived").toBeGreaterThan(listedPosts.length);
  for (const post of shownPosts) {
    const url = `/blog/${post._id}/`;
    const res = await page.request.get(url);
    expect(res.ok(), `${url} is built`).toBe(true);
    const html = await res.text();
    expect(html, `${url} has a body`).toContain("article-body");
    expect(html.includes('<meta name="robots" content="noindex">'), `${url} noindex`).toBe(post._archived);
  }
});

// #561. A post previews with its own first image, everything else the headshot.
test("link previews use the post's own image when it has one", async ({ page }) => {
  const preview = async (url: string) => {
    await page.goto(url);
    const image = await page.locator("meta[property='og:image']").getAttribute("content") as string;
    const card = await page.locator("meta[name='twitter:card']").getAttribute("content");
    expect((await page.request.get(new URL(image).pathname)).ok(), `${image} is served`).toBe(true);
    return [new URL(image).pathname, card];
  };
  expect(await preview("/blog/20261208_building_mr_pip/")).toEqual(["/blog-images/building-mr-pip/mr-pip.webp", "summary_large_image"]);
  expect(await preview("/blog/20220626_titanic_dataset/")).toEqual(["/images/benrombaut.webp", "summary"]);
  expect(await preview("/")).toEqual(["/images/benrombaut.webp", "summary"]);
});

// #559. The browser's own XML parser checks that the feed is well formed.
test("the Atom feed has one entry per listed post", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("link[type='application/atom+xml']")).toHaveAttribute("href", "/feed.xml");
  const res = await page.request.get("/feed.xml");
  expect(res.ok(), "feed.xml is served").toBe(true);
  const feed = await page.evaluate((xml) => {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    return {
      errors: doc.querySelectorAll("parsererror").length,
      ids: [...doc.querySelectorAll("entry > id")].map((id) => id.textContent),
      bodies: [...doc.querySelectorAll("entry > content")].map((c) => c.textContent as string),
    };
  }, await res.text());
  expect(feed.errors, "parses as XML").toBe(0);
  expect([...feed.ids].sort()).toEqual(
    listedPosts.map((post) => `https://www.benrombaut.ca/blog/${post._id}/`).sort(),
  );
  for (const body of feed.bodies) {
    expect(body.length, "entry has a body").toBeGreaterThan(0);
    expect(body, "no root-relative links").not.toMatch(/\s(?:src|href)="\//);
  }
});

// One post with the lot: code blocks, tables and images. The old build sized
// every <pre> in JavaScript to stop it blowing out the layout; this asserts the
// CSS replacement holds, since nothing would throw if it didn't.

test("a post renders its body without overflowing the page", async ({ page }) => {
  await page.goto("/blog/20220626_titanic_dataset/");
  await expect(page.locator(".article-body")).toBeVisible();
  expect(await horizontalOverflow(page), "no horizontal page scroll").toBeLessThanOrEqual(0);
  await page.waitForLoadState("networkidle");
});

// The series nav (#555) sits above and below the body and links the parts
// either side of this one. Part order is the point: it comes from the title
// prefix, not the date, and the two can disagree.
test("a series post links the previous and next parts of its series", async ({ page }) => {
  await page.goto("/blog/20260904_learning_llms_2_architecture_variations/");
  const navs = page.locator(".series-nav");
  await expect(navs).toHaveCount(2);

  for (const nav of [navs.first(), navs.last()]) {
    await expect(nav.locator("a")).toHaveCount(2);
    await expect(nav.locator("a[rel=prev]")).toHaveText(/^1\. /);
    await expect(nav.locator("a[rel=next]")).toHaveText(/^3\. /);
  }
  for (const href of await navs.first().locator("a").evaluateAll(
    (els) => els.map((el) => el.getAttribute("href") as string),
  )) {
    expect((await page.request.get(href)).ok(), `${href} is built`).toBe(true);
  }

  // The first part has nothing before it, so that line is left out.
  await page.goto("/blog/20260903_building_a_gpt_from_scratch/");
  await expect(navs.first().locator("a[rel=prev]")).toHaveCount(0);
  await expect(navs.first().locator("a[rel=next]")).toHaveText(/^2\. /);

  // A post outside any series is unchanged.
  await page.goto("/blog/20220626_titanic_dataset/");
  await expect(page.locator(".series-nav")).toHaveCount(0);
});

test("the publications page lists both groups and serves its PDFs", async ({ page }) => {
  await page.goto("/publications/");
  expect(await page.locator(".pub-list > li").count()).toBe(13);
  await expect(page.locator(".pub-authors__me").first()).toBeVisible();
  const pdf = await page.locator(".pub-links a[href^='/publications/']").first().getAttribute("href");
  expect((await page.request.get(pdf as string)).ok(), `${pdf} is served`).toBe(true);
});

test("the bookshelf renders books grouped by year", async ({ page }) => {
  await page.goto("/bookshelf/");
  await expect(page.locator("h1")).toHaveText("Bookshelf");
  expect(await page.locator(".book").count()).toBeGreaterThan(100);
  await expect(page.locator(".book__cover").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
});

test("hiking and running render their entries with a photo carousel", async ({ page }) => {
  await page.goto("/hiking/");
  expect(await page.locator(".entry").count()).toBe(37);
  // One tick per Adirondack peak, the filled ones counted from the data layer.
  expect(await page.locator(".peaks__tick").count()).toBe(46);
  expect(await page.locator(".peaks__tick--done").count()).toBeGreaterThan(0);

  await page.goto("/running/");
  expect(await page.locator(".entry").count()).toBe(6);
  expect(await horizontalOverflow(page), "no horizontal page scroll").toBeLessThanOrEqual(0);
  await page.waitForLoadState("networkidle");
});

// #564. One photo at a time; carousel.js reveals the buttons and keeps the
// counter in step, and both ends wrap around.
test("a photo carousel steps through its photos with its buttons", async ({ page }) => {
  for (const viewport of [{ width: 1280, height: 900 }, MOBILE]) {
    await page.setViewportSize(viewport);
    await page.goto("/running/");
    const carousel = page.locator(".carousel").first();
    const track = carousel.locator(".carousel__track");
    const count = carousel.locator(".carousel__count");
    const total = await track.locator(".carousel__slide").count();
    expect(total).toBeGreaterThan(1);

    await expect(count).toHaveText(`1 / ${total}`);
    await carousel.getByRole("button", { name: "Next photo" }).click();
    await expect(count).toHaveText(`2 / ${total}`);
    // Exactly one slide's width along, so one whole photo shows.
    const { left, width } = await track.evaluate((el) => ({ left: el.scrollLeft, width: el.clientWidth }));
    expect(Math.abs(left - width)).toBeLessThanOrEqual(1);

    await carousel.getByRole("button", { name: "Previous photo" }).click();
    await carousel.getByRole("button", { name: "Previous photo" }).click();
    await expect(count).toHaveText(`${total} / ${total}`);
    expect(await horizontalOverflow(page), "no horizontal page scroll").toBeLessThanOrEqual(0);
  }
  await page.waitForLoadState("networkidle");
});

// Carousel photos display at most about 34rem across, which an 800px file
// covers, so anything bigger is mostly wasted bytes. Full-resolution originals
// (several MB each) once slipped in and stalled the top of the hiking page;
// scripts/reduce_image_size.py shrinks them.
const MAX_GALLERY_IMAGE_BYTES = 1024 * 1024;

test("gallery images have been resized for the web", () => {
  const oversized: string[] = [];
  for (const dir of ["hiking-images", "running-images"]) {
    const root = path.join(__dirname, "../../dist", dir);
    for (const file of fs.readdirSync(root, { recursive: true }) as string[]) {
      const full = path.join(root, file);
      if (fs.statSync(full).isFile() && fs.statSync(full).size > MAX_GALLERY_IMAGE_BYTES) {
        oversized.push(path.join(dir, file));
      }
    }
  }
  expect(oversized, "run python3 scripts/reduce_image_size.py").toEqual([]);
});

// #518. Old hash URLs all request "/", so an inline script in the home page's
// <head> does the mapping. These are the URLs that exist in the wild.
const hashRedirects: [string, string][] = [
  ["/#/about-me", "/"],
  ["/#/work", "/bio/"],
  ["/#/education", "/bio/"],
  ["/#/blog", "/blog/"],
  ["/#/blog/20210624_deploy_ghpages_actions", "/blog/20210624_deploy_ghpages_actions/"],
  ["/#/articles", "/blog/"],
  ["/#/articles/prime_numbers", "/blog/"],
  ["/#/software", "/"],
  ["/#/software/game_of_life", "/"],
  ["/#/publications", "/publications/"],
  ["/#/bookshelf", "/bookshelf/"],
  ["/#/running", "/running/"],
  ["/#/hiking", "/hiking/"],
];

test("old hash URLs redirect to their real paths", async ({ page, baseURL }) => {
  for (const [from, to] of hashRedirects) {
    await page.goto(from);
    await page.waitForURL(new URL(to, baseURL).href);
    await expect(page.locator("main h1")).toBeVisible();
  }
});

test("the sitemap is generated from the page list", async ({ page }) => {
  const res = await page.request.get("/sitemap.xml");
  expect(res.ok(), "sitemap.xml is served").toBe(true);
  const xml = await res.text();
  expect(xml, "no stale hash URLs").not.toContain("/#/");
  // Every section and listed post, and nothing else: archived posts are left out.
  const urls = [...xml.matchAll(/<loc>https:\/\/www\.benrombaut\.ca([^<]*)<\/loc>/g)].map((m) => m[1]);
  expect(urls.sort()).toEqual([
    ...sections.map(([, url]) => url),
    ...listedPosts.map((post) => `/blog/${post._id}/`),
  ].sort());
});

test("404.html is a real page with a way back", async ({ page }) => {
  await page.goto("/404.html");
  await expect(page.locator("main h1")).toHaveText("Page not found");
  await expect(page.locator(".buttons a[href='/']")).toBeVisible();
});
