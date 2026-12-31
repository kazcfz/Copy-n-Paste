// Isolated world. Shared with picker detection in content.js.
const openOrClosedShadowRoot = globalThis.chrome?.dom?.openOrClosedShadowRoot
    ? element => chrome.dom.openOrClosedShadowRoot(element)
    : element => element.openOrClosedShadowRoot;

// The overlay: a closed shadow root in the top layer, which the page can neither read nor restyle.
const cnpOverlay = (() => {
    'use strict';

    const PREVIEW = { width: 272, height: 153 };
    const SIZE = { width: 274, height: 238 };
    const MIN_SCALE = 0.5;
    const PASTE_KEYS = /mac/i.test(navigator.platform) ? '⌘V' : 'Ctrl+V';
    const REPORTS_VISIBILITY = 'isVisible' in IntersectionObserverEntry.prototype;
    const ACTIVE_VIEW_TRANSITION = CSS.supports('selector(:active-view-transition)') ? ':active-view-transition' : ':not(*)';

    const STYLES = cnpTheme + `
        :host {
            all: initial !important;
            display: block !important;
            position: fixed !important;
            inset: 0 !important;
            width: auto !important;
            height: auto !important;
            max-width: none !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            background: none !important;
            overflow: visible !important;
            opacity: 1 !important;
            visibility: visible !important;
            transform: none !important;
            filter: none !important;
            clip-path: none !important;
            mask: none !important;
            pointer-events: none !important;
            z-index: 2147483647 !important;
        }
        :host::before, :host::after { content: none !important; display: none !important; }

        .box {
            position: absolute;
            width: ${SIZE.width}px;
            height: ${SIZE.height}px;
            line-height: 1.25;
            text-align: center;
            user-select: none;
            cursor: default;
        }
        .panel {
            position: absolute;
            inset: 0;
            box-sizing: border-box;
            pointer-events: auto;
            background-color: var(--glass);
            backdrop-filter: blur(var(--blur));
            border: 1px solid var(--border);
            border-radius: var(--radius);
            box-shadow: 0 10px 15px rgba(0, 0, 0, .35);
        }
        .preview {
            position: relative;
            width: ${PREVIEW.width}px;
            height: ${PREVIEW.height}px;
            margin-top: 7px;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            overflow: hidden;
        }
        .empty { font-weight: lighter; }
        .icon { height: 50%; color: #8a8a8a; }
        .name { max-width: 250px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .badge {
            position: absolute;
            top: 4%;
            left: 98%;
            transform: translate(-50%, -50%);
            line-height: .85;
            padding: .3em .5em;
            background-color: var(--badge);
            border: 1px solid var(--border);
            border-radius: var(--radius);
        }
        /* Its own element, without effects: Chromium reports elements with a backdrop-filter as never visible */
        .cover {
            position: absolute;
            top: 8px;
            left: 1px;
            width: ${PREVIEW.width}px;
            height: ${PREVIEW.height + 20}px;
            pointer-events: auto;
        }
        .cover.ready { cursor: pointer; }
        .cover.ready:hover, .upload:hover { background-color: var(--hover); }
        .caption {
            display: flex;
            justify-content: center;
            gap: .3em;
            height: 20px;
            padding: 0 8px;
            font-size: 12px;
            line-height: 20px;
            white-space: nowrap;
        }
        /* Cuts off the start of long hosts, never the registrable domain at the end */
        .caption .site { overflow: hidden; text-overflow: ellipsis; direction: rtl; font-weight: 600; }
        .line { height: 0; margin: 5px 0; border: 0; border-top: .5px solid; opacity: .25; }
        .upload { padding: 6px; }
        .plus { vertical-align: -.125em; }
        .drop {
            position: absolute;
            inset: 0;
            display: none;
            align-items: center;
            justify-content: center;
            gap: 7px;
            color: white;
            background-color: rgb(100, 100, 100);
            border: 2px dashed white;
            border-radius: 8px;
        }
        .drop.active { display: flex; }
        .spinner {
            position: absolute;
            width: 60px;
            height: 60px;
            border: 8px solid #e0e0e0;
            border-top-color: transparent;
            border-radius: 100%;
            animation: spin .85s linear infinite;
        }
        @keyframes spin { to { transform: rotate(360deg); } }

        [data-appearance=dark] .spinner { border-color: #505050; border-top-color: transparent; }
        [data-appearance=dark] .icon { color: #bdbdbd; }
        /* Keep the outside hit area and the Upload row identical for every clipboard. */
        .bitmap .preview { height: 119px; }
        .bitmap .cover { height: 139px; }
        .bitmap canvas { max-height: 100%; object-fit: contain; }
        .formats {
            height: 34px;
            display: flex;
            gap: 5px;
            align-items: center;
            justify-content: center;
            font-size: 12px;
        }
        .formats select { border: 1px solid var(--border); border-radius: 5px; padding: 3px; background: var(--surface); }
        .formats input { width: 64px; margin: 0; }
        .formats output { width: 34px; font-variant-numeric: tabular-nums; }
        .error { position: absolute; top: 8px; left: 8px; right: 8px; background: var(--surface); color: var(--warning); font-size: 13px; border-radius: 5px; }
        .error:not(:empty) { padding: 6px; }
    `;

    const PLUS = ['M8 2a.5.5 0 0 1 .5.5v5h5a.5.5 0 0 1 0 1h-5v5a.5.5 0 0 1-1 0v-5h-5a.5.5 0 0 1 0-1h5v-5A.5.5 0 0 1 8 2'];
    const FILE = ['M4 .5h5.8l3.7 3.7V14a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 14V2A1.5 1.5 0 0 1 4 .5z', 'M9.8.5v2.7a1 1 0 0 0 1 1h2.7'];
    const FILE_ICONS = {
        blank: FILE,
        text: [...FILE, 'M5 7.5h6', 'M5 9.5h6', 'M5 11.5h3.5'],
        audio: [...FILE, 'M9.5 11.6V6.6l2-.6v1.6l-2 .6', 'M9.5 11.6a1.4 1.1 0 1 1-2.8 0a1.4 1.1 0 1 1 2.8 0z'],
    };

    // An overlay can outlive the add-on version that opened it (Firefox updates open tabs in place)
    for (const leftover of document.querySelectorAll('[data-copy-n-paste]'))
        leftover.remove();

    // Returns null when no usable overlay can be shown here. `readFiles` gets the shadow root before anything is painted
    // and returns the clipboard's files.
    function open({ anchor, point, multiple, settings }, readFiles) {
        const scale = Math.min(1, innerWidth / SIZE.width, innerHeight / SIZE.height);
        if (scale < MIN_SCALE)
            return null;

        const host = document.createElement('div');
        host.setAttribute('data-copy-n-paste', '');
        const root = host.attachShadow({ mode: 'closed' });
        const container = modalAround(anchor) || document.documentElement;
        container.append(host);
        let files = readFiles(root);
        if (!files) {
            host.remove();
            return null;
        }

        let preview = el('div', 'preview');
        const caption = el('div', 'caption');
        const cover = el('div', 'cover');
        const drop = el('div', 'drop', icon(PLUS, 'plus'), 'Drop files here');
        const upload = el('div', 'upload', icon(PLUS, 'plus'), ' ', multiple ? 'Upload Files' : 'Upload File');
        const error = el('div', 'error');
        error.setAttribute('role', 'alert');
        const panel = el('div', 'panel', preview, caption, el('hr', 'line'), upload, error);
        const box = el('div', 'box', panel, cover, drop);
        const choices = [{ ...settings }];
        let controls;
        function displayFile(file) {
            // A slow decoder for a previous selection can only paint into its detached preview.
            const next = el('div', 'preview', el('div', 'spinner'));
            preview.replaceWith(next);
            preview = next;
            showPreview(next, file);
        }
        function configure() {
            const images = (multiple ? files : files.slice(0, 1)).filter(cnpClipboard.isBitmap);
            if (!images.length)
                return;
            controls?.row.remove();
            while (choices.length < images.length)
                choices.push({ ...settings });
            controls = formatControls(choices, images.length, error, index => displayFile(images[index]));
            caption.after(controls.row);
            box.classList.add('bitmap');
        }
        configure();
        cnpSettings.theme(box, settings.appearance);
        upload.dataset.part = 'upload';
        caption.setAttribute('role', 'status');

        const style = document.createElement('style');
        // textContent, not append(): Firefox applies the page's CSP to appended text
        style.textContent = STYLES;
        root.append(style, box);

        const place = position(anchor, point, SIZE.width * scale, SIZE.height * scale);
        // zoom, not transform: Chromium reports downscaled elements as not visible. Undoes any zoom of the page itself
        box.style.zoom = scale / (host.currentCSSZoom || 1);
        box.style.left = place.x / scale + 'px';
        box.style.top = place.y / scale + 'px';
        host.popover = 'manual';
        host.showPopover();

        // Inert (behind a modal dialog we couldn't find) or covered already
        const hit = host.getRootNode().elementFromPoint(place.x + SIZE.width * scale / 2, place.y + SIZE.height * scale / 2);
        if (hit !== host) {
            host.remove();
            return null;
        }

        // Only the browser can tell whether a parent page obscures this frame. With no such signal,
        // offer explicit paste from the outset and keep the preview out of the click targets.
        const embedded = self !== top;
        let observer, observation, pending;
        function observe() {
            if (!files.length || observer || (embedded && !REPORTS_VISIBILITY))
                return;
            // Include the caption. 100 ms is the minimum interval between visibility reports.
            observer = new IntersectionObserver(entries => {
                observation = entries.at(-1);
                const confirm = pending;
                pending = null;
                if (confirm && visible())
                    confirm(files);
            }, REPORTS_VISIBILITY ? { threshold: 1, trackVisibility: true, delay: 100 } : { threshold: 1 });
            observer.observe(cover);
            cover.dataset.part = 'preview';
            cover.classList.add('ready');
        }
        function showFiles() {
            observe();
            const action = observer ? 'Click' : `Press ${PASTE_KEYS}`;
            caption.replaceChildren(`${action} to attach to`, el('span', 'site', el('bdi', '', siteName())));
            box.querySelector('.badge')?.remove();
            if (files.length > 1) {
                const badge = el('span', 'badge', String(files.length));
                badge.title = files.map(file => file.name).join('\n');
                box.insertBefore(badge, cover);
            }
            displayFile(files[0]);
        }
        if (files.length)
            showFiles();
        else {
            preview.replaceChildren(el('span', 'empty', 'Screenshot / Copy / Drop files'));
            caption.append(`then press ${PASTE_KEYS}`);
        }

        function visible() {
            return observation?.intersectionRatio === 1 && (!REPORTS_VISIBILITY || observation.isVisible)
                && host.parentNode === container && host.matches(':popover-open')
                && cover.getBoundingClientRect().width >= PREVIEW.width * MIN_SCALE - 1
                && !document.documentElement.matches(ACTIVE_VIEW_TRANSITION)
                && !mayBeCovered(host);
        }

        return {
            host,
            choices,
            theme: appearance => cnpSettings.theme(box, appearance),
            syncControls: () => controls?.sync(),
            conversionFailed(attempt) {
                if (attempt[0] !== files[0] || attempt.length !== files.length) {
                    files = attempt;
                    configure();
                    showFiles();
                }
                error.textContent = 'Image conversion failed. Choose another format and try again.';
            },
            // Events are retargeted to the host. Check the actual part at both press and click.
            partAt({ clientX, clientY }) {
                const part = root.elementFromPoint(clientX, clientY)?.closest('[data-part]')?.dataset.part;
                if (part !== 'preview')
                    return part;
                // Clamping the panel to a small viewport can put it under a repeated click on the opener.
                if (pending || (point && clientX === point.x && clientY === point.y))
                    return;
                // A render may already have queued a report whose callback hasn't run yet.
                observation = observer.takeRecords().at(-1) ?? observation;
                if (visible())
                    return part;
            },
            confirm(attach) {
                if (!embedded)
                    return attach(files);
                // A parent's styles can have changed since the last sample. Request a fresh first
                // observation and consume it once, even if hidden. Never attach on a later reveal.
                pending = attach;
                observer.unobserve(cover);
                observer.observe(cover);
            },
            setDropping: dropping => drop.classList.toggle('active', dropping),
            close() {
                pending = null;
                observer?.disconnect();
                host.remove();
            },
        };
    }

    function formatControls(choices, count, error, selectImage) {
        const row = el('div', 'formats');
        row.dataset.part = 'format';
        const image = el('select');
        image.setAttribute('aria-label', 'Clipboard image');
        if (count > 1) {
            for (let i = 0; i < count; i++)
                image.append(new Option('#' + (i + 1), i));
            row.append(image);
        } else {
            row.append('Attach as');
        }
        const format = el('select');
        format.setAttribute('aria-label', 'Attach as');
        for (const key of Object.keys(cnpSettings.formats))
            format.append(new Option(key === 'webp' ? 'WebP' : key.toUpperCase(), key));
        const quality = el('input');
        quality.setAttribute('aria-label', 'Compression quality');
        Object.assign(quality, { type: 'range', min: '1', max: '100' });
        const value = el('output');
        row.append(format, quality, value);
        let current;
        function sync() {
            const options = choices[image.selectedIndex] || choices[0];
            const changed = current !== options || options.format !== format.value;
            if (current !== options) {
                if (current)
                    selectImage(image.selectedIndex);
                format.value = options.format;
            }
            current = options;
            options.format = format.value;
            const key = options.format === 'webp' ? 'webpQuality' : 'jpegQuality';
            quality.hidden = value.hidden = options.format === 'png';
            if (changed)
                quality.value = options[key];
            options[key] = Number(quality.value);
            value.textContent = quality.value + '%';
            error.textContent = '';
        }
        row.addEventListener('change', sync);
        sync();
        return { row, sync };
    }

    // A pointer-events:none cover passes hit tests. Firefox can't report occlusion, and Chromium's last
    // report can predate a new top-layer element, including one in a closed shadow tree.
    function mayBeCovered(host) {
        function search(root) {
            for (const element of root.querySelectorAll(':popover-open, :modal, :fullscreen'))
                if (element !== host && !element.contains(host))
                    return true;
            for (const element of root.querySelectorAll('*')) {
                const shadow = element !== host && element instanceof HTMLElement && openOrClosedShadowRoot(element);
                if (shadow && search(shadow))
                    return true;
            }
            return false;
        }
        // In Firefox, filters on the root element apply to the top layer too
        return search(document) || (!REPORTS_VISIBILITY && /opacity|blur|brightness|contrast|url/.test(getComputedStyle(document.documentElement).filter));
    }

    // Everything outside the topmost modal dialog is inert, so what the user pressed is inside it
    function modalAround(node) {
        for (; node; node = node.assignedSlot || node.parentNode || node.host)
            if (node.localName === 'dialog' && node.matches(':modal'))
                return node;
        return null;
    }

    function position(anchor, point, width, height) {
        let x = (innerWidth - width) / 2, y = (innerHeight - height) / 2;
        const rect = anchor?.getBoundingClientRect();
        if (point)
            ({ x, y } = point);
        else if (rect?.width)
            [x, y] = [rect.left, rect.bottom];
        if (x + width > innerWidth)
            x -= width;
        if (y + height > innerHeight)
            y -= height;
        return { x: Math.max(0, Math.min(x, innerWidth - width)), y: Math.max(0, Math.min(y, innerHeight - height)) };
    }

    function siteName() {
        try {
            return new URL(self.origin).host || 'this page';
        } catch {
            return 'this page';
        }
    }

    async function showPreview(preview, file) {
        const [type, subtype] = file.type.split('/');
        try {
            if (type === 'image') {
                const image = await createImageBitmap(file).catch(() => decode('img', 'load', file));
                try {
                    return preview.replaceChildren(paint(image, image.naturalWidth ?? image.width, image.naturalHeight ?? image.height));
                } finally {
                    image.close?.();
                }
            }
            if (type === 'video') {
                const video = await decode('video', 'loadeddata', file);
                if (video.videoWidth)
                    return preview.replaceChildren(paint(video, video.videoWidth, video.videoHeight));
            }
        } catch { /* not decodable: show an icon */ }
        const kind = type === 'audio' || type === 'video' ? 'audio' : type === 'text' || subtype === 'pdf' ? 'text' : 'blank';
        preview.replaceChildren(icon(FILE_ICONS[kind], 'icon', true), el('span', 'name', shorten(file.name)));
    }

    // Never put a blob: URL in the document: the page can fetch it, and Chrome's paint timing API reveals it
    function decode(tag, loaded, file) {
        const element = document.createElement(tag);
        const url = URL.createObjectURL(file);
        return new Promise((resolve, reject) => {
            element.addEventListener(loaded, () => resolve(element), { once: true });
            element.addEventListener('error', reject, { once: true });
            element.preload = 'auto';
            element.muted = true;
            element.src = url;
        }).finally(() => URL.revokeObjectURL(url));
    }

    function paint(source, width, height) {
        // SVGs may have no size of their own
        width ||= PREVIEW.width;
        height ||= PREVIEW.height;
        const scale = Math.min(PREVIEW.width / width, PREVIEW.height / height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale * devicePixelRatio));
        canvas.height = Math.max(1, Math.round(height * scale * devicePixelRatio));
        canvas.style.cssText = `width: ${width * scale}px; height: ${height * scale}px`;
        const context = canvas.getContext('2d');
        context.imageSmoothingQuality = 'high';
        context.drawImage(source, 0, 0, canvas.width, canvas.height);
        return canvas;
    }

    function shorten(name) {
        const dot = name.lastIndexOf('.');
        return name.length > 25 && dot > 0 ? name.slice(0, Math.min(dot, 25)).trimEnd() + '..' + name.slice(dot) : name;
    }

    function el(tag, className, ...children) {
        const element = document.createElement(tag);
        if (className)
            element.className = className;
        element.append(...children);
        return element;
    }

    function icon(paths, className, stroked) {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        const attributes = stroked
            ? { fill: 'none', stroke: 'currentColor', 'stroke-width': '.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
            : { width: 16, height: 16, fill: 'currentColor' };
        for (const [name, value] of Object.entries({ viewBox: '0 0 16 16', class: className, ...attributes }))
            svg.setAttribute(name, value);
        for (const d of paths) {
            const path = document.createElementNS(ns, 'path');
            path.setAttribute('d', d);
            svg.append(path);
        }
        return svg;
    }

    return { open };
})();
