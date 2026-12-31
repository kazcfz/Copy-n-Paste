<p align="center"><img src="media_kit/banner.svg" alt="Copy-n-Paste: Clipboard Upload Simplified" width="580px"></p>
<p align="center">
    <a href="https://chromewebstore.google.com/detail/bnmdedmhngbeofnafobjmcihealecgnf"><img src="https://raw.githubusercontent.com/kazcfz/Browser-Extension-Promo-Badges/refs/heads/main/Google/Chrome%20Web%20Store/SVG%20(with%20border).svg" alt="Get Copy-n-Paste for Chromium" height="75px"></a>
    <a href="https://addons.mozilla.org/en-US/firefox/addon/copy-n-paste/"><img src="https://raw.githubusercontent.com/kazcfz/Browser-Extension-Promo-Badges/refs/heads/main/Mozilla/Firefox/Get%20The%20Add-On.svg" alt="Get Copy-n-Paste for Firefox" height="75px"></a>
    <a href="https://microsoftedge.microsoft.com/addons/detail/copynpaste-clipboard-u/akaimleajmhgmknjkodhggghkdbkjihb"><img src="https://raw.githubusercontent.com/kazcfz/Browser-Extension-Promo-Badges/refs/heads/main/Microsoft/Get%20it%20from%20Microsoft.svg" alt="Get Copy-n-Paste for Microsoft Edge" height="75px"></a>
</p>
<br><br><br><br>

Copy-n-Paste: Clipboard Upload Simplified is a lightweight extension for Chromium and Firefox to simplify uploading copied screenshots, images, files from your clipboard. No need to save as files. Similar to Opera Easy Files.
<p align="center"><img src="https://i.imgur.com/TXV2SuL.png" alt="Screenshot Preview" width="49%" height="49%"> <img src="https://i.imgur.com/jqB4WFe.png" alt="Screenshot Preview" width="49%" height="49%"></p>
<br><br>

## ❓ How to use
1. Copy images/files OR take a screenshot
2. Click on the website's attach/upload file button (or similar)
3. Click the preview once to attach the files shown, or press Ctrl+V (⌘V on macOS) to attach the current clipboard files.

In an embedded page, Firefox cannot tell whether the surrounding page has hidden the preview. Use the paste shortcut shown there or choose **Upload File**. See [how clipboard attachment works](docs/ARCHITECTURE.md).

<i>macOS saves screenshots as files unless Control is added (<kbd>⌃</kbd><kbd>⇧</kbd><kbd>⌘</kbd><kbd>4</kbd>), which copies them to the clipboard instead.</i>
<br><br>

## 🚀 Features
- **Site and page controls** – Use the toolbar switches or edit your blacklist in Settings.
- **Clipboard image options** – Choose filenames, numbering and PNG, JPG, JPEG or WebP output. Adjust format and quality for an individual attachment in the preview.
- **Appearance and backups** – Follow the system theme or choose Light or Dark. Export and restore your preferences locally.
- **Screenshot upload** – Simply snap and upload!
- **Copy and paste** – Copy images online!
- **Drag and drop** – Drag files directly from your computer!
- **Wide cross-site compatibility** – Works on popular websites (Google Docs, Hugging Face, Facebook, Instagram, Twitter, YouTube, and more)!

See [Settings and clipboard images](docs/SETTINGS.md) for rule examples, filename tokens and browser limitations. The toolbar's **♥ Support** link opens [GitHub Sponsors and offline receiving addresses](docs/SUPPORT.md).
<br><br>

## Browser Compatibility
<table><tr><td>
    
