// Chromium MV3 worker. Firefox MV2 loads these scripts in manifest order.
if (typeof importScripts === 'function')
    importScripts('tldts.js', 'shared.js', 'rules.js');

(() => {
    'use strict';
    const { api, read, restore, valid } = cnpSettings;
    const action = api.action ?? api.browserAction;
    let compiled, writes = Promise.resolve();
    function rules(text) {
        if (compiled?.text !== text)
            compiled = cnpRules.compile(text);
        return compiled;
    }

    // Ask the existing top-frame script for just origin and path. No tabs or host permission needed.
    async function address(tabId) {
        try {
            return await api.tabs.sendMessage(tabId, { type: 'address' }, { frameId: 0 });
        } catch {
            return null; // restricted URL, discarded tab or navigation
        }
    }

    const pending = new Map();
    async function indicate(tabId, settingsPromise = read()) {
        const token = {};
        pending.set(tabId, token);
        try {
            const [url, settings] = await Promise.all([address(tabId), settingsPromise]);
            if (pending.get(tabId) !== token)
                return;
            const disabled = rules(settings.blacklist).status(url)?.enabled === false;
            await Promise.all([
                action.setBadgeText({ tabId, text: disabled ? 'OFF' : '' }),
                action.setTitle({ tabId, title: disabled ? 'Copy-n-Paste (disabled)' : 'Copy-n-Paste' }),
            ]);
        } catch {
            // A tab can close while the lookup is in flight.
        } finally {
            if (pending.get(tabId) === token)
                pending.delete(tabId);
        }
    }

    async function refresh() {
        const tabs = await api.tabs.query({});
        const settings = read();
        for (const tab of tabs)
            indicate(tab.id, settings);
    }

    api.runtime.onStartup.addListener(refresh);
    api.runtime.onInstalled.addListener(refresh);
    api.tabs.onActivated.addListener(({ tabId }) => indicate(tabId));
    api.tabs.onUpdated.addListener((tabId, change) => {
        if (change.status === 'complete' || change.url)
            indicate(tabId);
    });
    api.storage.onChanged.addListener(({ settings }, area) => {
        if (area === 'local' && settings && settings.oldValue?.blacklist !== settings.newValue?.blacklist)
            refresh();
    });
    action.setBadgeBackgroundColor({ color: '#565962' }).catch(() => {});

    async function write(message) {
        const current = await read();
        let settings = { ...current };
        switch (message.type) {
            case 'toggle': {
                const url = await address(message.tabId);
                const list = rules(current.blacklist);
                if (!url || list.status(url)?.key !== message.key)
                    throw new Error('The page changed. Reopen the popup.');
                settings.blacklist = list.change(url, message.scope, message.enabled);
                break;
            }
            case 'set': {
                const { key, value } = message;
                if (!Object.hasOwn(valid, key) || !valid[key](value))
                    throw new Error('Invalid setting.');
                if (key === 'blacklist' && message.previous !== current.blacklist)
                    throw new Error('The saved list changed. Review both versions before saving.');
                settings[key] = value;
                break;
            }
            case 'restore':
                if (Object.keys(current).some(key => current[key] !== message.previous?.[key]))
                    throw new Error('Settings changed. Review them before restoring.');
                settings = restore(message.backup);
                break;
        }
        await api.storage.local.set({ settings });
        return settings;
    }

    async function handle(message, sender) {
        if (message.type === 'check' && sender.tab) {
            const top = sender.frameId === 0;
            const parent = top ? null : await address(sender.tab.id);
            const list = rules((await read()).blacklist);
            return list.status(message.url)?.enabled !== false && (top || list.status(parent)?.enabled !== false);
        }
        if (message.type === 'navigated' && sender.tab && sender.frameId === 0) {
            const tabId = sender.tab.id;
            indicate(tabId);
            api.tabs.sendMessage(tabId, { type: 'parentChanged' }).catch(() => {});
            api.runtime.sendMessage({ type: 'navigation', tabId }).catch(() => {});
            return true;
        }
        if (!sender.url?.startsWith(api.runtime.getURL('ui/')))
            throw new Error('Extension page required.');
        if (message.type === 'snapshot') {
            await writes;
            return read();
        }
        if (message.type === 'status') {
            const url = await address(message.tabId);
            return rules((await read()).blacklist).status(url);
        }
        // Read-modify-write operations run in one queue, even across simultaneous popups.
        const response = writes.then(() => write(message));
        writes = response.catch(() => {});
        return response;
    }

    api.runtime.onMessage.addListener((message, sender, reply) => {
        if (!['check', 'navigated', 'status', 'snapshot', 'toggle', 'set', 'restore'].includes(message?.type))
            return;
        handle(message, sender).then(value => reply({ value }), error => reply({ error: error.message }));
        return true;
    });
})();
