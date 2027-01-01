// Input JSON consists of authorized reference and provider rows, dates and tour.
// No network calls or database writes. Nonzero exit unless full identity and
// same-publication equivalence are established.
import { readFile } from 'node:fs/promises';
import { auditRankingComparison } from '../src/rankingAudit.js';
try {
  const path = process.argv[2];
  if (!path) throw new Error('Usage: node scripts/audit-rankings.js <authorized-audit-input.json>');
  const result = auditRankingComparison(JSON.parse(await readFile(path, 'utf8')));
  console.log(JSON.stringify(result, null, 2));
  if (!result.fullyVerified) process.exitCode = 1;
} catch (error) {
  console.error('Ranking audit failed:', error.message);
  process.exitCode = 2;
}