| Browser | Compatible? |
| :------ | :---------: |
| <sub><sub><img src="https://upload.wikimedia.org/wikipedia/commons/a/a0/Firefox_logo%2C_2019.svg" alt="Firefox" height="27px"></sub></sub> <span>Firefox</span>  | **✓** |
| <sub><sub><img src="https://www.google.com.my/chrome/static/images/chrome-logo-m100.svg" alt="Chrome" height="27px"></sub></sub> <span>Chrome</span>  | **✓** |
| <sub><sub><img src="https://upload.wikimedia.org/wikipedia/commons/9/98/Microsoft_Edge_logo_%282019%29.svg" alt="Edge" height="27px"></sub></sub> <span>Edge</span>  | **✓** |
| <sub><sub><img src="https://brave.com/static-assets/images/brave-logo-sans-text.svg" alt="Brave" height="27px"></sub></sub> <span>Brave</span>  | **✓** |
| <sub><sub><img src="https://upload.wikimedia.org/wikipedia/commons/e/e4/Vivaldi_web_browser_logo.svg" alt="Vivaldi" height="27px"></sub></sub> <span>Vivaldi</span>  | **✓** |
| <sub><sub><img src="https://raw.githubusercontent.com/zen-browser/www/refs/heads/main/public/favicon.svg" alt="Zen Browser" height="27px"></sub></sub> <span>Zen Browser</span>  | **✓** |
| <sub><sub><img src="https://upload.wikimedia.org/wikipedia/commons/4/49/Opera_2015_icon.svg" alt="Opera" height="27px"></sub></sub> <span>Opera</span>  | **✓*** |

</td><td>

<i>Legend: **✓** Compatible, **⨉** Not compatible, **?** Untested</i><br>
<i>*Works with Opera Easy Files enabled, which is activated when clicking [+ Upload File] button.</i><br>
<i>Requires Chromium 114+ or Firefox 140+ (142+ on Android).</i>

</td></tr></table>
<br><br>

## Getting Started (for <sub><img src="https://upload.wikimedia.org/wikipedia/commons/2/28/Chromium_Logo.svg" height="27px"></sub> Chromium developers/testers)
1. Download and extract source code, then run `npm install` and `npm run build`
2. Visit the Extensions page
    - <sub><sub><img src="https://www.google.com.my/chrome/static/images/chrome-logo-m100.svg" alt="Chrome" height="20px"></sub></sub> `chrome://extensions`
    - <sub><sub><img src="https://upload.wikimedia.org/wikipedia/commons/9/98/Microsoft_Edge_logo_%282019%29.svg" alt="Edge" height="20px"></sub></sub> `edge://extensions`
3. Enable 'Developer mode'
4. Select 'Load unpacked'
5. Select the `dist/chromium` folder

## Getting Started (for <sub><img src="https://upload.wikimedia.org/wikipedia/commons/d/d4/Mozillagecko-logo.svg" height="27px"></sub> Gecko developers/testers)
1. Download and extract source code, then run `npm install` and `npm run build`
2. Visit the Debugging page
    - <sub><sub><img src="https://upload.wikimedia.org/wikipedia/commons/a/a0/Firefox_logo%2C_2019.svg" alt="Firefox" height="20px"></sub></sub> `about:debugging#/runtime/this-firefox`
3. Select 'Load Temporary Add-on...'
4. Select `dist/firefox/manifest.json`
<br><br>

## Testing
Automated tests run the built extension in Playwright's Chromium and Firefox on Windows, macOS and Linux. Headed browser windows open and **the system clipboard is overwritten** with test files. Linux needs X11 and `xclip`. GitHub Actions runs the picker and privacy checks on all three platforms.
```sh
npm install
npx playwright install chromium firefox
npm run build           # tests load the unpacked extensions from dist/
npm test                # everything, both browsers
npm run test:security   # hostile-page security checks and every file-picker mechanism
npm run lint:firefox    # Mozilla's add-on validator (what addons.mozilla.org runs)
```
<br><br>

## Bugs and Feature requests
Please first check for [existing and closed issues](https://github.com/kazcfz/Copy-n-Paste/issues?q=is%3Aissue).<br>
If it's new, please [create a new issue](https://github.com/kazcfz/Copy-n-Paste/issues/new/choose). The toolbar's **Report issue** link prefills the bug report with the extension version, browser, platform and language. Review the report before submitting it.
