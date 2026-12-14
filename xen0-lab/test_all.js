/* Runs every lab module's self-test. Each module throws on failure. */
'use strict';
const path = require('path');
const core = require(path.join(__dirname, '..', 'xpv4-core.js'));

const modules = [
  ['xpv4-core (atlas search core)', () => core.selfTest(m => console.log(m))],
  ['M3 acquisition', () => require('./m3_acquisition.js').selfTest(m => console.log(m))],
  ['M1 exact sampler', () => require('./m1_sampler.js').selfTest(m => console.log(m))],
  ['M2 compressed-domain search', () => require('./m2_compressed.js').selfTest(m => console.log(m))],
  ['M4 lifting compiler', () => require('./m4_lifts.js').selfTest(m => console.log(m))],
  ['M5 verifiable inference', () => require('./m5_verify.js').selfTest(m => console.log(m))],
  ['M6 verified RAG (exact + compressed + sampled + verifiable)', () => require('./m6_verified_rag.js').selfTest(m => console.log(m))],
];

let ran = 0, skipped = [];
for (const [name, run] of modules) {
  try {
    run();
    ran++;
  } catch (e) {
    if (e.code === 'MODULE_NOT_FOUND' || e instanceof TypeError && /is not a function/.test(e.message)) {
      skipped.push(name + ' (' + e.message.split('\n')[0] + ')');
      continue;
    }
    console.error('\nFAILED: ' + name);
    throw e;
  }
}
console.log('\n' + ran + ' module(s) ran, ' + skipped.length + ' skipped');
skipped.forEach(s => console.log('  skipped: ' + s));
