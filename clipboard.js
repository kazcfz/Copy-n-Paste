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

    // `data` is only readable while its paste or drop event is being dispatched
    function filesFrom(data) {
        return [...data.items]
            .filter(item => item.kind === 'file' && !item.webkitGetAsEntry()?.isDirectory)
            .map(item => item.getAsFile())
            // Without an entry, a folder looks like an empty file of unknown type
            .filter(file => file && (file.size > 0 || file.type !== ''))
            // Always a new File (no bytes are copied): Firefox invalidates objects of the frame above some time after its removal
            .map(file => new File([file], fileName(file), { type: file.type, lastModified: file.lastModified }));
    }

    // Both engines call copied image data "image.png"
    function fileName({ name, type }) {
        return name && name !== 'image.png' ? name : `CnP_${timestamp()}.${type.split('/').pop()}`;
    }

    function timestamp() {
        return new Date().toLocaleString('en-GB', { hour12: false }).replace(/, /g, '_').replace(/[\/: ]/g, '');
    }

    return { read, filesFrom };
})();
