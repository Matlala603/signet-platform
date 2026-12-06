/* UI preview only. Native VPN and production account services are not emulated. */
const express = require('express');
const path = require('path');
const app = express();
app.disable('x-powered-by');
app.get('/health', (_req, res) => res.json({ ok: true, mode: 'ui-preview', nativeVpn: false }));
app.get('/manus-routes.json', (_req, res) => res.json({ routes: [{ path: '/', title: 'Monarch' }] }));
app.use((req, res, next) => {
  const allowed = /^\/(?:index\.html|style\.css|app\.js|config\.js|servers\.js|catalog\.js|tunnel\.js|flags\/[a-z]+\.svg)?$/;
  if (!allowed.test(req.path)) return res.status(404).json({ error: 'Not a browser asset' });
  next();
});
app.use(express.static(path.join(__dirname, 'monarch-app'), {
  index: 'index.html',
  setHeaders(res) { res.setHeader('Cache-Control', 'no-cache'); }
}));
app.use((_req, res) => res.status(404).json({ error: 'Not found. Account APIs require the deployed Monarch API.' }));
app.listen(Number(process.env.PORT) || 3000, '0.0.0.0', () => console.log('Monarch UI preview ready; Android required for device-wide VPN'));
