import { runStaticSecurityAnalysis } from '../server/securityAnalyzer.js';

const report = runStaticSecurityAnalysis(process.cwd());

console.log(`\nStatic Security Analysis Complete (${report.durationMs}ms)`);
console.log(`Files scanned: ${report.filesScanned} | Posture Score: ${report.score}/100 | Total findings: ${report.totalFindings}`);
console.log(
  `Severity: Critical=${report.countsBySeverity.critical}, High=${report.countsBySeverity.high}, Medium=${report.countsBySeverity.medium}, Low=${report.countsBySeverity.low}\n`
);

for (const cat of report.categories) {
  const badge = cat.status === 'pass' ? '[PASS]' : cat.status === 'review' ? '[REVIEW]' : '[FAIL]';
  console.log(`${badge.padEnd(9)} ${cat.label} (${cat.count} findings across ${cat.checksExecuted} checks)`);
}

if (report.findings.length > 0) {
  console.log('\nFindings:');
  for (const f of report.findings) {
    console.log(`- [${f.severity.toUpperCase()}] ${f.ruleId} ${f.file}:${f.line} — ${f.title}`);
    console.log(`  Snippet: ${f.snippet}`);
    console.log(`  Fix: ${f.recommendation}`);
  }
}

if (report.countsBySeverity.critical > 0 || report.countsBySeverity.high > 0) {
  process.exit(1);
}
