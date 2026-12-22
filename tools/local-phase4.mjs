import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localIntelligence} from '../local-intelligence.mjs';

const config=JSON.parse(readFileSync('settings.local.json','utf8'));
const model=localIntelligence(config.lmStudio);
const path='apps/demo/zeit.ts';
const result=await model.prepare({name:'Synthetisches Testprojekt'},{
 kind:'planung',candidates:[path,'apps/demo/anzeige.ts'],
 text:'Ergänze ausschließlich apps/demo/zeit.ts um eine Funktion zur Umrechnung von Minuten in Stunden. Ordne den Entwicklungsauftrag genau dieser Datei zu.',
});
assert.equal(result.model,'qwen3.5-4b');
assert.equal(result.category,'entwicklung');
assert.deepEqual(result.paths,[path]);
console.log('ACC_PHASE4_REAL_QWEN_PLAN_OK');
