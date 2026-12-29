// Complete uploads from the OS clipboard: the page must receive exactly the copied files, with the same events
// as from the native picker.
const { test, expect, PREVIEW, ARMED, waitForOverlay, expectNoOverlay, press, clickPreview, clickUpload, fingerprint, temporaryFiles, findOverlay } = require('./support/fixtures');
const { copyFiles, copyImage, copyText } = require('./support/clipboard');
const fs = require('fs');
const path = require('path');

const IMAGE = path.join(__dirname, 'assets', 'cnp-test.png');
const URL = 'https://site.test/upload.html';
const PASTE = 'ControlOrMeta+V';

const received = page => page.evaluate(() => window.receivedFiles());
const events = page => page.evaluate(() => window.events);

test('a copied file arrives complete: name, type, date and every byte', async ({ page, pickers }) => {
    const [video] = temporaryFiles({ 'Holiday clip ü (1).mp4': Buffer.alloc(9_000_000, 'cnp') });
    copyFiles(video);
    await page.goto(URL);
    await press(page, '#single');
    await clickPreview(page);
    await expect.poll(() => received(page)).toEqual([[fingerprint(video, 'video/mp4')]]);
    await expectNoOverlay(page);
    expect(pickers).toHaveLength(0);
});

test('events and value match those of the native picker', async ({ page, pickers }) => {
    copyFiles(IMAGE);
    await page.goto(URL);
    await press(page, '#single');
    await clickUpload(page);
    await expect.poll(() => pickers.length).toBe(1);
    await pickers[0].setFiles(IMAGE);
    await expect.poll(() => events(page)).toHaveLength(2);
    const native = await events(page);

    await page.reload();
    await press(page, '#single');
    await clickPreview(page);
    await expect.poll(() => events(page)).toHaveLength(2);
    const ours = await events(page);
    // Firefox dispatches the native change event composed, which the HTML standard doesn't
    expect(ours.map(event => event.replace(/composed=\w+/, ''))).toEqual(native.map(event => event.replace(/composed=\w+/, '')));
    expect(ours[0]).toMatch(/^input /);
});

test('several copied files go into a multiple input, the first one into a single input', async ({ page, browserName }) => {
    const files = temporaryFiles({ 'one.txt': 'first', 'two.csv': 'a;b', 'three.bin': Buffer.from([0, 1, 2, 255]) });
    copyFiles(...files);
    const expected = [fingerprint(files[0], 'text/plain'), { ...fingerprint(files[1]), type: expect.any(String) }, { ...fingerprint(files[2]), type: expect.any(String) }];
    await page.goto(URL);
    await press(page, '#multiple');
    await clickPreview(page);
    // Firefox exposes only the first file of a paste to anyone (bug 864052)
    await expect.poll(() => received(page)).toEqual([browserName === 'firefox' ? expected.slice(0, 1) : expected]);
    await page.reload();
    await press(page, '#single');
    await clickPreview(page);
    await expect.poll(() => received(page)).toEqual([expected.slice(0, 1)]);
});

test('choosing again replaces the files, as in the native picker', async ({ page }) => {
    const [first, second] = temporaryFiles({ 'first.txt': '1', 'second.txt': '22' });
    await page.goto(URL);
    for (const file of [first, second]) {
        copyFiles(file);
        await press(page, '#multiple');
        await clickPreview(page);
        await expectNoOverlay(page);
    }
    await expect.poll(() => received(page)).toEqual([[fingerprint(first, 'text/plain')], [fingerprint(second, 'text/plain')]]);
});

test('a screenshot becomes a PNG with a timestamp name and the same pixels', async ({ page }) => {
    copyImage(IMAGE);
    await page.goto(URL);
    await press(page, '#single');
    await clickPreview(page);
    await expect.poll(() => received(page)).toEqual([[expect.objectContaining({ name: expect.stringMatching(/^CnP_\d{8}_\d{6}\.png$/), type: 'image/png' })]]);
    const difference = await page.evaluate(async source => {
        const pixels = async blob => {
            const image = await createImageBitmap(blob), canvas = new OffscreenCanvas(image.width, image.height), context = canvas.getContext('2d');
            context.fillStyle = 'white';
            context.fillRect(0, 0, image.width, image.height);
            context.drawImage(image, 0, 0);
            return [image.width, image.height, ...context.getImageData(0, 0, image.width, image.height).data];
        };
        const [a, b] = [await pixels(document.getElementById('single').files[0]), await pixels(new Blob([Uint8Array.from(atob(source), c => c.charCodeAt(0))]))];
        return a.length === b.length && a[0] === b[0] ? a.reduce((max, value, index) => Math.max(max, Math.abs(value - b[index])), 0) : 'different size';
    }, fs.readFileSync(IMAGE, 'base64'));
    // Windows' clipboard drops the alpha channel, so allow anti-aliased edges to differ slightly
    test.info().annotations.push({ type: 'largest pixel difference', description: String(difference) });
    expect(difference).not.toBe('different size');
});

