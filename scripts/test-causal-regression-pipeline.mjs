import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertMappedPlan, checkedArtifact, collectReport as collectReportRaw, commandArgv, evaluateTimings as evaluateTimingsRaw, expectedTimingMatrix, impactPlan, matchesPath, safePath, validateGraph, verifyPlanIdentity, verifyReceipt as verifyReceiptRaw } from './causal-regression.mjs';

const graph = JSON.parse(readFileSync(new URL('../qa/causal-regression-graph.json', import.meta.url)));
const policy = JSON.parse(readFileSync(new URL('../qa/journey-latency-budgets.json', import.meta.url)));
const source = { revision: 'a'.repeat(40), tree: 'b'.repeat(40), dirty: false };
const FIXED_NOW = Date.parse('2026-10-22T10:02:02Z');
const RUN_START = Date.parse('2026-10-22T10:00:00Z');
const ORIGIN = 'https://127.0.0.1:4321';
// The 18 missing ownership inputs in the first combined-app CI plan (run39822718923).
const combinedAppOwnership = {
  '.github/workflows/menu-responsiveness.yml': ['browser-prerequisites', 'qa-registry'],
  'AGENTS.md': ['build', 'qa-registry'],
  'menu-feed-viewer.js': ['feed-social'],
  'menu-feedback.css': ['menu-view'],
  'menu-feedback.js': ['menu-view'],
  'scripts/lighthouse-comment.mjs': ['qa-registry'],
  'scripts/test-menu-feed-browser.mjs': ['menu-list', 'menu-feed', 'dessert-story'],
  'scripts/test-menu-feed-viewer-entry.mjs': ['feed-social'],
  'scripts/test-menu-feed.mjs': ['menu-feed'],
  'scripts/test-menu-feedback.mjs': ['menu-view'],
  'scripts/test-menu-lazy-images-browser.mjs': ['menu-list', 'product-photos'],
  'scripts/test-menu-runtime-contract.mjs': ['build'],
  'scripts/test-menu-styles-bundle.mjs': ['build'],
  'scripts/verify-pairing-cta.mjs': ['menu-list', 'discover'],
  'scripts/visual-regression.mjs': ['qa-registry'],
  'src/menu-feed-viewer-entry.js': ['feed-social'],
  'src/menu-feedback-entry.js': ['menu-view'],
  'src/menu-feedback.js': ['menu-view']
};
const verifyReceipt = (receipt, plan, check, verifyArtifact) => verifyReceiptRaw(receipt, plan, check, verifyArtifact, { now: FIXED_NOW });
const evaluateTimings = (report, plan, graph, policy) => evaluateTimingsRaw(report, plan, graph, policy, { now: FIXED_NOW });
const collectReport = (plan, graph, receipts, timings) => collectReportRaw(plan, graph, receipts, timings, { now: FIXED_NOW });
const plan = () => ({ createdAt: '2026-10-22T09:59:59Z', source: { ...source }, base: 'c'.repeat(40), registrySha256: 'd'.repeat(64), ...impactPlan(graph, ['menu-catalog.js']) });
const receipt = check => ({ schemaVersion: 1, checkId: check.id, source: { ...source }, registrySha256: 'd'.repeat(64), command: check.command,
  selection: { mode: 'full', filters: [] }, complete: true, status: 'PASS', startedAt: '2026-10-22T10:00:00Z', finishedAt: '2026-10-22T10:00:01Z',
  durationMs: 1000, exitCode: 0, signal: null, timedOut: false, artifacts: [{ path: 'check.log', bytes: 4, sha256: 'e'.repeat(64) }] });
function timingReport() {
  const expectedSamples = expectedTimingMatrix(policy);
  const contexts = [...new Map(expectedSamples.map(sample => [`${sample.profile}|${sample.attempt}`, sample])).values()];
  return { schemaVersion: 1, startedAt: '2026-10-22T10:00:00Z', finishedAt: '2026-10-22T10:02:00Z', complete: true, source: { ...source }, expectedSamples, environment: { origin: ORIGIN, browser: 'chromium', cpuRate: 4, latencyMs: 150, downloadMbps: 1.6, serviceWorkers: 'blocked', networkGuard: 'loopback-only CONNECT proxy', cache: 'per-context fetch-to-stylesheet reuse and external denial observed' },
    cacheProofs: contexts.map((sample, i) => ({ profile: sample.profile, attempt: sample.attempt, origin: ORIGIN, start: RUN_START + i * 1000 + 1, end: RUN_START + i * 1000 + 101,
      url: `${ORIGIN}/menu-feed.css?journey-cache-proof=${i}`, proxyLocalConnections: 1,
      entries: [{ initiatorType: 'fetch', transferSize: 1300, decodedBodySize: 1000 }, { initiatorType: 'fetch', transferSize: 0, decodedBodySize: 1000 }, { initiatorType: 'link', transferSize: 0, decodedBodySize: 1000 }],
      external: { url: `https://journey-deny-${i.toString(16)}.invalid/blocked`, rejected: true, proxyDenied: true } })),
    samples: expectedSamples.map((sample, i) => ({ ...sample, value: 100, correctnessStatus: 'PASS', timingStatus: 'VALID', status: 'PASS',
      evidence: { id: `transition-${i}`, start: RUN_START + i * 1000 + 1, end: RUN_START + i * 1000 + 101, correct: true, url: `${ORIGIN}/${sample.journeyId === 'menu-switch-feed' ? 'menu-feed.html' : 'menu.html'}` } })) };
}

test('takeaway animation regressions stay mapped to home entry contracts', () => {
  const checks = ['takeaway-entry.js', 'scripts/test-takeaway-entry.mjs'];
  for (const path of checks) {
    const result = impactPlan(graph, [path]);
    assert.deepEqual(result.unmappedPaths, [], path);
    assert.ok(result.directComponents.includes('home'), path);
    assert.ok(result.selectedChecks.includes('source-contracts'), path);
    assert.ok(result.externalChecks.includes('contextual-entry-browser'), path);
  }
});

test('paths stay inside the repository and slash-aware globs do not overselect siblings', () => {
  for (const path of ['../secret', '/etc/passwd', 'src/../secret', 'src\\a.js', 'src//a.js']) assert.equal(safePath(path), false);
  assert.equal(safePath('.github/workflows/causal-regression.yml'), true);
  assert.equal(matchesPath('src/a.js', 'src/*.js'), true);
  assert.equal(matchesPath('src/nested/a.js', 'src/*.js'), false);
  assert.equal(matchesPath('src/a.js', 'src/**/*.js'), true);
  assert.equal(matchesPath('src/nested/a.js', 'src/**/*.js'), true);
  assert.equal(matchesPath('src/aXjs', 'src/*.js'), false);
});

test('reviewed visual evidence triggers baseline comparison without owning unrelated files', () => {
  for (const path of ['qa/reviewed-visual-changes.json', 'qa/reviewed-visual-changes.d/robys-530-menu-and-reviews-20261206.json']) {
    const result = impactPlan(graph, [path]);
    assertMappedPlan(result);
    assert.deepEqual(result.directComponents, ['visual-review-evidence']);
    assert.ok(result.externalChecks.includes('visual-baseline'), path);
  }
  for (const path of ['qa/reviewed-visual-changes.d/README.md', 'qa/reviewed-visual-changes.d/nested/record.json', 'qa/unregistered-review.json']) {
    assert.throws(() => assertMappedPlan(impactPlan(graph, [path])), /unmapped changed paths/);
  }
});

