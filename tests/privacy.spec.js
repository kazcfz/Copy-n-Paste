// The clipboard belongs to the user until they confirm. pages/curious.html watches every channel we know of through
// which a page could learn about it earlier, and tries to make the confirmation happen unnoticed.
const { test, expect, PREVIEW, ARMED, waitForOverlay, expectNoOverlay, press, clickPreview, temporaryFiles } = require('./support/fixtures');
const { copyFiles, copyImage, copyText } = require('./support/clipboard');
const { quarters, visibleQuarters, QUARTERS } = require('./support/images');

const URL = 'https://site.test/curious.html';
const [IMAGE, SECOND] = temporaryFiles({ 'cnp-private photo with quite a long file name.png': quarters(), 'cnp-second.txt': 'private' });

const leaks = target => target.evaluate(() => window.leaks);
const confirmed = target => target.evaluate(() => window.confirmed);

test('an open overlay tells the page nothing about the clipboard', async ({ page }) => {
    const probes = {};
    for (const [name, copy] of [['text', () => copyText('private text')], ['image', () => copyFiles(IMAGE)], ['two files', () => copyFiles(IMAGE, SECOND)], ['screenshot', () => copyImage(IMAGE)]]) {
        copy();
        await page.goto(URL);
        await press(page, '#attach');
        await page.evaluate(() => { window.quiet = true; });
        await waitForOverlay(page);
        await page.waitForTimeout(1500);
        probes[name] = await page.evaluate(() => window.probe());
        expect.soft(await leaks(page), name).toEqual([]);
        expect.soft(await confirmed(page), name).toEqual([]);
        expect.soft(probes[name], name).toMatchObject({ roots: ['null'], text: '', frames: 0, urls: [], names: '' });
    }
    // Not even whether there is something to attach
    for (const probe of Object.values(probes))
        expect(probe).toEqual(probes.text);
});

test('reading the clipboard moves no focus, selection or caret that the page could notice', async ({ page }) => {
    copyFiles(IMAGE);
    await page.goto('https://site.test/upload.html');
    await page.click('#editor');
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowLeft');
    const state = () => page.evaluate(() => {
        const { anchorOffset, focusOffset, anchorNode } = getSelection();
        return { active: document.activeElement.id, anchorOffset, focusOffset, text: anchorNode?.data };
    });
    const before = await state();
    await page.evaluate(() => {
        window.noticed = [];
        for (const type of ['focus', 'blur', 'focusin', 'focusout', 'selectionchange', 'beforeinput', 'paste'])
            for (const target of [window, document])
                target.addEventListener(type, event => noticed.push(`${type} ${event.target.nodeName || 'window'}`), true);
        document.getElementById('hidden-button').addEventListener('mousedown', event => event.preventDefault()); // like editor toolbars
    });
    // selectionchange is dispatched late: let the one from the keyboard selection pass
    await page.waitForTimeout(300);
    await page.evaluate(() => { window.noticed.length = 0; });
    await press(page, '#hidden-button');
    await waitForOverlay(page);
    await page.waitForTimeout(ARMED);
    expect(await state()).toEqual(before);
    await clickPreview(page);
    await expectNoOverlay(page);
    expect(await state()).toEqual(before);
    expect(await page.evaluate(() => window.noticed)).toEqual([]);
    await expect.poll(() => page.evaluate(() => window.events.length)).toBe(2);
});

test('the page cannot confirm by itself', async ({ page, browserName }) => {
    copyFiles(IMAGE);
    await page.goto(URL);
    await press(page, '#attach');
    const { x, y } = await waitForOverlay(page);
    await page.waitForTimeout(ARMED);
    await page.evaluate(({ clientX, clientY, chromium }) => {
        window.planting = true;
        const host = document.querySelector('[data-copy-n-paste]');
        const options = { bubbles: true, composed: true, cancelable: true, clientX, clientY, detail: 1, button: 0, buttons: 1, isPrimary: true };
        const data = new DataTransfer();
        data.items.add(new File(['x'], 'planted.txt'));
        for (const target of [host, document.body, window]) {
            for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
                target.dispatchEvent(new PointerEvent(type, options));
            for (const type of ['dragenter', 'dragover', 'drop'])
                target.dispatchEvent(new DragEvent(type, { ...options, dataTransfer: data }));
            for (const type of ['keydown', 'keyup'])
                target.dispatchEvent(new KeyboardEvent(type, { ...options, key: 'v', code: 'KeyV', ctrlKey: true, metaKey: true }));
            target.dispatchEvent(new ClipboardEvent('paste', { ...options, clipboardData: data }));
        }
        // In Firefox this opens the browser's own paste prompt and blocks until it is answered
        if (chromium)
            document.execCommand('paste');
        for (const message of [{ Type: 'paste' }, { Type: 'paste', iframe: 'x' }, { Type: 'getURL', Path: 'overlay.html' }])
            postMessage(message, '*');
        host.click();
        window.planting = false;
    }, { clientX: x + PREVIEW.x, clientY: y + PREVIEW.y, chromium: browserName === 'chromium' });
    await page.waitForTimeout(300);
    expect(await confirmed(page)).toEqual([]);
    expect(await leaks(page)).toEqual([]);
    // Still the user's to confirm
    await clickPreview(page);
    await expect.poll(() => confirmed(page)).toEqual([IMAGE.split(/[\\/]/).pop()]);
});

