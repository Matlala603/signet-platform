const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const output = path.join(root, 'www');
fs.mkdirSync(output, { recursive: true });
for (const name of ['index.html', 'style.css', 'app.js', 'config.js', 'servers.js', 'catalog.js', 'tunnel.js', 'ha-import.js']) {
  fs.copyFileSync(path.join(root, name), path.join(output, name));
}
fs.cpSync(path.join(root, 'flags'), path.join(output, 'flags'), { recursive: true });
fs.writeFileSync(path.join(output, 'manus-routes.json'), JSON.stringify({ routes: [{ path: '/', title: 'Monarch' }] }) + '\n');
console.log('Prepared Monarch web assets and offline flags in monarch-app/www');
