const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

function relativeLuminance(hex) {
  const channels=[0,2,4].map(index=>parseInt(hex.replace('#','').slice(index,index+2),16)/255);
  const linear=channels.map(value=>value<=0.04045?value/12.92:Math.pow((value+0.055)/1.055,2.4));
  return 0.2126*linear[0]+0.7152*linear[1]+0.0722*linear[2];
}
function contrast(a,b) {
  const pair=[relativeLuminance(a),relativeLuminance(b)].sort((x,y)=>y-x);
  return (pair[0]+0.05)/(pair[1]+0.05);
}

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

async function openFreshApp({ storage = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  if (storage) await page.addInitScript(values => { if (sessionStorage.getItem('__animeHubTestSeeded')) return; for (const [key, value] of Object.entries(values)) localStorage.setItem(key, JSON.stringify(value)); sessionStorage.setItem('__animeHubTestSeeded', '1'); }, storage);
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

test('Feedback & Ideas opens for guests and prompts members to sign in', async () => {
  const { context, page, pageErrors } = await openFreshApp();
  try {
    await page.waitForFunction(() => typeof window.loadAnimeHubFeedback === 'function', null, { timeout: 15000 });
    await page.locator('#publicLanding').waitFor({ state: 'visible', timeout: 15000 });
    await page.getByRole('link', { name: /Explore anime/i }).click();
    await page.waitForURL(/view=discover/);
    await page.locator('.side-nav [data-view="feedback"]').click();
    await page.waitForURL(/view=feedback/);
    await page.locator('#feedbackSection').waitFor({ state: 'visible' });
    await page.getByRole('heading', { name: /Sign in to join the conversation/i }).waitFor({ state: 'visible' });
    assert.deepEqual(pageErrors, [], 'the feedback route should not throw uncaught browser errors');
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


async function enterGuestWorkspace(page) {
  const landing = page.locator('#publicLanding');
  if (await landing.isVisible().catch(() => false)) {
    await page.getByRole('link', { name: /Explore anime/i }).click();
    await page.waitForURL(/view=discover/);
  }
  await page.locator('#discoverSection').waitFor({ state: 'visible', timeout: 15000 });
}

const GUEST_LIBRARY_KEY = 'anime-hub-guest-library-v1';
const GUEST_ARCHIVE_KEY = 'anime-hub-guest-archive-v1';

function progressFixture() {
  return {
    id: 'browser-regression-fixture',
    title: 'Browser Regression Fixture',
    status: 'watching',
    currentSeason: 1,
    episode: 4,
    total: 12,
    seasons: [{ number: 1, episode: 4, total: 12 }],
    episodeGuide: { seasons: [{ number: 1, name: 'Season 1', episodes: [{ number: 1, name: 'Opening' }, { number: 2, name: 'The Next Step' }, { number: 3, name: 'Aftermath' }] }] },
    watchedEpisodes: ['1:1', '1:2', '1:3', '1:4'],
    tvEpisodeStates: {
      '1:1': { watched: true, updatedAt: 1700000000000 },
      '1:2': { watched: true, updatedAt: 1700000000000 },
      '1:3': { watched: true, updatedAt: 1700000000000 },
      '1:4': { watched: true, updatedAt: 1700000000000 }
    },
    contentProgress: {
      works: {
        'tmdb:film:991': { watched: true, watchedEpisodes: [1, 2], watchedUpdatedAt: 1700000000000 }
      }
    },
    note: 'Progress must survive archive and restore.'
  };
}

test('guest can add anime and retain manual episode progress after reload', async () => {
  const { context, page, pageErrors } = await openFreshApp();
  try {
    await enterGuestWorkspace(page);
    await page.evaluate(() => window.openForm());
    await page.locator('#animeTitle').fill('Browser Test: Progress Persistence');
    await page.locator('#animeStatus').selectOption('watching');
    await page.locator('details.manual-progress summary').click();
    await page.locator('#animeEpisode').fill('3');
    await page.locator('#animeTotal').fill('12');
    await page.locator('#seasonData').fill('S1:3/12');
    await page.locator('#saveAnimeBtn').click();
    await page.waitForFunction(() => {
      const items = JSON.parse(localStorage.getItem('anime-hub-guest-library-v1') || '[]');
      return items.some(item => item.title === 'Browser Test: Progress Persistence' && item.episode === 3);
    });
    const beforeReload = await page.evaluate(() => JSON.parse(localStorage.getItem('anime-hub-guest-library-v1') || '[]')
      .find(item => item.title === 'Browser Test: Progress Persistence'));
    assert.equal(beforeReload.status, 'watching');
    assert.equal(beforeReload.seasons[0].episode, 3);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await enterGuestWorkspace(page);
    const afterReload = await page.evaluate(() => JSON.parse(localStorage.getItem('anime-hub-guest-library-v1') || '[]')
      .find(item => item.title === 'Browser Test: Progress Persistence'));
    assert.equal(afterReload.episode, 3);
    assert.equal(afterReload.seasons[0].total, 12);
    assert.deepEqual(pageErrors, [], 'adding and reloading guest progress should not throw browser errors');
  } finally {
    await context.close();
  }
});

test('guest archive and restore preserve the complete anime progress record', async () => {
  const fixture = progressFixture();
  const { context, page, pageErrors } = await openFreshApp({ storage: { [GUEST_LIBRARY_KEY]: [fixture] } });
  try {
    await enterGuestWorkspace(page);
    const archived = await page.evaluate(async () => {
      const current = JSON.parse(localStorage.getItem('anime-hub-guest-library-v1'))[0];
      return window.archiveAnimeEntry(current);
    });
    assert.equal(archived, true);
    const afterArchive = await page.evaluate(() => ({
      library: JSON.parse(localStorage.getItem('anime-hub-guest-library-v1') || '[]'),
      archive: JSON.parse(localStorage.getItem('anime-hub-guest-archive-v1') || '[]')
    }));
    assert.equal(afterArchive.library.length, 0);
    assert.equal(afterArchive.archive.length, 1);
    assert.deepEqual(afterArchive.archive[0].tvEpisodeStates, fixture.tvEpisodeStates);
    assert.equal(afterArchive.archive[0].contentProgress.works['tmdb:film:991'].watched, true);
    assert.deepEqual(afterArchive.archive[0].contentProgress.works['tmdb:film:991'].watchedEpisodes, ['1', '2']);
    assert.equal(afterArchive.archive[0].episode, 4);

    const restored = await page.evaluate(async () => {
      const archivedEntry = JSON.parse(localStorage.getItem('anime-hub-guest-archive-v1'))[0];
      const item = await window.restoreArchivedAnime(archivedEntry);
      return { title: item.title, id: item.id };
    });
    assert.equal(restored.id, fixture.id);
    const afterRestore = await page.evaluate(() => ({
      library: JSON.parse(localStorage.getItem('anime-hub-guest-library-v1') || '[]'),
      archive: JSON.parse(localStorage.getItem('anime-hub-guest-archive-v1') || '[]')
    }));
    assert.equal(afterRestore.library.length, 1);
    assert.equal(afterRestore.archive.length, 0);
    assert.deepEqual(afterRestore.library[0].tvEpisodeStates, fixture.tvEpisodeStates);
    assert.deepEqual(afterRestore.library[0].contentProgress, afterArchive.archive[0].contentProgress);
    assert.equal(afterRestore.library[0].episode, 4);
    assert.deepEqual(pageErrors, [], 'archive and restore should not throw browser errors');
  } finally {
    await context.close();
  }
});

test('guest archive failure rolls back the archive copy and keeps the active record', async () => {
  const fixture = progressFixture();
  const { context, page, pageErrors } = await openFreshApp({ storage: { [GUEST_LIBRARY_KEY]: [fixture] } });
  try {
    await enterGuestWorkspace(page);
    const result = await page.evaluate(async () => {
      const original = Storage.prototype.setItem;
      let failed = false;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'anime-hub-guest-library-v1' && !failed) { failed = true; throw new DOMException('Quota exceeded', 'QuotaExceededError'); }
        return original.call(this, key, value);
      };
      try {
        const item = JSON.parse(localStorage.getItem('anime-hub-guest-library-v1'))[0];
        try { await window.archiveAnimeEntry(item); return { rejected: false }; }
        catch (error) { return { rejected: true, message: error.message }; }
      } finally { Storage.prototype.setItem = original; }
    });
    assert.equal(result.rejected, true);
    const saved = await page.evaluate(() => ({
      library: JSON.parse(localStorage.getItem('anime-hub-guest-library-v1') || '[]'),
      archive: JSON.parse(localStorage.getItem('anime-hub-guest-archive-v1') || '[]')
    }));
    assert.equal(saved.library.length, 1);
    assert.equal(saved.library[0].id, fixture.id);
    assert.equal(saved.archive.length, 0);
    assert.deepEqual(pageErrors, [], 'handled guest archive storage failure should not crash the app');
  } finally { await context.close(); }
});

test('guest restore failure rolls back the library copy and keeps the archive record', async () => {
  const fixture = progressFixture();
  const { context, page, pageErrors } = await openFreshApp({
    storage: { [GUEST_ARCHIVE_KEY]: [fixture] }
  });
  try {
    await enterGuestWorkspace(page);
    const result = await page.evaluate(async () => {
      const original = Storage.prototype.setItem;
      let failed = false;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'anime-hub-guest-archive-v1' && !failed) { failed = true; throw new DOMException('Quota exceeded', 'QuotaExceededError'); }
        return original.call(this, key, value);
      };
      try {
        const item = JSON.parse(localStorage.getItem('anime-hub-guest-archive-v1'))[0];
        try { await window.restoreArchivedAnime(item); return { rejected: false }; }
        catch (error) { return { rejected: true, message: error.message }; }
      } finally { Storage.prototype.setItem = original; }
    });
    assert.equal(result.rejected, true);
    const saved = await page.evaluate(() => ({
      library: JSON.parse(localStorage.getItem('anime-hub-guest-library-v1') || '[]'),
      archive: JSON.parse(localStorage.getItem('anime-hub-guest-archive-v1') || '[]')
    }));
    assert.equal(saved.library.length, 0);
    assert.equal(saved.archive.length, 1);
    assert.equal(saved.archive[0].id, fixture.id);
    assert.deepEqual(pageErrors, [], 'handled guest restore storage failure should not crash the app');
  } finally { await context.close(); }
});

test('guest import is blocked without changing local collection data', async () => {
  const fixture = progressFixture();
  const { context, page, pageErrors } = await openFreshApp({ storage: { [GUEST_LIBRARY_KEY]: [fixture] } });
  try {
    await enterGuestWorkspace(page);
    await page.locator('#importInput').setInputFiles({
      name: 'import-attempt.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ app: 'Anime Hub', version: 3, anime: [{ id: 'untrusted-import', title: 'Must Not Import' }], archivedAnime: [] }))
    });
    await page.waitForFunction(() => document.getElementById('toast')?.textContent.includes('Please sign in before importing'));
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('anime-hub-guest-library-v1') || '[]'));
    assert.equal(saved.length, 1);
    assert.equal(saved[0].id, fixture.id);
    assert.equal(saved.some(item => item.id === 'untrusted-import'), false);
    assert.deepEqual(pageErrors, [], 'blocked guest import should not throw browser errors');
  } finally {
    await context.close();
  }
});

