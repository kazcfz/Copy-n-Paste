// Playwright fixtures that run the built extension (dist/) in a fresh browser context per test.
// Options: `extension: false` runs the same page without it, which shows what the browser does natively.
const { test: base, expect, chromium, firefox } = require('@playwright/test');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { installTemporaryAddon } = require('./rdp');

const ROOT = path.resolve(__dirname, '../..');
const PAGES = path.join(ROOT, 'tests', 'pages');
// CNP_DIST lets the mutation check test deliberately broken builds
const DIST = path.resolve(ROOT, process.env.CNP_DIST || 'dist');
const VIEWPORT = { width: 1280, height: 800 };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

// The overlay's layout (overlay.js), relative to its top-left corner
const PREVIEW = { x: 137, y: 84 };
const UPLOAD = { x: 137, y: 212 };
const ARMED = 900; // ms: 500 ms arming delay + up to 100 ms until Chromium reports visibility + margin

// Live sites may need the system proxy
function proxyFromEnv() {
    const server = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
    return server ? { server, bypass: process.env.NO_PROXY || process.env.no_proxy || '' } : undefined;
}

async function launchChromium(channel, extension) {
    const directory = path.join(DIST, 'chromium');
    const branded = Boolean(channel);
    // Extensions need a persistent context. Headed: headless browsers have a clipboard of their own
    const context = await chromium.launchPersistentContext('', {
        channel,
        headless: false,
        viewport: VIEWPORT,
        proxy: proxyFromEnv(),
        // Branded Chrome and Edge ignore --load-extension
        args: !extension ? [] : branded ? ['--enable-unsafe-extension-debugging'] : [`--disable-extensions-except=${directory}`, `--load-extension=${directory}`],
        ignoreDefaultArgs: extension && branded ? ['--disable-extensions'] : undefined,
    });
    if (extension && branded) {
        const session = await context.browser().newBrowserCDPSession();
        await session.send('Extensions.loadUnpacked', { path: directory });
    }
    return context;
}

async function launchFirefox(port) {
    const browser = await firefox.launch({
        headless: false,
        proxy: proxyFromEnv(),
        args: ['-start-debugger-server', String(port)],
        firefoxUserPrefs: { 'devtools.debugger.remote-enabled': true, 'devtools.debugger.prompt-connection': false, 'devtools.chrome.enabled': true },
    });
    return { browser, install: () => installTemporaryAddon(port, path.join(DIST, 'firefox')) };
}

const test = base.extend({
    extension: [true, { option: true }],

    firefoxes: [async ({ browserName }, use, workerInfo) => {
        // One browser with and one without the extension, started on demand
        const running = {};
        await use(async extension => {
            if (!running[extension]) {
                running[extension] = await launchFirefox(6100 + workerInfo.workerIndex * 2 + Number(extension));
                if (extension)
                    await running[extension].install();
            }
            return running[extension].browser;
        });
        for (const { browser } of Object.values(running))
            await browser.close();
    }, { scope: 'worker' }],

    context: async ({ browserName, channel, extension, firefoxes }, use) => {
        const context = browserName === 'firefox'
            ? await (await firefoxes(extension)).newContext({ viewport: VIEWPORT })
            : await launchChromium(channel, extension);
        await serve(context);
        await use(context);
        await context.close();
    },

    page: async ({ context }, use) => {
        await use(context.pages()[0] || await context.newPage());
    },

    // Native pickers are intercepted: no dialog opens, but each request for one is counted
    pickers: async ({ page }, use) => {
        const opened = [];
        page.on('filechooser', chooser => opened.push(chooser));
        await use(opened);
    },
});

// https://<anything>.test/ serves tests/pages/ and node_modules/, so pages are secure contexts without real network
async function serve(context, extra = {}) {
    await context.route(/^https:\/\/[a-z-]+\.test\//, route => {
        const { pathname } = new URL(route.request().url());
        if (extra[pathname])
            return route.fulfill(typeof extra[pathname] === 'string' ? { body: extra[pathname], contentType: 'text/html' } : extra[pathname]);
        const file = path.join(pathname.startsWith('/node_modules/') ? ROOT : PAGES, decodeURIComponent(pathname));
        if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile())
            return route.fallback();
        route.fulfill({ path: file, contentType: TYPES[path.extname(file)] });
    });
}

const allFrames = page => page.frames().filter(frame => !frame.isDetached());

