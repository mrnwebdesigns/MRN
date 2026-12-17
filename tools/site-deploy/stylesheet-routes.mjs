// Exact-path stylesheet alternatives declared by the reviewed theme release.
export function validateStylesheetRoutes(routes, assets) {
  if (!routes || typeof routes !== 'object' || Array.isArray(routes)) throw new Error('Invalid stylesheet routes');
  for (const [route, sources] of Object.entries(routes)) {
    const url = new URL(route, 'https://release.invalid');
    if (!route.startsWith('/') || route.startsWith('//') || url.origin !== 'https://release.invalid'
      || url.pathname !== route || url.search || url.hash || /[%\\\s]/.test(route)
      || !Array.isArray(sources) || !sources.length || new Set(sources).size !== sources.length
      || sources.some(source => typeof source !== 'string' || !source.endsWith('.css') || !Object.hasOwn(assets, source))) {
      throw new Error('Invalid stylesheet route: ' + route);
    }
  }
  return routes;
}

export function stylesheetFiles(manifest, url) {
  const routes = validateStylesheetRoutes(manifest.stylesheet_routes ?? {}, manifest.assets);
  return (routes[new URL(url).pathname] ?? ['style.css']).map(source => manifest.assets[source].file);
}

// Keep the legacy filename lookup neutral: only the release-proof adapter
// translates an explicit route declaration into an any-one-applied contract.
export function stylesheetProofContracts(manifest, urls) {
  const routes = validateStylesheetRoutes(manifest.stylesheet_routes ?? {}, manifest.assets);
  const required = [], alternatives = [];
  for (const url of urls) {
    const route = new URL(url).pathname;
    const files = stylesheetFiles(manifest, url);
    (Object.hasOwn(routes, route) ? alternatives : required).push([url, files]);
  }
  return {
    ...(required.length ? { stylesheets: Object.fromEntries(required) } : {}),
    ...(alternatives.length ? { stylesheet_alternatives: Object.fromEntries(alternatives) } : {}),
  };
}
