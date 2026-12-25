import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { constants, gzipSync } from 'node:zlib';
import { rollup } from 'rollup';

const DIST_ROOT = resolve(process.argv[2] || 'dist/frontend');
const BROWSER_DIR = join(DIST_ROOT, 'browser');
const STATS_PATH = join(DIST_ROOT, 'stats.json');
const INDEX_PATH = join(BROWSER_DIR, 'index.html');
const MIN_COMPRESS_BYTES = 1024;
const COMPRESSIBLE_EXTENSIONS = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.json']);

const ROUTE_SOURCES = {
  login: ['src/app/auth/login/login.component.ts'],
  register: ['src/app/auth/register/register.component.ts'],
  forgot: ['src/app/auth/forgot-password/forgot-password.component.ts'],
  reset: ['src/app/auth/reset-password/reset-password.component.ts'],
  shell: ['src/app/navbar/navbar.component.ts', 'src/app/navbar/topbar/topbar.component.ts'],
  dashboard: ['src/app/dashboard/dashboard.component.ts'],
  proxies: ['src/app/proxies/proxies.component.ts'],
  scraper: ['src/app/scraper/scraper.component.ts'],
  rotating: ['src/app/rotating-proxies/rotating-proxies.component.ts'],
  alerts: ['src/app/alerts/alerts.component.ts'],
  notifications: ['src/app/notifications/notifications.component.ts'],
  settings: ['src/app/settings/settings.routes.ts'],
  exportProxies: ['src/app/proxies/proxy-list/export-proxies/export-proxies.component.ts'],
  deleteProxies: ['src/app/proxies/proxy-list/delete-proxies/delete-proxies.component.ts'],
  columnPicker: ['src/app/shared/column-picker-panel/column-picker-panel.component.ts'],
  proxyFilter: ['src/app/shared/proxy-filter-panel/proxy-filter-panel.component.ts'],
  scrapeSourceFilter: ['src/app/scraper/scrape-source-list/scrape-source-filter-panel/scrape-source-filter-panel.component.ts'],
  tagManager: ['src/app/shared/proxy-tag-manager/proxy-tag-manager.component.ts'],
  dialog: ['src/app/shared/ui/dialog.component.ts'],
};

