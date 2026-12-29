// Generates and reads PNGs without dependencies, to check what is really painted on the screen.
const zlib = require('zlib');

const crcTable = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++)
        n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
});
const crc32 = data => (data.reduce((crc, byte) => crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;

function chunk(type, data) {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4), crc = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, colorAt) {
    const rows = Buffer.alloc((width * 3 + 1) * height);
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
            rows.set(colorAt(x, y), y * (width * 3 + 1) + 1 + x * 3);
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width);
    header.writeUInt32BE(height, 4);
    header.set([8, 2, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// Screenshots: 8 bits per channel, RGB or RGBA, not interlaced
function decodePng(png) {
    let width, height, channels;
    const data = [];
    for (let at = 8; at < png.length;) {
        const length = png.readUInt32BE(at), type = png.toString('latin1', at + 4, at + 8), body = png.subarray(at + 8, at + 8 + length);
        if (type === 'IHDR')
            [width, height, channels] = [body.readUInt32BE(0), body.readUInt32BE(4), body[9] === 6 ? 4 : 3];
        if (type === 'IDAT')
            data.push(body);
        at += length + 12;
    }
    const raw = zlib.inflateSync(Buffer.concat(data)), stride = width * channels, pixels = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        for (let i = 0; i < stride; i++) {
            const left = i >= channels ? pixels[y * stride + i - channels] : 0;
            const up = y ? pixels[(y - 1) * stride + i] : 0;
            const corner = y && i >= channels ? pixels[(y - 1) * stride + i - channels] : 0;
            const estimate = left + up - corner;
            const [a, b, c] = [Math.abs(estimate - left), Math.abs(estimate - up), Math.abs(estimate - corner)];
            const predicted = [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : corner][filter];
            pixels[y * stride + i] = raw[y * (stride + 1) + 1 + i] + predicted;
        }
    }
    return { width, height, at: (x, y) => [...pixels.subarray((y * width + x) * channels, (y * width + x) * channels + 3)] };
}

const COLORS = { red: [220, 30, 30], green: [20, 160, 60], blue: [30, 60, 220], yellow: [240, 200, 20] };
// Four coloured quarters with the preview's proportions, so it fills the preview
const quarters = () => encodePng(272, 153, (x, y) => COLORS[y < 76 ? (x < 136 ? 'red' : 'green') : (x < 136 ? 'blue' : 'yellow')]);

// The colours a person sees in the middle of each quarter of the overlay's preview
async function visibleQuarters(page, overlay) {
    const image = decodePng(await page.screenshot({ clip: { x: overlay.x + 1, y: overlay.y + 8, width: 272, height: 153 }, animations: 'allow', caret: 'initial' }));
    const nearest = color => Object.entries(COLORS).find(([, expected]) => expected.every((value, i) => Math.abs(value - color[i]) < 45))?.[0] || `rgb(${color})`;
    return [[68, 38], [204, 38], [68, 115], [204, 115]].map(([x, y]) => nearest(image.at(Math.round(x * image.width / 272), Math.round(y * image.height / 153))));
}

module.exports = { encodePng, decodePng, quarters, visibleQuarters, QUARTERS: ['red', 'green', 'blue', 'yellow'] };