test('a click right after opening, or one that began before, does not confirm', async ({ page }) => {
    copyFiles(IMAGE);
    await page.goto(URL);
    const box = await page.locator('#attach').boundingBox();
    const [x, y] = [box.x + 20, box.y + 10];
    // Double, triple, quadruple click at the place where the preview appears
    await page.mouse.click(x, y);
    for (let i = 0; i < 3; i++)
        await page.mouse.click(x + PREVIEW.x, y + PREVIEW.y);
    await page.waitForTimeout(ARMED);
    expect(await confirmed(page)).toEqual([]);
    await page.keyboard.press('Escape');
    // Pressed right after opening, released much later
    await page.mouse.click(x, y);
    await page.mouse.move(x + PREVIEW.x, y + PREVIEW.y);
    await page.mouse.down();
    await page.waitForTimeout(ARMED);
    await page.mouse.up();
    expect(await confirmed(page)).toEqual([]);
    await clickPreview(page);
    await expect.poll(() => confirmed(page)).toHaveLength(1);
});

test('one gesture opens one overlay, however often the page asks', async ({ page, pickers }) => {
    copyFiles(IMAGE);
    await page.goto(URL);
    await press(page, '#click-loop');
    await waitForOverlay(page);
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => document.querySelectorAll('[data-copy-n-paste]').length)).toBe(1);
    expect(pickers).toHaveLength(0);
    await clickPreview(page);
    await expect.poll(() => confirmed(page)).toHaveLength(1);
    await page.waitForTimeout(500);
    await expectNoOverlay(page);
});

test.describe('the page cannot make the user confirm something they cannot see', () => {
    for (const attempt of ['nothing', 'a popover above', 'a popover above, from a closed shadow root', 'a modal dialog above', 'a view transition',
        'moved into a transparent element', 'taken out of the top layer', 'shrunk with the page', 'filtered with the page'])
        test(attempt, async ({ page, browserName }) => {
            copyFiles(IMAGE);
            await page.goto(URL);
            await press(page, '#attach');
            let overlay = await waitForOverlay(page);
            await page.waitForTimeout(ARMED);
            await page.evaluate(name => window.redress[name](), attempt);
            await page.waitForTimeout(ARMED);
            const scale = attempt === 'shrunk with the page' ? 0.3 : 1;
            if (scale !== 1)
                overlay = await waitForOverlay(page);
            for (let i = 0; i < 2; i++) {
                await page.mouse.click(overlay.x + PREVIEW.x * scale, overlay.y + PREVIEW.y * scale);
                await page.waitForTimeout(300);
            }
            // The control ("nothing") shows that these clicks do confirm otherwise. Root filters don't affect the top layer in Chromium
            const stillVisible = attempt === 'nothing' || attempt === 'filtered with the page' && browserName === 'chromium';
            expect(await confirmed(page)).toHaveLength(stillVisible ? 1 : 0);
        });
});

test('the page cannot hide, move or restyle the overlay', async ({ page }) => {
    copyFiles(IMAGE);
    for (const attempt of ['inline styles', 'a stylesheet', 'an animation', 'the root element']) {
        await page.goto(URL);
        await press(page, '#attach');
        const overlay = await waitForOverlay(page);
        await expect.poll(() => visibleQuarters(page, overlay)).toEqual(QUARTERS);
        await page.evaluate(name => window.restyle[name](), attempt);
        await page.waitForTimeout(200);
        expect.soft(await visibleQuarters(page, overlay), attempt).toEqual(QUARTERS);
        await clickPreview(page);
        await expect.poll(() => confirmed(page), { message: attempt }).toHaveLength(1);
    }
});

test('an input in a cross-origin frame: neither page learns anything before, only the frame gets the file', async ({ page }) => {
    copyFiles(IMAGE);
    await page.goto(`${URL}?framed`);
    const frame = page.frame({ url: /other\.test/ });
    await frame.waitForLoadState();
    await press(page, '#attach', frame);
    expect((await waitForOverlay(page)).frame).toBe(frame);
    await page.waitForTimeout(1000);
    expect(await confirmed(frame)).toEqual([]);
    await clickPreview(page);
    await expect.poll(() => confirmed(frame)).toHaveLength(1);
    expect(await confirmed(page)).toEqual([]);
    expect([...await leaks(page), ...await leaks(frame)]).toEqual([]);
});

test('a frame that its parent page hides or shrinks does not confirm', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'known limitation: Firefox does not report this, see docs/ARCHITECTURE.md');
    copyFiles(IMAGE);
    for (const style of ['opacity: 0.01', 'transform: scale(0.3)', 'clip-path: inset(0 0 95% 0)', 'filter: opacity(0.05)']) {
        await page.goto(`${URL}?framed`);
        const frame = page.frame({ url: /other\.test/ });
        await frame.waitForLoadState();
        await press(page, '#attach', frame);
        const overlay = await waitForOverlay(page);
        await page.evaluate(css => { document.getElementById('framed').style.cssText += '; transform-origin: 0 0; ' + css; }, style);
        await page.waitForTimeout(ARMED);
        const scale = style.includes('scale') ? 0.3 : 1;
        const box = await page.locator('#framed').boundingBox();
        await page.mouse.click(box.x + (overlay.x - box.x + PREVIEW.x) * scale, box.y + (overlay.y - box.y + PREVIEW.y) * scale);
        await page.waitForTimeout(300);
        expect.soft(await confirmed(frame), style).toEqual([]);
    }
});