test('registry commands are argv, never shell input', () => {
  assert.deepEqual(commandArgv('npm run check', { check: 'node x' }), ['npm', 'run', 'check']);
  assert.deepEqual(commandArgv('node --test scripts/test-menu-feed.mjs').slice(1), ['--test', 'scripts/test-menu-feed.mjs']);
  for (const command of ['npm run absent', 'npm run check; echo token', 'node scripts/../a.mjs', 'node scripts/a.mjs $(env)', 'curl https://example.com', 'node -e process.exit(0)', 'node --check scripts/test-menu-feed-browser.mjs']) {
    assert.throws(() => commandArgv(command, { check: 'node x' }));
  }
});

test('invalid graph references, duplicates and cycles are rejected', () => {
  assert.equal(validateGraph(structuredClone(graph)).schemaVersion, 1);
  const duplicate = structuredClone(graph); duplicate.journeys.push(duplicate.journeys[0]); assert.throws(() => validateGraph(duplicate), /duplicate/);
  const orphan = structuredClone(graph); orphan.journeys[0].checks = ['unregistered-check']; assert.throws(() => validateGraph(orphan), /Unknown reference/);
  const cyclic = structuredClone(graph); cyclic.components[0].dependsOn = [cyclic.components[0].id]; assert.throws(() => validateGraph(cyclic), /cycle/);
  const sourceLess = structuredClone(graph); sourceLess.components[0].paths = ['**/*']; assert.throws(() => validateGraph(sourceLess), /unbounded/);
  const invalidBrowser = structuredClone(graph); invalidBrowser.checks[0].browsers = ['chromium;env']; assert.throws(() => validateGraph(invalidBrowser), /browser/);
});

test('source and security baselines cannot silently disappear from the registry', () => {
  for (const id of ['source-contracts', 'security-contracts']) for (const mutate of [g => g.checks.splice(g.checks.findIndex(c => c.id === id), 1),
    g => { g.checks.find(c => c.id === id).always = false; }, g => { g.checks.find(c => c.id === id).execution = 'existing-workflow'; },
    g => { g.checks.find(c => c.id === id).command = 'npm run another'; }]) {
    const altered = structuredClone(graph); mutate(altered); assert.throws(() => validateGraph(altered));
  }
});

test('shared changes propagate to consumers and unknown paths stay visible', () => {
  const miniature = { components: [{ id: 'storage', paths: ['storage.js'], dependsOn: [] }, { id: 'cart', paths: ['cart.js'], dependsOn: ['storage'] },
    { id: 'qr', paths: ['qr.js'], dependsOn: ['cart'] }, { id: 'gallery', paths: ['gallery.js'], dependsOn: [] }],
    journeys: [{ id: 'order', components: ['qr'], checks: [] }], checks: [{ id: 'unit', components: ['qr'], execution: 'pipeline', kind: 'contract' }] };
  const result = impactPlan(miniature, ['storage.js', 'unmapped.js']);
  assert.deepEqual(result.impactedComponents, ['cart', 'qr', 'storage']); assert.deepEqual(result.impactedJourneys, ['order']);
  assert.deepEqual(result.selectedChecks, ['unit']); assert.deepEqual(result.unmappedPaths, ['unmapped.js']);
});

test('authored pairing posters and photo delivery contracts retain their component ownership', () => {
  const menuHtml = readFileSync(new URL('../menu.html', import.meta.url), 'utf8');
  assert.match(menuHtml, /<script\b[^>]*\bsrc="pairing-posters\.js(?:\?[^\"]*)?"/);
  assert.match(menuHtml, /<link\b[^>]*\bhref="menu-runtime\.css(?:\?[^\"]*)?"/);
  assert.match(readFileSync(new URL('./menu-styles-bundle.mjs', import.meta.url), 'utf8'), /source: "pairing-posters\.css"/);
  const runtime = impactPlan(graph, ['pairing-posters.js']);
  const authored = impactPlan(graph, ['src/pairing-posters.js']);
  assert.deepEqual(authored.directComponents, runtime.directComponents);
  assert.deepEqual(authored.selectedChecks, runtime.selectedChecks);
  assert.deepEqual(authored.directComponents, ['menu-list', 'discover']);
  assert.deepEqual(authored.unmappedPaths, []);
  const styles = impactPlan(graph, ['pairing-posters.css']);
  assert.deepEqual(styles.directComponents, authored.directComponents);
  assert.deepEqual(styles.selectedChecks, authored.selectedChecks);
  for (const result of [runtime, authored, styles]) {
    for (const id of ['menu-category', 'menu-language', 'product-open']) {
      assert.ok(result.impactedJourneys.includes(id), `${id} must remain impacted by its pairing poster consumer`);
    }
  }
  const delivery = impactPlan(graph, ['scripts/test-menu-photo-delivery.mjs']);
  assert.deepEqual(delivery.directComponents, ['menu-list', 'product-photos']);
  assert.deepEqual(delivery.unmappedPaths, []);
  for (const id of ['source-contracts', 'security-contracts', 'menu-feed-browser', 'product-reveal-browser']) {
    assert.ok(delivery.selectedChecks.includes(id), `${id} must remain selected for delivery contract changes`);
  }
  const unknown = 'scripts/test-menu-photo-delivery-unregistered.mjs';
  assert.deepEqual(impactPlan(graph, [unknown]).unmappedPaths, [unknown]);
});

test('combined app inputs have narrow owners and preserve their actual menu and feed consumers', () => {
  assert.equal(Object.keys(combinedAppOwnership).length, 18);
  for (const [path, owners] of Object.entries(combinedAppOwnership)) {
    const result = impactPlan(graph, [path]);
    assert.deepEqual(result.directComponents, owners, path);
    assert.deepEqual(result.unmappedPaths, [], path);
  }
  const retiredSoundPaths = ['src/menu-feedback-entry.js', 'src/menu-feedback.js', 'menu-feedback.js', 'menu-feedback.css'];
  for (const path of ['src/menu-app.js', 'src/menu-feed.js']) {
    assert.doesNotMatch(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), /menu-feedback-entry\.js/);
  }
  // Legacy exact ownership is retained so deleting these assets still schedules
  // both view-switch journeys rather than removing them from the impact plan.
  for (const path of retiredSoundPaths) {
    const result = impactPlan(graph, [path]);
    for (const id of ['menu-switch-feed', 'menu-switch-list']) assert.ok(result.impactedJourneys.includes(id), `${path}: ${id}`);
    assert.ok(result.impactedComponents.includes('menu-list')); assert.ok(result.impactedComponents.includes('menu-feed'));
  }
  assert.match(readFileSync(new URL('../src/menu-feed.js', import.meta.url), 'utf8'), /from "\.\/src\/menu-feed-viewer-entry\.js"/);
  for (const path of ['src/menu-feed-viewer-entry.js', 'menu-feed-viewer.js']) {
    assert.ok(impactPlan(graph, [path]).impactedJourneys.includes('feed-stories-reels'), path);
  }
  const focus = impactPlan(graph, ['scripts/test-smart-choice-cart-focus-browser.mjs']);
  assert.deepEqual(focus.directComponents, ['smart-choice']);
  assert.deepEqual(focus.unmappedPaths, []);
  assert.ok(focus.selectedChecks.includes('smart-cart-browser'));
  assert.equal(graph.checks.find(check => check.id === 'smart-cart-browser').command,
    'node scripts/test-smart-choice-cart-focus-browser.mjs');
  const unknownFocus = 'scripts/test-smart-choice-cart-focus-unregistered.mjs';
  assert.deepEqual(impactPlan(graph, [unknownFocus]).unmappedPaths, [unknownFocus]);
  const unknown = 'src/menu-feedback-unregistered.js';
  assert.deepEqual(impactPlan(graph, [...Object.keys(combinedAppOwnership), unknown]).unmappedPaths, [unknown]);
});


