const repository = 'https://github.com/kazcfz/Copy-n-Paste';
const stores = new Map([
    ['bnmdedmhngbeofnafobjmcihealecgnf', 'https://chromewebstore.google.com/detail/copy-n-paste-clipboard-up/bnmdedmhngbeofnafobjmcihealecgnf'],
    ['akaimleajmhgmknjkodhggghkdbkjihb', 'https://microsoftedge.microsoft.com/addons/detail/copynpaste-clipboard-u/akaimleajmhgmknjkodhggghkdbkjihb'],
    ['kazcfz@copy-n-paste', 'https://addons.mozilla.org/en-US/firefox/addon/copy-n-paste/'],
]);
const version = api.runtime.getManifest().version;
$('#version').textContent = 'v' + version;
$('#rate').href = stores.get(api.runtime.id) || repository + '#readme';

async function issueLink() {
    let browserName;
    if (api.runtime.getBrowserInfo) {
        const { name, version } = await api.runtime.getBrowserInfo();
        browserName = name + ' ' + version;
    } else {
        const data = navigator.userAgentData;
        const brands = (await data?.getHighEntropyValues(['fullVersionList']).catch(() => null))?.fullVersionList || data?.brands;
        const brand = brands?.find(b => /Edge|Chrome|Opera|Brave|Vivaldi/.test(b.brand)) || brands?.find(b => b.brand === 'Chromium');
        const fallback = /(?:Edg|OPR)\/[\d.]+/.exec(navigator.userAgent) || /Chrome\/[\d.]+/.exec(navigator.userAgent);
        browserName = brand ? brand.brand + ' ' + brand.version : fallback?.[0] || 'Chromium';
    }
    const platform = await api.runtime.getPlatformInfo();
    const body = [
        '### What happened?', '', '### Steps to reproduce', '', '### Expected result', '', '### Environment', '',
        '- Copy-n-Paste ' + version, '- Browser ' + browserName, '- Platform ' + platform.os, '- Language ' + navigator.language,
    ].join('\n');
    const params = new URLSearchParams({ template: 'bug_report.md', body });
    $('#issue').href = repository + '/issues/new?' + params;
}

const website = $('#website'), pageSwitch = $('#page');
let tabId, state, refreshing = 0;
async function refresh() {
    const ticket = ++refreshing;
    try {
        const next = await request('status', { tabId });
        if (ticket !== refreshing)
            return;
        state = next;
        website.checked = Boolean(state?.website);
        pageSwitch.checked = Boolean(state?.enabled);
        website.disabled = !state?.domain;
        pageSwitch.disabled = !state;
    } catch (error) {
        showError(error);
    }
}

async function toggle(event) {
    const { id: scope, checked: enabled } = event.target;
    $('#error').textContent = '';
    try {
        await request('toggle', { tabId, scope, enabled, key: state.key });
    } catch (error) {
        showError(error);
    }
    await refresh();
}

website.addEventListener('change', toggle);
pageSwitch.addEventListener('change', toggle);
issueLink().catch(showError);
api.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
    tabId = tab.id;
    observeSettings(refresh);
    api.tabs.onUpdated.addListener((id, change) => {
        if (id === tabId && change.status === 'complete')
            refresh();
    });
    api.runtime.onMessage.addListener(message => {
        if (message.type === 'navigation' && message.tabId === tabId)
            refresh();
    });
}).catch(showError);
