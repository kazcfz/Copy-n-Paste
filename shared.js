// Shared by extension pages, isolated content scripts and the background context.
const cnpSettings = (() => {
    'use strict';
    const api = globalThis.browser ?? globalThis.chrome;
    const formats = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
    const defaults = Object.freeze({
        appearance: 'auto', blacklist: '', template: 'CnP_%d%m%y_%h%n%s', padding: 3,
        format: 'png', jpegQuality: 90, webpQuality: 90,
    });
    const between = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
    const valid = {
        appearance: value => ['auto', 'light', 'dark'].includes(value),
        blacklist: value => typeof value === 'string',
        template: value => typeof value === 'string' && !/[\r\n]/.test(value),
        padding: value => between(value, 9),
        format: value => typeof value === 'string' && Object.hasOwn(formats, value),
        jpegQuality: value => between(value, 100),
        webpQuality: value => between(value, 100),
    };

    // Import only a complete, known schema. A legacy single quality applies to both encoders.
    function restore(backup) {
        let settings = backup?.settings;
        if (backup?.schemaVersion === 0 && settings && Object.hasOwn(settings, 'quality')) {
            const { quality, ...rest } = settings;
            settings = { ...rest, jpegQuality: quality, webpQuality: quality };
        } else if (backup?.schemaVersion !== 1) {
            throw new Error('Unsupported backup version.');
        }
        if (!settings || Object.keys(settings).length !== Object.keys(valid).length
            || !Object.entries(valid).every(([key, check]) => Object.hasOwn(settings, key) && check(settings[key])))
            throw new Error('The backup contains invalid or missing settings.');
        return settings;
    }

    async function read() {
        const { settings } = await api.storage.local.get('settings');
        return { ...defaults, ...settings };
    }

    async function watch(render) {
        let changed = false;
        api.storage.onChanged.addListener((changes, area) => {
            if (area === 'local' && changes.settings) {
                changed = true;
                render({ ...defaults, ...changes.settings.newValue });
            }
        });
        const settings = await read();
        if (!changed)
            render(settings);
    }

    async function request(type, data = {}) {
        const reply = await api.runtime.sendMessage({ type, ...data });
        if (!reply || reply.error)
            throw new Error(reply?.error || 'Copy-n-Paste could not load settings. Try again.');
        return reply.value;
    }

    function filename({ template, padding, format }, count = 1, date = new Date(), used = new Set()) {
        const pad = value => String(value).padStart(2, '0');
        const tokens = {
            y: String(date.getFullYear()).padStart(4, '0'), m: pad(date.getMonth() + 1), d: pad(date.getDate()),
            h: pad(date.getHours()), n: pad(date.getMinutes()), s: pad(date.getSeconds()),
            t: Math.floor(date.getTime() / 1000), c: String(count).padStart(padding, '0'), '%': '%',
        };
        let base = template.replace(/%([ymdhnstc%])/g, (_, key) => tokens[key])
            .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '_').trim().replace(/[. ]+$/, '')
            .replace(/(?:\.(?:png|jpe?g|webp))+$/i, '').replace(/[. ]+$/, '') || 'image';
        if (/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(base))
            base = '_' + base;
        // Leave room for the extension and a collision suffix on byte-limited filesystems.
        let stem = '', bytes = 0;
        for (const char of base) {
            const code = char.codePointAt(0);
            bytes += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
            if (bytes > 230)
                break;
            stem += char;
        }
        let name = stem + '.' + format;
        for (let suffix = 2; used.has(name.toLowerCase()); suffix++)
            name = stem + '_' + suffix + '.' + format;
        return name;
    }

    function theme(element, preference) {
        element.dataset.appearance = preference === 'auto'
            ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : preference;
    }

    return { api, defaults, formats, valid, read, watch, request, restore, filename, theme };
})();
