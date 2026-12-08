const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('../scripts/build-workflows.cjs');
const drafts = build();
function executeCode(node, items) {
  return vm.runInNewContext(`(function() { ${node.parameters.jsCode}\n })()`, {
    $input: { all: () => items, first: () => items[0] }
  }, { timeout: 3000 });
}
test('JSON exportados reproducibles y sin nodos externos ni credenciales', () => {
  const allowed = ['code', 'set', 'manualTrigger', 'executeWorkflow', 'executeWorkflowTrigger'];
  for (const [file, workflow] of Object.entries(drafts)) {
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'workflows', file), 'utf8')), workflow);
    for (const node of workflow.nodes) {
      assert.ok(allowed.includes(node.type.replace('n8n-nodes-base.', '')));
      assert.equal(node.credentials, undefined);
    }
    assert.notEqual(workflow.active, true);
  }
});
test('Cadena de Code nodes procesa los tres escenarios sin mezclar items', () => {
  const manual = drafts['prueba-manual.json'], sub = drafts['disponibilidad-simulada.json'];
  assert.equal(manual.nodes[3].parameters.source, 'parameter');
  assert.deepEqual(JSON.parse(manual.nodes[3].parameters.workflowJson), sub);
  let items = [{ json: JSON.parse(manual.nodes[1].parameters.jsonOutput) }];
  items = executeCode(manual.nodes[2], items);
  assert.equal(items.length, 3);
  for (const node of sub.nodes.slice(1)) items = executeCode(node, items);
  items = executeCode(manual.nodes[4], items);
  assert.deepEqual(Array.from(items, item => item.json.verification.slots), [11, 12, 6]);
  assert.ok(items.every(item => item.json.verification.passed === true));
  assert.deepEqual(Array.from(items, item => item.pairedItem.item), [0, 1, 2]);
});
test('Comparación detecta resultados incorrectos', () => {
  const manual = drafts['prueba-manual.json'], sub = drafts['disponibilidad-simulada.json'];
  let items = executeCode(manual.nodes[2], [{ json: JSON.parse(manual.nodes[1].parameters.jsonOutput) }]);
  for (const node of sub.nodes.slice(1)) items = executeCode(node, items);
  items[0].json.result.slots.pop();
  assert.throws(() => executeCode(manual.nodes[4], items), /no coincide/);
});
