// The clipboard belongs to the user until they confirm. pages/curious.html watches every channel we know of through
// which a page could learn about it earlier, and tries to make the confirmation happen unnoticed.
const { test, expect, PREVIEW, UPLOAD, waitForOverlay, expectNoOverlay, press, clickPreview, temporaryFiles } = require('./support/fixtures');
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
    await expect.poll(() => visibleQuarters(page, { x, y })).toEqual(QUARTERS);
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

test('the first click on a visible preview attaches immediately', async ({ page }) => {
    copyFiles(IMAGE);
    await page.goto(URL);
    await press(page, '#attach');
    const overlay = await waitForOverlay(page);
    await expect.poll(() => visibleQuarters(page, overlay)).toEqual(QUARTERS);
    await page.mouse.click(overlay.x + PREVIEW.x, overlay.y + PREVIEW.y);
    expect(await confirmed(page)).toEqual([IMAGE.split(/[\\/]/).pop()]);
    await expectNoOverlay(page);
});

test('a press that starts before opening or on Upload cannot confirm the preview', async ({ page }) => {
    copyFiles(IMAGE);
    await page.goto(URL);
    await page.evaluate(() => {
        document.getElementById('attach').onpointerdown = () => document.getElementById('input').click();
    });
    const box = await page.locator('#attach').boundingBox();
    await page.mouse.move(box.x + 20, box.y + 10);
    await page.mouse.down();
    const { x, y } = await waitForOverlay(page);
    await page.mouse.move(x + PREVIEW.x, y + PREVIEW.y);
    await page.mouse.up();
    expect(await confirmed(page)).toEqual([]);
    await page.mouse.move(x + UPLOAD.x, y + UPLOAD.y);
    await page.mouse.down();
    await page.mouse.move(x + PREVIEW.x, y + PREVIEW.y);
    await page.mouse.up();
    expect(await confirmed(page)).toEqual([]);
    await clickPreview(page);
    await expect.poll(() => confirmed(page)).toHaveLength(1);
});

test('repeating the opening click when the preview has to overlap the opener does not attach', async ({ page }) => {
    copyFiles(IMAGE);
    await page.setViewportSize({ width: 280, height: 245 });
    await page.goto(URL);
    await page.mouse.click(35, 18);
    const overlay = await waitForOverlay(page);
    await expect.poll(() => visibleQuarters(page, overlay)).toEqual(QUARTERS);
    await page.mouse.click(35, 18);
    expect(await confirmed(page)).toEqual([]);
    await clickPreview(page);
    expect(await confirmed(page)).toHaveLength(1);
});

test('a click-through cover at either end of the press blocks attachment', async ({ page }) => {
    copyFiles(IMAGE);
    for (const coveredAtPress of [true, false]) {
        await page.goto(URL);
        await press(page, '#attach');
        const overlay = await waitForOverlay(page);
        await expect.poll(() => visibleQuarters(page, overlay)).toEqual(QUARTERS);
        await page.mouse.move(overlay.x + PREVIEW.x, overlay.y + PREVIEW.y);
        if (coveredAtPress)
            await page.evaluate(() => document.getElementById('cover').showPopover());
        await page.mouse.down();
        await page.evaluate(() => document.getElementById('cover').togglePopover());
        await page.mouse.up();
        expect(await confirmed(page)).toEqual([]);
    }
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
            await expect.poll(() => visibleQuarters(page, overlay)).toEqual(QUARTERS);
            await page.evaluate(name => window.redress[name](), attempt);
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

test('an input in a cross-origin frame: neither page learns anything before, only the frame gets the file', async ({ page, browserName }) => {
    copyFiles(IMAGE);
    await page.goto(`${URL}?framed`);
    const frame = page.frame({ url: /other\.test/ });
    await frame.waitForLoadState();
    await press(page, '#attach', frame);
    const overlay = await waitForOverlay(page);
    expect(overlay.frame).toBe(frame);
    await expect.poll(() => visibleQuarters(page, overlay)).toEqual(QUARTERS);
    expect(await confirmed(frame)).toEqual([]);
    await clickPreview(page);
    if (browserName === 'firefox') {
        // Without visibility tracking the parent could cover the frame without changing its geometry.
        expect(await confirmed(frame)).toEqual([]);
        await page.keyboard.press('ControlOrMeta+V');
    }
    await expect.poll(() => confirmed(frame)).toHaveLength(1);
    expect(await confirmed(page)).toEqual([]);
    expect([...await leaks(page), ...await leaks(frame)]).toEqual([]);
});

test('a frame that its parent page hides or shrinks does not confirm', async ({ page }) => {
    copyFiles(IMAGE);
    for (const style of ['opacity: 0.01', 'transform: scale(0.3)', 'clip-path: inset(0 0 95% 0)', 'filter: opacity(0.05)']) {
        await page.goto(`${URL}?framed`);
        const frame = page.frame({ url: /other\.test/ });
        await frame.waitForLoadState();
        await press(page, '#attach', frame);
        const overlay = await waitForOverlay(page);
        await expect.poll(() => visibleQuarters(page, overlay)).toEqual(QUARTERS);
        await page.evaluate(css => { document.getElementById('framed').style.cssText += '; transform-origin: 0 0; ' + css; }, style);
        await expect.poll(() => visibleQuarters(page, overlay)).not.toEqual(QUARTERS);
        const scale = style.includes('scale') ? 0.3 : 1;
        const box = await page.locator('#framed').boundingBox();
        await page.mouse.click(box.x + (overlay.x - box.x + PREVIEW.x) * scale, box.y + (overlay.y - box.y + PREVIEW.y) * scale);
        await page.waitForTimeout(300);
        expect.soft(await confirmed(frame), style).toEqual([]);
        // A refused click must not turn into an attachment when the page reveals the frame.
        await page.evaluate(() => document.getElementById('framed').removeAttribute('style'));
        await expect.poll(() => visibleQuarters(page, overlay)).toEqual(QUARTERS);
        expect.soft(await confirmed(frame), style).toEqual([]);
    }
});
