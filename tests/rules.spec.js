const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const vm = require('node:vm');
const { compile, filename, defaults, restore } = vm.runInNewContext(
    fs.readFileSync('shared.js', 'utf8') + '\n' + fs.readFileSync('rules.js', 'utf8') + '\n({ ...cnpRules, ...cnpSettings })',
    { URL, tldts: require('tldts') });

test('rules preserve unrelated text, case, and subdomain boundaries', () => {
    const notes = '# Comment  \r\n\r\nNot a rule!\r\n*.com\r\n';
    const url = 'https://www.Example.com/Case?x=1#x';
    const list = compile(notes + 'Example.COM\r\nWWW.EXAMPLE.COM\r\n+https://WWW.EXAMPLE.COM/Case\r\n');
    expect(list.status(url)).toMatchObject({ enabled: true, website: false, domain: 'example.com' });
    for (const other of ['https://sub.example.com/Case', 'https://www.example.com/case', 'https://example.com', 'http://www.example.com/Case'])
        expect(list.status(other).enabled).toBe(false);
    expect(list.status('https://notexample.com/').enabled).toBe(true);
    expect(list.status('https://example.com.evil.org/').enabled).toBe(true);
    expect(list.change(url, 'website', true)).toBe(notes + '+https://WWW.EXAMPLE.COM/Case\r\n');
    const on = compile(notes);
    const off = compile(on.change(url, 'website', false));
    expect(off.text).toBe(notes + 'example.com\r\n');
    const allowed = compile(off.change(url, 'page', true));
    expect(allowed.status(url).enabled).toBe(true);
    expect(allowed.change(url, 'page', false)).toBe(off.text);
    const blocked = compile(on.change(url, 'page', false));
    expect(blocked.status(url)).toMatchObject({ enabled: false, website: true });
    expect(blocked.status('https://www.example.com/Case/').enabled).toBe(true);
    expect(blocked.change(url, 'page', true)).toBe(notes);
});

test('private hosting, public suffixes, IDNs, malformed input, ports and IPs', () => {
    const list = compile('github.io\ncom\nco.uk\npages.dev\nhttps:broken\n+foo.org\n*.org\nBÜCHER.de\nhttps://site.test:8443/a');
    for (const [host, site] of [
        ['www.one.github.io', 'one.github.io'], ['two.pages.dev', 'two.pages.dev'],
        ['x.mysite.co.uk', 'mysite.co.uk'], ['co.uk', null], ['127.0.0.1', '127.0.0.1'], ['[::1]', '[::1]'],
    ])
        expect(list.status('https://' + host)).toMatchObject({ enabled: true, domain: site });
    expect(list.status('https://xn--bcher-kva.de').enabled).toBe(false);
    expect(list.status('https://site.test:8443/a#b').enabled).toBe(false);
    expect(list.status('https://site.test/a').enabled).toBe(true);
    const privateSite = compile(list.change('https://sub.owner.github.io', 'website', false));
    expect(privateSite.status('https://other.github.io').enabled).toBe(true);
    expect(privateSite.status('https://owner.github.io').enabled).toBe(false);
});

test('local date, timestamp, literals, padding, extension and safe filename', () => {
    const date = new Date(2025, 1, 3, 4, 5, 6);
    const name = template => filename({ ...defaults, template, format: 'jpg' }, 2, date);
    expect(filename(defaults, 1, date)).toBe('CnP_03022025_040506.png');
    expect(name('A B_%c_%%_%z_%t')).toBe('A B_002_%_%z_' + Math.floor(date.getTime() / 1000) + '.jpg');
    expect(name('image_%c.PNG.jpg')).toBe('image_002.jpg');
    expect(name('bad:/\\?*')).toBe('bad_____.jpg');
    expect(name('CON')).toBe('_CON.jpg');
    expect(Buffer.byteLength(name('猫'.repeat(300)))).toBeLessThan(256);
    expect(filename({ ...defaults, template: '%c', padding: 5 }, 4)).toBe('00004.png');
});

test('backups are strictly scoped and migrate a shared quality', () => {
    const { webpQuality, jpegQuality, ...rest } = defaults;
    expect(restore({ schemaVersion: 0, settings: { ...rest, quality: 80 } })).toEqual({ ...defaults, jpegQuality: 80, webpQuality: 80 });
    for (const data of [null, { schemaVersion: 2, settings: defaults }, ...[
        null, rest, { ...defaults, format: 'pdf' }, { ...defaults, networks: [] },
        { ...defaults, jpegQuality: 300 }, { ...defaults, blacklist: [] },
    ].map(settings => ({ schemaVersion: 1, settings }))])
        expect(() => restore(data)).toThrow();
});
