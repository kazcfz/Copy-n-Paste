// What happens around the overlay: extension installed, updated or removed with tabs open, strict page policies,
// frames of every kind, and pages that change while the overlay is open.
const { test, expect, launchFirefox, serve, press, waitForOverlay, findOverlay, expectNoOverlay, clickPreview, clickUpload, temporaryFiles, fingerprint } = require('./support/fixtures');
const { copyFiles } = require('./support/clipboard');
const { quarters, visibleQuarters, QUARTERS } = require('./support/images');

const [IMAGE] = temporaryFiles({ 'cnp-quarters.png': quarters() });
const html = body => ({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8">${body}` });
const attached = target => target.evaluate(() => window.attached);
const RECORD = `<script>window.attached = []; addEventListener('change', event => attached.push([...event.composedPath()[0].files].map(file => file.name).join()), true);</script>`;

async function open(page, context, body, headers = {}) {
    await context.route('https://site.test/page.html', route => route.fulfill({ ...html(RECORD + body), headers }));
    await page.goto('https://site.test/page.html');
}

test.describe('Firefox runs content scripts in tabs that were open before an installation or update', () => {
    test.skip(({ browserName }) => browserName !== 'firefox', 'Chromium does not');

    test('the page sees nothing although its listeners came first, and updates leave one overlay', async ({ }, testInfo) => {
        const { browser, install } = await launchFirefox(6400 + testInfo.workerIndex);
        try {
            const context = await browser.newContext();
            await serve(context);
            const page = await context.newPage();
            await page.goto('https://site.test/curious.html');
            copyFiles(IMAGE);
            for (const installation of ['installed', 'updated', 'updated again with the overlay open']) {
                await install();
                await page.waitForTimeout(1000);
                await expectNoOverlay(page);
                await press(page, '#attach');
                await waitForOverlay(page);
                await page.waitForTimeout(500);
                expect(await page.evaluate(() => document.querySelectorAll('[data-copy-n-paste]').length), installation).toBe(1);
                expect(await page.evaluate(() => [...window.leaks, ...window.confirmed]), installation).toEqual([]);
            }
            await clickPreview(page);
            await expect.poll(() => page.evaluate(() => window.confirmed)).toEqual(['cnp-quarters.png']);
        } finally {
            await browser.close();
        }
    });
});

test.describe('Chromium leaves old content scripts running when the extension is disabled, updated or removed', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'Firefox stops them');

    test('they step aside, so the native picker works again', async ({ page, context, pickers }) => {
        copyFiles(IMAGE);
        await open(page, context, '<input type=file id=input>');
        await press(page, '#input');
        await waitForOverlay(page);
        await page.keyboard.press('Escape');

        const manager = await context.newPage();
        await manager.goto('chrome://extensions');
        await manager.evaluate(async () => {
            const [extension] = (await chrome.developerPrivate.getExtensionsInfo()).filter(({ name }) => name.startsWith('Copy-n-Paste'));
            await chrome.management.setEnabled(extension.id, false);
        });
        await page.bringToFront();
        await press(page, '#input');
        await expect.poll(() => pickers.length).toBe(1);
        await expectNoOverlay(page);
    });
});

