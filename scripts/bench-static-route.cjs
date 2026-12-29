const path = require('node:path');

async function installStaticRoutes(page, root) {
  await page.routeWebSocket('**/events*', () => {});
  await page.route('**/*', route => {
    const { pathname } = new URL(route.request().url());
    if (pathname.startsWith('/api/')) return route.fulfill({ json: {} });
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) return route.abort();
    return route.fulfill({ path: file });
  });
}

module.exports = { installStaticRoutes };
