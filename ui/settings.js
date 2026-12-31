const rules = $('#rules'), template = $('#template'), format = $('#format'), padding = $('#padding');
const pending = new Map();
let saved, base, draft;
const plain = text => text.replace(/\r\n?/g, '\n');
const dirty = () => draft !== base;

function updateList() {
    const conflict = dirty() && base !== saved.blacklist;
    $('#conflict').hidden = !conflict;
    $('#latest').value = conflict ? saved.blacklist : '';
    $('#discard').disabled = !dirty();
    $('#save').disabled = !dirty() || conflict;
    $('#list-status').textContent = dirty() ? 'Unsaved' : '';
}

function loadList(value) {
    base = saved.blacklist;
    draft = value;
    rules.value = value;
    rules.disabled = false;
    updateList();
}

rules.addEventListener('input', () => {
    // Textarea.value always uses LF. Keep the original text for untouched imports and exports.
    const eol = draft.match(/\r\n|\r|\n/)?.[0] || base.match(/\r\n|\r|\n/)?.[0] || '\n';
    draft = rules.value === plain(base) ? base : rules.value.replace(/\n/g, eol);
    if (!dirty() && base !== saved.blacklist)
        loadList(saved.blacklist);
    else
        updateList();
});

$('#review').onclick = () => {
    base = saved.blacklist;
    updateList();
};
$('#discard').onclick = () => loadList(saved.blacklist);
$('#save').onclick = async () => {
    $('#error').textContent = '';
    const value = draft;
    try {
        const updated = await request('set', { key: 'blacklist', value, previous: base });
        saved = updated;
        base = value;
        updateList();
        if (!dirty())
            $('#list-status').textContent = 'Saved';
    } catch (error) {
        showError(error);
    }
};
window.addEventListener('beforeunload', event => {
    if (dirty()) {
        event.preventDefault();
        event.returnValue = true;
    }
});

function qualityKey() {
    return format.value === 'webp' ? 'webpQuality' : 'jpegQuality';
}

function preview() {
    $('#example').textContent = cnpSettings.filename({
        template: template.value, format: format.value, padding: padding.valueAsNumber || 3,
    });
    $('#compression').hidden = format.value === 'png';
    $('#percent').textContent = $('#quality').value + '%';
}

function render(settings) {
    saved = settings;
    if (!dirty() || draft === saved.blacklist)
        loadList(saved.blacklist);
    else
        updateList();
    const current = key => pending.get(key)?.value ?? settings[key];
    for (const radio of document.getElementsByName('appearance'))
        radio.checked = radio.value === current('appearance');
    if (template.value !== current('template'))
        template.value = current('template');
    padding.value = current('padding');
    format.value = current('format');
    $('#quality').value = current(qualityKey());
    preview();
}

// Independent preferences save immediately. A storage notification for an earlier
// keystroke must not put the caret or a slider back at its old position.
async function set(key, value) {
    $('#error').textContent = '';
    const update = { key, value };
    pending.set(key, update);
    render(saved);
    try {
        await request('set', update);
    } catch (error) {
        if (pending.get(key) === update) {
            pending.delete(key);
            render(saved);
            showError(error);
        }
    } finally {
        if (pending.get(key) === update)
            pending.delete(key);
    }
}

$('#appearance').onchange = event => set('appearance', event.target.value);
template.oninput = () => set('template', template.value);
padding.onchange = () => set('padding', padding.checkValidity() && padding.valueAsNumber || saved.padding);
format.onchange = () => set('format', format.value);
$('#quality').oninput = event => set(qualityKey(), Number(event.target.value));
for (const preset of document.querySelectorAll('[data-pattern]'))
    preset.onclick = () => set('template', preset.dataset.pattern);
$('#token').onchange = event => {
    if (event.target.value) {
        template.setRangeText(event.target.value, template.selectionStart, template.selectionEnd, 'end');
        event.target.value = '';
        template.focus();
        set('template', template.value);
    }
};
$('#default').onclick = () => {
    set('template', cnpSettings.defaults.template);
    set('padding', cnpSettings.defaults.padding);
};

function download(name, type, content) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([content], { type }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function importFile(button, input, receive) {
    $(button).onclick = () => $(input).click();
    $(input).onchange = async event => {
        const [file] = event.target.files;
        event.target.value = '';
        if (!file)
            return;
        $('#error').textContent = '';
        $('#backup-status').textContent = '';
        try {
            const bytes = await file.arrayBuffer();
            await receive(new TextDecoder('utf-8', { fatal: true, ignoreBOM: input === '#txt' }).decode(bytes));
        } catch (error) {
            showError(error instanceof SyntaxError ? new Error('This file is not valid JSON.') : error);
        }
    };
}

function confirmReplacement(title, description, action) {
    const dialog = $('#confirm');
    $('#confirm-title').textContent = title;
    $('#confirm p').textContent = description;
    $('#restore').textContent = action;
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'replace'), { once: true }));
}

$('#cancel').onclick = () => $('#confirm').close();
$('#restore').onclick = () => $('#confirm').close('replace');
$('#export-list').onclick = () => download('copy-n-paste-blacklist.txt', 'text/plain', draft);
importFile('#import-list', '#txt', async text => {
    if (!dirty() || await confirmReplacement('Replace the draft?', 'Importing this text discards your unsaved blacklist edits.', 'Import TXT'))
        loadList(text);
});
$('#backup').onclick = async () => {
    try {
        const settings = await request('snapshot');
        download('copy-n-paste-settings.json', 'application/json', JSON.stringify({ schemaVersion: 1, settings }, null, 2));
    } catch (error) {
        showError(error);
    }
};
importFile('#import-backup', '#json', async text => {
    const backup = JSON.parse(text);
    cnpSettings.restore(backup);
    const previous = saved;
    if (await confirmReplacement('Replace all settings?', 'Restoring this backup replaces your saved settings and discards any unsaved blacklist edits.', 'Restore settings')) {
        saved = await request('restore', { backup, previous });
        loadList(saved.blacklist);
        render(saved);
        $('#backup-status').textContent = 'Settings restored';
    }
});

$('main').inert = true;
observeSettings(render).then(() => {
    $('main').inert = false;
    if (location.hash === '#blacklist')
        $('#blacklist').scrollIntoView();
});
