import fs from 'fs';
import path from 'path';

export type SecurityCategoryId =
  | 'secrets'
  | 'input_handling'
  | 'auth_patterns'
  | 'database_queries'
  | 'user_content'
  | 'sensitive_exposure'
  | 'security_controls';

export type SecuritySeverity = 'critical' | 'high' | 'medium' | 'low';

export interface SecurityFinding {
  id: string;
  ruleId: string;
  category: SecurityCategoryId;
  severity: SecuritySeverity;
  title: string;
  description: string;
  file: string;
  line: number;
  snippet: string;
  recommendation: string;
}

export interface SecurityCategorySummary {
  id: SecurityCategoryId;
  label: string;
  description: string;
  checksExecuted: number;
  count: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  status: 'pass' | 'review' | 'fail';
}

export interface StaticSecurityReport {
  scannedAt: string;
  durationMs: number;
  filesScanned: number;
  totalFindings: number;
  score: number;
  countsBySeverity: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  categories: SecurityCategorySummary[];
  findings: SecurityFinding[];
}

interface PatternRule {
  ruleId: string;
  category: SecurityCategoryId;
  severity: SecuritySeverity;
  title: string;
  description: string;
  recommendation: string;
  regex: RegExp;
  fileFilter?: (relPath: string) => boolean;
  lineSkip?: (line: string, relPath: string) => boolean;
  maskMatch?: boolean;
}

export const SECURITY_CATEGORIES: Array<{
  id: SecurityCategoryId;
  label: string;
  description: string;
}> = [
  {
    id: 'secrets',
    label: 'Hardcoded API Keys & Credentials',
    description: 'Detects embedded API keys, private keys, tokens, and hardcoded passwords or secrets.',
  },
  {
    id: 'input_handling',
    label: 'Unsafe Input Handling',
    description: 'Flags dynamic code evaluation, command execution, path traversal, and unsafe object keys.',
  },
  {
    id: 'auth_patterns',
    label: 'Insecure Authentication Patterns',
    description: 'Identifies weak hashing, predictable random tokens, non-constant-time checks, and role trust.',
  },
  {
    id: 'database_queries',
    label: 'Potentially Unsafe Database Queries',
    description: 'Detects SQL/NoSQL interpolation and overly permissive Firestore security rules.',
  },
  {
    id: 'user_content',
    label: 'Insecure User-Generated Content',
    description: 'Flags raw HTML sinks, unescaped XML/CDATA output, javascript: links, and unsafe popups.',
  },
  {
    id: 'sensitive_exposure',
    label: 'Exposed Sensitive Information',
    description: 'Detects secret logging, client-side private env reads, stack traces, and world-readable files.',
  },
  {
    id: 'security_controls',
    label: 'Missing Security Controls',
    description: 'Verifies baseline HTTP headers, rate limiting, webhook verification, and default-deny rules.',
  },
];

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.aistudio',
  '.firebase',
  'coverage',
  'assets',
]);

const IGNORED_FILES = new Set([
  'bun.lock',
  'package-lock.json',
  'yarn.lock',
  'securityAnalyzer.ts',
  'security-scan.ts',
  'StaticSecurityPanel.tsx',
  'firestore.rules.test.ts',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.rules',
  '.html',
]);

const MAX_FILES = 400;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_FINDINGS = 250;

function isCommentLine(trimmed: string): boolean {
  return (
    trimmed.startsWith('//') ||
    trimmed.startsWith('*') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('<!--')
  );
}

function isPlaceholderValue(line: string): boolean {
  return /(example|placeholder|your[_-]|xxx+|changeme|dummy|sample|process\.env|import\.meta\.env|mask|redact|\*{3,}|•{2,})/i.test(
    line
  );
}

