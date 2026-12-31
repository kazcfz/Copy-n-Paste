const { test, expect, press, waitForOverlay, clickPreview, temporaryFiles, fingerprint, DIST } = require('./support/fixtures');
const { copyFiles, copyImage } = require('./support/clipboard');
const fs = require('node:fs');
const path = require('node:path');

const source = path.join(__dirname, 'assets/cnp-test.png');

test('saved image.png and GIF files keep their original metadata and bytes', async ({ page }) => {
    const files = temporaryFiles({
        'image.png': fs.readFileSync(source),
        'saved.gif': Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'),
    });
    await page.goto('https://site.test/upload.html');
    for (const [i, saved] of files.entries()) {
        copyFiles(saved);
        await press(page, '#single');
        await clickPreview(page);
        await expect.poll(async () => (await page.evaluate(() => window.receivedFiles()))[i])
            .toEqual([fingerprint(saved, i ? 'image/gif' : 'image/png')]);
    }
});

test('selecting an overlay format never attaches until confirmed and applies once', async ({ page, context }) => {
    copyImage(source);
    await context.route('https://test.test/format', route => route.fulfill({ contentType: 'text/html', body: '<input id="file" type="file">' }));
    await page.goto('https://test.test/format');
    await press(page, '#file');
    const { x, y } = await waitForOverlay(page);
    const result = () => page.evaluate(async () => {
        const [file] = document.getElementById('file').files;
        if (!file)
            return null;
        return [file.type, file.name.split('.').pop(), [...new Uint8Array(await file.slice(0, 3).arrayBuffer())]];
    });
    // The select is the only tab stop after the file input. Keyboard input stays in the shadow root.
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowDown');
    expect(await result()).toBeNull();
    await page.mouse.click(x + 137, y + 84);
    await expect.poll(result).toEqual(['image/jpeg', 'jpg', [255, 216, 255]]);
    await press(page, '#file');
    await clickPreview(page);
    await expect.poll(result).toEqual(['image/png', 'png', [137, 80, 78]]);
});