test('retired sound sources retain literal deletion ownership but cannot be restored or hidden by a wildcard', () => {
  const component = fixture => fixture.components.find(node => node.id === 'menu-view');
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  const former = ['src/menu-feedback-entry.js', 'src/menu-feedback.js', 'menu-feedback.js'];
  assert.deepEqual(component(graph).retiredPaths, former);
  assert.doesNotThrow(() => validateGraph(graph, { files }));
  for (const path of former) {
    const plan = assertMappedPlan(impactPlan(graph, [path]));
    assert.deepEqual(plan.directComponents, ['menu-view']);
    assert.ok(plan.impactedJourneys.includes('menu-switch-feed'));
    assert.ok(plan.impactedJourneys.includes('menu-switch-list'));
    assert.throws(() => validateGraph(graph, { files: [...files, path] }), /Retired path is restored/);
  }
  const wildcard = structuredClone(graph);
  component(wildcard).retiredPaths.push('src/menu-feedback*.js');
  assert.throws(() => validateGraph(wildcard, { files }), /Retired path must be literal/);
  const duplicate = structuredClone(graph);
  component(duplicate).retiredPaths.push(former[0]);
  assert.throws(() => validateGraph(duplicate, { files }), /Duplicate retired path/);
  const overlap = structuredClone(graph);
  component(overlap).paths.push('**/menu-feedback.*');
  assert.throws(() => validateGraph(overlap, { files }), /Retired path overlaps an active source pattern/);
  const unknown = 'src/menu-feedback-unregistered.js';
  assert.throws(() => assertMappedPlan(impactPlan(graph, [unknown])), /unmapped changed paths/);
});

test('Dessert Stories ownership maps exact source and CI paths to real browser and visual evidence', () => {
  const storyInputs = [
    '.github/workflows/dessert-story-contract.yml',
    'dessert-story.css',
    'scripts/test-dessert-story-browser.mjs',
    'scripts/test-dessert-story.mjs',
    'src/dessert-story.js',
    'src/dessert-story-loader.js'
  ];
  for (const path of storyInputs) {
    const plan = impactPlan(graph, [path]);
    assert.deepEqual(plan.directComponents, ['dessert-story'], path);
    assert.deepEqual(plan.unmappedPaths, [], path);
    assert.doesNotThrow(() => assertMappedPlan(plan), path);
    for (const checkId of ['source-contracts', 'security-contracts', 'menu-feed-browser']) {
      assert.ok(plan.selectedChecks.includes(checkId), path + ': ' + checkId);
    }
    for (const checkId of ['dessert-story-browser', 'visual-baseline', 'ios-route-webkit']) {
      assert.ok(plan.externalChecks.includes(checkId), path + ': ' + checkId);
    }
    assert.ok(plan.impactedJourneys.includes('dessert-story-four-frames'), path);
  }
  // Reviewed PR #527 paths and this registry repair. The list is intentionally
  // explicit: an unknown sibling must remain unmapped rather than pass by glob.
  const reviewedPrPaths = [
    '.github/workflows/dessert-story-contract.yml', 'dessert-story.css',
    'integrity-manifest.json', 'menu-feed.html', 'menu-grid.html', 'menu.html',
    'scripts/test-dessert-story-browser.mjs', 'scripts/test-dessert-story.mjs',
    'scripts/test-menu-feed-browser.mjs', 'scripts/verify-ios-route-webkit.mjs', 'src/dessert-story.js',
    'src/dessert-story-loader.js', 'src/products/menu-v1/desserts--almond-tart.webp',
    'sw-core-v64.js', 'qa/causal-regression-graph.json',
    'scripts/test-causal-regression-pipeline.mjs'
  ];
  const wholePr = impactPlan(graph, reviewedPrPaths);
  assert.deepEqual(wholePr.unmappedPaths, []);
  assert.doesNotThrow(() => assertMappedPlan(wholePr));
  for (const checkId of ['dessert-story-browser', 'visual-baseline', 'ios-route-webkit']) {
    assert.ok(wholePr.externalChecks.includes(checkId), checkId);
  }
  const check = graph.checks.find(item => item.id === 'dessert-story-browser');
  assert.equal(check.execution, 'existing-workflow');
  assert.equal(check.workflow, '.github/workflows/dessert-story-contract.yml');
  assert.equal(check.command, 'node scripts/test-dessert-story-browser.mjs');
  assert.deepEqual(check.browsers, ['chromium']);
  const workflow = readFileSync(new URL('../.github/workflows/dessert-story-contract.yml', import.meta.url), 'utf8');
  assert.match(workflow, /run: node --test scripts\/test-dessert-story\.mjs/);
  assert.match(workflow, /run: node scripts\/test-dessert-story-browser\.mjs/);
  for (const unknown of [
    'src/dessert-story-unregistered.js',
    'scripts/test-dessert-story-unregistered.mjs',
    '.github/workflows/dessert-story-unregistered.yml'
  ]) {
    const rejected = impactPlan(graph, [unknown]);
    assert.deepEqual(rejected.unmappedPaths, [unknown], unknown);
    assert.throws(() => assertMappedPlan(rejected), /unmapped changed paths/);
  }
});

test('planning refuses missing ownership before publishing its execution matrix', () => {
  const failedCombinedPlan = { unmappedPaths: Object.keys(combinedAppOwnership) };
  assert.throws(() => assertMappedPlan(failedCombinedPlan), /Plan has unmapped changed paths/);
  for (const input of [null, {}, { unmappedPaths: null }]) assert.throws(() => assertMappedPlan(input));
  const mapped = impactPlan(graph, Object.keys(combinedAppOwnership));
  assert.equal(assertMappedPlan(mapped), mapped);
  const workflow = readFileSync(new URL('../.github/workflows/causal-regression.yml', import.meta.url), 'utf8');
  const readPlan = workflow.indexOf("const plan = JSON.parse(readFileSync("), guard = workflow.indexOf('assertMappedPlan(plan);');
  const outputMatrix = workflow.indexOf('appendFileSync(process.env.GITHUB_OUTPUT');
  assert.ok(readPlan >= 0 && guard > readPlan && outputMatrix > guard, 'Coverage must be checked after the saved plan and before job outputs');
  assert.match(workflow.slice(guard, workflow.indexOf('\n  checks:')), /actions\/upload-artifact@v4\n\s+if: always\(\)/);
});