async function coalesceChunksAndInjectPreloads() {
  if (!existsSync(STATS_PATH) || !existsSync(INDEX_PATH)) {
    return;
  }

  const stats = JSON.parse(readFileSync(STATS_PATH, 'utf8'));
  const outputs = stats.outputs ?? {};
  const oldMainFile = Object.keys(outputs).find(key => /^main-.*\.js$/.test(key));
  if (!oldMainFile) {
    return;
  }

  // Compute static transitive closures for any set of esbuild entry chunks.
  const staticClosure = (startFiles) => {
    const visited = new Set();
    const queue = [...startFiles];
    while (queue.length > 0) {
      const cur = queue.shift();
      if (!cur || visited.has(cur) || !outputs[cur]) continue;
      visited.add(cur);
      for (const imp of outputs[cur].imports ?? []) {
        if (imp.kind === 'import-statement' && imp.path.endsWith('.js') && !visited.has(imp.path)) {
          queue.push(imp.path);
        }
      }
    }
    return visited;
  };

  // Keep main's static closure untouched so main stays lean with zero extra static deps.
  const oldMainClosure = staticClosure([oldMainFile]);

  // Record which esbuild output file holds each route's source before Rollup coalesces micro-chunks.
  const routeOldFiles = {};
  for (const [routeKey, sources] of Object.entries(ROUTE_SOURCES)) {
    const files = sources
      .map(src => Object.keys(outputs).find(key => key.endsWith('.js') && outputs[key]?.inputs && src in outputs[key].inputs))
      .filter(Boolean)
      .map(file => resolve(BROWSER_DIR, file));
    if (files.length > 0) {
      routeOldFiles[routeKey] = files;
    }
  }

  // Monotone DAG partitioning of non-main micro-chunks across primary routes:
  // Every static closure C_k is downward-closed (u in C_k && u -> v => v in C_k), so grouping
  // non-main chunks by their exact bitmask over {login, shell, dashboard, proxies, other} is
  // mathematically acyclic and adds zero unnecessary bytes to any primary route while collapsing
  // 20-30 HTTP/1.1 micro-chunk requests down to 4-7 chunks per page load.
  const primaryKeys = ['login', 'shell', 'dashboard', 'proxies'];
  const primaryClosures = primaryKeys.map(key =>
    staticClosure((routeOldFiles[key] ?? []).map(p => basename(p))),
  );
  const primaryEntrySet = new Set(primaryKeys.flatMap(key => (routeOldFiles[key] ?? []).map(p => basename(p))));
  const allDynamicEntries = new Set();
  for (const out of Object.values(outputs)) {
    for (const imp of out.imports ?? []) {
      if (imp.kind === 'dynamic-import' && imp.path.endsWith('.js')) {
        allDynamicEntries.add(imp.path);
      }
    }
  }
  // Declare every non-main esbuild dynamic entry as an explicit Rollup entry so Rollup
  // never pools thin re-export dynamic entries (e.g. Angular @defer wrappers) into a single
  // shared Object.freeze() facade chunk that statically couples unrelated routes and panels.
  const dynamicRollupEntries = [...allDynamicEntries].filter(f => !oldMainClosure.has(f));
  const otherDynamicEntries = new Set([...allDynamicEntries].filter(f => !primaryEntrySet.has(f)));
  const otherClosure = staticClosure([...otherDynamicEntries]);

  const rawBucket = new Map();
  const bucketBytes = new Map();
  for (const fileName of Object.keys(outputs)) {
    // Never force a dynamically-imported entry into a shared manualChunk bucket: Rollup would
    // synthesize a shared Object.freeze() namespace facade that statically couples unrelated routes.
    if (!fileName.endsWith('.js') || oldMainClosure.has(fileName) || allDynamicEntries.has(fileName)) continue;
    let primaryBits = 0;
    for (let i = 0; i < primaryClosures.length; i++) {
      if (primaryClosures[i].has(fileName)) primaryBits |= 1 << i;
    }
    if (primaryBits === 0) continue;
    const mask = primaryBits | (otherClosure.has(fileName) ? 16 : 0);
    rawBucket.set(fileName, mask);
    bucketBytes.set(mask, (bucketBytes.get(mask) ?? 0) + (outputs[fileName].bytes ?? 0));
  }

  // Promote tiny (< 12 kB) leaf buckets whose static imports stay within main + grp-31 into grp-31
  // (the lattice top) so routes avoid extra HTTP/1.1 round-trips for 1-5 kB shared helpers while
  // keeping the chunk graph strictly acyclic.
  const TINY_LEAF_MAX_BYTES = 12_000;
  const TOP_MASK = 31;
  let promoted = true;
  while (promoted) {
    promoted = false;
    for (const [mask, bytes] of [...bucketBytes.entries()]) {
      if (mask === TOP_MASK || bytes >= TINY_LEAF_MAX_BYTES) continue;
      const members = [...rawBucket.entries()].filter(([, m]) => m === mask).map(([f]) => f);
      const onlyDependsOnMainOrTop = members.every(f =>
        (outputs[f]?.imports ?? [])
          .filter(imp => imp.kind === 'import-statement' && imp.path.endsWith('.js'))
          .every(imp => oldMainClosure.has(imp.path) || rawBucket.get(imp.path) === mask || rawBucket.get(imp.path) === TOP_MASK),
      );
      if (onlyDependsOnMainOrTop) {
        for (const f of members) rawBucket.set(f, TOP_MASK);
        bucketBytes.delete(mask);
        bucketBytes.set(TOP_MASK, (bucketBytes.get(TOP_MASK) ?? 0) + bytes);
        promoted = true;
      }
    }
  }

  // Tier-2 monotone DAG coalescing for secondary routes and deferred interactive panels:
  // Keeps cold-load primary routes untouched (zero bytes added to main/login/shell/dashboard/proxies)
  // and keeps heavy specialty libs (world-atlas, @tanstack/charts, marked, sonner) isolated, while
  // collapsing 6-17 micro-chunks on scraper/Export/Columns/Filters down to 1-2 chunks each.
  const findEsbuildChunk = (src) =>
    Object.keys(outputs).find(key => key.endsWith('.js') && outputs[key]?.inputs && src in outputs[key].inputs);

  const isolatedStarts = [
    'src/app/dashboard/cards/proxies-per-country-card/country-map-canvas.component.ts',
    'src/app/dashboard/cards/pool-card/pool-history-chart.component.ts',
    'src/app/notifications/notifications.component.ts',
    'src/app/ui/sonner/src/lib/hlm-toaster.ts',
  ].map(findEsbuildChunk).filter(Boolean);
  const isolatedOnly = new Set(isolatedStarts);

  const secondaryGroups = [
    ['src/app/scraper/scraper.component.ts'],
    [
      'src/app/proxies/proxy-list/export-proxies/export-proxies.component.ts',
      'src/app/proxies/proxy-list/delete-proxies/delete-proxies.component.ts',
      'src/app/shared/proxy-tag-manager/proxy-tag-manager.component.ts',
      'src/app/shared/ui/dialog.component.ts',
    ],
    ['src/app/shared/column-picker-panel/column-picker-panel.component.ts'],
    ['src/app/shared/proxy-filter-panel/proxy-filter-panel.component.ts'],
  ];
  const secondaryEntries = secondaryGroups.map(srcs => srcs.map(findEsbuildChunk).filter(Boolean));
  const secondaryEntrySet = new Set(secondaryEntries.flat());
  const secondaryClosures = secondaryEntries.map(files => staticClosure(files));

  const otherSecondaryEntries = [...otherDynamicEntries].filter(
    f => !secondaryEntrySet.has(f) && !isolatedOnly.has(f),
  );
  const otherSecondaryClosure = staticClosure(otherSecondaryEntries);
  const isolatedClosures = staticClosure(isolatedStarts);

  const secBucket = new Map();
  const secBucketBytes = new Map();
  for (const fileName of Object.keys(outputs)) {
    if (!fileName.endsWith('.js') || oldMainClosure.has(fileName) || rawBucket.has(fileName) || allDynamicEntries.has(fileName)) continue;
    // Keep heavy specialty modules strictly isolated unless statically imported by a secondary group.
    let secBits = 0;
    for (let i = 0; i < secondaryClosures.length; i++) {
      if (secondaryClosures[i].has(fileName)) secBits |= 1 << i;
    }
    if (secBits === 0) continue;
    if (isolatedOnly.has(fileName)) continue;
    const otherBit = otherSecondaryClosure.has(fileName) ? 16 : 0;
    const isoBit = isolatedClosures.has(fileName) ? 32 : 0;
    const mask = secBits | otherBit | isoBit;
    secBucket.set(fileName, mask);
    secBucketBytes.set(mask, (secBucketBytes.get(mask) ?? 0) + (outputs[fileName].bytes ?? 0));
  }

  // Promote tiny (< 12 kB) secondary leaf buckets into the secondary lattice top (sec-top = 63)
  // if their static imports only point to main, Tier-1 primary chunks, self, or sec-top.
  const SEC_TOP_MASK = 63;
  let secPromoted = true;
  while (secPromoted) {
    secPromoted = false;
    for (const [mask, bytes] of [...secBucketBytes.entries()]) {
      if (mask === SEC_TOP_MASK || bytes >= TINY_LEAF_MAX_BYTES) continue;
      const members = [...secBucket.entries()].filter(([, m]) => m === mask).map(([f]) => f);
      const onlyDependsOnLowerOrTop = members.every(f =>
        (outputs[f]?.imports ?? [])
          .filter(imp => imp.kind === 'import-statement' && imp.path.endsWith('.js'))
          .every(imp =>
            oldMainClosure.has(imp.path) ||
            rawBucket.has(imp.path) ||
            secBucket.get(imp.path) === mask ||
            secBucket.get(imp.path) === SEC_TOP_MASK,
          ),
      );
      if (onlyDependsOnLowerOrTop) {
        for (const f of members) secBucket.set(f, SEC_TOP_MASK);
        secBucketBytes.delete(mask);
        secBucketBytes.set(SEC_TOP_MASK, (secBucketBytes.get(SEC_TOP_MASK) ?? 0) + bytes);
        secPromoted = true;
      }
    }
  }

  const bucketForFile = (fileName) => {
    if (oldMainClosure.has(fileName)) return 'main';
    const mask = rawBucket.get(fileName);
    if (mask !== undefined) return `grp-${mask}`;
    const sMask = secBucket.get(fileName);
    return sMask !== undefined ? `sec-${sMask}` : undefined;
  };

  const rollupInputs = {
    main: resolve(BROWSER_DIR, oldMainFile),
  };
  for (let i = 0; i < dynamicRollupEntries.length; i++) {
    rollupInputs[`dyn-${i}`] = resolve(BROWSER_DIR, dynamicRollupEntries[i]);
  }

  // Coalesce esbuild's dozens of tiny shared micro-chunks with Rollup while preserving
  // every dynamic import() route and @defer boundary.
  const bundle = await rollup({
    input: rollupInputs,
    preserveEntrySignatures: 'strict',
    treeshake: {
      moduleSideEffects: (id) => oldMainClosure.has(basename(id)),
      unknownGlobalSideEffects: true,
      propertyReadSideEffects: true,
      tryCatchDeoptimization: true,
    },
    onwarn(warning, warn) {
      if (warning.code === 'THIS_IS_UNDEFINED') return;
      warn(warning);
    },
  });

  const { output } = await bundle.generate({
    format: 'es',
    entryFileNames: (chunkInfo) => (chunkInfo.name === 'main' ? 'main-[hash].js' : 'chunk-[hash].js'),
    chunkFileNames: 'chunk-[hash].js',
    manualChunks: (id) => bucketForFile(basename(id)),
    compact: true,
    minifyInternalExports: true,
  });
  await bundle.close();

  const jsOutputs = output.filter(item => item.type === 'chunk');
  const newMainChunk = jsOutputs.find(chunk => chunk.isEntry && chunk.name === 'main');
  if (!newMainChunk) {
    return;
  }

  // Remove old JS files (and any stale .gz files) before writing coalesced output.
  for (const entry of readdirSync(BROWSER_DIR)) {
    if (/^(?:main|chunk)-.*\.js(?:\.gz)?$/.test(entry) || entry === 'index.html.gz') {
      rmSync(join(BROWSER_DIR, entry), { force: true });
    }
  }

  const byName = new Map();
  for (const chunk of jsOutputs) {
    writeFileSync(join(BROWSER_DIR, chunk.fileName), chunk.code);
    byName.set(chunk.fileName, chunk);
  }

  const transitiveClosure = (entryNames) => {
    const visited = new Set();
    const queue = [...entryNames];
    while (queue.length > 0) {
      const current = queue.shift();
      if (!current || visited.has(current)) continue;
      const chunk = byName.get(current);
      if (!chunk) continue;
      visited.add(current);
      for (const imp of chunk.imports) {
        if (!visited.has(imp)) queue.push(imp);
      }
    }
    return visited;
  };

  const mainClosure = transitiveClosure([newMainChunk.fileName]);
  const mainPreloads = [...mainClosure]
    .filter(file => file !== newMainChunk.fileName)
    .sort((a, b) => (byName.get(b)?.code.length ?? 0) - (byName.get(a)?.code.length ?? 0));

  const routeMap = {};
  for (const [routeKey, oldPaths] of Object.entries(routeOldFiles)) {
    const entryChunks = oldPaths
      .map(oldPath => jsOutputs.find(chunk => oldPath in chunk.modules)?.fileName)
      .filter(Boolean);
    if (entryChunks.length === 0) continue;
    const files = [...transitiveClosure(entryChunks)]
      .filter(file => !mainClosure.has(file))
      .sort((a, b) => (byName.get(b)?.code.length ?? 0) - (byName.get(a)?.code.length ?? 0));
    if (files.length > 0) {
      routeMap[routeKey] = files;
    }
  }

  let html = readFileSync(INDEX_PATH, 'utf8');
  html = html.replace(/<link\s+rel="modulepreload"\s+href="chunk-[^"]+\.js"\s*\/?>/g, '');
  html = html.replace(
    new RegExp(`src="${oldMainFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`),
    `src="${newMainChunk.fileName}"`,
  );

  const preloadTags = [newMainChunk.fileName, ...mainPreloads]
    .map(href => `<link rel="modulepreload" href="${href}">`)
    .join('');
  if (html.includes('<script>')) {
    html = html.replace('<script>', `${preloadTags}<script>`);
  } else {
    html = html.replace('</head>', `${preloadTags}</head>`);
  }

  const placeholder = '/*__MAGLANE_ROUTE_PRELOAD__*/null';
  if (html.includes(placeholder)) {
    html = html.replace(placeholder, JSON.stringify(routeMap));
  }

  writeFileSync(INDEX_PATH, html);

  const oldJsCount = Object.keys(outputs).filter(k => k.endsWith('.js')).length;
  console.log(
    `Coalesced ${oldJsCount} JS chunks into ${jsOutputs.length} chunks (main=${newMainChunk.fileName} ${(newMainChunk.code.length / 1024).toFixed(1)} kB, main deps=${mainPreloads.length})`,
  );
  for (const [k, files] of Object.entries(routeMap)) {
    const kb = files.reduce((sum, f) => sum + (byName.get(f)?.code.length ?? 0), 0) / 1024;
    console.log(`  route ${k.padEnd(13)} -> ${files.length} chunk(s), ${kb.toFixed(1)} kB raw [${files.join(', ')}]`);
  }
}

function precompressAssets(dir) {
  let count = 0;
  const walk = (currentDir) => {
    for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }
      if (!COMPRESSIBLE_EXTENSIONS.has(extname(entry.name))) {
        continue;
      }
      if (statSync(fullPath).size < MIN_COMPRESS_BYTES) {
        continue;
      }
      const raw = readFileSync(fullPath);
      const compressed = gzipSync(raw, { level: constants.Z_BEST_COMPRESSION });
      if (compressed.length < raw.length) {
        writeFileSync(`${fullPath}.gz`, compressed);
        count++;
      }
    }
  };
  walk(dir);
  console.log(`Pre-compressed ${count} static assets in ${dir}`);
}

await coalesceChunksAndInjectPreloads();
precompressAssets(BROWSER_DIR);
