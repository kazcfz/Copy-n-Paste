const $ = selector => document.querySelector(selector);
const { api, request } = cnpSettings;

function showError(error) {
    $('#error').textContent = error.message;
}

function observeSettings(render = () => {}) {
    const media = matchMedia('(prefers-color-scheme: dark)');
    let appearance = 'auto';
    const apply = () => cnpSettings.theme(document.documentElement, appearance);
    media.addEventListener('change', apply);
    apply();
    return cnpSettings.watch(settings => {
        appearance = settings.appearance;
        apply();
        render(settings);
    }).catch(showError);
}
