// "The overlay opens exactly when a native file picker would": every row of pages/pickers.html is first checked
// without the extension (what does the browser do?), then with it (overlay instead of the picker, never both).
const { test, expect, allFrames, findOverlay, waitForOverlay, clickPreview, clickUpload, press } = require('./support/fixtures');
const { copyImage } = require('./support/clipboard');
const path = require('path');

const IMAGE = path.join(__dirname, 'assets', 'cnp-test.png');

async function trigger(page, name) {
    await page.goto('https://site.test/pickers.html');
    await press(page, `[id="${name}"]`);
    // Late triggers fire after 1 s; the others at once
    await page.waitForTimeout(name === 'click-late' ? 1600 : 500);
}

const openedOverlays = async page => {
    let count = 0;
    for (const frame of allFrames(page))
        count += await frame.evaluate(() => {
            const count = root => [...root.querySelectorAll('*')].reduce((sum, element) => sum + element.hasAttribute('data-copy-n-paste') + (element.shadowRoot ? count(element.shadowRoot) : 0), 0);
            return count(document);
        });
    return count;
};

async function scenarios(page) {
    await page.goto('https://site.test/pickers.html');
    const list = await page.evaluate(() => window.scenarios);
    expect(Object.keys(list), 'all scenarios of the page are defined').toHaveLength(35);
    return Object.entries(list);
}

test.describe('without the extension', () => {
    test.use({ extension: false });

    test('the browser behaves as pages/pickers.html says', async ({ page, pickers }) => {
        test.setTimeout(180_000);
        for (const [name, { native, repeated }] of await scenarios(page)) {
            pickers.length = 0;
            await trigger(page, name);
            // Intercepted pickers don't always use up the user activation as real ones do, so repeats may show as several
            if (repeated)
                expect.soft(pickers.length, name).toBeGreaterThanOrEqual(1);
            else
                expect.soft(pickers.length, name).toBe(native === 'picker' ? 1 : 0);
        }
    });
});

test('with the extension, the overlay replaces the native picker and nothing else changes', async ({ page, pickers }) => {
    test.setTimeout(180_000);
    copyImage(IMAGE);
    for (const [name, { native, overlay = native === 'picker' }] of await scenarios(page)) {
        pickers.length = 0;
        await trigger(page, name);
        expect.soft({ overlays: await openedOverlays(page), pickers: pickers.length }, name)
            .toEqual({ overlays: overlay ? 1 : 0, pickers: native === 'picker' && !overlay ? 1 : 0 });
        const events = await page.evaluate(() => window.log);
        expect.soft(events, `${name}: events before the user decides`).toEqual([]);
    }
});

test('a second click on the same control opens the native picker', async ({ page, pickers }) => {
    copyImage(IMAGE);
    for (const name of ['direct', 'label-for', 'label-around', 'click', 'click-detached', 'click-after-await', 'showpicker', 'label-and-click', 'shadow-closed-click']) {
        await page.goto('https://site.test/pickers.html');
        pickers.length = 0;
        const target = page.locator(`[id="${name}"]`);
        const box = await target.boundingBox();
        // The overlay opens to the lower right of the pointer, so the left part of the control stays reachable
        await page.mouse.click(box.x + box.width - 4, box.y + box.height / 2);
        await waitForOverlay(page);
        await page.mouse.click(box.x + 4, box.y + box.height / 2);
        // Intercepted pickers don't use up the activation as real ones do, so label-and-click asks twice
        await expect.poll(() => pickers.length, { message: name }).toBeGreaterThanOrEqual(1);
        await page.waitForTimeout(100);
        expect.soft(await openedOverlays(page), name).toBe(0);
    }
});

test('a click on another file control moves the overlay there', async ({ page, pickers }) => {
    copyImage(IMAGE);
    await page.goto('https://site.test/pickers.html');
    await press(page, '#click');
    await waitForOverlay(page);
    await press(page, '#direct');
    await page.waitForTimeout(300);
    expect(await openedOverlays(page)).toBe(1);
    expect(pickers).toHaveLength(0);
    await clickPreview(page);
    await expect.poll(() => page.evaluate(() => window.log)).toEqual(['cancel connected', 'input direct', 'change direct']);
});

test('the overlay\'s "Upload File" row opens the native picker for the page\'s own input', async ({ page, pickers }) => {
    copyImage(IMAGE);
    for (const [name, id] of [['direct', 'direct'], ['click', 'connected'], ['click-detached', 'detached'], ['shadow-closed', 'shadow-closed-input']]) {
        await page.goto('https://site.test/pickers.html');
        pickers.length = 0;
        await press(page, `#${name}`);
        await clickUpload(page);
        await expect.poll(() => pickers.length, { message: name }).toBe(1);
        expect.soft(await (await pickers[0].element()).evaluate(input => input.id), name).toBe(id);
        expect.soft(await findOverlay(page), name).toBeNull();
        expect.soft(await page.evaluate(() => window.log), name).toEqual([]);
    }
});

test('no picker opens once the user activation has expired', async ({ page, context, pickers }) => {
    // The page waits by itself: Playwright's evaluate() would renew the activation
    await context.route('https://site.test/late.html', route => route.fulfill({
        contentType: 'text/html', body: `<!doctype html><input type=file id=late hidden><button id=go>go</button>
            <script>document.getElementById('go').onclick = () => setTimeout(() => document.getElementById('late').click(), 6000);</script>`,
    }));
    copyImage(IMAGE);
    await page.goto('https://site.test/late.html');
    await press(page, '#go');
    await page.waitForTimeout(6800);
    expect(await openedOverlays(page)).toBe(0);
    test.info().annotations.push({ type: 'native pickers after 6 s', description: String(pickers.length) });
});