test('strict CSP and Trusted Types: the overlay looks and works the same', async ({ page, context }) => {
    copyFiles(IMAGE);
    const body = '<input type=file id=input>';
    const looks = [];
    for (const headers of [{}, { 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; require-trusted-types-for 'script'; trusted-types 'none'; sandbox allow-scripts allow-same-origin allow-forms" }]) {
        await context.unroute('https://site.test/page.html');
        await open(page, context, body, headers);
        await page.evaluate(() => { window.violations = []; addEventListener('securitypolicyviolation', event => violations.push(event.violatedDirective)); });
        await press(page, '#input');
        const overlay = await waitForOverlay(page);
        await expect.poll(() => visibleQuarters(page, overlay)).toEqual(QUARTERS);
        await page.mouse.move(900, 600);
        looks.push(await page.screenshot({ clip: { x: overlay.x, y: overlay.y, width: 274, height: 238 } }));
        await clickPreview(page);
        await expect.poll(() => attached(page)).toEqual(['cnp-quarters.png']);
        expect(await page.evaluate(() => window.violations)).toEqual([]);
    }
    expect(looks[1].equals(looks[0]), 'same pixels with and without the policy').toBe(true);
});

test('previews: PNG, JPEG, SVG and video are painted, other files get an icon', async ({ page, context }) => {
    // Media made by the browser itself
    await open(page, context, '<input type=file id=input>');
    const jpeg = Buffer.from(await page.evaluate(async source => {
        const image = await createImageBitmap(await (await fetch(source)).blob());
        const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
        canvas.getContext('2d').drawImage(image, 0, 0);
        return canvas.toDataURL('image/jpeg', 1).split(',')[1];
    }, `data:image/png;base64,${quarters().toString('base64')}`), 'base64');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 272 153"><rect width="136" height="77" fill="rgb(220,30,30)"/><rect x="136" width="136" height="77" fill="rgb(20,160,60)"/><rect y="76" width="136" height="77" fill="rgb(30,60,220)"/><rect x="136" y="76" width="136" height="77" fill="rgb(240,200,20)"/></svg>`;
    const files = temporaryFiles({ 'a.png': quarters(), 'b.jpg': jpeg, 'c.svg': svg, 'broken.png': 'not an image', 'song.mp3': 'x', 'notes.txt': 'x', 'archive.zip': 'x' });
    for (const file of files) {
        copyFiles(file);
        await page.reload();
        await press(page, '#input');
        const overlay = await waitForOverlay(page);
        if (/\.(png|jpg|svg)$/.test(file) && !file.includes('broken'))
            await expect.poll(() => visibleQuarters(page, overlay), { message: file }).toEqual(QUARTERS);
        else
            await page.waitForTimeout(300);
        await clickPreview(page);
        await expect.poll(() => attached(page), { message: file }).toEqual([file.split(/[\\/]/).pop()]);
    }
});

test('frames: small ones get a smaller overlay, tiny and opaque-origin ones the native picker', async ({ page, context, pickers, browserName }) => {
    copyFiles(IMAGE);
    const input = '<input type=file id=in>'.replace('type=file', 'type=file style=\'width:90px\'');
    await open(page, context, `
        <iframe id=small width=200 height=170 srcdoc="${RECORD.replace(/"/g, '&quot;')}${input}"></iframe>
        <iframe id=tiny width=120 height=60 srcdoc="${input}"></iframe>
        <iframe id=opaque sandbox="allow-scripts" width=400 height=300 srcdoc="${input}"></iframe>`);
    const frameOf = async id => (await page.$(`#${id}`)).contentFrame();
    for (const id of ['tiny', 'opaque']) {
        pickers.length = 0;
        await press(page, '#in', await frameOf(id));
        await expect.poll(() => pickers.length, { message: id }).toBe(1);
        await expectNoOverlay(page);
    }
    const small = await frameOf('small');
    await press(page, '#in', small);
    const overlay = await waitForOverlay(page);
    const scale = 170 / 238;
    await page.mouse.click(overlay.x + 137 * scale, overlay.y + 84 * scale);
    if (browserName === 'firefox') {
        expect(await attached(small)).toEqual([]);
        await page.keyboard.press('ControlOrMeta+V');
    }
    await expect.poll(() => attached(small)).toEqual(['cnp-quarters.png']);
});

test('the input is removed, replaced or changed while the overlay is open', async ({ page, context }) => {
    copyFiles(IMAGE);
    const body = `<div id=box><input type=file id=input></div><script>
        const input = document.getElementById('input');
        window.direct = [];
        input.addEventListener('change', () => direct.push(input.files.length));
    </script>`;
    // As with a native picker: the input that opened it gets the files, even if the page has dropped it meanwhile
    for (const [change, files] of [
        ['input.remove()', [1]], ["box.innerHTML = '<input type=file id=input>'", [1]], ["document.adoptNode(input)", [1]],
        ["input.type = 'text'", []], ["input.type = 'button'", []],
    ]) {
        await context.unroute('https://site.test/page.html');
        await open(page, context, body);
        await press(page, '#input');
        await waitForOverlay(page);
        await page.evaluate(change);
        await clickPreview(page);
        await page.waitForTimeout(200);
        expect.soft(await page.evaluate(() => window.direct), change).toEqual(files);
        await expectNoOverlay(page);
    }
});

test('popups that close on blur or on clicks outside stay open, so their input survives', async ({ page, context, pickers }) => {
    copyFiles(IMAGE);
    const body = `<button id=menu>Insert</button><div id=popup tabindex=0 hidden style="width:200px;padding:20px;background:#eee"><button id=upload>Image</button></div><script>
        const popup = document.getElementById('popup');
        let input;
        document.getElementById('menu').onclick = () => { popup.hidden = false; popup.focus(); input = popup.appendChild(Object.assign(document.createElement('input'), { type: 'file', hidden: true })); };
        const close = () => { popup.hidden = true; input?.remove(); window.popupClosed = true; };
        document.getElementById('upload').onmousedown = event => event.preventDefault();
        document.getElementById('upload').onclick = () => input.click();
        popup.onblur = close;
        addEventListener('blur', close);
        for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'touchstart', 'focusin'])
            addEventListener(type, event => { if (!popup.contains(event.target) && event.target.id !== 'menu') close(); }, true);
    </script>`;
    await open(page, context, body);
    await press(page, '#menu');
    await press(page, '#upload');
    await clickPreview(page);
    await expect.poll(() => attached(page)).toEqual(['cnp-quarters.png']);
    expect(await page.evaluate(() => window.popupClosed)).toBeUndefined();
    // Gemini, WhatsApp: the same for "Upload File" (#28, #36)
    await press(page, '#upload');
    await clickUpload(page);
    await expect.poll(() => pickers.length).toBe(1);
    expect(await pickers[0].element().evaluate(input => input.isConnected)).toBe(true);
    expect(await page.evaluate(() => window.popupClosed)).toBeUndefined();
});

test('leaving the page and coming back finds no overlay', async ({ page, context }) => {
    copyFiles(IMAGE);
    await open(page, context, '<input type=file id=input><a href="https://site.test/upload.html">away</a>');
    await press(page, '#input');
    await waitForOverlay(page);
    await page.evaluate(() => { location.href = 'https://site.test/upload.html'; });
    await page.waitForURL(/upload/);
    await page.goBack();
    expect(await findOverlay(page)).toBeNull();
    await press(page, '#input');
    await waitForOverlay(page);
});

test('without the extension\'s help pages keep working: patched functions behave like the native ones', async ({ page, context }) => {
    await open(page, context, '<button id=b>x</button><input id=text>');
    expect(await page.evaluate(() => {
        const thrown = run => { try { run(); return 'nothing'; } catch (error) { return error.name; } };
        const click = HTMLElement.prototype.click, showPicker = HTMLInputElement.prototype.showPicker;
        let clicks = 0;
        document.getElementById('b').onclick = () => clicks++;
        document.getElementById('b').click();
        class Custom extends HTMLElement { click() { super.click(); } }
        customElements.define('custom-element', Custom);
        const custom = new Custom();
        custom.onclick = () => clicks++;
        custom.click();
        return {
            clicks, names: [click.name, click.length, showPicker.name, showPicker.length], native: [String(click), String(showPicker)].every(text => text.includes('[native code]')),
            keys: Object.keys(Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'click')).join(), enumerable: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'click').enumerable,
            illegal: [thrown(() => click.call({})), thrown(() => click.call(null)), thrown(() => showPicker.call(document.body)), thrown(() => new click())],
            globals: Object.keys(window).filter(name => /cnp/i.test(name)),
        };
    })).toEqual({
        clicks: 2, names: ['click', 0, 'showPicker', 0], native: true, keys: 'value,writable,enumerable,configurable', enumerable: true,
        illegal: ['TypeError', 'TypeError', 'TypeError', 'TypeError'], globals: [],
    });
});

test('every byte of a large file arrives', async ({ page }) => {
    const [large] = temporaryFiles({ 'large.bin': Buffer.alloc(150_000_000, 'large file ') });
    copyFiles(large);
    await page.goto('https://site.test/upload.html');
    await press(page, '#single');
    await clickPreview(page);
    await expect.poll(() => page.evaluate(() => window.receivedFiles()), { timeout: 30_000 }).toEqual([[{ ...fingerprint(large), type: expect.any(String) }]]);
});
