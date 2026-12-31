const { test, expect, press, waitForOverlay, clickPreview, findOverlay, temporaryFiles, fingerprint, launchChromium, serve } = require('./support/fixtures');
const { copyFiles, copyImage } = require('./support/clipboard');
const { decodePng } = require('./support/images');
const { verifyQR } = require('./support/qr');
const groups = require('../ui/networks.json');
const fs = require('node:fs');
const path = require('node:path');

// Playwright's Gecko driver deliberately excludes moz-extension documents from its frame agents.
test.skip(({ browserName }) => browserName !== 'chromium', 'Playwright cannot drive moz-extension pages');

async function ui(context, filename, active) {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const tab = await context.newPage();
    if (active)
        await active.bringToFront();
    await tab.goto(new URL('ui/' + filename, worker.url()).href);
    return tab;
}

const target = 'https://site.test/upload.html';
const read = tab => tab.evaluate(() => cnpSettings.read());
const badge = popup => popup.evaluate(() => chrome.action.getBadgeText({ tabId }));
const status = popup => popup.evaluate(() => [website.checked, pageSwitch.checked]);
const source = path.join(__dirname, 'assets/cnp-test.png');

test('settings and effective disabled state survive a browser restart', async ({ channel }, info) => {
    const launch = () => launchChromium(channel, true, info.outputPath('profile'));
    const first = await launch();
    try {
        const settings = await ui(first, 'settings.html');
        await settings.fill('#rules', '# saved\nsite.test');
        await settings.click('#save');
        await settings.check('[value=dark]');
        await expect.poll(() => read(settings)).toMatchObject({ appearance: 'dark', blacklist: '# saved\nsite.test' });
    } finally {
        await first.close();
    }
    const second = await launch();
    try {
        await serve(second);
        const page = second.pages()[0];
        await page.goto(target);
        const popup = await ui(second, 'popup.html', page);
        await expect(popup.locator('html')).toHaveAttribute('data-appearance', 'dark');
        await expect.poll(() => badge(popup)).toBe('OFF');
        expect(await status(popup)).toEqual([false, false]);
    } finally {
        await second.close();
    }
});

test('popup layout, store IDs, navigation and safe issue prefill', async ({ page, context }) => {
    await page.goto(target + '?secret=private');
    const popup = await ui(context, 'popup.html', page);
    await expect(popup.locator('#website')).toBeEnabled();
    expect(await popup.locator('body').evaluate(node => node.offsetWidth)).toBe(400);
    expect(await popup.locator('.switches label').allTextContents()).toEqual(['Enable on this website', 'Enable on this page']);
    const blacklist = popup.getByRole('link', { name: 'Blacklisted websites', exact: true });
    await expect(blacklist.locator('img')).toHaveAttribute('src', '../icons/icon16.png');
    await expect(blacklist.getByText('OFF')).toBeVisible();
    await expect(popup.locator('nav')).not.toContainText('Manage');
    expect(await popup.locator('nav a').evaluateAll(links => links.map(a => a.offsetWidth))).toEqual([400, 400]);
    expect(await popup.locator('footer > *').allTextContents()).toEqual(['v' + require('../platform/chromium/manifest.json').version, 'GitHub', 'Report issue']);
    const mappings = await popup.evaluate(() => Object.fromEntries(stores));
    expect(mappings['akaimleajmhgmknjkodhggghkdbkjihb']).toContain('microsoftedge.microsoft.com');
    expect(mappings['bnmdedmhngbeofnafobjmcihealecgnf']).toContain('chromewebstore.google.com');
    expect(mappings['kazcfz@copy-n-paste']).toContain('addons.mozilla.org');
    const issue = new URL(await popup.locator('#issue').getAttribute('href'));
    expect(issue.origin + issue.pathname).toBe('https://github.com/kazcfz/Copy-n-Paste/issues/new');
    expect([...issue.searchParams.keys()]).toEqual(['template', 'body']);
    expect(issue.searchParams.get('template')).toBe('bug_report.md');
    const body = issue.searchParams.get('body');
    const template = fs.readFileSync('.github/ISSUE_TEMPLATE/bug_report.md', 'utf8').replace(/\r/g, '').split('---')[2].trim();
    expect(body.replace(/^(- (?:Copy-n-Paste|Browser|Platform|Language)) .+$/gm, '$1')).toBe(template);
    expect(body).not.toMatch(/site\.test|private|secret|clipboard/i);
    expect(issue.href.length).toBeLessThan(1000);
    await popup.setViewportSize({ width: 320, height: 230 });
    expect(await popup.evaluate(() => document.body.scrollWidth <= innerWidth && document.documentElement.scrollHeight > innerHeight)).toBe(true);
    // Click empty space near the right edge of each settings row.
    const nearEdge = { position: { x: 295, y: 10 } };
    for (const [link, suffix, options] of [
        ['Blacklisted websites', 'settings.html#blacklist', nearEdge],
        ['Additional settings', 'settings.html', nearEdge],
        ['♥ Support', 'support.html'],
    ]) {
        const created = context.waitForEvent('page');
        await popup.getByRole('link', { name: link, exact: true }).click(options);
        const opened = await created;
        await expect(opened).toHaveURL(new URL(suffix, popup.url()).href);
        await opened.close();
    }
});

