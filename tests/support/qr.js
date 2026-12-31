const assert = require('node:assert/strict');
const jsQR = require('jsqr');
const { decodePng } = require('./images');

// Input must be a browser screenshot of the final branded <img>, including its quiet zone.
function verifyQR(screenshot, address) {
    const { at, width, height } = decodePng(screenshot);
    assert.ok(width >= 245 && Math.abs(width - height) <= 1);
    const rgba = new Uint8ClampedArray(width * height * 4);
    const margin = Math.floor(Math.min(width, height) * 4 / 49) - 1; // allow subpixel edges
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const rgb = at(x, y);
            if (x >= 1 && y >= 1 && x < width - 1 && y < height - 1
                && (x < margin || y < margin || x >= width - margin || y >= height - margin))
                assert.ok(rgb.every(c => c >= 250), 'white quiet zone');
            rgba.set([...rgb, 255], (y * width + x) * 4);
        }
    }
    const decoded = jsQR(rgba, width, height, { inversionAttempts: 'dontInvert' });
    assert.equal(decoded?.data, address);
    assert.equal(decoded.version, 6);
    assert.ok(at(Math.round(width * 7.5 / 49), Math.round(height * 7.5 / 49)).every(c => c <= 5), 'black finder');
}
module.exports = { verifyQR };
