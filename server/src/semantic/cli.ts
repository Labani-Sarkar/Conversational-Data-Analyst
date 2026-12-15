import { openDb } from '../db/client.js';
import { seedIfEmpty } from '../db/seed/index.js';
import { createIntentEngine, createProvider, describeIntent, loadSemanticContext } from './index.js';

/** Usage: npm run intent -- "question" ["another question" ...] (uses an in-memory seeded DB). */
const questions = process.argv.slice(2);
if (questions.length === 0) {
  console.error('Usage: npm run intent -- "<question>" ["<question>" ...]');
  process.exit(2);
}

const db = openDb(':memory:');
seedIfEmpty(db);
const engine = createIntentEngine(createProvider('mock'), loadSemanticContext(db));

for (const question of questions) {
  const result = await engine.parse(question);
  console.log(`\n❯ ${question}`);
  if (result.kind === 'query') console.log(`  → ${describeIntent(result.intent, engine.context)}`);
  console.log(JSON.stringify(result, null, 2).replace(/^/gm, '  '));
}
db.close();