function maskSensitiveSnippet(raw: string): string {
  const cleaned = raw.trim().slice(0, 160);
  // Mask potential API keys, bearer tokens, or quoted secret literals
  return cleaned
    .replace(/AIza[0-9A-Za-z\-_]{10,}/g, (m) => `${m.slice(0, 6)}••••••••${m.slice(-3)}`)
    .replace(/sk_(?:live|test)_[0-9A-Za-z]{8,}/g, (m) => `${m.slice(0, 8)}••••••••${m.slice(-3)}`)
    .replace(/AKIA[0-9A-Z]{8,}/g, (m) => `${m.slice(0, 6)}••••••••`)
    .replace(/ghp_[0-9A-Za-z]{8,}/g, (m) => `${m.slice(0, 6)}••••••••`)
    .replace(/xox[baprs]-[0-9A-Za-z-]{8,}/g, (m) => `${m.slice(0, 6)}••••••••`)
    .replace(/((?:password|secret|api[_-]?key|token|client[_-]?secret)\s*[:=]\s*['"`])([^'"`]{4,})(['"`])/gi, '$1••••••••$3');
}

const PATTERN_RULES: PatternRule[] = [
  // 1. Hardcoded API keys and credentials
  {
    ruleId: 'SEC-SECRET-001',
    category: 'secrets',
    severity: 'critical',
    title: 'Hardcoded Google / Gemini API key',
    description: 'A literal Google-style API key was found in source code.',
    recommendation: 'Move the key to server-side environment secrets (process.env.GEMINI_API_KEY) and rotate it.',
    regex: /\bAIza[0-9A-Za-z\-_]{35}\b/,
    maskMatch: true,
    lineSkip: (line) => isPlaceholderValue(line),
  },
  {
    ruleId: 'SEC-SECRET-002',
    category: 'secrets',
    severity: 'critical',
    title: 'Hardcoded Stripe secret key',
    description: 'A Stripe secret API key appears directly in source code.',
    recommendation: 'Store STRIPE_SECRET_KEY only in server environment secrets and rotate the exposed key.',
    regex: /\bsk_(?:live|test)_[0-9A-Za-z]{16,}\b/,
    maskMatch: true,
    lineSkip: (line) => isPlaceholderValue(line),
  },
  {
    ruleId: 'SEC-SECRET-003',
    category: 'secrets',
    severity: 'critical',
    title: 'Hardcoded cloud or VCS access token',
    description: 'An AWS access key, GitHub token, or Slack token literal was detected.',
    recommendation: 'Remove the token from source control, inject via secrets, and revoke the exposed credential.',
    regex: /\b(?:AKIA[0-9A-Z]{16}|ghp_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{30,}|xox[baprs]-[0-9A-Za-z\-]{20,})\b/,
    maskMatch: true,
  },
  {
    ruleId: 'SEC-SECRET-004',
    category: 'secrets',
    severity: 'critical',
    title: 'Embedded private key material',
    description: 'A PEM-formatted private key header was detected inside a source file.',
    recommendation: 'Never commit private keys. Load certificates from secure secret storage at runtime.',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/,
    maskMatch: true,
  },
  {
    ruleId: 'SEC-SECRET-005',
    category: 'secrets',
    severity: 'high',
    title: 'Possible hardcoded credential literal',
    description: 'A variable named like a password, secret, or API key is assigned a non-empty string literal.',
    recommendation: 'Read credentials from process.env on the server instead of embedding literal values.',
    regex: /\b(?:apiKey|api_key|secretKey|clientSecret|smtpPass|dbPassword|adminPassword|jwtSecret)\s*[:=]\s*['"`][A-Za-z0-9!@#$%^&*_\-+=]{8,}['"`]/i,
    maskMatch: true,
    lineSkip: (line, rel) =>
      isPlaceholderValue(line) ||
      rel.includes('firebase-applet-config') ||
      /['"`](?:configured|pending|redacted|missing|unconfigured)['"`]/i.test(line),
  },

  // 2. Unsafe input handling
  {
    ruleId: 'SEC-INPUT-001',
    category: 'input_handling',
    severity: 'critical',
    title: 'Dynamic code execution via eval or Function constructor',
    description: 'Using eval() or new Function() allows arbitrary code execution if input reaches the sink.',
    recommendation: 'Replace dynamic code evaluation with structured parsing or explicit allowlisted logic.',
    regex: /\b(?:eval\s*\(|new\s+Function\s*\()/,
  },
  {
    ruleId: 'SEC-INPUT-002',
    category: 'input_handling',
    severity: 'critical',
    title: 'Shell / OS command execution detected',
    description: 'Invoking child_process commands can lead to command injection when user input is passed.',
    recommendation: 'Avoid shell execution or pass strictly validated static argument arrays with shell: false.',
    regex: /\b(?:child_process|execSync\s*\(|spawnSync\s*\(|execFile\s*\()/,
  },
  {
    ruleId: 'SEC-INPUT-003',
    category: 'input_handling',
    severity: 'high',
    title: 'String argument passed to setTimeout / setInterval',
    description: 'Passing a string to timers behaves like eval() and can execute injected script text.',
    recommendation: 'Always pass a function reference to setTimeout or setInterval.',
    regex: /\b(?:setTimeout|setInterval)\s*\(\s*['"`]/,
  },
  {
    ruleId: 'SEC-INPUT-004',
    category: 'input_handling',
    severity: 'high',
    title: 'Unvalidated redirect target from request input',
    description: 'Redirecting directly to req.query or req.body values enables open-redirect attacks.',
    recommendation: 'Validate redirect targets against an allowlist of same-origin paths or trusted hosts.',
    regex: /res\.redirect\s*\([^)]*req\.(?:query|body|params)/,
  },
  {
    ruleId: 'SEC-INPUT-005',
    category: 'input_handling',
    severity: 'high',
    title: 'Potential path traversal from request input',
    description: 'File paths constructed directly from request fields may allow reading arbitrary files.',
    recommendation: 'Use fixed root directories, validate IDs against strict regexes, and confirm resolved paths stay inside root.',
    regex: /(?:path\.join|path\.resolve|fs\.readFile|fs\.writeFile|res\.sendFile)\s*\([^)]*req\.(?:query|body|params)/,
  },
  {
    ruleId: 'SEC-INPUT-006',
    category: 'input_handling',
    severity: 'medium',
    title: 'Dynamic RegExp constructed from request input',
    description: 'Compiling unescaped user input into a RegExp can cause catastrophic backtracking (ReDoS).',
    recommendation: 'Escape special regex characters or use simple string matching (.includes/.startsWith).',
    regex: /new\s+RegExp\s*\([^)]*req\.(?:query|body|params)/,
  },
  {
    ruleId: 'SEC-INPUT-007',
    category: 'input_handling',
    severity: 'medium',
    title: 'Express JSON parser without explicit size limit',
    description: 'Unbounded request payloads can expose the server to memory-exhaustion denial of service.',
    recommendation: 'Configure express.json({ limit: "2mb" }) or smaller based on endpoint requirements.',
    regex: /express\.json\s*\(\s*\)/,
    fileFilter: (rel) => rel === 'server.ts' || rel.endsWith('.ts') || rel.endsWith('.js'),
  },

  // 3. Insecure authentication patterns
  {
    ruleId: 'SEC-AUTH-001',
    category: 'auth_patterns',
    severity: 'high',
    title: 'Weak cryptographic hash algorithm (MD5 or SHA-1)',
    description: 'MD5 and SHA-1 are collision-prone and unsuitable for passwords or security signatures.',
    recommendation: 'Use scrypt/Argon2 for passwords and SHA-256 or HMAC-SHA256 for tokens and signatures.',
    regex: /createHash\s*\(\s*['"`](?:md5|sha1)['"`]\s*\)/i,
  },
  {
    ruleId: 'SEC-AUTH-002',
    category: 'auth_patterns',
    severity: 'high',
    title: 'Predictable Math.random() used for security value',
    description: 'Math.random() is not cryptographically secure for tokens, passwords, OTP codes, or secrets.',
    recommendation: 'Use crypto.randomBytes() or crypto.randomInt() on the server (or crypto.getRandomValues in browser).',
    regex: /\b(?:token|otp|password|secret|nonce|session|salt|authCode|inviteCode|resetCode|verifyCode|verificationCode|activationCode)\b[^;\n]{0,40}Math\.random\s*\(/i,
  },
  {
    ruleId: 'SEC-AUTH-003',
    category: 'auth_patterns',
    severity: 'high',
    title: 'JWT verification disabled or "none" algorithm',
    description: 'Accepting unsigned JWTs or decoding without signature verification allows forged identities.',
    recommendation: 'Always verify JWT signatures with an explicit algorithm allowlist.',
    regex: /algorithms\s*:\s*\[[^\]]*['"`]none['"`]|jwt\.decode\s*\(/i,
  },
  {
    ruleId: 'SEC-AUTH-004',
    category: 'auth_patterns',
    severity: 'high',
    title: 'Password stored in browser Web Storage',
    description: 'Saving plaintext passwords in localStorage or sessionStorage exposes credentials to scripts.',
    recommendation: 'Keep credentials strictly server-side hashed with scrypt and store only non-sensitive UI state locally.',
    regex: /(?:localStorage|sessionStorage)\.setItem\s*\([^)]*(?:password|passwd|secret)/i,
  },
  {
    ruleId: 'SEC-AUTH-005',
    category: 'auth_patterns',
    severity: 'medium',
    title: 'Loose equality (==) on security token or signature check',
    description: 'Comparing secrets or hashes with == / === can leak timing information.',
    recommendation: 'Use crypto.timingSafeEqual() when comparing password hashes, HMACs, or verification tokens.',
    regex: /(?:signature|hmac|expectedHash|codeHash|tokenHash)\s*===?\s*(?!['"`]{2}|null|undefined)/,
    lineSkip: (line) => line.includes('timingSafe'),
  },

  // 4. Potentially unsafe database queries
  {
    ruleId: 'SEC-DB-001',
    category: 'database_queries',
    severity: 'critical',
    title: 'Interpolated SQL query string',
    description: 'Building SQL statements with template interpolation risks SQL injection.',
    recommendation: 'Use parameterized queries or a query builder/ORM with bound parameters.',
    regex: /`[^`]*(?:SELECT\s+(?:\*|[a-zA-Z0-9_.,\s]+)\s+FROM|INSERT\s+INTO|UPDATE\s+[a-zA-Z0-9_]+\s+SET|DELETE\s+FROM)\b[^`]*\$\{/i,
  },
  {
    ruleId: 'SEC-DB-002',
    category: 'database_queries',
    severity: 'high',
    title: 'Unsafe MongoDB $where operator',
    description: 'The $where operator evaluates JavaScript on the database server and enables injection.',
    recommendation: 'Replace $where with structured query predicates.',
    regex: /['"`]\$where['"`]\s*:/,
  },
  {
    ruleId: 'SEC-DB-003',
    category: 'database_queries',
    severity: 'critical',
    title: 'Overly permissive Firestore rule (allow if true)',
    description: 'An unrestricted allow rule permits anyone on the internet to read or write documents.',
    recommendation: 'Require authenticated, role-scoped, and tenant-scoped checks on every Firestore rule.',
    regex: /allow\s+(?:read|write|create|update|delete|get|list)(?:\s*,\s*(?:read|write|create|update|delete|get|list))*\s*:\s*if\s+true\s*;/,
    fileFilter: (rel) => rel.endsWith('.rules'),
  },
  {
    ruleId: 'SEC-DB-004',
    category: 'database_queries',
    severity: 'high',
    title: 'Firestore rule grants access without role/owner check',
    description: 'Checking only request.auth != null on mutations may allow cross-user or cross-tenant modification.',
    recommendation: 'Verify document ownership, tenant membership (universityId), and schema field allowlists.',
    regex: /allow\s+(?:write|create|update|delete)\s*:\s*if\s+request\.auth\s*!=\s*null\s*;/,
    fileFilter: (rel) => rel.endsWith('.rules'),
  },

  // 5. Insecure use of user-generated content
  {
    ruleId: 'SEC-UGC-001',
    category: 'user_content',
    severity: 'high',
    title: 'Raw HTML rendering sink (dangerouslySetInnerHTML)',
    description: 'Injecting raw HTML in React bypasses escaping and risks cross-site scripting (XSS).',
    recommendation: 'Render structured JSX elements instead, or sanitize HTML with a strict allowlist sanitizer first.',
    regex: /\bdangerouslySetInnerHTML\b/,
  },
  {
    ruleId: 'SEC-UGC-002',
    category: 'user_content',
    severity: 'high',
    title: 'Direct DOM HTML sink (innerHTML / outerHTML / document.write)',
    description: 'Assigning untrusted content to DOM HTML sinks executes embedded scripts.',
    recommendation: 'Use textContent or safe framework rendering bindings instead.',
    regex: /\.(?:innerHTML|outerHTML)\s*=|document\.write(?:ln)?\s*\(|insertAdjacentHTML\s*\(/,
  },
  {
    ruleId: 'SEC-UGC-003',
    category: 'user_content',
    severity: 'high',
    title: 'Unescaped dynamic content inside XML CDATA block',
    description: 'Raw values inside CDATA can contain HTML scripts or ]]> terminators that break XML parsing.',
    recommendation: 'Escape HTML entities and neutralize ]]> using escapeHtmlInCdata() before embedding.',
    regex: /<!\[CDATA\[[^\]]*\$\{(?!\s*(?:escapeHtmlInCdata|escapeXml)\()/,
  },
  {
    ruleId: 'SEC-UGC-004',
    category: 'user_content',
    severity: 'medium',
    title: 'Potential javascript: URI or wildcard postMessage',
    description: 'javascript: URLs execute script on click, and wildcard postMessage targets leak data to any frame.',
    recommendation: 'Allow only http:/https: URLs and specify an explicit target origin in postMessage().',
    regex: /(?:href|src)\s*=\s*['"`]\s*javascript:|postMessage\s*\([^,]+,\s*['"`]\*['"`]\s*\)/i,
  },
  {
    ruleId: 'SEC-UGC-005',
    category: 'user_content',
    severity: 'medium',
    title: 'Avoid window.open / alert / confirm in iframe apps',
    description: 'Popups and native dialogs can be blocked or spoofed inside embedded preview frames.',
    recommendation: 'Use in-app accessible modal dialogs or safe anchor links with rel="noopener noreferrer".',
    regex: /\bwindow\.(?:open|alert|confirm|prompt)\s*\(/,
  },

  // 6. Exposed sensitive information
  {
    ruleId: 'SEC-EXP-001',
    category: 'sensitive_exposure',
    severity: 'high',
    title: 'Server secret env var referenced in client code',
    description: 'Non-VITE_ environment variables must never be accessed inside browser-bundled code.',
    recommendation: 'Proxy secret-dependent calls through a backend /api/* route on server.ts.',
    regex: /process\.env\.(?!NODE_ENV)[A-Z0-9_]+/,
    fileFilter: (rel) => rel.startsWith('src/'),
  },
  {
    ruleId: 'SEC-EXP-002',
    category: 'sensitive_exposure',
    severity: 'medium',
    title: 'Possible secret or password written to console logs',
    description: 'Logging tokens, passwords, or auth headers can expose sensitive data in server or browser logs.',
    recommendation: 'Redact or omit sensitive fields before emitting operational logs.',
    regex: /console\.(?:log|info|warn|error)\s*\([^)]*(?:password|secret|apiKey|authorization|webhookUrl|initialPassword|verificationCode)/i,
  },
  {
    ruleId: 'SEC-EXP-003',
    category: 'sensitive_exposure',
    severity: 'medium',
    title: 'Stack trace returned directly in HTTP response',
    description: 'Returning error stack traces discloses internal file paths and implementation details.',
    recommendation: 'Return a generic error message to clients and keep detailed diagnostics server-side.',
    regex: /res\.(?:status\([^)]+\)\.)?(?:json|send)\s*\([^)]*\.stack\b/,
  },
  {
    ruleId: 'SEC-EXP-004',
    category: 'sensitive_exposure',
    severity: 'medium',
    title: 'Synchronous file write without restrictive permissions',
    description: 'Auth or device persistence files written with default permissions may be readable by other local users.',
    recommendation: 'Pass { encoding: "utf8", mode: 0o600 } when persisting session or credential metadata.',
    regex: /fs\.writeFileSync\s*\(\s*(?:AUTH_PERSIST_PATH|DEVICES_PERSIST_PATH)/,
    lineSkip: (line) => line.includes('0o600'),
  },
];

function collectWorkspaceFiles(rootDir: string): string[] {
  const results: string[] = [];

  function walk(currentDir: string) {
    if (results.length >= MAX_FILES) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (results.length >= MAX_FILES) break;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        walk(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (IGNORED_FILES.has(entry.name)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) continue;

      try {
        const stat = fs.statSync(fullPath);
        if (stat.size > MAX_FILE_BYTES) continue;
      } catch {
        continue;
      }

      results.push(fullPath);
    }
  }

  walk(rootDir);
  return results;
}

function runControlChecks(
  rootDir: string,
  addFinding: (f: Omit<SecurityFinding, 'id'>) => void
): number {
  let checks = 0;

  // Server baseline security controls
  const serverPath = path.join(rootDir, 'server.ts');
  if (fs.existsSync(serverPath)) {
    const serverSrc = fs.readFileSync(serverPath, 'utf8');

    const controlDefs: Array<{
      ruleId: string;
      severity: SecuritySeverity;
      title: string;
      description: string;
      recommendation: string;
      present: boolean;
    }> = [
      {
        ruleId: 'SEC-CTRL-001',
        severity: 'low',
        title: 'Missing app.disable("x-powered-by")',
        description: 'Express exposes its framework signature header by default.',
        recommendation: 'Call app.disable("x-powered-by") right after creating the Express app.',
        present: /app\.disable\(\s*['"`]x-powered-by['"`]\s*\)/.test(serverSrc),
      },
      {
        ruleId: 'SEC-CTRL-002',
        severity: 'medium',
        title: 'Missing X-Content-Type-Options: nosniff header',
        description: 'Without nosniff, browsers may MIME-sniff responses and execute unintended content.',
        recommendation: 'Set res.setHeader("X-Content-Type-Options", "nosniff") in global middleware.',
        present: /X-Content-Type-Options['"`]\s*,\s*['"`]nosniff['"`]/i.test(serverSrc),
      },
      {
        ruleId: 'SEC-CTRL-003',
        severity: 'low',
        title: 'Missing Referrer-Policy header',
        description: 'Full URLs (including query parameters) may leak in Referer headers across origins.',
        recommendation: 'Set res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin").',
        present: /Referrer-Policy/i.test(serverSrc),
      },
      {
        ruleId: 'SEC-CTRL-004',
        severity: 'medium',
        title: 'Missing rate limiting controls',
        description: 'Sensitive auth, email, and submission endpoints need rate limiting to prevent abuse.',
        recommendation: 'Enforce checkRateLimit / checkActionRateLimit on auth, email, and public intake routes.',
        present: /checkRateLimit|checkActionRateLimit/.test(serverSrc),
      },
      {
        ruleId: 'SEC-CTRL-005',
        severity: 'high',
        title: 'Missing raw-body Stripe webhook verification',
        description: 'Webhook signature checks fail or weaken without raw request body verification.',
        recommendation: 'Register Stripe webhooks with express.raw({ type: "application/json" }) and verify signatures.',
        present: /express\.raw\(\s*\{\s*type:\s*['"`]application\/json['"`]\s*\}\s*\)/.test(serverSrc) &&
          /constructEvent/.test(serverSrc),
      },
      {
        ruleId: 'SEC-CTRL-006',
        severity: 'medium',
        title: 'Missing CRLF header-injection sanitization for email',
        description: 'Email subjects and headers should strip CR/LF characters before dispatch.',
        recommendation: 'Strip /[\\r\\n]+/ from recipient, subject, and display name before calling SMTP or relay.',
        present: /stripCrLf/.test(serverSrc),
      },
      {
        ruleId: 'SEC-CTRL-007',
        severity: 'low',
        title: 'Missing JSON 404 catch-all for /api/*',
        description: 'Unknown API routes may accidentally serve the SPA HTML page instead of JSON 404.',
        recommendation: 'Add app.all("/api/*", (_req, res) => res.status(404).json(...)).',
        present: /app\.all\(\s*['"`]\/api\/\*['"`]/.test(serverSrc),
      },
      {
        ruleId: 'SEC-CTRL-008',
        severity: 'medium',
        title: 'Missing Permissions-Policy header',
        description: 'Restricting unused browser capabilities reduces attack surface from embedded content.',
        recommendation: 'Set res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()").',
        present: /Permissions-Policy/i.test(serverSrc),
      },
    ];

    for (const c of controlDefs) {
      checks += 1;
      if (!c.present) {
        addFinding({
          ruleId: c.ruleId,
          category: 'security_controls',
          severity: c.severity,
          title: c.title,
          description: c.description,
          file: 'server.ts',
          line: 1,
          snippet: '(missing control)',
          recommendation: c.recommendation,
        });
      }
    }
  }

  // Firestore default-deny safety net check
  const rulesPath = path.join(rootDir, 'firestore.rules');
  if (fs.existsSync(rulesPath)) {
    const rulesSrc = fs.readFileSync(rulesPath, 'utf8');
    checks += 1;
    if (!/match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/.test(rulesSrc)) {
      addFinding({
        ruleId: 'SEC-CTRL-009',
        category: 'security_controls',
        severity: 'high',
        title: 'Missing global default-deny safety net in firestore.rules',
        description: 'Without a default-deny wildcard rule, future unmapped paths may lack explicit protection.',
        file: 'firestore.rules',
        line: 1,
        snippet: '(missing match /{document=**} { allow read, write: if false; })',
        recommendation: 'Add a top-level match /{document=**} { allow read, write: if false; } rule.',
      });
    }
  }

  // Check that local .env files with secrets are excluded via .gitignore
  const envPath = path.join(rootDir, '.env');
  const gitignorePath = path.join(rootDir, '.gitignore');
  checks += 1;
  if (fs.existsSync(envPath)) {
    const envSrc = fs.readFileSync(envPath, 'utf8');
    const hasSecretVal = /^[A-Z0-9_]*(?:KEY|SECRET|PASS|TOKEN)[A-Z0-9_]*\s*=\s*.+/m.test(envSrc);
    const gitignoreSrc = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf8') : '';
    const envIgnored = /^\s*\.env\s*$/m.test(gitignoreSrc) || /^\s*\.env\*\s*$/m.test(gitignoreSrc);
    if (hasSecretVal && !envIgnored) {
      addFinding({
        ruleId: 'SEC-CTRL-010',
        category: 'security_controls',
        severity: 'critical',
        title: 'Unignored .env file contains secret assignments',
        description: 'A .env file with populated credential keys is not excluded in .gitignore.',
        recommendation: 'Add .env to .gitignore immediately and rotate any committed credentials.',
        file: '.env',
        line: 1,
        snippet: '(credential key detected — values omitted)',
      });
    }
  }

  return checks;
}

export function runStaticSecurityAnalysis(rootDir = process.cwd()): StaticSecurityReport {
  const startedAt = Date.now();
  const files = collectWorkspaceFiles(rootDir);
  const findings: SecurityFinding[] = [];
  const countsByCategory: Record<SecurityCategoryId, number> = {
    secrets: 0,
    input_handling: 0,
    auth_patterns: 0,
    database_queries: 0,
    user_content: 0,
    sensitive_exposure: 0,
    security_controls: 0,
  };

  const addFinding = (item: Omit<SecurityFinding, 'id'>) => {
    if (findings.length >= MAX_FINDINGS) return;
    const id = `${item.ruleId}-${findings.length + 1}`;
    findings.push({ ...item, id });
    countsByCategory[item.category] += 1;
  };

  for (const absPath of files) {
    const relPath = path.relative(rootDir, absPath).split(path.sep).join('/');
    let content: string;
    try {
      content = fs.readFileSync(absPath, 'utf8');
    } catch {
      continue;
    }

    const lines = content.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      const trimmed = line.trim();
      if (!trimmed || isCommentLine(trimmed)) continue;

      for (const rule of PATTERN_RULES) {
        if (rule.fileFilter && !rule.fileFilter(relPath)) continue;
        if (!rule.regex.test(line)) continue;
        if (rule.lineSkip && rule.lineSkip(line, relPath)) continue;

        addFinding({
          ruleId: rule.ruleId,
          category: rule.category,
          severity: rule.severity,
          title: rule.title,
          description: rule.description,
          file: relPath,
          line: idx + 1,
          snippet: rule.maskMatch ? maskSensitiveSnippet(line) : trimmed.slice(0, 160),
          recommendation: rule.recommendation,
        });
      }
    }
  }

  const controlChecksExecuted = runControlChecks(rootDir, addFinding);

  const countsBySeverity = {
    critical: findings.filter((f) => f.severity === 'critical').length,
    high: findings.filter((f) => f.severity === 'high').length,
    medium: findings.filter((f) => f.severity === 'medium').length,
    low: findings.filter((f) => f.severity === 'low').length,
  };

  const penalty =
    countsBySeverity.critical * 25 +
    countsBySeverity.high * 12 +
    countsBySeverity.medium * 5 +
    countsBySeverity.low * 2;
  const score = Math.max(0, Math.min(100, 100 - penalty));

  const ruleCountByCat: Record<SecurityCategoryId, number> = {
    secrets: PATTERN_RULES.filter((r) => r.category === 'secrets').length,
    input_handling: PATTERN_RULES.filter((r) => r.category === 'input_handling').length,
    auth_patterns: PATTERN_RULES.filter((r) => r.category === 'auth_patterns').length,
    database_queries: PATTERN_RULES.filter((r) => r.category === 'database_queries').length,
    user_content: PATTERN_RULES.filter((r) => r.category === 'user_content').length,
    sensitive_exposure: PATTERN_RULES.filter((r) => r.category === 'sensitive_exposure').length,
    security_controls: controlChecksExecuted,
  };

  const categories: SecurityCategorySummary[] = SECURITY_CATEGORIES.map((cat) => {
    const catFindings = findings.filter((f) => f.category === cat.id);
    const criticalCount = catFindings.filter((f) => f.severity === 'critical').length;
    const highCount = catFindings.filter((f) => f.severity === 'high').length;
    const mediumCount = catFindings.filter((f) => f.severity === 'medium').length;
    const lowCount = catFindings.filter((f) => f.severity === 'low').length;
    const status: 'pass' | 'review' | 'fail' =
      criticalCount > 0 || highCount > 0
        ? 'fail'
        : mediumCount > 0 || lowCount > 0
          ? 'review'
          : 'pass';

    return {
      ...cat,
      checksExecuted: ruleCountByCat[cat.id],
      count: catFindings.length,
      criticalCount,
      highCount,
      mediumCount,
      lowCount,
      status,
    };
  });

  const severityOrder: Record<SecuritySeverity, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
  };
  findings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity] || a.file.localeCompare(b.file));

  return {
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    filesScanned: files.length,
    totalFindings: findings.length,
    score,
    countsBySeverity,
    categories,
    findings,
  };
}
