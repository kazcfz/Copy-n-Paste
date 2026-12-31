// Isolated world. Reads files from the OS clipboard without the page noticing.
const cnpClipboard = (() => {
    'use strict';

    // Any listener in a document can read its paste events, and the page's may be registered before ours.
    // So paste inside a frame that is created, used and removed before page code can run again.
    function read(root) {
        const frame = document.createElement('iframe');
        // Must be rendered: Firefox refuses to paste into display:none frames
        frame.style.cssText = 'position: fixed; width: 1px; height: 1px; border: 0; opacity: 0; pointer-events: none';
        root.append(frame);
        try {
            // Out of reach in sandboxed frames with an opaque origin
            if (!frame.contentDocument)
                return null;
            let files = [];
            frame.contentWindow.addEventListener('paste', event => {
                event.stopImmediatePropagation();
                event.preventDefault();
                files = filesFrom(event.clipboardData);
            }, true);
            frame.contentDocument.execCommand('paste');
            return files;
        } finally {
            frame.remove();
        }
    }

    const generated = new WeakSet();
    const isBitmap = file => generated.has(file);
    const gecko = cnpSettings.api?.runtime?.getManifest().browser_specific_settings?.gecko;

    // Chromium exposes a file-system entry only for a real file. Firefox synthesizes one
    // for bitmaps too, with a lastModified timestamp created at paste time.
    function filesFrom(data, dropped = false) {
        const files = [];
        for (const item of data.items) {
            if (item.kind !== 'file')
                continue;
            const entry = item.webkitGetAsEntry?.();
            const source = item.getAsFile();
            if (entry?.isDirectory || !source || (!source.size && !source.type))
                continue;
            // Firefox invalidates objects from the temporary frame after its removal.
            const file = new File([source], source.name, { type: source.type, lastModified: source.lastModified });
            const synthetic = gecko ? Math.abs(Date.now() - file.lastModified) <= 100 : !entry;
            if (!dropped && synthetic && file.type === 'image/png' && (!file.name || file.name === 'image.png'))
                generated.add(file);
            files.push(file);
        }
        return files;
    }

    async function encode(file, options) {
        const mime = cnpSettings.formats[options.format];
        if (mime === 'image/png')
            return file; // browser already produced PNG
        const image = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        try {
            canvas.width = image.width;
            canvas.height = image.height;
            const context = canvas.getContext('2d');
            const jpeg = mime === 'image/jpeg';
            if (jpeg) {
                context.fillStyle = 'white';
                context.fillRect(0, 0, image.width, image.height);
            }
            context.drawImage(image, 0, 0);
            const quality = jpeg ? options.jpegQuality : options.webpQuality;
            const blob = await new Promise(resolve => canvas.toBlob(resolve, mime, quality / 100));
            if (!blob?.size || blob.type !== mime)
                throw new Error('Encoder unavailable');
            return blob;
        } finally {
            image.close();
            canvas.width = 0;
        }
    }

    // One counter and collision set per confirmation. No encoding on preview or slider changes.
    async function prepare(files, choices) {
        const used = new Set(files.filter(file => !isBitmap(file)).map(file => file.name.toLowerCase()));
        const result = [];
        let count = 0;
        for (const file of files) {
            if (!isBitmap(file)) {
                result.push(file);
                continue;
            }
            const options = choices[count] || choices[0];
            const name = cnpSettings.filename(options, ++count, new Date(file.lastModified), used);
            used.add(name.toLowerCase());
            const blob = await encode(file, options);
            result.push(new File([blob], name, { type: blob.type, lastModified: file.lastModified }));
        }
        return result;
    }

    return { read, filesFrom, isBitmap, prepare };
})();