// Finds the overlay by hit-testing its host: { frame, x, y } with the panel's corner in page coordinates, or null
async function findOverlay(page) {
    for (const frame of allFrames(page)) {
        const corner = await frame.evaluate(() => {
            const hosts = [];
            (function search(root) {
                for (const element of root.querySelectorAll('*')) {
                    if (element.hasAttribute('data-copy-n-paste'))
                        hosts.push(element);
                    if (element.shadowRoot)
                        search(element.shadowRoot);
                }
            })(document);
            for (const host of hosts) {
                const root = host.getRootNode();
                const hit = (x, y) => root.elementFromPoint(x, y) === host;
                for (let y = 1; y < innerHeight; y += 12)
                    for (let x = 1; x < innerWidth; x += 12)
                        if (hit(x, y)) {
                            // The corner is rounded: go up at the middle, then left from there
                            let top = y, left = x;
                            const inside = Math.min(x + 20, innerWidth - 1);
                            while (hit(inside, top - 1)) top--;
                            while (hit(left - 1, top + 20)) left--;
                            return { x: left, y: top };
                        }
            }
            return null;
        }).catch(() => null);
        if (corner) {
            const origin = await frameOrigin(frame);
            return { frame, x: origin.x + corner.x, y: origin.y + corner.y };
        }
    }
    return null;
}

async function frameOrigin(frame) {
    let x = 0, y = 0;
    for (; frame.parentFrame(); frame = frame.parentFrame()) {
        const inner = await (await frame.frameElement()).evaluate(element => {
            const box = element.getBoundingClientRect(), style = getComputedStyle(element);
            return { x: box.left + element.clientLeft + parseFloat(style.paddingLeft), y: box.top + element.clientTop + parseFloat(style.paddingTop) };
        });
        x += inner.x;
        y += inner.y;
    }
    return { x, y };
}

async function waitForOverlay(page, timeout) {
    let overlay;
    await expect.poll(async () => Boolean(overlay = await findOverlay(page)), { message: 'the overlay should open', timeout }).toBe(true);
    return overlay;
}

async function expectNoOverlay(page) {
    expect(await findOverlay(page), 'no overlay should be open').toBeNull();
}

// A real mouse click in the middle of an element, without Playwright's scrolling, retries or added listeners
async function press(page, target, frame = page.mainFrame()) {
    const element = frame.locator(target).first();
    const box = await element.boundingBox();
    const [x, y] = [box.x + Math.min(box.width / 2, 60), box.y + box.height / 2];
    await page.mouse.move(x, y);
    // Right after a cross-origin frame has loaded, Chromium still sends mouse events to the <iframe> element instead
    if (frame !== page.mainFrame())
        await expect.poll(async () => {
            await page.mouse.move(x + 1, y);
            await page.mouse.move(x, y);
            return element.evaluate(node => node.matches(':hover'));
        }, { message: 'the frame should receive mouse events' }).toBe(true);
    await page.mouse.click(x, y);
}

// The user's confirmation: waits until the preview accepts clicks, then clicks it
async function clickPreview(page) {
    const overlay = await waitForOverlay(page);
    await page.waitForTimeout(ARMED);
    await page.mouse.click(overlay.x + PREVIEW.x, overlay.y + PREVIEW.y);
}

async function clickUpload(page) {
    const overlay = await waitForOverlay(page);
    await page.mouse.click(overlay.x + UPLOAD.x, overlay.y + UPLOAD.y);
}

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

// What a page must receive for `file` on disk
function fingerprint(file, type = 'image/png') {
    return { name: path.basename(file), type, size: fs.statSync(file).size, lastModified: Math.trunc(fs.statSync(file).mtimeMs), sha256: sha256(fs.readFileSync(file)) };
}

// Files outside the repository, so names, sizes and dates are known exactly
function temporaryFiles(files) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cnp-'));
    return Object.entries(files).map(([name, content]) => {
        const file = path.join(directory, name);
        fs.writeFileSync(file, content);
        fs.utimesSync(file, new Date('2024-05-06T07:08:09Z'), new Date('2024-05-06T07:08:09Z'));
        return file;
    });
}

module.exports = {
    test, expect, ROOT, DIST, PREVIEW, UPLOAD, ARMED, serve, launchFirefox, launchChromium, allFrames, findOverlay, waitForOverlay, expectNoOverlay,
    press, clickPreview, clickUpload, sha256, fingerprint, temporaryFiles,
};