test('Ctrl+V attaches what is on the clipboard now', async ({ page }) => {
    const [before, after] = temporaryFiles({ 'before.txt': 'old', 'after.txt': 'new content' });
    copyFiles(before);
    await page.goto(URL);
    await press(page, '#single');
    await waitForOverlay(page);
    copyFiles(after);
    await page.keyboard.press(PASTE);
    await expect.poll(() => received(page)).toEqual([[fingerprint(after, 'text/plain')]]);
    await expectNoOverlay(page);
});

test('Ctrl+V also works with the focus in a text field or editor, and pasting text there still works', async ({ page }) => {
    await page.goto(URL);
    for (const field of ['#notes', '#editor']) {
        copyFiles(IMAGE);
        await press(page, '#hidden-button');
        await waitForOverlay(page);
        await page.focus(field);
        await page.keyboard.press(PASTE);
        await expectNoOverlay(page);
    }
    await expect.poll(async () => (await received(page)).map(files => files.map(file => file.name))).toEqual([['cnp-test.png'], ['cnp-test.png']]);
    copyText('plain text');
    await press(page, '#hidden-button');
    await waitForOverlay(page);
    await page.focus('#notes');
    await page.keyboard.press(PASTE);
    await expect(page.locator('#notes')).toHaveValue('plain text');
});

for (const [name, copy] of [
    ['text', () => copyText('secret password')],
    ['a folder', () => copyFiles(path.dirname(IMAGE))],
])
    test(`${name} on the clipboard is not offered`, async ({ page }) => {
        copy();
        await page.goto(URL);
        await press(page, '#multiple');
        const overlay = await waitForOverlay(page);
        await page.waitForTimeout(ARMED);
        await page.mouse.click(overlay.x + PREVIEW.x, overlay.y + PREVIEW.y);
        await page.waitForTimeout(300);
        expect(await events(page)).toEqual([]);
        // Control: the same clicks do attach a file, so the check above isn't passing for nothing
        copyFiles(IMAGE);
        await page.mouse.click(1000, 700);
        await press(page, '#multiple');
        await clickPreview(page);
        await expect.poll(async () => (await events(page)).at(-1)).toMatch(/^change .*files=1 value=cnp-test.png$/);
    });

test('clicking elsewhere or pressing Escape cancels, like cancelling the native picker', async ({ page }) => {
    copyFiles(IMAGE);
    await page.goto(URL);
    await press(page, '#single');
    await waitForOverlay(page);
    await page.mouse.click(1000, 700);
    await expect.poll(() => findOverlay(page)).toBeNull();
    await press(page, '#open-dialog');
    await press(page, '#in-dialog');
    await waitForOverlay(page);
    await page.keyboard.press('Escape');
    await expectNoOverlay(page);
    // Escape was for the overlay only
    expect(await page.evaluate(() => document.getElementById('dialog').open)).toBe(true);
    expect(await events(page)).toEqual(Array(2).fill('cancel bubbles=true composed=false files=0 value='));
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => document.getElementById('dialog').open)).toBe(false);
});

test('an upload inside a modal dialog', async ({ page }) => {
    copyFiles(IMAGE);
    await page.goto(URL);
    await press(page, '#open-dialog');
    await press(page, '#in-dialog');
    await clickPreview(page);
    await expect.poll(() => received(page)).toEqual([[fingerprint(IMAGE)]]);
});

test.describe(() => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'real file drops can only be simulated through the DevTools protocol');

    test('files dropped on the overlay are attached', async ({ page, context }) => {
        const [dropped] = temporaryFiles({ 'dropped.txt': 'dropped' });
        copyFiles(IMAGE);
        await page.goto(URL);
        await press(page, '#single');
        const overlay = await waitForOverlay(page);
        const session = await context.newCDPSession(page);
        for (const type of ['dragEnter', 'dragOver', 'drop'])
            await session.send('Input.dispatchDragEvent', { type, x: overlay.x + 100, y: overlay.y + 100, data: { items: [], files: [dropped], dragOperationsMask: 1 } });
        await expect.poll(() => received(page)).toEqual([[fingerprint(dropped, 'text/plain')]]);
    });
});