test('popup rows darken on hover and again while pressed in both themes', async ({ context, page }) => {
    await page.goto(target);
    const popup = await ui(context, 'popup.html', page);
    await expect(popup.locator('#website')).toBeEnabled();
    await popup.bringToFront();
    for (const colorScheme of ['light', 'dark']) {
        await popup.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await expect(popup.locator('html')).toHaveAttribute('data-appearance', colorScheme);
        for (const row of await popup.locator('.switches label, nav a').all()) {
            // Sample the painted background in the empty left padding.
            const shade = async () => decodePng(await row.screenshot()).at(8, 12)[0];
            const normal = await shade();
            await row.hover();
            await expect(row).toHaveCSS('text-decoration-line', 'none');
            const hovered = await shade();
            expect(hovered).toBeLessThan(normal);
            await popup.mouse.down();
            expect(await shade()).toBeLessThan(hovered);
            await popup.mouse.move(1, 1);
            await popup.mouse.up();
            expect(await shade()).toBe(normal);
        }
    }
});

test('toggle changes reach open tabs, SPA routes, native pickers and the action badge', async ({ context, page, pickers }) => {
    await page.goto(target);
    const other = await context.newPage();
    await other.goto(target);
    const popup = await ui(context, 'popup.html', page);
    await expect.poll(() => status(popup)).toEqual([true, true]);
    await press(page, '#single');
    await waitForOverlay(page);
    await popup.locator('#website').press('Space');
    await expect.poll(() => status(popup)).toEqual([false, false]);
    await expect.poll(() => badge(popup)).toBe('OFF');
    await expect.poll(() => findOverlay(page)).toBeNull();
    await press(page, '#single');
    await expect.poll(() => pickers.length).toBe(1);
    const native = other.waitForEvent('filechooser');
    await press(other, '#single');
    await native;
    await popup.locator('#page').click();
    await expect.poll(() => status(popup)).toEqual([false, true]);
    await expect.poll(() => badge(popup)).toBe('');
    expect((await read(popup)).blacklist).toBe('site.test\n+' + target);
    await page.bringToFront();
    await press(page, '#single');
    await waitForOverlay(page);
    await page.evaluate(() => history.pushState({}, '', '/different'));
    await expect.poll(() => findOverlay(page)).toBeNull();
    await expect.poll(() => badge(popup)).toBe('OFF');
    await expect.poll(() => status(popup)).toEqual([false, false]);
    await page.evaluate(() => history.replaceState({}, '', '/upload.html?x=1#anchor'));
    await expect.poll(() => status(popup)).toEqual([false, true]);
    await popup.locator('#page').click();
    await expect.poll(async () => (await read(popup)).blacklist).toBe('site.test');
    await popup.locator('#website').click();
    await expect.poll(() => status(popup)).toEqual([true, true]);
    await popup.locator('#page').click();
    await expect.poll(() => badge(popup)).toBe('OFF');
    await expect.poll(async () => (await read(popup)).blacklist).toBe(target);
    await page.reload();
    await expect.poll(() => badge(popup)).toBe('OFF');
    await page.goto('https://unrelated.test/upload.html');
    await expect.poll(() => badge(popup)).toBe('');
});

async function download(tab, selector) {
    const downloaded = tab.waitForEvent('download');
    await tab.click(selector);
    return fs.readFileSync(await (await downloaded).path(), 'utf8');
}