test('Lighthouse prerequisites select source contracts and their existing mobile and desktop consumers', () => {
  const inputs = ['scripts/run-lighthouse-profile.mjs', 'scripts/ensure-lighthouse-ffprobe.mjs', 'scripts/test-lighthouse-ffprobe.mjs',
    '.github/workflows/lighthouse-build-smoke.yml', '.github/workflows/lighthouse-profile.yml'];
  for (const path of inputs) {
    const result = impactPlan(graph, [path]);
    assert.deepEqual(result.directComponents, ['qa-registry']); assert.deepEqual(result.impactedComponents, ['qa-registry']);
    assert.deepEqual(result.impactedJourneys, ['source-generated-parity']); assert.deepEqual(result.unmappedPaths, []);
    assert.ok(result.selectedChecks.includes('source-contracts')); assert.ok(result.selectedChecks.includes('security-contracts'));
    assert.ok(result.externalChecks.includes('lighthouse-mobile')); assert.ok(result.externalChecks.includes('lighthouse-desktop'));
    assert.ok(result.externalChecks.includes('generated-runtime-contracts'));
  }
  const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(packageJson.scripts.check.includes('scripts/test-lighthouse-ffprobe.mjs'));
  assert.ok(packageJson.scripts.check.includes('npm run test:causal-regression'));
  for (const path of inputs.filter(path => path.endsWith('.yml'))) {
    assert.match(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), /node scripts\/ensure-lighthouse-ffprobe\.mjs/);
  }
  const unknown = 'scripts/ensure-lighthouse-ffprobe-unregistered.mjs';
  assert.deepEqual(impactPlan(graph, [unknown]).unmappedPaths, [unknown]);
});

test('order browser diagnostics retain the family and actual workflow consumers without QA-wide fanout', () => {
  const combos = impactPlan(graph, ['scripts/test-menu-combos-browser.mjs']);
  assert.deepEqual(combos.directComponents, ['families-combos']); assert.deepEqual(combos.unmappedPaths, []);
  assert.ok(combos.externalChecks.includes('combos-browser')); assert.ok(combos.externalChecks.includes('family-browser'));
  const path = '.github/workflows/order-reliability.yml', result = impactPlan(graph, [path]);
  assert.deepEqual(result.directComponents, ['home', 'menu-list', 'menu-feed', 'order-storage', 'order-ui', 'families-combos', 'ticket-qr', 'checkout', 'smart-choice']);
  assert.equal(result.directComponents.includes('qa-registry'), false); assert.deepEqual(result.unmappedPaths, []);
  for (const id of ['source-contracts', 'security-contracts', 'menu-feed-browser', 'home-navigation-browser', 'smart-cart-browser']) assert.ok(result.selectedChecks.includes(id), id);
  for (const id of ['order-stress-browser', 'checkout-staleness-browser', 'order-storage-browser', 'family-browser', 'combos-browser', 'lazy-images-browser']) assert.ok(result.externalChecks.includes(id), id);
  const workflow = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  for (const file of ['test-menu-lazy-images-browser.mjs', 'test-menu-combos-browser.mjs', 'test-menu-family-browser.mjs', 'test-menu-feed-browser.mjs', 'test-smart-choice-cart-focus-browser.mjs', 'test-home-navigation-browser.mjs']) assert.ok(workflow.includes(`node scripts/${file}`), file);
  const builtOrderScript = 'scripts/test-order-release-built-browser.mjs';
  const builtOrder = impactPlan(graph, [builtOrderScript]);
  assert.deepEqual(builtOrder.directComponents, ['order-ui']);
  assert.doesNotThrow(() => assertMappedPlan(builtOrder));
  assert.ok(builtOrder.impactedJourneys.includes('cart-edit-remove'));
  assert.ok(builtOrder.externalChecks.includes('built-order-browser'));
  assert.ok(workflow.includes(`node ${builtOrderScript}`));
  const navigation = impactPlan(graph, ['scripts/test-home-navigation-browser.mjs']);
  assert.deepEqual(navigation.directComponents, ['home']);
  assert.doesNotThrow(() => assertMappedPlan(navigation));
  assert.ok(navigation.selectedChecks.includes('home-navigation-browser'));
  assert.ok(navigation.impactedJourneys.includes('home-navigation'));
  assert.equal(navigation.impactedComponents.includes('qa-registry'), false);
  for (const path of ['scripts/browser-native-stacks.mjs', 'scripts/browser-native-stacks.py', 'scripts/test-browser-native-stacks.mjs']) {
    const native = impactPlan(graph, [path]);
    assert.deepEqual(native.directComponents, ['browser-diagnostics']);
    assert.doesNotThrow(() => assertMappedPlan(native));
    assert.ok(native.externalChecks.includes('lazy-images-browser'));
  }
  for (const unknown of ['.github/workflows/order-reliability-unregistered.yml', 'scripts/test-menu-combos-unregistered.mjs', 'scripts/test-home-navigation-unregistered.mjs']) assert.deepEqual(impactPlan(graph, [unknown]).unmappedPaths, [unknown]);
});

test('WebKit crash and viewer setup diagnostics retain their real owners and checks', () => {
  for (const path of ['scripts/collect-macos-webkit-crashes.mjs', 'scripts/test-macos-webkit-crashes.mjs']) {
    const result = impactPlan(graph, [path]);
    assert.deepEqual(result.directComponents, ['browser-diagnostics'], path);
    assert.deepEqual(result.unmappedPaths, [], path);
    assert.ok(result.selectedChecks.includes('source-contracts'), path);
    assert.ok(result.externalChecks.includes('lazy-images-browser'), path);
  }
  for (const path of ['scripts/menu-feed-viewer-browser-cases.mjs', 'scripts/test-menu-feed-viewer-setup-diagnostics.mjs']) {
    const result = impactPlan(graph, [path]);
    assert.deepEqual(result.directComponents, ['feed-social'], path);
    assert.deepEqual(result.unmappedPaths, [], path);
    assert.ok(result.selectedChecks.includes('menu-feed-browser'), path);
    assert.ok(result.impactedJourneys.includes('feed-stories-reels'), path);
  }
  const workflow = readFileSync(new URL('../.github/workflows/order-reliability.yml', import.meta.url), 'utf8');
  assert.match(workflow, /node scripts\/collect-macos-webkit-crashes\.mjs/);
  assert.match(workflow, /node --test scripts\/test-macos-webkit-crashes\.mjs/);
  const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(packageJson.scripts['test:menu-feed'].includes('scripts/test-menu-feed-viewer-setup-diagnostics.mjs'));
  const unknown = 'scripts/collect-macos-webkit-unregistered.mjs';
  assert.deepEqual(impactPlan(graph, [unknown]).unmappedPaths, [unknown]);
});

test('pairing and locale regression test changes select their real checks and owners', () => {
  for (const [path, checks] of [
    ['scripts/test-discover-deck.mjs', ['discover-deck-contracts']],
    ['scripts/test-discover-deck-browser.mjs', ['discover-deck-browser']],
    ['scripts/test-test-design-fixes-browser.mjs', ['test-design-fixes-browser', 'discover-deck-browser', 'home-navigation-browser']]
  ]) {
    const result = impactPlan(graph, [path]);
    assert.deepEqual(result.unmappedPaths, [], path);
    for (const check of checks) assert.ok(result.selectedChecks.includes(check), `${path}: ${check}`);
  }
  assert.deepEqual(impactPlan(graph, ['scripts/test-test-design-fixes-browser.mjs']).directComponents,
    ['home', 'families-combos', 'discover']);
  for (const path of ['.github/pull_request_template.md', 'docs/codex-environment.md', 'docs/qa/premium-repair-2026-09-05.md']) {
    assert.deepEqual(impactPlan(graph, [path]).directComponents, ['qa-registry']);
    assert.deepEqual(impactPlan(graph, [path]).unmappedPaths, []);
  }
  const unknown = 'scripts/test-discover-deck-unregistered.mjs';
  assert.deepEqual(impactPlan(graph, [unknown]).unmappedPaths, [unknown]);
});

