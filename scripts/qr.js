// Development only. Install qrcode-generator@2.0.4 in dist/tooling as documented.
const fs = require('node:fs');
const qrcode = require('../dist/tooling/node_modules/qrcode-generator');
const groups = require('../ui/networks.json');

fs.mkdirSync('ui/qr', { recursive: true });
for (const { id, address, networks } of groups) {
    // Version 6 has 41 x 41 modules and no central alignment pattern.
    // Four modules of quiet zone give 49 x 49, or 245px at five pixels per module.
    const code = qrcode(6, 'H');
    code.addData(address, 'Byte');
    code.make();
    let path = '';
    for (let y = 0; y < 41; y++) {
        for (let x = 0; x < 41; x++) {
            if (Math.abs(x - 20) <= 3 && Math.abs(y - 20) <= 3)
                continue;
            if (code.isDark(y, x))
                path += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z';
        }
    }
    const icon = fs.readFileSync('ui/networks/' + networks[0].icon, 'utf8').trim()
        .replace('width="24" height="24"', 'x="22" y="22" width="5" height="5"');
    if (!icon.includes('width="5" height="5"'))
        throw new Error('Check logo viewBox for ' + id);
    fs.writeFileSync('ui/qr/' + id + '.svg', [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 49 49" width="245" height="245">',
        '<rect width="49" height="49" fill="white"/>',
        '<path fill="black" shape-rendering="crispEdges" d="' + path + '"/>',
        icon, '</svg>', '',
    ].join('\n'));
}