test('blacklist import, concurrent popup edit, discard, exact TXT, backup restore and rejection', async ({ context, page }) => {
    await page.goto(target);
    const settings = await ui(context, 'settings.html#blacklist');
    const popup = await ui(context, 'popup.html', page);
    const input = settings.locator('#rules');
    const list = '# Comment\r\n\r\nMiXeD.com  \r\nnot valid!\r\n';
    await settings.locator('#txt').setInputFiles({ name: 'rules.txt', mimeType: 'text/plain', buffer: Buffer.from(list) });
    await settings.click('#save');
    await expect.poll(async () => (await read(settings)).blacklist).toBe(list);
    expect(await download(settings, '#export-list')).toBe(list);
    await input.fill('manual.test');
    await popup.locator('#website').click();
    await expect(settings.locator('#conflict')).toBeVisible();
    await expect(settings.locator('#save')).toBeDisabled();
    await expect(input).toHaveValue('manual.test');
    await settings.click('#discard');
    await expect(input).toHaveValue(list.replace(/\r/g, '') + 'site.test\n');
    await settings.check('[value=dark]');
    await expect(popup.locator('html')).toHaveAttribute('data-appearance', 'dark');
    await settings.click('[data-pattern="image_%c"]');
    await settings.selectOption('#format', 'webp');
    await expect(settings.locator('#example')).toHaveText('image_001.webp');
    const backup = JSON.parse(await download(settings, '#backup'));
    expect(backup.settings).toMatchObject({ template: 'image_%c', appearance: 'dark', format: 'webp', blacklist: list + 'site.test\r\n' });
    await settings.click('#default');
    await settings.check('[value=light]');
    await popup.locator('#website').click();
    await expect.poll(() => badge(popup)).toBe('');
    const before = await read(settings);
    const upload = data => settings.locator('#json').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
    await upload({ ...backup, settings: { ...backup.settings, sponsors: 'override' } });
    await expect(settings.locator('#error')).toBeVisible();
    expect(await read(settings)).toEqual(before);
    await upload(backup);
    await settings.click('#cancel');
    expect(await read(settings)).toEqual(before);
    await upload(backup);
    await settings.click('#restore');
    await expect.poll(() => read(settings)).toEqual(backup.settings);
    await expect.poll(() => badge(popup)).toBe('OFF');
    await input.fill('discard this');
    const warning = settings.waitForEvent('dialog');
    await settings.close({ runBeforeUnload: true });
    const dialog = await warning;
    expect(dialog.type()).toBe('beforeunload');
    await dialog.accept();
});

test('filename tokens, defaults, JPEG quality sharing and unmodified saved files', async ({ context, page }) => {
    await page.goto(target);
    const settings = await ui(context, 'settings.html');
    await expect(settings.locator('#compression')).toBeHidden();
    await settings.fill('#template', 'sample_');
    await settings.selectOption('#token', '%c');
    await expect(settings.locator('#example')).toHaveText('sample_001.png');
    await settings.selectOption('#format', 'jpg');
    await settings.locator('#quality').press('ArrowLeft');
    await settings.selectOption('#format', 'webp');
    await expect(settings.locator('#percent')).toHaveText('90%');
    await settings.selectOption('#format', 'jpeg');
    await expect(settings.locator('#percent')).toHaveText('89%');
    await expect.poll(() => read(settings)).toMatchObject({ format: 'jpeg', jpegQuality: 89, webpQuality: 90 });
    await page.bringToFront();
    copyImage(source);
    await press(page, '#single');
    await clickPreview(page);
    const received = () => page.evaluate(() => window.receivedFiles());
    await expect.poll(received).toEqual([[expect.objectContaining({ name: 'sample_001.jpeg', type: 'image/jpeg' })]]);
    const [saved] = temporaryFiles({ 'image.png': fs.readFileSync(source) });
    copyFiles(saved);
    await press(page, '#single');
    await clickPreview(page);
    await expect.poll(async () => (await received())[1]).toEqual([fingerprint(saved)]);
});