test.describe('browser encoders and generated names', () => {
    test.use({ extension: false });

    test('a suspended conversion or encoder failure leaves the original preview available for retry', async ({ page, browserName }) => {
        // Supply the two async boundaries explicitly so neither a slow CPU nor a fast encoder can mask the race.
        await page.goto('https://site.test/upload.html');
        await page.evaluate(() => {
            window.chrome ??= {};
            window.chrome.runtime = { id: 'test' };
            window.browser = { runtime: { getManifest: () => ({}), onMessage: { addListener() {} } } };
        });
        const load = name => page.addScriptTag({ path: path.join(DIST, browserName, name + '.js') });
        for (const name of ['shared', 'theme', 'clipboard', 'overlay'])
            await load(name);
        await page.evaluate(async () => {
            const canvas = document.createElement('canvas');
            const png = await new Promise(resolve => canvas.toBlob(resolve));
            const file = new File([png], 'image.png', { type: 'image/png' });
            cnpClipboard.read = () => cnpClipboard.filesFrom({ items: [{ kind: 'file', getAsFile: () => file }] });
            const prepare = cnpClipboard.prepare;
            cnpClipboard.prepare = (...args) => window.delivery = prepare(...args);
            cnpSettings.watch = async callback => {
                window.change = blacklist => callback({ ...cnpSettings.defaults, format: 'jpg', blacklist });
                change('');
            };
            cnpSettings.request = () => new Promise(resolve => { window.allow = () => resolve(true); });
            const encode = HTMLCanvasElement.prototype.toBlob;
            HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
                window.finish = () => encode.call(this, callback, ...args);
            };
            window.fail = () => { HTMLCanvasElement.prototype.toBlob = callback => callback(png); };
            window.retry = () => { HTMLCanvasElement.prototype.toBlob = encode; };
        });
        await load('content');
        await press(page, '#single');
        // The synthetic read is synchronous and has no OS clipboard round trip.
        // Let the browser deliver the initial layout/visibility sample before pressing.
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await clickPreview(page);
        await page.waitForFunction(() => Boolean(window.finish), null, { timeout: 3000 });
        await page.evaluate(async () => { change('unrelated.test'); finish(); await window.delivery; });
        await page.evaluate(() => { allow(); fail(); });
        await clickPreview(page);
        await expect.poll(() => page.evaluate(() => window.delivery.then(() => '', error => error.message))).toBe('Encoder unavailable');
        expect(await page.evaluate(() => window.events)).toEqual([]);
        await page.evaluate(() => retry());
        await clickPreview(page);
        await expect.poll(() => page.evaluate(() => window.receivedFiles())).toEqual([[expect.objectContaining({ type: 'image/jpeg' })]]);
    });

    test('byte signatures, white JPEG background, quality, collisions and encoder fallback', async ({ page, browserName }) => {
        // Exercise the production functions on synthetic transfers in a normal page. No privileged clipboard reads.
        await page.goto('https://site.test/upload.html');
        for (const name of ['shared', 'clipboard'])
            await page.addScriptTag({ path: path.join(DIST, browserName, name + '.js') });
        const result = await page.evaluate(async () => {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 96;
            const ctx = canvas.getContext('2d');
            for (let x = 0; x < 96; x++)
                for (let y = 48; y < 96; y++) {
                    ctx.fillStyle = 'rgb(' + [x * 3 % 256, y * 4 % 256, x * y % 256] + ')';
                    ctx.fillRect(x, y, 1, 1);
                }
            const png = await new Promise(resolve => canvas.toBlob(resolve));
            function item(name, type, entry) {
                return { kind: 'file', webkitGetAsEntry: () => entry, getAsFile: () => new File([png], name, { type }) };
            }
            const image = item('image.png', 'image/png');
            const files = cnpClipboard.filesFrom({ items: [image, image, image, image, item('001.png', 'image/png', {}), item('photo.gif', 'image/gif', {})] });
            const prepare = (options, list = files) => cnpClipboard.prepare(list, options.map(option => ({
                ...cnpSettings.defaults, template: '%c.PNG', ...option,
            })));
            const batch = await prepare(['png', 'jpg', 'jpeg', 'webp'].map(format => ({ format })));
            const signatures = [];
            for (const file of batch)
                signatures.push([file.name, file.type, ...new Uint8Array(await file.slice(0, 4).arrayBuffer())]);
            ctx.drawImage(await createImageBitmap(batch[1]), 0, 0);
            const white = [...ctx.getImageData(0, 0, 1, 1).data];
            const repeat = await prepare([{ template: 'Same' }], files.slice(0, 2));
            const again = await prepare([{}], [files[0]]);
            const [jpg, webp] = await prepare([{ format: 'jpg', jpegQuality: 10 }, { format: 'webp', webpQuality: 10 }], files.slice(0, 2));
            HTMLCanvasElement.prototype.toBlob = callback => callback(png);
            let rejected = false;
            try { await prepare([{ format: 'jpeg' }], [files[0]]); } catch { rejected = true; }
            const retried = await prepare([{}], [files[0]]);
            return {
                signatures, white, saved: batch[4] === files[4] && batch[5] === files[5],
                repeat: repeat.map(file => file.name), reset: again[0].name,
                quality: jpg.size !== batch[1].size && webp.size !== batch[3].size,
                rejected, preserved: retried[0].size === png.size,
            };
        });
        expect(result.signatures.slice(0, 4)).toEqual([
            ['001_2.png', 'image/png', 137, 80, 78, 71],
            ['002.jpg', 'image/jpeg', 255, 216, 255, expect.any(Number)],
            ['003.jpeg', 'image/jpeg', 255, 216, 255, expect.any(Number)],
            ['004.webp', 'image/webp', 82, 73, 70, 70],
        ]);
        expect(result).toMatchObject({
            white: [255, 255, 255, 255], repeat: ['Same.png', 'Same_2.png'], reset: '001.png',
            saved: true, quality: true, rejected: true, preserved: true,
        });
    });
});
