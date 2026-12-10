const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
let server;
let browser;
let baseURL;

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml'
};

before(async () => {
  server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const requested = pathname === '/' ? '/index.html' : pathname;
    const filePath = path.resolve(root, '.' + requested);
    if (!filePath.startsWith(root + path.sep) && filePath !== path.join(root, 'index.html')) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    fs.readFile(filePath, (error, data) => {
      if (error) {
        res.writeHead(error.code === 'ENOENT' ? 404 : 500).end('Not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': mimeTypes[path.extname(filePath)] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      res.end(data);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  baseURL = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});

async function openFreshApp() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.route('**/functions/v1/tmdb-search**', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ results: [], total_pages: 0 })
  }));
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__animeHubAppReachedEnd === true, null, { timeout: 20000 });
  return { context, page, pageErrors };
}

test('guest landing page starts and opens Discover', async () => {
  const { context, page, pageErrors } = await openFreshApp();
  try {
    await page.locator('#publicLanding').waitFor({ state: 'visible', timeout: 15000 });
    await page.getByRole('link', { name: /Explore anime/i }).click();
    await page.waitForURL(/view=discover/);
    await page.locator('#discoverSection').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#discoverSection h1').innerText(), 'Discover anime.');
    assert.deepEqual(pageErrors, [], 'the app should not throw uncaught browser errors');
  } finally {
    await context.close();
  }
});

test('primary navigation opens Settings, All Anime and Watchlist', async () => {
  const { context, page, pageErrors } = await openFreshApp();
  try {
    await page.locator('#publicLanding').waitFor({ state: 'visible', timeout: 15000 });
    await page.getByRole('link', { name: /Explore anime/i }).click();
    await page.waitForURL(/view=discover/);
    await page.locator('#discoverSection').waitFor({ state: 'visible' });

    await page.locator('.side-nav [data-view="settings"]').click();
    await page.locator('#settingsPage').waitFor({ state: 'visible' });

    await page.locator('.side-nav [data-view="all"]').click();
    await page.locator('#librarySection').waitFor({ state: 'visible' });

    await page.locator('.side-nav [data-view="watchlist"]').click();
    await page.locator('#librarySection').waitFor({ state: 'visible' });
    assert.deepEqual(pageErrors, [], 'navigation should not throw uncaught browser errors');
  } finally {
    await context.close();
  }
});

test('password visibility control toggles without submitting the form', async () => {
  const { context, page, pageErrors } = await openFreshApp();
  try {
    await page.locator('#publicLanding').waitFor({ state: 'visible', timeout: 15000 });
    await page.getByRole('link', { name: /Explore anime/i }).click();
    await page.waitForURL(/view=discover/);
    await page.locator('#discoverSection').waitFor({ state: 'visible' });
    await page.locator('#guestSignInBtn').click();
    const password = page.locator('#authPassword');
    await password.fill('test-password-123');
    const toggle = page.locator('[data-password-toggle="authPassword"]');
    await toggle.click();
    assert.equal(await password.getAttribute('type'), 'text');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    await toggle.click();
    assert.equal(await password.getAttribute('type'), 'password');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(pageErrors, [], 'password visibility should not throw browser errors');
  } finally {
    await context.close();
  }
});

for (const viewport of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'mobile', width: 390, height: 844 }
]) {
  test('app shell renders at ' + viewport.name + ' viewport', async () => {
    const { context, page, pageErrors } = await openFreshApp();
    try {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.locator('#publicLanding').waitFor({ state: 'visible', timeout: 15000 });
      await page.getByRole('link', { name: /Explore anime/i }).click();
      await page.waitForURL(/view=discover/);
      await page.locator('#discoverSection').waitFor({ state: 'visible' });
      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth
      }));
      assert.ok(dimensions.document <= dimensions.viewport + 2,
        'page should not create horizontal overflow: ' + JSON.stringify(dimensions));
      assert.deepEqual(pageErrors, [], 'responsive rendering should not throw browser errors');
    } finally {
      await context.close();
    }
  });
}

// Browser suite runs against a disposable local browser profile.

// The suite intentionally runs against isolated guest state.

// Keep UI checks deterministic by stubbing catalogue discovery responses.
