# Settings and clipboard images

Open the toolbar popup for site and page switches. **Blacklisted websites** opens the blacklist directly. **Additional settings** opens the full settings page. Appearance, filename and image preferences save as you change them. Auto follows the operating system, including changes while an overlay or dialog is open.

## Website and page switches

The website switch uses the registrable domain, including subdomains. The [Public Suffix List](https://publicsuffix.org/list/) separates hosted tenants such as `one.github.io` and `two.github.io`. A manually entered subdomain can narrow the scope. Enabling the website removes the matching rules, including any parent rule causing it to be disabled. This can enable other pages covered by that parent. To allow just the current page, use the page switch.

An explicit page rule wins. Otherwise a matching domain disables the page. Everything else is enabled. Switching a page back to its inherited state removes its explicit rule. The last matching page entry wins if a list contains duplicates. The OFF badge shows the effective result.

```text
# Disable the website and its subdomains
example.com

# Allow one page on the disabled site
+https://example.com/Upload

# Disable a single page elsewhere
https://example.org/Upload
```

Page rules match the HTTP(S) origin and case-sensitive path, including a non-default port. Query strings and fragments are ignored. Hostnames match case-insensitively at label boundaries. IP addresses and localhost are supported. A public suffix alone cannot block every site under it. The switches are unavailable on browser pages where the extension cannot run. Existing tabs may need a reload after first installation.

The editor stores your original text. Invalid entries, comments and blank lines remain in the file. Unrecognized entries have no effect. **Import TXT** replaces the draft. **Export TXT** downloads the current draft, including unsaved edits. **Save** applies edits, and **Discard** loads the latest saved list. If a popup or another editor changed the list, merge the changes shown below the editor before saving, or discard the draft. The browser may require a prior interaction to show its leave-page warning.

## Naming generated images

The default pattern `CnP_%d%m%y_%h%n%s` uses the original local day, month, year and 24-hour time. The presets and **Insert token** menu put the syntax in the field for you.

| Token | Value |
| --- | --- |
| `%y` | Four-digit year |
| `%m`, `%d` | Two-digit month and day |
| `%h`, `%n`, `%s` | Two-digit hour, minute and second |
| `%t` | Unix time in seconds |
| `%c` | Number within this attachment |

With three digits, `image_%c` produces `image_001.png`, `image_002.png` and so on. `%c` alone produces `001.png`. Numbering starts at 1 on each attachment, skips saved files and resets on reload. Changing the digit count changes the minimum width. A collision with an existing filename adds a suffix such as `_2` to the generated name. The extension is supplied by the selected format. Unsafe filename characters, reserved device names and oversized names are handled during generation.

## Format and file handling

PNG keeps the clipboard's existing PNG bytes. JPG and JPEG use the same JPEG encoder and quality with different extensions. They composite transparent pixels on white. WebP has its own quality. Both quality settings start at 90%. The overlay selector affects only the current attachment. With multiple bitmaps, choose the image number to adjust each image. Failed encoding or a browser returning a different MIME type leaves the original image available. Choose a different format and confirm again.

A click attaches the preview snapshot. A real paste uses the current clipboard. Drops and saved files retain their original metadata and bytes. No browser API gives a universal guarantee of clipboard provenance. Chromium normally provides a filesystem entry for a copied file and none for a generated bitmap. Firefox may expose both as files named `image.png`. For Firefox the extension looks for the synthetic PNG name and a modification time within 100 ms of the paste. A saved `image.png` with indistinguishable metadata can be mistaken for a bitmap. Applications that copy only rendered pixels also lose the original file information. Use **Upload File** or drop the file to preserve it in ambiguous cases. Firefox may expose only the first file of a multi-file paste.

## Backups and reports

**Export JSON** includes the saved blacklist text, appearance, pattern, digit count, output format and two quality values. Keep the file private if the rules name sensitive sites. Schema version 1 contains `schemaVersion` and `settings`. The migration for version 0 splits a single `quality` into JPEG and WebP settings. **Restore JSON** validates first, then requests confirmation. Support addresses, networks and external links are outside this schema.

Rate uses the installation ID. An unpacked build with an unknown ID opens the repository's store links. **Report issue** uses GitHub's [template and body parameters](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-an-issue#creating-an-issue-with-a-url-query). The template must be on the repository's default branch for GitHub to serve it. Only the user submits the form.

## Manual checks on other operating systems

1. Build and load the extension. Choose WebP and `image_%c`. Copy a screenshot to the clipboard using Snipping Tool, Control–Shift–Command–4 on macOS or a screenshot tool's **Copy** command on Linux. Open a file input on a trusted test page. Verify that choosing JPEG changes only this attachment, produces `image_001.jpeg` and leaves the next selection at WebP.
2. In Explorer, Finder or a Linux file manager, copy a saved `image.png`, an animated GIF and a JPEG separately. Confirm each preview and compare the received filename, type and file hash with the original. Repeat by dragging the files onto the overlay. A copied file should have no format selector.
3. Where the clipboard application and browser can provide multiple bitmaps in one paste, use a multiple file input. Verify numbering, independent choices and reset on the next attachment. If only one item arrives, compare with native paste. The automated encoder test supplies a synthetic multi-bitmap transfer.
4. Disable a site with two tabs open. Verify the badge, native file picker and dismissal of an open preview. Enable just one page, navigate between routes, then restart the browser. Check the exception still wins.
5. Open **Report issue** from a published build. Check the four environment lines in the draft, then close the tab without submitting.