test('family photo and offline checks retain their relevant component owners', () => {
  for (const [path, owners] of [
    ['scripts/verify-menu-image-assets.mjs', ['product-photos']],
    ['scripts/test-menu-family-browser.mjs', ['families-combos']],
    ['scripts/verify-offline-browser.mjs', ['offline-cache']],
    ['scripts/test-menu-catalog-revision.mjs', ['offline-cache']]
  ]) {
    const result = impactPlan(graph, [path]);
    assert.deepEqual(result.directComponents, owners, path);
    assert.deepEqual(result.unmappedPaths, [], path);
    assert.ok(result.selectedChecks.includes('source-contracts'));
    assert.ok(result.selectedChecks.includes('security-contracts'));
  }
});

test('reviewdog and combo video cache changes have exact owners and fail closed for unknown neighbors', () => {
  const cases = [
    ['.github/workflows/reviewdog.yml', 'qa-registry'],
    ['scripts/test-combo-video-cache.mjs', 'offline-cache']
  ];
  for (const [path, owner] of cases) {
    const plan = impactPlan(graph, [path]);
    assert.deepEqual(plan.directComponents, [owner], path);
    assert.deepEqual(plan.unmappedPaths, [], path);
    assert.doesNotThrow(() => assertMappedPlan(plan));
    assert.ok(plan.selectedChecks.includes('source-contracts'), path);
    assert.ok(plan.selectedChecks.includes('security-contracts'), path);
  }
  for (const path of ['.github/workflows/reviewdog-unregistered.yml', 'scripts/test-combo-video-cache-unregistered.mjs']) {
    const plan = impactPlan(graph, [path]);
    assert.deepEqual(plan.unmappedPaths, [path]);
    assert.throws(() => assertMappedPlan(plan), /Plan has unmapped changed paths/);
  }
});

