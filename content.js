/*
Isolated world, every frame, document_start. Shows the overlay when, and only when, a native file picker would open.

Detect: a picker opens from a click that reaches an <input type=file>. Inputs outside the document and showPicker()
        produce no event we could see, so page.js announces those.
Decide: after the page's own handlers, because a cancelled click opens no native picker either.
Attach: only when the user clicks the preview, pastes, or drops files. The page gets nothing before that.
Whenever something is off (no user activation, no room, sandboxed frame, ...), the native picker opens as usual.
*/
(() => {
    'use strict';

    const ACTIVATION_LIFETIME = 5000; // ms, transient user activation in Chromium and Firefox
    const CONTROLS = 'button, label, a, input, summary, [role], [tabindex]';

    let session = null;   // the open overlay: { view, input, control, gesture }
    let dismissed = null; // the session that the current gesture closed
    let native = null;    // input whose native picker we are opening ourselves
    let gesture = { id: 0, at: -Infinity };

    const listeners = new AbortController();
    const openOrClosedShadowRoot = globalThis.chrome?.dom?.openOrClosedShadowRoot
        ? element => chrome.dom.openOrClosedShadowRoot(element)
        : element => element.openOrClosedShadowRoot;
    const isFileInput = node => node?.localName === 'input' && node.type === 'file';

    // Events on the overlay stay hidden from the page: its popups would take them for clicks outside and close,
    // often destroying the input that is about to be filled
    const OVERLAY_EVENTS = ['pointerdown', 'pointerup', 'pointermove', 'pointerover', 'pointerout', 'pointerenter', 'pointerleave', 'pointercancel',
        'mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave', 'click', 'dblclick', 'auxclick', 'contextmenu',
        'touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel', 'dragstart', 'dragenter', 'dragover', 'dragleave', 'drop', 'beforetoggle', 'toggle'];

    function listen() {
        const options = { capture: true, signal: listeners.signal };
        for (const type of OVERLAY_EVENTS)
            addEventListener(type, onOverlayEvent, options);
        for (const type of ['pointerdown', 'keydown', 'click'])
            addEventListener(type, onGesture, options);
        addEventListener('click', onClick, options);
        addEventListener('cnp-picker', onAnnouncement, options);
        addEventListener('paste', onPaste, options);
        addEventListener('pagehide', close, options);
    }
    listen();
    // document.open() removes every listener, ours included. Adding one twice has no effect.
    new MutationObserver(listen).observe(document, { childList: true });

    // Chrome leaves the scripts of a disabled, updated or removed extension running in open tabs
    function isOrphaned() {
        if (globalThis.chrome?.runtime?.id)
            return false;
        listeners.abort();
        close();
        return true;
    }

    function onGesture(event) {
        if (!event.isTrusted || event.repeat || event.target === session?.view.host)
            return;
        const path = event.composedPath();
        const now = performance.now();
        // A click belongs to the press before it, and so does the click a label forwards to its input
        if (event.type !== 'click' || now - gesture.at > 1000)
            gesture = { id: gesture.id + 1, control: path.find(node => node.matches?.(CONTROLS)) || path[0], point: null };
        gesture.at = now;
        if (event.type !== 'keydown' && !gesture.point && (event.clientX || event.clientY))
            gesture.point = { x: event.clientX, y: event.clientY };
        if (event.type === 'keydown' && event.key === 'Escape' && session) {
            event.preventDefault();
            event.stopImmediatePropagation();
            dismiss();
        }
    }

    function onClick(event) {
        // The gesture that opened the overlay can bring more clicks, such as the one a label forwards to its input
        if (event.isTrusted && session && session.gesture !== gesture.id && event.target !== session.view.host) {
            // Close afterwards: the page's handler for this click may activate the same input again
            const current = session;
            setTimeout(() => {
                if (session === current)
                    dismiss();
            });
        }
        watchPicker(event, input => {
            if (event.defaultPrevented || !takeOver(input))
                return;
            if (event.cancelable)
                event.preventDefault();
            else {
                // dispatchEvent(new MouseEvent('click')) can't be cancelled, but disabled inputs open no picker
                input.disabled = true;
                queueMicrotask(() => { input.disabled = false; });
            }
        });
    }

    function onAnnouncement(event) {
        const target = event.relatedTarget || event.composedPath()[0];
        // About to be clicked outside the document
        if (isFileInput(target) && !event.cancelable)
            target.getRootNode().addEventListener('click', onClick, { capture: true, once: true });
        else
            watchPicker(event, input => {
                if (takeOver(input))
                    event.preventDefault();
            }, target);
    }

    // Calls `decide(input)` if the event is for a file input, once no more of the page's listeners will run
    function watchPicker(event, decide, target = event.composedPath()[0]) {
        if (isFileInput(target))
            return event.type === 'click' ? afterPageHandlers(event, () => decide(target)) : decide(target);
        // Outside a closed shadow root only its host is visible: look again from the inside
        const root = target instanceof HTMLElement && !target.shadowRoot && openOrClosedShadowRoot(target);
        if (root)
            root.addEventListener(event.type, inner => { if (inner === event) watchPicker(event, decide); }, { capture: true, once: true });
    }

    // Listens on every node of the event's path. If a page handler calls stopImmediatePropagation(),
    // nothing is decided and the native picker opens.
    function afterPageHandlers(event, decide) {
        const path = event.composedPath();
        const last = event.bubbles ? path.at(-1) : path[0];
        const cleanup = new AbortController();
        const settle = () => {
            const finished = event.currentTarget === last && event.eventPhase !== Event.CAPTURING_PHASE;
            if (!finished && !event.cancelBubble)
                return;
            cleanup.abort();
            decide();
        };
        for (const node of path) {
            node.addEventListener(event.type, settle, { signal: cleanup.signal });
            if (node !== last)
                node.addEventListener(event.type, settle, { signal: cleanup.signal, capture: true });
        }
        setTimeout(() => cleanup.abort());
    }

    // Returns whether the overlay replaces the native picker for this activation
    function takeOver(input) {
        if (input === native || !navigator.userActivation.isActive || input.matches(':disabled') || input.webkitdirectory || isOrphaned())
            return false;
        // Pickers use up the activation, so further attempts from the same gesture open nothing (label + input.click())
        if (session?.gesture === gesture.id)
            return true;
        // Second click on the same control: the user wants the native picker
        const previous = session || (dismissed?.closedBy === gesture.id ? dismissed : null);
        if (previous && (previous.input === input || previous.control === gesture.control)) {
            close();
            gesture.usedAt = performance.now();
            return false;
        }
        if (session)
            dismiss();
        if (performance.now() - gesture.usedAt < ACTIVATION_LIFETIME)
            return false;

        const anchor = gesture.control?.isConnected ? gesture.control : input;
        const view = cnpOverlay.open({ anchor, point: gesture.point, multiple: input.multiple }, cnpClipboard.read);
        if (!view)
            return false;
        gesture.usedAt = performance.now();
        session = { view, input, control: gesture.control, gesture: gesture.id };
        return true;
    }

    function onPaste(event) {
        // A real paste would give the page these files anyway
        if (session && event.isTrusted)
            attachFrom(event, event.clipboardData);
    }

    function onOverlayEvent(event) {
        const host = session?.view.host;
        if (!host)
            return;
        const onOverlay = event.target === host;
        // Leaving a page element for the overlay is hidden too, or hover menus would close
        if (!onOverlay && !(event.relatedTarget === host && /^(pointer|mouse)(out|leave)$/.test(event.type)))
            return;
        event.stopImmediatePropagation();
        if (!onOverlay || !event.isTrusted)
            return;

        const { view } = session;
        switch (event.type) {
            case 'pointerdown':
                // The press must begin on a preview that is already visible, not on what was there before
                session.pressed = view.isArmed() && view.partAt(event);
                gesture.usedAt = performance.now();
                break;
            case 'mousedown': // keeps the focus where it is
            case 'dragstart':
                event.preventDefault();
                break;
            case 'click':
                onOverlayClick(view.partAt(event));
                break;
            case 'dragenter':
            case 'dragover':
                event.preventDefault();
                view.setDropping(true);
                break;
            case 'dragleave':
                if (event.relatedTarget !== host)
                    view.setDropping(false);
                break;
            case 'drop':
                event.preventDefault();
                view.setDropping(false);
                attachFrom(event, event.dataTransfer);
                break;
        }
    }

    function onOverlayClick(part) {
        const { view, input, pressed } = session;
        if (part === 'upload') {
            close();
            openNativePicker(input);
        } else if (part === 'preview' && view.files.length) {
            if (pressed === 'preview' && view.isOpen() && view.isArmed())
                attach(view.files);
            else
                view.suggestPaste();
        }
    }

    function openNativePicker(input) {
        native = input;
        try {
            // Unlike click(), doesn't run the page's click handlers again
            input.showPicker();
        } catch {
            input.click();
        } finally {
            native = null;
        }
    }

    function attachFrom(event, data) {
        const files = cnpClipboard.filesFrom(data);
        if (!files.length)
            return;
        event.preventDefault();
        event.stopImmediatePropagation();
        attach(files);
    }

    // Same result and events as choosing the files in the native picker
    function attach(files) {
        const { input } = session;
        close();
        if (!isFileInput(input))
            return;
        const list = new DataTransfer();
        for (const file of input.multiple ? files : files.slice(0, 1))
            list.items.add(file);
        input.files = list.files;
        input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // Same as cancelling the native picker
    function dismiss() {
        const { input } = session;
        dismissed = { ...session, closedBy: gesture.id };
        close();
        input.dispatchEvent(new Event('cancel', { bubbles: true }));
    }

    function close() {
        session?.view.close();
        session = null;
    }
})();
