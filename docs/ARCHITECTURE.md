# Clipboard attachment

Opening a file picker gives the extension an opportunity to show the overlay. The page receives files only after a separate action. A click sends the snapshot used for the preview. A real paste or drop supplies its own files. Upload opens the native picker.

## What the page can request

[Mozilla's report quoted in issue #39](https://github.com/kazcfz/Copy-n-Paste/issues/39) concerned consent, unsafe HTML insertion, unvalidated messages and page-triggered privileged paste. It prescribed no preview timer. [Mozilla's add-on policies](https://extensionworkshop.com/documentation/publish/add-on-policies/) govern disclosure and consent separately from the click checks.

- `page.js` handles picker calls the isolated script cannot observe directly. The page can forge its announcement. It carries no clipboard data and grants no authority to attach.
- `content.js` checks browser activation and picker eligibility. A site can use a recent gesture to request a picker. Opening the overlay alone never populates the input.
- `clipboard.js` reads locally in a temporary frame inside the closed shadow root. This keeps the privileged paste event away from page listeners. The extension builds the preview with DOM nodes, text and canvas. It exposes no clipboard command over `postMessage`.

## When a click counts

The former `isArmed()` combined visibility and elapsed time. `partAt()` now reports a preview hit only when `visible()` passes. A fast click and a slow click follow the same path.

| Protection | Purpose |
| --- | --- |
| Trusted primary press and trusted click | Both must hit the preview of the same session. An opening press, a press on Upload, a cancelled press or a page-generated click cannot grant confirmation. A repeated click at the opening coordinates is ignored when the preview overlaps the opener. |
| Manual popover, protected styles and shadow hit testing | Keep ordinary page content below the overlay and identify the actual control under the pointer. The opening hit test allows native fallback if the overlay is inert. The parent, open state and minimum size are checked again during confirmation. |
| Intersection observer | Require a browser layout sample covering the whole target, including the destination caption. Use already queued records too. There is no `ARM_DELAY`, `visibleSince`, image decoding wait or minimum reading time. |
| Chromium visibility tracking | Check for occlusion and visual effects, including effects from outside a frame. The [100 ms minimum](https://developer.mozilla.org/en-US/docs/Web/API/IntersectionObserver/delay) limits reporting frequency. A frame requests a fresh observation on click and consumes only its first result. Closing the overlay discards that request. |
| Synchronous cover checks | [Hit testing ignores click-through elements](https://developer.mozilla.org/en-US/docs/Web/API/Document/elementFromPoint). Another top-layer element, including one inside a closed shadow root, can appear between reports. Check at press and click. Reject active view transitions and account for root filters in Firefox. |
| Embedded Firefox documents | Geometry alone misses transparency and filters applied by the parent. Show the paste shortcut up front. The native picker and drop remain available. |

The checks establish an opportunity to see the control. They cannot prove attention or detect every change between observations. Searching shadow trees costs work on large pages, and another open popover can block a genuine click even when it sits behind the preview. The browser can also report visibility conservatively.

Run `npm run test:security` for privacy and picker regressions. For the complete suite run `npm run build` followed by `npm test`. Both runs use the system clipboard.