test('guest export includes both active and archived collection data', async () => {
  const active = progressFixture();
  const archived = { ...progressFixture(), id: 'archived-regression-fixture', title: 'Archived Regression Fixture' };
  const { context, page, pageErrors } = await openFreshApp({
    storage: { [GUEST_LIBRARY_KEY]: [active], [GUEST_ARCHIVE_KEY]: [archived] }
  });
  try {
    await enterGuestWorkspace(page);
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#exportBtn').click();
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(), 'mugenate-collection.json');
    const downloadPath = await download.path();
    const exported = JSON.parse(require('node:fs').readFileSync(downloadPath, 'utf8'));
    assert.equal(exported.app, 'MUGENATE');
    assert.equal(exported.anime.length, 1);
    assert.equal(exported.anime[0].id, active.id);
    assert.equal(exported.archivedAnime.length, 1);
    assert.equal(exported.archivedAnime[0].id, archived.id);
    assert.deepEqual(pageErrors, [], 'guest export should not throw browser errors');
  } finally {
    await context.close();
  }
});


test('episode checklist changes persist across a browser reload', async () => {
  const fixture = {
    ...progressFixture(),
    episode: 1,
    seasons: [{ number: 1, episode: 1, total: 12 }],
    watchedEpisodes: ['1:1'],
    tvEpisodeStates: { '1:1': { watched: true, updatedAt: 1700000000000 } }
  };
  const { context, page, pageErrors } = await openFreshApp({ storage: { [GUEST_LIBRARY_KEY]: [fixture] } });
  try {
    await enterGuestWorkspace(page);
    await page.evaluate(async () => {
      const item = JSON.parse(localStorage.getItem('anime-hub-guest-library-v1'))[0];
      await window.openAnimeDetails(item);
    });
    const episode = page.locator('#detailEpisodeList button[data-detail-toggle-episode="1:2"]');
    await episode.waitFor({ state: 'visible', timeout: 15000 });
    await episode.click();
    await page.waitForFunction(() => {
      const item = JSON.parse(localStorage.getItem('anime-hub-guest-library-v1') || '[]')[0];
      return item?.tvEpisodeStates?.['1:2']?.watched === true;
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await enterGuestWorkspace(page);
    await page.evaluate(async () => {
      const item = JSON.parse(localStorage.getItem('anime-hub-guest-library-v1'))[0];
      await window.openAnimeDetails(item);
    });
    const persistedEpisode = page.locator('#detailEpisodeList button[data-detail-toggle-episode="1:2"]');
    await persistedEpisode.waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await persistedEpisode.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(pageErrors, [], 'episode progress should persist without browser errors');
  } finally {
    await context.close();
  }
});


test('iPhone home-screen install assets and service-worker precache are complete', async () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
  const worker = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(html, /rel="apple-touch-icon" sizes="180x180" href="\.\/assets\/brand\/apple-touch-icon-180\.png"/);
  assert.equal(manifest.name, 'MUGENATE');
  assert.equal(manifest.short_name, 'MUGENATE');
  assert.equal(manifest.theme_color, '#090817');
  assert.equal(manifest.display, 'standalone');
  assert.match(html, /<title>MUGENATE<\/title>/);
  assert.match(html, /apple-mobile-web-app-title" content="MUGENATE"/);
  assert.match(html, /name="theme-color" content="#090817"/);
  assert.doesNotMatch(html, /Anime Hub|ANIME HUB/);
  for (const icon of manifest.icons) {
    assert.equal(fs.existsSync(path.join(root, icon.src.replace(/^\.\//, ''))), true, icon.src + ' should exist');
  }
  const precache = worker.match(/const FILES = \[(.*?)\];/s)?.[1] || '';
  const paths = [...precache.matchAll(/'([^']+)'/g)].map(match => match[1]);
  for (const asset of paths) {
    assert.equal(fs.existsSync(path.join(root, asset.replace(/^\.\//, '').split('?')[0])), true, asset + ' should exist');
  }
});


test('iPhone standalone layout and service-worker cache boundaries are hardened', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  const worker = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.match(html, /name="viewport" content="[^"]*viewport-fit=cover/);
  assert.match(css, /env\(safe-area-inset-top\)/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(worker, /key\.startsWith\(CACHE_PREFIX\)/);
  assert.match(worker, /event\.request\.mode === 'navigate'/);
  assert.match(worker, /status: 503/);
  assert.doesNotMatch(worker, /keys\.filter\(key => key !== CACHE\)/);
});

test('guest can save an appearance locally and close Settings without changing navigation', async () => {
  const { context, page, pageErrors } = await openFreshApp();
  try {
    await enterGuestWorkspace(page);
    await page.locator('.side-nav [data-view="settings"]').click();
    await page.locator('#settingsPage').waitFor({ state: 'visible' });
    await page.locator('.settings-tab[data-settings-panel="appearance"]').click();
    await page.locator('#settingsPage label.theme-choice').filter({ has: page.locator('input[name="settingsTheme"][value="sakura"]') }).locator('b').click();
    for (const accent of ['purple','sakura','ocean','ember','emerald','crimson','gold','ice','volt']) {
      const tokens=await page.evaluate(accent=>{
        applyHubTheme('custom',{background:'midnight',panel:'purple',accent});
        const style=getComputedStyle(document.documentElement);
        return {button:style.getPropertyValue('--hub-button').trim(),text:style.getPropertyValue('--hub-button-text').trim()};
      },accent);
      const stops=[...tokens.button.matchAll(/#([0-9a-f]{6})/gi)].map(match=>'#'+match[1]);
      assert.ok(stops.length>=2,accent+' custom button gradient should define both stops');
      for(const stop of stops)assert.ok(contrast(tokens.text,stop)>=4.5,accent+' custom button text must meet WCAG AA against '+stop);
    }
    // This test deliberately saves the Sakura preset; custom palette controls must remain hidden.
    await page.locator('#settingsThemeCustomControls').waitFor({ state: 'hidden' });
    await page.locator('#saveSettingsThemeBtn').click();
    await page.waitForFunction(() => {
      const saved = JSON.parse(localStorage.getItem('anime-hub-guest-theme-v1') || 'null');
      return saved?.theme_key === 'sakura' && document.documentElement.dataset.hubTheme === 'sakura';
    });
    assert.match(await page.locator('#settingsThemeStatus').innerText(), /saved on this device/i);
    await page.locator('.settings-close-button').click();
    await page.locator('#settingsPage').waitFor({ state: 'hidden' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__animeHubAppReachedEnd === true);
    assert.equal(await page.locator('html').getAttribute('data-hub-theme'), 'sakura');
    assert.deepEqual(pageErrors, [], 'guest theme and Settings exit should not throw browser errors');
  } finally {
    await context.close();
  }
});


test('installed app checks for service-worker updates and reloads when a new worker takes control', async () => {
  const { context } = await openFreshApp();
  try {
    const source = await fs.promises.readFile(path.join(root, 'app.js'), 'utf8');
    assert.ok(source.includes('registration=>registration.update()'),
      'the app should explicitly check for a service-worker update on launch');
    assert.ok(source.includes("addEventListener('controllerchange'"),
      'the app should detect when an updated worker takes control');
    assert.ok(source.includes('window.location.reload()'),
      'the page should reload once so the updated app assets are loaded');
  } finally {
    await context.close();
  }
});


test('cloud sync compares remote records and upserts only changed anime', async () => {
  const source = await fs.promises.readFile(path.join(root, 'app.js'), 'utf8');
  const start = source.indexOf('async function syncCollectionToCloud()');
  const end = source.indexOf('async function mergeGuestCollectionIntoAccount()', start);
  assert.ok(start >= 0 && end > start, 'cloud sync function should be present');
  const syncFunction = source.slice(start, end);
  assert.ok(syncFunction.includes(".select('id,data')"),
    'sync should read existing records before deciding what to write');
  assert.ok(syncFunction.includes('const changedRows = rows.filter'),
    'sync should compare each local record with its cloud copy');
  assert.ok(syncFunction.includes('if (changedRows.length)'),
    'unchanged collections should not trigger a cloud upsert');
  assert.ok(syncFunction.includes('upsert(changedRows'),
    'only changed collection records should be written');
});


test('cloud collection loading merges cached TV episode progress before replacing the local cache', async () => {
  const source = await fs.promises.readFile(path.join(root, 'app.js'), 'utf8');
  const start = source.indexOf('async function loadCloudCollection(user)');
  const end = source.indexOf('let ownerRoleActive', start);
  assert.ok(start >= 0 && end > start, 'cloud collection loader should be present');
  const loader = source.slice(start, end);
  assert.ok(loader.includes('const reconciled=mergeAnimeEntries(cloudItem,cachedItem)'),
    'cloud and cached anime records should pass through the progress merge');
  for (const field of ['seasons', 'currentSeason', 'episode', 'total', 'watchedEpisodes', 'tvEpisodeStates', 'contentProgress']) {
    assert.ok(loader.includes('cloudItem.' + field + '=reconciled.' + field),
      'cloud loading should preserve reconciled ' + field);
  }
  assert.ok(loader.includes('cloudItem.episodeGuide=cloudItem.episodeGuide||cachedItem.episodeGuide'),
    'a locally cached episode guide should survive if the cloud copy is missing it');
});


test('MUGENATE theme presets remain distinct, accessible and persistent', async () => {
  const { context, page, pageErrors } = await openFreshApp();
  try {
    await enterGuestWorkspace(page);
    await page.locator('.side-nav [data-view="settings"]').click();
    await page.locator('#settingsPage').waitFor({ state: 'visible' });
    await page.locator('[data-settings-panel="appearance"]').click();
    await page.locator('[data-settings-section="appearance"]').waitFor({ state: 'visible' });
    const expected = ['midnight','sakura','ocean','ember','emerald','crimson','amethyst','arctic','volt','custom'];
    const profileExpected = ['midnight','sakura','ocean','ember','emerald','crimson','amethyst','arctic','volt','founders','custom'];
    assert.deepEqual(await page.locator('input[name="settingsTheme"]').evaluateAll(nodes => nodes.map(node => node.value)), expected, 'general appearance settings should not expose the exclusive Founders theme');
    assert.deepEqual(await page.locator('input[name="profileTheme"]').evaluateAll(nodes => nodes.map(node => node.value)), profileExpected, 'profile editor should include the exclusive Founders theme');
    const loaderCss = fs.readFileSync('styles.css', 'utf8');
    assert.doesNotMatch(loaderCss, /nakano-(ichika|nino|miku|yotsuba|itsuki)|Nakano Collection/i, 'legacy character-themed styling should not remain');
    const loaderJs = fs.readFileSync('app.js', 'utf8');
    const loaderHtml = fs.readFileSync('index.html', 'utf8');
    assert.match(loaderHtml, /id="mugenateBootLoader"[^>]*role="status"/);
    assert.match(loaderCss, /prefers-reduced-motion:reduce\)\{\.mugenate-loader-symbol/);
    assert.match(loaderJs, /mugenateBootLoader\.classList\.add\('is-hidden'\)/);
    for (const selector of ['settingsTheme','profileTheme']) {
      const values = [...loaderHtml.matchAll(new RegExp('name="'+selector+'" value="([^"]+)"','g'))].map(match=>match[1]);
      assert.equal(new Set(values).size, values.length, selector+' should not contain duplicate theme choices');
    }
    const contrast = (a,b) => {
      const luminance = value => {
        const hex=value.replace('#','');
        const c=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));
        return .2126*c[0]+.7152*c[1]+.0722*c[2];
      };
      const pair=[luminance(a),luminance(b)].sort((x,y)=>y-x);
      return (pair[0]+.05)/(pair[1]+.05);
    };
    for (const theme of expected.filter(value => value !== 'custom')) {
      await page.locator('label.theme-choice:has(input[name="settingsTheme"][value="'+theme+'"])').click();
      const tokens=await page.evaluate(()=>{const s=getComputedStyle(document.documentElement);return {key:document.documentElement.dataset.hubTheme,background:s.getPropertyValue('--bg').trim(),panel:s.getPropertyValue('--panel').trim(),accent:s.getPropertyValue('--hub-accent').trim(),button:s.getPropertyValue('--hub-button').trim(),buttonText:s.getPropertyValue('--hub-button-text').trim()};});
      assert.equal(tokens.key,theme,theme+' should apply to the whole document');
      assert.ok(tokens.background&&tokens.panel&&tokens.accent,theme+' should define all core surface tokens');
      assert.ok(contrast(tokens.accent,tokens.background)>=4.5,theme+' accent must meet WCAG AA on the page background');
      assert.ok(contrast(tokens.accent,tokens.panel)>=4.5,theme+' accent must meet WCAG AA on cards and panels');
      const colors=[...tokens.button.matchAll(/#([0-9a-f]{6})/gi)].map(match=>'#'+match[1]);
      assert.ok(colors.length>=2,theme+' should define a complete button gradient');
      for(const color of colors)assert.ok(contrast(tokens.buttonText,color)>=4.5,theme+' button text must meet WCAG AA against '+color);
    }
    await page.locator('label.theme-choice:has(input[name="settingsTheme"][value="custom"])').click();
    await page.locator('label.palette-choice:has(input[name="settingsBackground"][value="forest"])').click();
    await page.locator('label.palette-choice:has(input[name="settingsPanel"][value="green"])').click();
    await page.locator('label.palette-choice:has(input[name="settingsAccent"][value="volt"])').click();
    const custom=await page.evaluate(()=>({key:document.documentElement.dataset.hubTheme,background:getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),accent:getComputedStyle(document.documentElement).getPropertyValue('--hub-accent').trim(),buttonText:getComputedStyle(document.documentElement).getPropertyValue('--hub-button-text').trim()}));
    assert.equal(custom.key,'custom');assert.equal(custom.background,'#101a18');assert.equal(custom.accent,'#ffd629');assert.equal(custom.buttonText,'#101010');
    await page.locator('#saveSettingsThemeBtn').click();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('anime-hub-guest-theme-v1')||'{}').theme_key==='custom');
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__animeHubAppReachedEnd===true,null,{timeout:20000});
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.hubTheme),'custom','custom appearance should survive a reload');
    assert.deepEqual(pageErrors,[],'theme changes should not throw uncaught browser errors');
  } finally { await context.close(); }
});


for (const viewport of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'iPhone', width: 390, height: 844 }
]) {
  test('MUGENATE appearance controls fit the ' + viewport.name + ' layout', async () => {
    const { context, page, pageErrors } = await openFreshApp();
    try {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await enterGuestWorkspace(page);
      await page.locator('[data-view="settings"]:visible').first().click();
      await page.locator('#settingsPage').waitFor({ state: 'visible' });
      await page.locator('[data-settings-panel="appearance"]').click();
      await page.locator('[data-settings-section="appearance"]').waitFor({ state: 'visible' });
      await page.locator('label.theme-choice:has(input[name="settingsTheme"][value="volt"])').click();
      const layout = await page.evaluate(() => {
        const labels = [...document.querySelectorAll('input[name="settingsTheme"]')].map(input => {
          const rect=input.closest('label.theme-choice').getBoundingClientRect();
          return {left:rect.left,right:rect.right,width:rect.width};
        });
        return {
          viewport:document.documentElement.clientWidth,
          document:document.documentElement.scrollWidth,
          labels,
          theme:document.documentElement.dataset.hubTheme
        };
      });
      assert.equal(layout.theme,'volt');
      assert.ok(layout.document <= layout.viewport + 2,
        viewport.name+' appearance settings should not create horizontal overflow: '+JSON.stringify(layout));
      assert.ok(layout.labels.every(item => item.left >= -1 && item.right <= layout.viewport + 1 && item.width > 0),
        viewport.name+' theme choices should remain inside the viewport: '+JSON.stringify(layout.labels));
      assert.deepEqual(pageErrors, [], viewport.name+' appearance controls should not throw browser errors');
    } finally {
      await context.close();
    }
  });
}


test('MUGENATE rebrand preserves every existing browser storage namespace', () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(app, /const LIVE_KEY='anime-hub-library-v1'/);
  assert.match(app, /const GUEST_KEY='anime-hub-guest-library-v1'/);
  assert.match(app, /const TEST_KEY='anime-hub-test-library-v1'/);
  assert.match(app, /const GUEST_ARCHIVE_KEY='anime-hub-guest-archive-v1'/);
  assert.match(app, /const TEST_ARCHIVE_KEY='anime-hub-test-archive-v1'/);
  assert.match(app, /function userStorageKey\(userId\)\{return 'anime-hub-library-user-'/);
  assert.match(app, /function userArchiveStorageKey\(userId\)\{return 'anime-hub-archive-user-'/);
  assert.doesNotMatch(app, /Anime Hub|ANIME HUB/);
});


test('MUGENATE controls expose accessible names and global keyboard focus styling', async () => {
  const { context, page, pageErrors } = await openFreshApp();
  try {
    await enterGuestWorkspace(page);
    const audit = await page.evaluate(() => {
      const controls = [...document.querySelectorAll('input:not([type="hidden"]),select,textarea')]
        .filter(el => el.getClientRects().length && !el.disabled);
      const unnamedControls = controls.filter(el =>
        !el.labels?.length &&
        !el.getAttribute('aria-label') &&
        !el.getAttribute('aria-labelledby') &&
        !el.getAttribute('title')
      ).map(el => ({tag:el.tagName,id:el.id,type:el.type||'',placeholder:el.placeholder||''}));
      const unnamedButtons = [...document.querySelectorAll('button')]
        .filter(el => el.getClientRects().length && !el.disabled)
        .filter(el => !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !el.innerText.trim() && !el.getAttribute('title'))
        .map(el => el.outerHTML.slice(0,180));
      return {unnamedControls,unnamedButtons};
    });
    assert.deepEqual(audit.unnamedControls, [], 'every visible form control should have an accessible name');
    assert.deepEqual(audit.unnamedButtons, [], 'every visible button should have an accessible name');
    const css=await fs.promises.readFile(path.join(root,'styles.css'),'utf8');
    assert.match(css, /:where\(a,button,input,select,textarea,summary,\[tabindex\]\):focus-visible/,
      'all keyboard-operable controls should receive a visible focus indicator');
    assert.match(css, /prefers-reduced-motion:reduce/,
      'the interface should respect reduced-motion preferences');
    assert.deepEqual(pageErrors, [], 'the accessibility baseline should not introduce browser errors');
  } finally {
    await context.close();
  }
});



test('MUGENATE loading states carry through catalogue searches and public profiles', () => {
  const app = fs.readFileSync(path.join(root,'app.js'),'utf8');
  const css = fs.readFileSync(path.join(root,'styles.css'),'utf8');
  assert.match(app,/discover-inline-loader/,'catalogue loading should use the shared theme-aware loader');
  assert.match(app,/SEARCHING YOUR NEXT OBSESSION/);
  assert.match(app,/public-profile-inline-loader/,'public profile loading should use the shared theme-aware loader');
  assert.match(app,/OPENING YOUR ANIME UNIVERSE/);
  assert.match(css,/\.mugenate-inline-loader \.mugenate-loader-symbol/);
  assert.doesNotMatch(css, /nakano-(ichika|nino|miku|yotsuba|itsuki)|Nakano Collection/i);
  assert.match(css,/prefers-reduced-motion:reduce\)\{\.mugenate-inline-loader/);
});

test('MUGENATE public-profile rendering and catalogue credentials keep trust boundaries', async () => {
  const app = await fs.promises.readFile(path.join(root,'app.js'),'utf8');
  const feedback = await fs.promises.readFile(path.join(root,'feedback.js'),'utf8');
  const edge = await fs.promises.readFile(path.join(root,'supabase/functions/tmdb-search/index.ts'),'utf8');
  assert.match(app,/const displayName = esc\(data\.display_name/,
    'public display names must be escaped before HTML insertion');
  assert.match(app,/const username = esc\(data\.username/,
    'public usernames must be escaped before HTML insertion');
  assert.match(app,/const bio = esc\(data\.bio/,
    'public bios must be escaped before HTML insertion');
  assert.match(app,/url\.protocol === 'https:'/,
    'profile image URLs must be HTTPS-only');
  assert.ok(app.includes('/^[A-Za-z0-9_-]{6,20}$/.test(trailer.key)'),
    'YouTube iframe IDs must be validated before interpolation');
  assert.doesNotMatch(app,/SUPABASE_SERVICE_ROLE_KEY|TMDB_READ_ACCESS_TOKEN|service_role/i,
    'privileged service credentials must never be embedded in browser code');
  assert.doesNotMatch(feedback,/\.innerHTML\s*=/,
    'feedback content should be rendered with safe DOM text APIs');
  assert.match(edge,/Deno\.env\.get\("SUPABASE_SERVICE_ROLE_KEY"\)/,
    'the service role key must be read from the Edge Function secret store');
  assert.match(edge,/Deno\.env\.get\("TMDB_READ_ACCESS_TOKEN"\)/,
    'the TMDB token must be read from the Edge Function secret store');
  assert.match(edge,/Access-Control-Allow-Origin": "https:\/\/n5-nate\.github\.io/,
    'the public catalogue proxy must keep its production origin allow-list');
  assert.match(edge,/check_anime_hub_catalogue_rate_limit/,
    'the public catalogue proxy must keep server-side rate limiting');
});



test('MUGENATE loading personalities, contextual loaders and skeletons are wired', () => {
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
  const css=fs.readFileSync(path.join(root,'styles.css'),'utf8');
  const worker=fs.readFileSync(path.join(root,'sw.js'),'utf8');
  for(const value of ['immersive','minimal','reduced'])assert.match(html,new RegExp('name="loadingPersonality" value="'+value+'"'));
  assert.match(app,/mugenate-loading-personality-v1/);
  assert.match(app,/function mugenateLoadingCopy/);
  for(const context of ['discover','profile','watchlist','library'])assert(app.includes(context),'missing loading context '+context);
  assert.match(app,/mugenate-skeleton-card/);assert.match(app,/public-profile-skeleton/);
  for(const theme of ['sakura','ocean','ember','emerald','crimson','amethyst','arctic','volt','custom'])assert(css.includes('data-hub-theme="'+theme+'"] .mugenate-loader-symbol:before'),'missing loading motif for '+theme);
  assert.match(css,/data-loading-personality="minimal"/);assert.match(css,/data-loading-personality="reduced"/);
  assert.match(css,/prefers-reduced-motion:reduce/);
  assert.match(worker,/const CACHE = 'mugenate-release-[^']+';/);
});


test('signed-in library hydration uses contextual skeleton cards and always clears its loader', () => {
  const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
  assert.match(app,/function setLibraryLoading\(loading\)/);
  const loader=app.slice(app.indexOf('async function loadCloudCollection(user)'),app.indexOf('let ownerRoleActive',app.indexOf('async function loadCloudCollection(user)')));
  assert.match(loader,/setLibraryLoading\(true\)/);assert.match(loader,/setLibraryLoading\(false\)/);
  assert.match(app,/mugenateLoadingMarkup\('library','mugenate-library-loader'\)/);
});


test('archived anime exposes a read-only saved-progress preview before restore', async () => {
  const fixture = { ...progressFixture(), title: 'Archive Preview Fixture', poster: 'https://example.com/archive-poster.jpg',
    seasons: [{ number: 1, episode: 4, total: 12 }, { number: 2, episode: 2, total: 10 }],
    currentSeason: 2, episode: 2, total: 10 };
  const { context, page, pageErrors } = await openFreshApp({ storage: { [GUEST_ARCHIVE_KEY]: [fixture] } });
  try {
    await enterGuestWorkspace(page);
    await page.locator('.side-nav [data-view="settings"]').click();
    await page.locator('#settingsPage').waitFor({ state: 'visible' });
    await page.locator('.settings-tab[data-settings-panel="archive"]').click();
    await page.locator('[data-settings-section="archive"]').waitFor({ state: 'visible' });
    const card = page.locator('.archive-card').filter({ hasText: fixture.title });
    await card.waitFor({ state: 'visible' });
    assert.match(await card.innerText(), /WATCHING/);
    assert.match(await card.innerText(), /6 \/ 22 TV episodes/);
    await card.locator('summary').click();
    assert.match(await card.innerText(), /Season 1/);
    assert.match(await card.innerText(), /4 \/ 12 eps/);
    assert.match(await card.innerText(), /Season 2/);
    assert.match(await card.innerText(), /2 \/ 10 eps/);
    assert.equal(await card.locator('img').count(), 1);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('anime-hub-guest-archive-v1') || '[]').length), 1,
      'opening the preview must not restore or mutate the archived record');
    assert.equal(await card.getByRole('button', { name: 'Restore to library' }).count(), 1);
    assert.deepEqual(pageErrors, [], 'archive progress preview should not throw browser errors');
  } finally { await context.close(); }
});

test('desktop backdrop also styles the fixed left navigation while mobile remains excluded', () => {
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  assert.match(css, /\.sidebar\{[\s\S]*?background-image:[\s\S]*?--hub-backdrop-accent/);
  assert.match(css, /@media \(max-width:700px\)\{\.sidebar\{background-image:none\}\}/);
});


test('desktop backdrop presets have a full-window canvas, visible left navigation, and distinct previews', async () => {
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(css, /body::before\{[\s\S]*?position:fixed;[\s\S]*?inset:0;/);
  assert.match(css, /\.sidebar\{[\s\S]*?background-image:[\s\S]*?--hub-backdrop-accent/);
  for (const preset of ['midnight-texture','infinite-flow','starlight','geometric','aurora']) {
    assert.match(css, new RegExp('data-hub-backdrop="' + preset + '"] body::before'));
    assert.match(css, new RegExp('desktop-backdrop-preview\\[data-style="' + preset + '"\\]'));
  }
  assert.match(css, /body::before\{display:none!important\}/);
  assert.match(html, /id="desktopBackdropPreview"/);
  assert.match(app, /syncDesktopBackdropPreview\(settings\)/);
});


test('Founding Member programme has a capped award path and exclusive profile rewards', () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261220173000_mugenate_founding_members_programme.sql'), 'utf8');
  const hardening = fs.readFileSync(path.join(root, 'supabase/migrations/20261220174000_secure_founding_member_awards.sql'), 'utf8');
  assert.match(app, /get_public_founding_member_status/);
  assert.match(app, /award_mugenate_founding_member/);
  assert.match(app, /data\.founding_member/);
  assert.match(html, /id="founderThemeChoice"/);
  assert.match(html, /id="foundingMemberAwardPanel"/);
  assert.match(css, /\.public-profile-hero\.is-founding-member/);
  assert.match(css, /:root\[data-hub-theme="founders"\]/);
  assert.match(migration, /slot between 1 and 12/);
  assert.match(migration, /actor_role not in \('owner','admin'\)/);
  assert.match(hardening, /actor_role is null or actor_role not in/);
});


test('beta recognition feature is isolated, guarded and wired to the real migration', () => {
  const beta = fs.readFileSync(path.join(root, 'beta-recognition.js'), 'utf8');
  const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261220202000_beta_recognition_system.sql'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const worker = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.match(html, /beta-recognition\\.js\\?v=20261220-(?:beta1|owner-identity1)/,
    'the beta module must be loaded by the app shell');
  assert.match(worker, /beta-recognition\\.js\\?v=20261220-(?:beta1|owner-identity1)/,
    'the PWA cache must include the beta module');
  for (const rpc of ['anime_hub_beta_progress','anime_hub_beta_submit_review','anime_hub_owner_beta_overview','anime_hub_owner_beta_review']) {
    assert.ok(beta.includes(rpc), 'missing beta RPC integration: ' + rpc);
    assert.ok(migration.includes('function public.' + rpc), 'missing migration RPC: ' + rpc);
  }
  assert.match(beta, /window\.animeHubOwnerRoleActive/,
    'Owner tools must be gated by the existing Owner role flag');
  assert.match(beta, /betaPriorHidden/,
    'opening and closing the beta panel must preserve the Owner dashboard visibility state');
  assert.match(migration, /private\.anime_hub_feedback_is_owner\(\)/,
    'database Owner endpoints must enforce the existing server-side Owner check');
  assert.match(migration, /revoke all on public\.anime_hub_beta_settings[\s\S]*?from anon,authenticated/,
    'beta tables must not expose direct client table access');
  assert.match(migration, /created_at\s*>=\s*v_start/,
    'pre-beta activity must not count towards recognition');
  assert.match(migration, /event_type in \('anime_added','anime_updated','anime_removed'\)/,
    'only meaningful collection activity must count');
  assert.match(migration, /get_public_anime_beta_awards/,
    'public profiles must use the restricted tier-label RPC');
});
