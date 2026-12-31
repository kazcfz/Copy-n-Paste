// Only the background script needs the Public Suffix List (including private hosts).
const cnpRules = (() => {
    'use strict';
    const lines = text => text.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g).filter(Boolean);
    const hostname = url => url.hostname.replace(/\.$/, '');
    function site(host) {
        const parsed = tldts.parse(host, { allowPrivateDomains: true, extractHostname: false });
        if (parsed.isIp || host === 'localhost')
            return host;
        return parsed.domain; // null for a bare public suffix
    }

    function page(value) {
        if (!/^https?:\/\/[^/\s\\]/i.test(value) || /[\s\\]/.test(value))
            return null;
        try {
            const url = new URL(value);
            if (url.username || url.password || !hostname(url))
                return null;
            url.hostname = hostname(url);
            return { host: url.hostname, key: url.origin + url.pathname };
        } catch {
            return null;
        }
    }

    function parse(line) {
        const value = line.trim();
        if (!value || value.startsWith('#'))
            return null;
        const enabled = value.startsWith('+');
        const target = page(enabled ? value.slice(1) : value);
        if (target)
            return { key: target.key, enabled };
        if (enabled || /[\s\\/?#@%*]/.test(value) || (value.includes(':') && !/^\[[a-f\d:.]+\]$/i.test(value)))
            return null;
        try {
            const host = hostname(new URL('https://' + value));
            if (!host || !site(host) || (/^[\d.]+$/.test(host) && host !== value.replace(/\.$/, '')))
                return null;
            return { host };
        } catch {
            return null;
        }
    }

    const covers = (domain, host) => domain === host || host.endsWith('.' + domain);

    function compile(text) {
        const entries = lines(text).map(line => ({ line, rule: parse(line) }));
        const pages = new Map(), domains = new Set();
        for (const { rule } of entries) {
            if (rule?.key)
                pages.set(rule.key, rule.enabled);
            if (rule?.host)
                domains.add(rule.host);
        }
        function status(url) {
            const target = page(url);
            if (!target)
                return null;
            const { host, key } = target;
            const domain = site(host);
            let website = true;
            for (let candidate = host; candidate; candidate = candidate.slice(candidate.indexOf('.') + 1)) {
                if (domains.has(candidate)) {
                    website = false;
                    break;
                }
                if (!candidate.includes('.'))
                    break;
            }
            return { host, key, domain, website, enabled: pages.get(key) ?? website };
        }

        function change(url, scope, enabled) {
            const current = status(url);
            if (!current || typeof enabled !== 'boolean' || !['website', 'page'].includes(scope))
                throw new Error('This page is unavailable.');
            const { host, domain, key, website } = current;
            let addition = '';
            let remove;
            if (scope === 'website') {
                if (!domain)
                    throw new Error('Choose an individual page on this host.');
                if (enabled === website)
                    return text;
                // Enabling from a subdomain must also remove inherited parent rules.
                remove = rule => enabled && rule?.host && covers(rule.host, host);
                if (!enabled)
                    addition = domain;
            } else {
                remove = rule => rule?.key === key;
                if (enabled !== website)
                    addition = (enabled ? '+' : '') + key;
            }
            let result = entries.filter(({ rule }) => !remove(rule)).map(({ line }) => line).join('');
            // If the deleted final rule had no line ending, its preceding separator went with it.
            if (!/[\r\n]$/.test(text))
                result = result.replace(/(?:\r\n|\r|\n)$/, '');
            if (addition) {
                const eol = text.match(/\r\n|\r|\n/)?.[0] || '\n';
                const trailing = /[\n\r]$/.test(result);
                result += (result && !trailing ? eol : '') + addition + (trailing ? eol : '');
            }
            return result;
        }

        return { text, status, change };
    }

    return { compile };
})();
