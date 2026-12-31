/*
The page's own (MAIN) world, document_start. Announces file pickers that content.js can't see: click() on an input
outside the document, and showPicker(). Everything here is readable and forgeable by the page, so it carries no data
and grants nothing: content.js applies the same checks as to any click.
*/
(() => {
    const { apply } = Reflect;
    const { dispatchEvent } = EventTarget.prototype;
    const Mouse = MouseEvent;
    const Signal = Event;

    const isFileInput = node => node?.localName === 'input' && node.type === 'file';

    // Returns false if content.js shows the overlay instead
    function announce(input, cancelable) {
        // An event can carry an element of another tree only as its relatedTarget
        return input.isConnected
            ? apply(dispatchEvent, input, [new Mouse('cnp-picker', { composed: true, cancelable })])
            : apply(dispatchEvent, document, [new Mouse('cnp-picker', { relatedTarget: input, cancelable })]);
    }

    // Proxies keep the native name, length and toString()
    function patch(prototype, name, handler) {
        if (typeof prototype[name] === 'function')
            prototype[name] = new Proxy(prototype[name], { apply: handler });
    }

    patch(HTMLElement.prototype, 'click', (click, element, args) => {
        if (isFileInput(element) && !element.isConnected)
            announce(element, false);
        return apply(click, element, args);
    });

    patch(HTMLInputElement.prototype, 'showPicker', (showPicker, input, args) => {
        if (!isFileInput(input) || announce(input, true))
            return apply(showPicker, input, args);
    });

    // Firefox lacks the Navigation API on some supported versions. This signal carries
    // no URL or decision. The isolated script reads the actual location itself.
    for (const method of ['pushState', 'replaceState'])
        patch(History.prototype, method, (update, history, args) => {
            const result = apply(update, history, args);
            apply(dispatchEvent, document, [new Signal('cnp-navigation')]);
            return result;
        });
})();
