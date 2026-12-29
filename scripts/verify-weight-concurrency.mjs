import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Run the production queue and compare logic against a deterministic in-memory inventory.
function load(path, globals = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, Response, Request, Headers, ...globals });
  return exports;
}

let stock = 800;
const writes = [];
const { SpoolWrites } = load('../worker/src/index.ts', {
  require: () => load('../src/printTasks.ts', { require: () => load('../src/consumption.ts') }),
  fetch: async (_url, { method, body }) => {
    if (!method) return Response.json({ hits: [{ id: 101, netWeight: stock }], total: 1 });
    assert.equal(method, 'PUT');
    const update = JSON.parse(body);
    writes.push(update);
    stock = update.netWeight;
    return Response.json({ ok: true });
  },
});
const writer = new SpoolWrites();
const put = (from, to) => writer.fetch(new Request('https://spool.internal/weight', {
  method: 'POST', headers: { 'X-Yuliang-Weight': String(from) },
  body: JSON.stringify({ session: { region: 'china' }, body: { id: 101, netWeight: to, filamentName: 'old' } }),
}));
const results = await Promise.all([put(800, 740), put(800, 760)]);
assert.deepEqual(results.map((r) => r.status), [200, 409]);
assert.deepEqual(writes, [{ id: 101, netWeight: 740 }]);
assert.equal((await put(740, 700)).status, 200);
assert.equal(stock, 700);

const consumption = load('../src/consumption.ts');
let ignoreWrite = false;
const api = {
  BambuApiError: class extends Error {},
  getSpools: async () => [{ id: 101, netWeight: stock }],
  updateSpool: async (_, spool, update) => {
    writes.push({ id: spool.id, ...update });
    if (!ignoreWrite) stock = update.netWeight;
  },
};
const modules = { './api': api, './consumption': consumption, './widgets/model': { sessionOwner: () => 'test' } };
const { saveSpoolWeight, UnverifiedWeightError } = load('../src/saveSpoolWeight.ts', {
  require: (name) => modules[name],
});
stock = 800;
writes.length = 0;
const save = (from, grams) => saveSpoolWeight({}, { id: 101, netWeight: from },
  consumption.validateConsumption(from, String(grams), '0'));
const concurrent = await Promise.allSettled([save(800, 60), save(800, 40)]);
assert.equal(concurrent[0].status, 'fulfilled');
assert.ok(concurrent[1].reason instanceof consumption.StockChangedError);
assert.deepEqual(writes, [{ id: 101, netWeight: 740 }]);
await save(740, 40);
assert.equal(stock, 700);
ignoreWrite = true;
await assert.rejects(save(700, 50), UnverifiedWeightError);
assert.equal(stock, 700);
console.log('WEIGHT_CONCURRENCY: PASS');