test('Playwright prerequisites select their actual browser consumers without application or Lighthouse fanout', () => {
  const pipeline = ['source-contracts', 'security-contracts', 'menu-feed-browser', 'home-navigation-browser',
    'product-reveal-browser', 'smart-cart-browser', 'discover-deck-browser', 'test-design-fixes-browser', 'adversarial-browser', 'menu-nutrition-browser'];
  const external = ['order-stress-browser', 'checkout-staleness-browser', 'order-storage-browser',
    'family-browser', 'combos-browser', 'gallery-assets', 'contextual-entry-browser', 'menu-interaction-comparison', 'ios-route-webkit', 'lazy-images-browser'];
  for (const path of ['scripts/ensure-playwright-browsers.mjs', 'scripts/test-playwright-prerequisites.mjs', '.github/workflows/gallery-mobile.yml']) {
    const result = impactPlan(graph, [path]);
    assert.deepEqual(result.directComponents, ['browser-prerequisites']);
    assert.deepEqual(result.impactedComponents, ['browser-prerequisites']);
    assert.deepEqual(result.impactedJourneys, ['source-generated-parity']);
    assert.deepEqual(result.selectedChecks, pipeline); assert.deepEqual(result.externalChecks, external);
    assert.deepEqual(result.unmappedPaths, []);
  }
  assert.ok(graph.checks.find(check => check.id === 'journey-responsiveness').components.includes('browser-prerequisites'));
  const shared = impactPlan(graph, ['scripts/signed-ubuntu-packages.mjs']);
  assert.deepEqual(shared.directComponents, ['browser-prerequisites', 'qa-registry']);
  for (const id of [...pipeline]) assert.ok(shared.selectedChecks.includes(id), id);
  assert.deepEqual(shared.externalChecks, ['order-stress-browser', 'checkout-staleness-browser', 'order-storage-browser',
    'family-browser', 'combos-browser', 'gallery-assets', 'contextual-entry-browser', 'menu-interaction-comparison', 'lighthouse-mobile', 'lighthouse-desktop',
    'traceability-contracts', 'ios-route-webkit', 'generated-runtime-contracts', 'lazy-images-browser']);
  for (const path of ['scripts/ensure-playwright-browsers.mjs', 'scripts/ensure-lighthouse-ffprobe.mjs']) {
    assert.match(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), /from ["']\.\/signed-ubuntu-packages\.mjs["']/);
  }
  const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(packageJson.scripts.check.includes('scripts/test-playwright-prerequisites.mjs'));
  for (const path of ['.github/workflows/causal-regression.yml', '.github/workflows/menu-responsiveness.yml']) {
    const result = impactPlan(graph, [path]);
    assert.ok(result.externalChecks.includes('menu-interaction-comparison'));
    for (const id of pipeline) assert.ok(result.selectedChecks.includes(id), `${path}: ${id}`);
  }
  for (const path of ['scripts/ensure-playwright-unregistered.mjs', 'scripts/signed-ubuntu-unregistered.mjs', 'scripts/test-playwright-unregistered.mjs', '.github/workflows/gallery-mobile-unregistered.yml']) {
    assert.deepEqual(impactPlan(graph, [path]).unmappedPaths, [path]);
  }
});

test('causal browser setup preserves enum validation and uses the bounded installer in both jobs', () => {
  const workflow = readFileSync(new URL('../.github/workflows/causal-regression.yml', import.meta.url), 'utf8');
  const validate = workflow.indexOf("browsers.some(browser => !['chromium', 'firefox', 'webkit'].includes(browser))");
  const install = workflow.indexOf("spawnSync(process.execPath, ['scripts/ensure-playwright-browsers.mjs', ...browsers]");
  assert.ok(validate >= 0 && install > validate, 'Untrusted matrix browser values must be validated before the argv-only installer');
  assert.match(workflow, /new Set\(browsers\)\.size !== browsers\.length/);
  assert.match(workflow, /run: node scripts\/ensure-playwright-browsers\.mjs chromium/);
  assert.doesNotMatch(workflow, /playwright install --with-deps|['"]--with-deps['"]/);
  const performance = readFileSync(new URL('../.github/workflows/menu-responsiveness.yml', import.meta.url), 'utf8');
  const triggers = performance.split('\npermissions:')[0];
  for (const path of ['scripts/ensure-playwright-browsers.mjs', 'scripts/signed-ubuntu-packages.mjs', 'scripts/test-playwright-prerequisites.mjs']) {
    assert.equal(triggers.split(`- '${path}'`).length - 1, 2, `${path} must trigger both push and PR performance checks`);
  }
});

test('adopted setup workflows and canonical iOS assertions retain narrow ownership', () => {
  for (const path of ['.github/workflows/menu-product-reveal.yml', '.github/workflows/ios-route-webkit.yml',
    '.github/workflows/contextual-entry-certification.yml', '.github/workflows/discover-deck-consolidated.yml']) {
    const result = impactPlan(graph, [path]);
    assert.deepEqual(result.directComponents, ['browser-prerequisites']);
    assert.deepEqual(result.impactedComponents, ['browser-prerequisites']);
    assert.deepEqual(result.impactedJourneys, ['source-generated-parity']);
    assert.ok(result.selectedChecks.includes('product-reveal-browser'));
    assert.ok(result.selectedChecks.includes('discover-deck-browser'));
    assert.ok(result.externalChecks.includes('contextual-entry-browser'));
    assert.ok(result.externalChecks.includes('ios-route-webkit'));
    assert.equal(result.externalChecks.includes('generated-runtime-contracts'), false);
    assert.equal(result.externalChecks.includes('lighthouse-mobile'), false);
    assert.deepEqual(result.unmappedPaths, []);
  }
  for (const path of ['.github/workflows/typescript-build.yml', 'scripts/ensure-lighthouse-ffprobe.mjs', 'scripts/test-lighthouse-ffprobe.mjs']) {
    const result = impactPlan(graph, [path]);
    assert.deepEqual(result.directComponents, ['qa-registry']);
    assert.deepEqual(result.impactedComponents, ['qa-registry']);
    assert.deepEqual(result.impactedJourneys, ['source-generated-parity']);
    assert.deepEqual(result.selectedChecks, ['source-contracts', 'security-contracts']);
    assert.deepEqual(result.externalChecks, ['lighthouse-mobile', 'lighthouse-desktop', 'traceability-contracts', 'generated-runtime-contracts']);
    assert.deepEqual(result.unmappedPaths, []);
  }
  const routeAssertions = impactPlan(graph, ['scripts/verify-ios-route-webkit.mjs']);
  assert.deepEqual(routeAssertions.directComponents, ['business-profile', 'dessert-story']);
  assert.ok(routeAssertions.impactedJourneys.includes('dessert-story-four-frames'));
  assert.ok(routeAssertions.impactedJourneys.includes('business-directions'));
  assert.ok(routeAssertions.externalChecks.includes('ios-route-webkit'));
  assert.equal(routeAssertions.impactedComponents.includes('browser-prerequisites'), false);
  for (const path of ['.github/workflows/menu-product-reveal-unregistered.yml', '.github/workflows/ios-route-webkit-unregistered.yml',
    '.github/workflows/contextual-entry-certification-unregistered.yml', '.github/workflows/discover-deck-unregistered.yml',
    '.github/workflows/typescript-build-unregistered.yml',
    'scripts/verify-ios-route-webkit-unregistered.mjs']) {
    assert.deepEqual(impactPlan(graph, [path]).unmappedPaths, [path]);
  }
  assert.ok(graph.journeys.find(journey => journey.id === 'business-directions').checks.includes('ios-route-webkit'));
  assert.ok(graph.journeys.find(journey => journey.id === 'source-generated-parity').checks.includes('generated-runtime-contracts'));
  for (const [id, workflow, command] of [['ios-route-webkit', '.github/workflows/ios-route-webkit.yml', 'node scripts/verify-ios-route-webkit.mjs'],
    ['generated-runtime-contracts', '.github/workflows/typescript-build.yml', 'npm run build']]) {
    const check = graph.checks.find(check => check.id === id);
    assert.equal(check.execution, 'existing-workflow'); assert.equal(check.workflow, workflow); assert.equal(check.command, command);
  }
});

test('Experience changes select the actual external Liminal gate without inventing home/menu or direct-timing proof', () => {
  const result = impactPlan(graph, ['experience/index.html']);
  assert.deepEqual(result.directComponents, ['experience']);
  assert.deepEqual(result.impactedComponents, ['experience']);
  assert.deepEqual(result.impactedJourneys, ['runtime-performance']);
  assert.deepEqual(result.selectedChecks, ['source-contracts', 'security-contracts']);
  assert.deepEqual(result.externalChecks, ['liminal-experience']);
  assert.deepEqual(result.unmappedPaths, []);
  const check = graph.checks.find(check => check.id === 'liminal-experience');
  assert.equal(check.execution, 'existing-workflow');
  assert.equal(check.workflow, '.github/workflows/liminalqa-decision.yml');
  const p = { ...plan(), ...result };
  const external = collectReport(p, graph, [], null).checks.find(item => item.id === check.id);
  assert.equal(external.status, 'NOT_RUN');
  assert.equal(external.workflow, check.workflow);
  assert.deepEqual(graph.journeys.find(journey => journey.id === 'runtime-performance').metrics, []);
  const photograph = impactPlan(graph, ['src/products/gallery-v5/croissant-828.webp']);
  assert.ok(photograph.directComponents.includes('product-photos'));
  assert.ok(photograph.impactedComponents.includes('experience'));
  assert.ok(photograph.externalChecks.includes(check.id));
  for (const path of ['experience/unregistered.html', 'experience/unregistered.js']) {
    assert.deepEqual(impactPlan(graph, [path]).unmappedPaths, [path]);
  }
});

test('browser diagnostics select canonical lazy-image evidence without application or unrelated QA fanout', () => {
  for (const path of ['scripts/browser-failure-diagnostics.mjs', 'scripts/run-menu-lazy-images-diagnostics.mjs', 'scripts/test-browser-failure-diagnostics.mjs']) {
    const result = impactPlan(graph, [path]);
    assert.deepEqual(result.directComponents, ['browser-diagnostics']);
    assert.deepEqual(result.impactedComponents, ['browser-diagnostics']);
    assert.deepEqual(result.impactedJourneys, ['source-generated-parity']);
    assert.deepEqual(result.selectedChecks, ['source-contracts', 'security-contracts']);
    assert.deepEqual(result.externalChecks, ['lazy-images-browser']);
    assert.deepEqual(result.unmappedPaths, []);
  }
  const check = graph.checks.find(check => check.id === 'lazy-images-browser');
  assert.equal(check.execution, 'existing-workflow'); assert.equal(check.workflow, '.github/workflows/order-reliability.yml');
  assert.equal(check.command, 'node scripts/test-menu-lazy-images-browser.mjs');
  assert.deepEqual(check.browsers, ['chromium', 'firefox', 'webkit']);
  assert.ok(graph.checks.find(check => check.id === 'source-contracts').components.includes('browser-diagnostics'));
  assert.ok(graph.journeys.find(journey => journey.id === 'photo-readiness-recovery').checks.includes(check.id));
  const canonical = impactPlan(graph, ['scripts/test-menu-lazy-images-browser.mjs']);
  assert.ok(canonical.externalChecks.includes(check.id));
  for (const path of ['scripts/browser-failure-diagnostics-unregistered.mjs', 'scripts/run-menu-lazy-images-diagnostics-unregistered.mjs', 'scripts/test-browser-failure-diagnostics-unregistered.mjs']) {
    assert.deepEqual(impactPlan(graph, [path]).unmappedPaths, [path]);
  }
});

test('consistently forged plan fields cannot suppress the real changed-file scope', () => {
  const p = { schemaVersion: 1, graph, ...plan() }, expected = { base: p.base, head: source.revision };
  assert.ok(verifyPlanIdentity(p, graph, p.registrySha256, source, ['menu-catalog.js'], expected));
  const forged = { ...p, ...impactPlan(graph, []) };
  assert.throws(() => verifyPlanIdentity(forged, graph, p.registrySha256, source, ['menu-catalog.js'], expected), /Altered impact/);
  assert.throws(() => verifyPlanIdentity({ ...p, base: source.revision }, graph, p.registrySha256, source, [], expected), /event revisions/);
  assert.throws(() => verifyPlanIdentity(p, graph, p.registrySha256, { ...source, dirty: true }, ['menu-catalog.js'], expected), /clean planned/);
});

test('fatal exit, timeout and unfinished all-PASS prefixes cannot become green', () => {
  const check = graph.checks.find(check => check.id === 'source-contracts');
  assert.equal(verifyReceipt(receipt(check), plan(), check).status, 'PASS');
  for (const fields of [{ exitCode: 1, status: 'FAIL' }, { timedOut: true }, { signal: 'SIGKILL' }, { complete: false }, { durationMs: 0 }, { durationMs: NaN },
    { startedAt: 'invalid', finishedAt: 'invalid' }, { finishedAt: '2026-10-22T09:00:00Z' },
    { selection: { mode: 'full', filters: ['ROBYS_TRANSACTION_FILTER'] } }, { artifacts: [] }]) {
    assert.notEqual(verifyReceipt({ ...receipt(check), ...fields }, plan(), check).status, 'PASS');
  }
});

test('stale revisions, dirty worktrees, altered commands and tampered artifacts reject receipts', () => {
  const check = graph.checks[0];
  const stale = receipt(check); stale.source.revision = 'f'.repeat(40); assert.equal(verifyReceipt(stale, plan(), check).status, 'STALE');
  for (const fields of [{ source: { ...source, dirty: true } }, { source: { ...source, tree: 'f'.repeat(40) } }, { command: 'npm run another' },
    { registrySha256: 'f'.repeat(64) }, { artifacts: [{ path: '../escaped.log', bytes: 4, sha256: 'e'.repeat(64) }] }]) {
    assert.notEqual(verifyReceipt({ ...receipt(check), ...fields }, plan(), check).status, 'PASS');
  }
  assert.notEqual(verifyReceipt(receipt(check), plan(), check, () => false).status, 'PASS');
  const duplicate = receipt(check); duplicate.artifacts.push(duplicate.artifacts[0]); assert.notEqual(verifyReceipt(duplicate, plan(), check).status, 'PASS');
});

test('canonical timing matrix contains120samples and cannot be narrowed by the report itself', () => {
  assert.equal(expectedTimingMatrix(policy).length, 120);
  const full = timingReport(); assert.equal(evaluateTimings(full, plan(), graph).status, 'PASS');
  const partial = timingReport(); partial.expectedSamples = partial.expectedSamples.slice(0, 10); partial.samples = partial.samples.slice(0, 10);
  assert.equal(evaluateTimings(partial, plan(), graph).status, 'INCOMPLETE');
  const missing = timingReport(); missing.samples.pop(); assert.equal(evaluateTimings(missing, plan(), graph).status, 'INCOMPLETE');
  const duplicate = timingReport(); duplicate.samples.push(duplicate.samples[0]); assert.equal(evaluateTimings(duplicate, plan(), graph).status, 'INCOMPLETE');
});

test('bad timing evidence, replayed transition and changed environment do not pass', () => {
  for (const mutate of [r => { r.complete = false; }, r => { r.samples[0].value = null; }, r => { r.samples[0].evidence.start = r.samples[0].evidence.end; },
    r => { r.samples[1].evidence.id = r.samples[0].evidence.id; }, r => { r.environment.cpuRate = 1; }, r => { r.source.dirty = true; },
    r => { r.source.revision = 'f'.repeat(40); }, r => { r.samples[0].metricId = 'another_ms'; }]) {
    const altered = timingReport(); mutate(altered); assert.equal(evaluateTimings(altered, plan(), graph).status, 'INCOMPLETE');
  }
});

test('cache-off, missing context proofs and unobserved external denial cannot pass as cache-enabled timings', () => {
  for (const mutate of [r => { delete r.cacheProofs; }, r => { r.cacheProofs = {}; }, r => { r.cacheProofs = null; }, r => { r.cacheProofs.pop(); }, r => { r.cacheProofs.push(r.cacheProofs[0]); },
    r => { r.cacheProofs[0].entries[1].transferSize = 1300; }, r => { r.cacheProofs[0].entries[2].decodedBodySize = 0; },
    r => { r.cacheProofs[0].entries[0].transferSize = Infinity; },
    r => { r.cacheProofs[0].proxyLocalConnections = 0; }, r => { r.cacheProofs[0].external.proxyDenied = false; },
    r => { r.cacheProofs[0].external.rejected = false; }, r => { r.cacheProofs[0].external.url = 'https://example.com/blocked'; },
    r => { r.cacheProofs[0].start = 1; }, r => { r.cacheProofs[0].origin = 'https://127.0.0.1:9999'; },
    r => { delete r.environment.networkGuard; }]) {
    const altered = timingReport(); mutate(altered); assert.equal(evaluateTimings(altered, plan(), graph).status, 'INCOMPLETE');
  }
});

test('wrong functional outcome and owner latency fail independently of informational targets', () => {
  const wrong = timingReport(); wrong.samples[0].correctnessStatus = 'FAIL'; wrong.samples[0].evidence.correct = false;
  assert.equal(evaluateTimings(wrong, plan(), graph).status, 'FAIL');
  const slow = timingReport(), sample = slow.samples.find(sample => sample.journeyId === 'menu-switch-feed');
  sample.value = 1200; sample.evidence.end = sample.evidence.start + 1200; sample.status = 'FAIL';
  assert.equal(evaluateTimings(slow, plan(), graph).status, 'FAIL');
  const informational = timingReport(), info = informational.samples.find(sample => sample.journeyId === 'menu-search');
  info.value = 1200; info.evidence.end = info.evidence.start + 1200;
  const result = evaluateTimings(informational, plan(), graph); assert.equal(result.status, 'PASS');
  assert.ok(result.rows.some(row => row.status === 'OBSERVED_ABOVE_TARGET'));
});

test('collector preserves missing, duplicate and foreign receipts instead of hiding them', () => {
  const p = plan(), records = p.selectedChecks.map(id => ({ receipt: receipt(graph.checks.find(check => check.id === id)), verifyArtifact: () => true }));
  const full = collectReport(p, graph, records, timingReport()); assert.equal(full.status, 'PASS');
  assert.ok(full.checks.some(check => check.status === 'NOT_RUN')); assert.ok(full.timingCoverageGaps.length > 0);
  for (const id of ['ios-route-webkit', 'generated-runtime-contracts', 'lazy-images-browser']) {
    const check = full.checks.find(check => check.id === id);
    assert.equal(check.status, 'NOT_RUN'); assert.equal(check.selected, false);
  }
  assert.equal(collectReport(p, graph, records.slice(1), timingReport()).status, 'INCOMPLETE');
  assert.equal(collectReport(p, graph, [...records, records[0]], timingReport()).status, 'INCOMPLETE');
  const foreign = { receipt: { ...records[0].receipt, checkId: 'unknown' } };
  assert.equal(collectReport(p, graph, [...records, foreign], timingReport()).status, 'INCOMPLETE');
  assert.equal(collectReport(p, graph, records, null).status, 'INCOMPLETE');
});

function artifactFixture() {
  const root = mkdtempSync(join(tmpdir(), 'robys-receipt-'));
  const base = join(root, 'receipt'), outside = join(root, 'outside');
  mkdirSync(base); mkdirSync(outside);
  const bytes = Buffer.from('completed command evidence\n');
  writeFileSync(join(base, 'check.log'), bytes); writeFileSync(join(outside, 'check.log'), bytes);
  const artifact = { path: 'check.log', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  return { root, base, outside, artifact, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
test('artifact bytes are verified from an opened regular file and descriptors close on success or failure', { skip: process.platform !== 'linux' }, () => {
  const f = artifactFixture();
  try {
    const descriptors = readdirSync('/proc/self/fd').length;
    assert.equal(checkedArtifact(f.base, f.artifact), true);
    assert.equal(checkedArtifact(f.base, { ...f.artifact, sha256: '0'.repeat(64) }), false);
    assert.equal(checkedArtifact(f.base, { ...f.artifact, bytes: f.artifact.bytes + 1 }), false);
    assert.equal(checkedArtifact(f.base, { ...f.artifact, path: 'missing.log' }), false);
    assert.equal(readdirSync('/proc/self/fd').length, descriptors, 'Every opened descriptor must close in finally');
  } finally { f.cleanup(); }
});
test('artifact leaf symlinks are refused even when their contents match', { skip: process.platform !== 'linux' }, () => {
  const f = artifactFixture();
  try {
    symlinkSync(join(f.base, 'check.log'), join(f.base, 'linked.log'));
    assert.equal(checkedArtifact(f.base, { ...f.artifact, path: 'linked.log' }), false);
  } finally { f.cleanup(); }
});
test('an ancestor symlink cannot redirect an artifact read outside its receipt directory', { skip: process.platform !== 'linux' }, () => {
  const f = artifactFixture();
  try {
    symlinkSync(f.outside, join(f.base, 'redirected'));
    const descriptors = readdirSync('/proc/self/fd').length;
    assert.equal(checkedArtifact(f.base, { ...f.artifact, path: 'redirected/check.log' }), false);
    assert.equal(readdirSync('/proc/self/fd').length, descriptors, 'Containment rejection must close the opened file');
  } finally { f.cleanup(); }
});

test('receipt clock windows and monotonic durations reject future or inconsistent intervals', () => {
  const check = graph.checks.find(check => check.id === 'source-contracts');
  for (const fields of [
    { startedAt: '2099-01-01T00:00:00Z', finishedAt: '2099-01-01T02:00:00Z', durationMs: 1 },
    { startedAt: '2026-10-22T10:00:00Z', finishedAt: '2026-10-22T10:02:00Z', durationMs: 1 },
    { startedAt: '2026-10-22T09:00:00Z', finishedAt: '2026-10-22T09:00:01Z' },
    { durationMs: Infinity }, { finishedAt: '2026-10-22T09:59:59Z' }
  ]) assert.notEqual(verifyReceipt({ ...receipt(check), ...fields }, plan(), check).status, 'PASS');
  assert.equal(verifyReceipt(receipt(check), plan(), check).status, 'PASS');
  assert.notEqual(verifyReceipt(receipt(check), { ...plan(), createdAt: 'invalid' }, check).status, 'PASS');
});

test('timing runs require bounded wall clocks and transition epochs inside their run', () => {
  for (const mutate of [
    r => { r.startedAt = '2099-01-01T00:00:00Z'; r.finishedAt = '2099-01-01T00:02:00Z'; },
    r => { r.finishedAt = r.startedAt; }, r => { r.startedAt = 'invalid'; },
    r => { r.samples[0].evidence.start = 1; r.samples[0].evidence.end = 101; },
    r => { r.samples[0].evidence.start = RUN_START + 180000; r.samples[0].evidence.end = RUN_START + 180100; }
  ]) {
    const changed = timingReport(); mutate(changed); assert.equal(evaluateTimings(changed, plan(), graph).status, 'INCOMPLETE');
  }
});

test('transition URLs must match the declared local HTTPS origin and the journey route', () => {
  for (const mutate of [
    r => { r.environment.origin = 'https://remote.example'; },
    r => { r.environment.origin = 'http://127.0.0.1:4321'; },
    r => { r.samples[0].evidence.url = 'https://wrong.invalid/menu-feed.html'; },
    r => { r.samples[0].evidence.url = `${ORIGIN}/menu.html`; },
    r => { r.samples.find(s => s.journeyId === 'product-open').evidence.url = `${ORIGIN}/menu-feed.html`; },
    r => { delete r.samples[0].evidence.url; }
  ]) {
    const changed = timingReport(); mutate(changed); assert.equal(evaluateTimings(changed, plan(), graph).status, 'INCOMPLETE');
  }
  assert.equal(evaluateTimings(timingReport(), plan(), graph).status, 'PASS');
});

test('Taste Memory, My Feed, visual basket, cashier and brand additions have explicit causal owners', () => {
  const ownership = {
    "cashier-visual.css": [
      "ticket-qr"
    ],
    "cashier-visual.js": [
      "ticket-qr"
    ],
    "docs/taste-memory-release-qa.md": [
      "feed-social"
    ],
    "my-feed-entry.js": [
      "feed-social"
    ],
    "my-feed.css": [
      "feed-social"
    ],
    "my-feed.js": [
      "feed-social"
    ],
    "src/my-feed-policy.js": [
      "feed-social"
    ],
    "scripts/test-my-feed.mjs": [
      "feed-social"
    ],
    "taste-memory-policy.js": [
      "feed-social",
      "order-ui"
    ],
    "taste-memory.css": [
      "feed-social"
    ],
    "taste-memory.js": [
      "feed-social"
    ],
    "scripts/test-taste-memory.mjs": [
      "feed-social"
    ],
    "taste-cart-entry.js": [
      "order-ui"
    ],
    "taste-cart-policy.js": [
      "order-ui"
    ],
    "taste-cart.css": [
      "order-ui"
    ],
    "taste-cart.js": [
      "order-ui"
    ],
    "scripts/test-taste-cart.mjs": [
      "order-ui"
    ],
    "scripts/test-brand-wordmark.mjs": [
      "media",
      "shared-styles"
    ],
    "scripts/verify-brand-identity-assets.mjs": [
      "media",
      "shared-styles"
    ]
  };
  for (const [path, owners] of Object.entries(ownership)) {
    const result = impactPlan(graph, [path]);
    assert.deepEqual([...result.directComponents].sort(), owners, path);
    assert.deepEqual(result.unmappedPaths, [], path);
    assert.ok(result.selectedChecks.includes('source-contracts'), path);
    if (owners.includes('feed-social')) {
      assert.ok(result.selectedChecks.includes('menu-feed-browser'), path);
      assert.ok(result.impactedJourneys.includes('feed-likes-views'), path);
    }
    if (owners.includes('order-ui')) {
      assert.ok(result.impactedJourneys.includes('cart-edit-remove'), path);
    }
    if (owners.includes('ticket-qr')) {
      assert.ok(result.impactedJourneys.includes('cashier-static-ticket'), path);
      assert.ok(result.selectedChecks.includes('counter-contracts'), path);
    }
  }
  // Do not silently accept unregistered siblings when a new feature is added.
  for (const path of ['taste-memory-unregistered.js', 'my-feed-unregistered.js',
    'taste-cart-unregistered.js', 'cashier-visual-unregistered.js']) {
    assert.deepEqual(impactPlan(graph, [path]).unmappedPaths, [path]);
  }
});

test('versioned and minified home QA source remains owned by both home and QA contracts', () => {
  const result = impactPlan(graph, ['src/qa.js']);
  assert.deepEqual(result.unmappedPaths, []);
  assert(result.directComponents.includes('home'));
  assert(result.directComponents.includes('qa-registry'));
  assert(result.selectedChecks.includes('source-contracts'));
  assert.deepEqual(impactPlan(graph, ['src/qa-unregistered.js']).unmappedPaths, ['src/qa-unregistered.js']);
});