test('offline support, complete copies and independently decoded branded QR dialogs in all themes', async ({ context, page }) => {
    const external = [];
    context.on('request', request => {
        if (/^https?:/.test(request.url()))
            external.push(request.url());
    });
    const tab = await ui(context, 'support.html');
    await expect(tab.locator('section')).toHaveCount(2);
    await expect(tab.locator('a')).toHaveAttribute('href', 'https://github.com/sponsors/kazcfz');
    await expect(tab.locator('a')).toHaveAttribute('target', '_blank');
    const details = tab.locator('details');
    await expect(details).not.toHaveAttribute('open', '');
    await tab.click('summary');
    await expect(tab.locator('article h3')).toHaveText(['Ethereum/EVM', 'Bitcoin', 'Solana', 'Tron', 'Stellar']);
    await expect(tab.locator('article .badge')).toHaveText(['USDC preferred ♥', '', '', '', 'XLM only']);
    const names = ['Ethereum', 'Linea', 'Base', 'BNB Chain', 'Polygon', 'Monad', 'OP', 'Arbitrum', 'Arc'];
    await expect(tab.locator('article .networks span')).toHaveText(names);
    expect(await tab.locator('main').evaluate(node => node.offsetWidth)).toBe(824);
    const grid = selector => tab.locator(selector).evaluateAll(items => {
        const columns = new Map();
        for (const item of items)
            columns.set(item.offsetLeft, (columns.get(item.offsetLeft) || 0) + 1);
        return [...columns.values()];
    });
    expect(await grid('article .networks span')).toEqual([3, 3, 3]);
    await expect(tab.locator('article .copy')).toHaveCount(5);
    await expect(tab.locator('article .qr')).toHaveCount(5);
    await tab.emulateMedia({ colorScheme: 'dark' });
    await expect(tab.locator('html')).toHaveAttribute('data-appearance', 'dark');
    await tab.emulateMedia({ colorScheme: 'light' });
    await expect(tab.locator('html')).toHaveAttribute('data-appearance', 'light');
    const clipboard = () => tab.evaluate(() => navigator.clipboard.readText());
    for (const appearance of ['auto', 'dark', 'light']) {
        await tab.evaluate(value => request('set', { key: 'appearance', value }), appearance);
        await expect(tab.locator('html')).toHaveAttribute('data-appearance', appearance === 'dark' ? 'dark' : 'light');
        for (const [i, group] of groups.entries()) {
            const row = tab.locator('article').nth(i);
            await expect(row.locator('code')).toHaveText(group.address);
            if (appearance === 'auto') {
                await row.locator('.copy').click();
                await expect(row.locator('[role=status]')).toHaveText('Address copied');
                await expect(row.locator('code')).toBeHidden();
                await expect(row.locator('.tick')).toBeVisible();
                expect(await clipboard()).toBe(group.address);
            }
            await row.locator('.qr').click();
            await expect(tab.locator('dialog h2')).toHaveText(group.name);
            await expect(tab.locator('dialog .badge')).toHaveText(group.badge || '');
            await expect(tab.locator('dialog code')).toHaveText(group.address);
            await expect(tab.locator('#close')).toBeFocused();
            await expect(tab.locator('dialog .copy')).toHaveText('Copy address');
            await expect(tab.locator('dialog .copy svg')).toBeVisible();
            if (!i) {
                await expect(tab.locator('dialog .networks span')).toHaveText(names);
                expect(await grid('dialog .networks span')).toEqual([3, 3, 3]);
            }
            const qr = tab.locator('#code');
            await qr.evaluate(img => img.decode());
            verifyQR(await qr.screenshot(), group.address);
            if (appearance === 'dark') {
                await tab.click('dialog .copy');
                await expect(tab.locator('dialog .copy')).toHaveText('Address copied');
                await expect(tab.locator('dialog .tick')).toBeVisible();
                expect(await clipboard()).toBe(group.address);
            }
            if (appearance === 'auto')
                await tab.keyboard.press('Escape');
            else if (appearance === 'light')
                await tab.mouse.click(5, 5);
            else
                await tab.click('#close');
            await expect(tab.locator('dialog')).not.toBeVisible();
            await expect(row.locator('.qr')).toBeFocused();
            await expect(details).toHaveAttribute('open', '');
        }
    }
    await tab.setViewportSize({ width: 340, height: 620 });
    expect(await grid('article .networks span')).toEqual([3, 3, 3]);
    expect(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth
        && [...document.images].every(image => image.naturalWidth && image.src.startsWith(location.origin)))).toBe(true);
    expect(external).toEqual([]);
});

test('support copy feedback preserves layout, resets and handles clipboard failure', async ({ context }) => {
    const tab = await ui(context, 'support.html');
    await tab.setViewportSize({ width: 340, height: 700 });
    await tab.click('summary');
    const row = tab.locator('article').last();
    const icon = row.locator('.copy');
    await icon.scrollIntoViewIfNeeded();
    const initial = await icon.boundingBox();
    await icon.click();
    await expect(row.locator('.copy-label')).toHaveText('Address copied');
    expect(await icon.boundingBox()).toEqual(initial);
    await expect(row.locator('code')).toBeVisible();
    await expect(row.locator('code')).toHaveText(groups.at(-1).address);
    await expect(row.locator('.tick')).toBeHidden();

    await row.locator('.qr').click();
    const button = tab.locator('dialog .copy');
    await tab.emulateMedia({ reducedMotion: 'no-preference' });
    await button.hover();
    const size = await button.boundingBox();
    await tab.mouse.down();
    await expect.poll(async () => (await button.boundingBox()).width).toBeLessThan(size.width);
    await tab.mouse.up();
    await expect(button).toHaveText('Address copied');
    await expect(button).toHaveCSS('transform', 'none');
    expect(await button.boundingBox()).toEqual(size);
    await expect(button).toHaveText('Copy address');
    await tab.keyboard.press('Escape');

    await tab.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('denied'); }; });
    await icon.click();
    await expect(row.locator('[role=alert]')).toContainText('Copy failed');
    await expect(row.locator('code')).toBeVisible();
    await expect(row.locator('.tick')).toBeHidden();
});
