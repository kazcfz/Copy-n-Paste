observeSettings();

const dialog = $('dialog');
const groupTemplate = $('#group').content;
$('dialog .copy').prepend(groupTemplate.querySelector('.copy svg').cloneNode(true));
let activeCopy;
const closeDialog = () => dialog.close();
$('#close').onclick = closeDialog;
dialog.addEventListener('close', () => {
    if (activeCopy?.container === dialog)
        resetCopy();
});
dialog.addEventListener('click', event => {
    const box = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < box.left || event.clientX > box.right
        || event.clientY < box.top || event.clientY > box.bottom))
        closeDialog();
});

// Only the most recently copied address should look like it's on the clipboard.
function resetCopy() {
    if (!activeCopy)
        return;
    const { container, timer } = activeCopy;
    clearTimeout(timer);
    container.classList.remove('copied');
    container.querySelector('.copy-label').textContent = container === dialog ? 'Copy address' : '';
    activeCopy = null;
}

function copyAction(container, group) {
    const button = container.querySelector('.copy');
    const error = container.querySelector('[role=alert]');
    error.textContent = '';
    if (container !== dialog) {
        button.title = 'Copy ' + group.name + ' address';
        button.setAttribute('aria-label', button.title);
    }
    button.onclick = async () => {
        resetCopy();
        error.textContent = '';
        const attempt = { container };
        activeCopy = attempt;
        try {
            await navigator.clipboard.writeText(group.address);
            if (activeCopy !== attempt)
                return;
            container.classList.add('copied');
            container.querySelector('.copy-label').textContent = 'Address copied';
            attempt.timer = setTimeout(resetCopy, 1800);
        } catch {
            if (activeCopy === attempt) {
                activeCopy = null;
                error.textContent = 'Copy failed. Select and copy the full address manually.';
            }
        }
    };
}

function display(container, group) {
    container.querySelector('.logo').src = 'networks/' + group.networks[0].icon;
    container.querySelector('.badge').textContent = group.badge || '';
    container.querySelector('code').textContent = group.address;
    container.querySelector('.notice').textContent = group.notice || '';
    const networks = container.querySelector('.networks');
    networks.replaceChildren();
    if (group.networks.length > 1) {
        for (const { name, icon } of group.networks) {
            const label = document.createElement('span');
            label.className = 'row';
            const logo = new Image();
            logo.alt = '';
            logo.src = 'networks/' + icon;
            label.append(logo, name);
            networks.append(label);
        }
    }
    copyAction(container, group);
}

function showQR(group) {
    display(dialog, group);
    $('#title').textContent = group.name;
    // Never show a previous address's QR while the new image loads.
    const code = new Image(245, 245);
    code.id = 'code';
    code.alt = group.name + ' receiving address QR code';
    code.src = 'qr/' + group.id + '.svg';
    $('#code').replaceWith(code);
    dialog.showModal();
}

function addGroup(group) {
    const article = groupTemplate.firstElementChild.cloneNode(true);
    display(article, group);
    article.querySelector('h3').textContent = group.name;
    const qr = article.querySelector('.qr');
    qr.title = 'Show ' + group.name + ' QR code';
    qr.setAttribute('aria-label', qr.title);
    qr.onclick = () => showQR(group);
    $('#groups').append(article);
}

// Packaged, developer-owned data only. No configuration comes from the backup.
fetch(api.runtime.getURL('ui/networks.json')).then(response => response.json())
    .then(groups => groups.forEach(addGroup)).catch(showError);
