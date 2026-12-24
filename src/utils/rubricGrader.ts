import type { QuestionItem } from '../types';

export type AnswerGradeBand = 'correct' | 'partial' | 'incorrect' | 'pending_review';

export interface QuestionGradingDetail {
  scoreRatio: number;
  status: 'graded' | 'pending_review';
  note: string;
  matchedKeywords?: string[];
  missingKeywords?: string[];
}

export interface ConceptualGradeResult {
  scoreRatio: number;
  awardedMarks: number;
  maxMarks: number;
  coveragePercent: number;
  band: AnswerGradeBand;
  status: 'graded' | 'pending_review';
  matchedKeywords: string[];
  missingKeywords: string[];
  note: string;
  isExactMatch: boolean;
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'am', 'do', 'does', 'did', 'done', 'have', 'has', 'had', 'having',
  'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must',
  'to', 'of', 'in', 'on', 'at', 'by', 'for', 'with', 'about', 'against',
  'between', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
  'from', 'up', 'down', 'out', 'off', 'over', 'under', 'again', 'further',
  'then', 'once', 'here', 'there', 'when', 'where', 'why', 'how', 'all', 'any',
  'both', 'each', 'few', 'more', 'most', 'other', 'some', 'such', 'no', 'nor',
  'only', 'own', 'same', 'so', 'than', 'too', 'very', 'just', 'also', 'even',
  'and', 'but', 'or', 'if', 'while', 'because', 'as', 'until', 'that', 'this',
  'these', 'those', 'it', 'its', 'they', 'them', 'their', 'we', 'our', 'you',
  'your', 'he', 'him', 'his', 'she', 'her', 'who', 'whom', 'which', 'what',
  'mean', 'means', 'meaning', 'within', 'using', 'used', 'use', 'make', 'makes',
  'often', 'always', 'never', 'well', 'such', 'like', 'briefly', 'describe',
  'explain', 'define', 'discuss', 'compare', 'difference', 'major', 'give',
  'example', 'examples', 'concept', 'question', 'answer', 'student', 'students',
  'system', 'systems', 'information', 'data', 'thing', 'things', 'way', 'ways',
  'need', 'needs', 'ensure', 'ensures', 'help', 'helps', 'keep', 'keeps',
  'create', 'creates', 'maintain', 'maintaining', 'provide', 'provides',
  'leading', 'lead', 'leads', 'end', 'two', 'one', 'primary', 'core', 'main',
  'really', 'actually', 'simply', 'basically', 'therefore', 'however', 'thus',
  'must', 'possible', 'not',
]);

const REFUSAL_PATTERNS: RegExp[] = [
  /^(?:i\s+)?(?:do\s*n['’]?t|don'?t)\s+know\b/i,
  /^idk\b/i,
  /^no\s+idea\b/i,
  /^not\s+sure\b/i,
  /^n\/a$/i,
  /^none$/i,
  /^skip$/i,
  /^pass$/i,
  /^nothing$/i,
  /^blank$/i,
  /^no\s+answer(?:\s+recorded)?$/i,
  /^not\s+answered$/i,
];

/**
 * Bidirectional synonym groups for conceptual grading across CS,
 * Information Security, Software Engineering, and general academic responses.
 */
const CONCEPT_GROUPS: string[][] = [
  ['confidentiality', 'confidential', 'privacy', 'private', 'secret', 'secrecy', 'nondisclosure'],
  ['integrity', 'accuracy', 'accurate', 'completeness', 'complete', 'trustworthy', 'unaltered', 'intact', 'consistency', 'consistent', 'authentic', 'authenticity'],
  ['availability', 'available', 'uptime', 'reachable', 'operational', 'accessible', 'access', 'accessibility'],
  ['modification', 'modify', 'modified', 'modifying', 'change', 'changed', 'changes', 'alter', 'altered', 'alteration', 'tamper', 'tampering', 'tampered', 'edit', 'edited', 'corrupt', 'corruption', 'manipulate', 'manipulation', 'rewrite', 'overwrite'],
  ['disclosure', 'disclose', 'disclosed', 'breach', 'breached', 'leak', 'leaked', 'leakage', 'expose', 'exposed', 'exposure', 'reveal', 'revealed', 'intercept', 'intercepted', 'interception', 'eavesdrop', 'eavesdropping', 'sniff', 'stolen', 'theft'],
  ['unauthorized', 'unauthorised', 'unapproved', 'forbidden', 'illegal', 'illegitimate', 'attacker', 'intruder', 'hacker', 'malicious', 'outsider', 'adversary'],
  ['authorized', 'authorised', 'permitted', 'allowed', 'legitimate', 'approved', 'privilege', 'privileges', 'privileged', 'permission', 'permissions', 'entitled', 'cleared'],
  ['security', 'secure', 'secured', 'protect', 'protected', 'protection', 'protects', 'safeguard', 'safeguards', 'defense', 'defence', 'defend', 'prevent', 'prevention', 'preventing', 'mitigate', 'mitigation', 'shield', 'robust', 'strict'],
  ['usability', 'usable', 'convenience', 'convenient', 'productivity', 'productive', 'efficiency', 'efficient', 'workflow', 'experience', 'practical', 'friendly', 'smooth', 'easy', 'ease', 'appropriate', 'appropriately'],
  ['balance', 'tradeoff', 'tradeoffs', 'compromise', 'equilibrium', 'tension', 'conflict', 'challenge', 'difficult', 'hard'],
  ['friction', 'frustration', 'frustrating', 'inconvenience', 'inconvenient', 'burden', 'complex', 'complexity', 'complicated', 'cumbersome', 'slow', 'slowdown', 'overhead', 'barrier', 'obstacle', 'annoying', 'frequent'],
  ['workaround', 'workarounds', 'bypass', 'circumvent', 'shortcut', 'shortcuts', 'ignore', 'disable', 'evade', 'violation', 'noncompliance'],
  ['compliance', 'comply', 'adherence', 'policy', 'policies', 'regulation', 'regulations', 'standard', 'standards', 'governance'],
  ['authentication', 'authenticate', 'authenticated', 'auth', 'mfa', '2fa', 'multifactor', 'password', 'passwords', 'credential', 'credentials', 'login', 'identity', 'verify', 'verification'],
  ['authorization', 'accesscontrol', 'rbac', 'abac', 'dac', 'mac', 'acl', 'role', 'roles', 'leastprivilege'],
  ['encryption', 'encrypt', 'encrypted', 'encrypting', 'cipher', 'ciphertext', 'plaintext', 'cryptography', 'cryptographic', 'decrypt', 'decryption', 'aes', 'rsa', 'tls', 'ssl', 'key', 'keys'],
  ['hash', 'hashing', 'hashed', 'digest', 'checksum', 'sha', 'sha256', 'md5', 'signature', 'signed'],
  ['threat', 'threats', 'risk', 'risks', 'vulnerability', 'vulnerabilities', 'attack', 'attacks', 'exploit', 'exploits', 'ddos', 'dos', 'phishing', 'malware', 'injection', 'xss', 'csrf'],
  ['firewall', 'ids', 'ips', 'proxy', 'filter', 'monitoring', 'audit', 'logging', 'log', 'logs'],
  ['backup', 'backups', 'redundancy', 'redundant', 'failover', 'replication', 'recovery', 'resilience', 'fault'],
  ['loop', 'loops', 'iterate', 'iteration', 'iterating', 'for', 'while', 'foreach', 'traverse', 'traversal'],
  ['reverse', 'reversed', 'reversing', 'invert', 'inverted', 'backward', 'backwards'],
  ['array', 'arrays', 'list', 'lists', 'slice', 'sequence', 'vector', 'collection'],
  ['map', 'hashmap', 'hashtable', 'dict', 'dictionary', 'object', 'lookup', 'set', 'hashset'],
  ['sort', 'sorted', 'sorting', 'order', 'ordered', 'arrange', 'ascending', 'descending'],
  ['search', 'find', 'locate', 'check', 'detect', 'lookup', 'binary', 'linear'],
  ['function', 'func', 'method', 'def', 'procedure', 'routine', 'subroutine'],
  ['return', 'output', 'print', 'yield', 'result'],
  ['recursive', 'recursion', 'basecase', 'callstack'],
  ['queue', 'fifo', 'enqueue', 'dequeue'],
  ['stack', 'lifo', 'push', 'pop'],
  ['tree', 'binary', 'bst', 'node', 'nodes', 'root', 'leaf', 'height', 'rotation'],
  ['graph', 'vertex', 'vertices', 'edge', 'edges', 'bfs', 'dfs', 'shortest', 'dijkstra'],
  ['complexity', 'runtime', 'performance', 'time', 'space', 'big', 'logn', 'linear', 'quadratic'],
  ['database', 'db', 'sql', 'query', 'queries', 'table', 'tables', 'schema', 'index', 'transaction', 'acid', 'atomicity', 'isolation', 'durability', 'parameterized', 'prepared'],
  ['normalize', 'normalized', 'normalization', 'clean', 'sanitize', 'sanitized', 'sanitization', 'escape', 'escaped', 'encode', 'encoding', 'validate', 'validation'],
  ['network', 'packet', 'packets', 'protocol', 'tcp', 'udp', 'http', 'https', 'dns', 'ip', 'port', 'channel', 'traffic'],
  ['process', 'processes', 'thread', 'threads', 'concurrency', 'concurrent', 'parallel', 'deadlock', 'mutex', 'semaphore', 'lock', 'locks', 'synchronization'],
  ['memory', 'cache', 'caches', 'paging', 'virtual', 'ram', 'buffer', 'overflow', 'pointer', 'heap', 'allocation'],
  ['class', 'inheritance', 'polymorphism', 'encapsulation', 'abstraction', 'interface', 'object', 'oop'],
];

const STEM_TO_GROUP = new Map<string, string>();
CONCEPT_GROUPS.forEach((group, groupIndex) => {
  const tag = `grp_${groupIndex}`;
  group.forEach((word) => {
    STEM_TO_GROUP.set(word, tag);
    STEM_TO_GROUP.set(lightStem(word), tag);
  });
});

function lightStem(word: string): string {
  if (word.length <= 4) return word;
  return word
    .replace(/ization$/i, 'iz')
    .replace(/ational$/i, 'at')
    .replace(/fulness$/i, 'ful')
    .replace(/iveness$/i, 'iv')
    .replace(/ousness$/i, 'ous')
    .replace(/ication$/i, 'ic')
    .replace(/abilities$/i, 'ab')
    .replace(/ability$/i, 'ab')
    .replace(/ibility$/i, 'ib')
    .replace(/izations$/i, 'iz')
    .replace(/ments$/i, '')
    .replace(/ment$/i, '')
    .replace(/ness$/i, '')
    .replace(/tions$/i, 't')
    .replace(/tion$/i, 't')
    .replace(/sions$/i, 's')
    .replace(/sion$/i, 's')
    .replace(/ies$/i, 'y')
    .replace(/ing$/i, '')
    .replace(/ers$/i, '')
    .replace(/ed$/i, '')
    .replace(/es$/i, '')
    .replace(/ly$/i, '')
    .replace(/s$/i, '');
}

function splitCamelAndSnake(raw: string): string {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-./\\]+/g, ' ');
}

function tokenizeMeaningful(text: string): string[] {
  const expanded = splitCamelAndSnake(text).toLowerCase();
  return expanded
    .split(/[^a-z0-9#+]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));
}

function toConceptKeys(token: string): string[] {
  const stem = lightStem(token);
  const keys = new Set<string>([token, stem]);
  const grp = STEM_TO_GROUP.get(token) || STEM_TO_GROUP.get(stem);
  if (grp) keys.add(grp);
  return Array.from(keys);
}

function isRefusalOrEmpty(rawAnswer: string): boolean {
  const trimmed = rawAnswer.trim();
  if (!trimmed) return true;
  if (REFUSAL_PATTERNS.some((re) => re.test(trimmed))) return true;
  return false;
}

function roundToHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

/**
 * Extracts weighted rubric/answer-key concepts.
 * - Explicit teacher rubric keywords get highest weight (2.0)
 * - Coding test cases get high weight (1.5)
 * - Model answer keywords not repeated in the prompt get weight (1.0)
 * - Model answer keywords echoed straight from the prompt get reduced weight (0.25)
 *   so simply copy-pasting the question text cannot earn high marks.
 */
interface WeightedConcept {
  label: string;
  matchKeys: string[];
  weight: number;
  isPromptEcho: boolean;
  isExplicitRubric: boolean;
}

function buildWeightedConcepts(q: Pick<QuestionItem, 'type' | 'prompt' | 'correctAnswer' | 'rubric' | 'codeTestCases'>): WeightedConcept[] {
  const promptStems = new Set<string>();
  tokenizeMeaningful(q.prompt || '').forEach((tok) => {
    promptStems.add(tok);
    promptStems.add(lightStem(tok));
  });

  const conceptMap = new Map<string, WeightedConcept>();

  const registerTokens = (source: string, baseWeight: number, isExplicitRubric: boolean) => {
    const tokens = tokenizeMeaningful(source);
    for (const tok of tokens) {
      if (tok.length < 3 && q.type !== 'coding') continue;
      const stem = lightStem(tok);
      const grp = STEM_TO_GROUP.get(tok) || STEM_TO_GROUP.get(stem);
      const canonical = grp || stem;
      const isPromptEcho = !isExplicitRubric && (promptStems.has(tok) || promptStems.has(stem));

      // Keep explicit rubric keywords even if present in prompt; down-weight literal prompt repeats from answer key.
      const weight = isPromptEcho ? baseWeight * 0.25 : baseWeight;
      const existing = conceptMap.get(canonical);
      if (existing) {
        // If a non-echo synonym in the same concept group appears in the key (e.g. "protection" vs prompt "security"),
        // promote the concept so paraphrased explanations are rewarded fairly.
        if (weight > existing.weight) {
          existing.label = tok;
          existing.weight = weight;
          existing.isPromptEcho = existing.isPromptEcho && isPromptEcho;
          existing.isExplicitRubric = existing.isExplicitRubric || isExplicitRubric;
        }
        continue;
      }

      conceptMap.set(canonical, {
        label: tok,
        matchKeys: toConceptKeys(tok),
        weight,
        isPromptEcho,
        isExplicitRubric,
      });
    }
  };

  if (q.rubric && q.rubric.trim()) {
    registerTokens(q.rubric, 2.0, true);
  }
  if (q.codeTestCases && q.codeTestCases.trim()) {
    registerTokens(q.codeTestCases, 1.5, true);
  }
  if (q.correctAnswer && q.correctAnswer.trim()) {
    // Separate core statement from optional parenthetical examples like "(such as MFA or frequent password changes)"
    const coreKey = q.correctAnswer.replace(/\([^)]*\)/g, ' ');
    const parenMatches = q.correctAnswer.match(/\(([^)]*)\)/g) || [];
    registerTokens(coreKey, 1.0, false);
    if (parenMatches.length > 0 && q.type !== 'coding') {
      registerTokens(parenMatches.join(' '), 0.45, false);
    } else if (parenMatches.length > 0) {
      registerTokens(parenMatches.join(' '), 1.0, false);
    }
  }

  return Array.from(conceptMap.values());
}

/**
 * Checks whether a student's coding answer contains meaningful code/logic overlap
 * (control flow, operators, identifiers, or algorithm concepts).
 */
function hasCodingStructureOverlap(studentRaw: string, keyRaw: string): number {
  const cues: RegExp[] = [
    /\b(for|while|do)\b/,
    /\b(if|else|elif|switch|case)\b/,
    /\b(return|print|console\.log|System\.out)\b/,
    /\b(def|function|fn|func|public|private|static|void|int|const|let|var)\b/,
    /(===|==|!=|<=|>=|\+\+|--|=>|->)/,
    /[\[\]{}]/,
  ];
  let shared = 0;
  let expected = 0;
  for (const re of cues) {
    if (re.test(keyRaw)) {
      expected += 1;
      if (re.test(studentRaw)) shared += 1;
    }
  }
  return expected > 0 ? shared / expected : 0;
}

export function evaluateQuestionAnswer(
  q: Pick<QuestionItem, 'id' | 'type' | 'prompt' | 'correctAnswer' | 'rubric' | 'codeTestCases' | 'marks'>,
  rawStudentAnswer: string,
  options?: {
    isOfficialSubmission?: boolean;
  }
): ConceptualGradeResult {
  const maxMarks = Math.max(0, Number(q.marks ?? 5) || 5);
  const studentTrimmed = (rawStudentAnswer || '').trim();
  const studentLower = studentTrimmed.toLowerCase();
  const keyTrimmed = (q.correctAnswer || '').trim();
  const keyLower = keyTrimmed.toLowerCase();

  // Unanswered / explicit refusal
  if (isRefusalOrEmpty(studentTrimmed)) {
    return {
      scoreRatio: 0,
      awardedMarks: 0,
      maxMarks,
      coveragePercent: 0,
      band: 'incorrect',
      status: 'graded',
      matchedKeywords: [],
      missingKeywords: [],
      note: 'No response submitted.',
      isExactMatch: false,
    };
  }

  // Exact match (always full marks)
  if (studentLower === keyLower) {
    return {
      scoreRatio: 1,
      awardedMarks: maxMarks,
      maxMarks,
      coveragePercent: 100,
      band: 'correct',
      status: 'graded',
      matchedKeywords: [],
      missingKeywords: [],
      note: q.type === 'mcq' ? 'Auto-graded exact MCQ match.' : 'Exact match with model answer.',
      isExactMatch: true,
    };
  }

  // MCQs strictly require exact option match
  if (q.type === 'mcq') {
    return {
      scoreRatio: 0,
      awardedMarks: 0,
      maxMarks,
      coveragePercent: 0,
      band: 'incorrect',
      status: 'graded',
      matchedKeywords: [],
      missingKeywords: [],
      note: 'Incorrect option selected.',
      isExactMatch: false,
    };
  }

  // Short Answer / Coding: conceptual rubric & keyword evaluation
  const concepts = buildWeightedConcepts(q);
  const augmentedStudentText =
    q.type === 'coding'
      ? [
          studentTrimmed,
          studentTrimmed.includes('[::-1]') ? 'reverse reversed' : '',
          /(===|==|!=|!==)/.test(studentTrimmed) ? 'comparison boolean equal' : '',
          /\.(lower|toLowerCase)\s*\(/.test(studentTrimmed) ? 'case lowercase normalize' : '',
        ]
          .filter(Boolean)
          .join(' ')
      : studentTrimmed;
  const studentTokens = tokenizeMeaningful(augmentedStudentText);
  const studentKeys = new Set<string>();
  studentTokens.forEach((tok) => {
    toConceptKeys(tok).forEach((k) => studentKeys.add(k));
  });

  // Also check literal substring containment for compound rubric phrases / code snippets
  const studentCompact = studentLower.replace(/[^a-z0-9]+/g, '');

  const matched: WeightedConcept[] = [];
  const missing: WeightedConcept[] = [];

  for (const concept of concepts) {
    const tokenHit = concept.matchKeys.some((k) => studentKeys.has(k));
    const subHit =
      !tokenHit &&
      concept.label.length >= 4 &&
      (studentLower.includes(concept.label) || studentCompact.includes(concept.label));

    if (tokenHit || subHit) {
      matched.push(concept);
    } else {
      missing.push(concept);
    }
  }

  const nonPromptTotalWeight = concepts
    .filter((c) => !c.isPromptEcho)
    .reduce((sum, c) => sum + c.weight, 0);
  const nonPromptMatchedList = matched.filter((c) => !c.isPromptEcho);
  const nonPromptMatchedWeight = nonPromptMatchedList.reduce((sum, c) => sum + c.weight, 0);

  // Fallback when answer key consists almost exclusively of words from the prompt (short factual prompts)
  const totalWeight = concepts.reduce((sum, c) => sum + c.weight, 0);
  const matchedWeight = matched.reduce((sum, c) => sum + c.weight, 0);

  const coreRatio =
    nonPromptTotalWeight > 0
      ? nonPromptMatchedWeight / nonPromptTotalWeight
      : totalWeight > 0
      ? matchedWeight / totalWeight
      : 0;

  // Blend in coding structural overlap for coding answers (up to +20% boost if genuine logic/concepts match)
  const codeStructureScore =
    q.type === 'coding' ? hasCodingStructureOverlap(studentTrimmed, keyTrimmed) : 0;

  // Reject answers that simply copy/echo the question prompt verbatim with no new substance
  const promptExactStems = new Set<string>();
  tokenizeMeaningful(q.prompt || '').forEach((tok) => {
    promptExactStems.add(tok);
    promptExactStems.add(lightStem(tok));
  });
  const uniqueStudentStems = Array.from(new Set(studentTokens.map((t) => lightStem(t))));
  const nonEchoStudentStems = uniqueStudentStems.filter((s) => !promptExactStems.has(s));
  const isPurePromptCopy =
    q.type === 'short_answer' &&
    promptExactStems.size >= 3 &&
    uniqueStudentStems.length >= 2 &&
    nonEchoStudentStems.length <= 1;

  // Reject answers that only copied the prompt or hit fewer than 2 real concepts on multi-concept keys
  const minNonPromptHitsRequired = concepts.filter((c) => !c.isPromptEcho).length >= 5 ? 2 : 1;
  const hasRealContent =
    !isPurePromptCopy &&
    (nonPromptTotalWeight === 0
      ? matched.length >= 1
      : nonPromptMatchedList.length >= minNonPromptHitsRequired);

  // For short answers that are almost completely copied from the prompt with zero new conceptual terms -> 0 marks
  let effectiveCoverage = coreRatio;
  if (q.type === 'coding' && hasRealContent) {
    effectiveCoverage = Math.min(1, coreRatio * 0.8 + codeStructureScore * 0.25);
  }

  // Brief single-word or 2-word guess is only accepted if the key itself is very short
  const isTooShort =
    q.type === 'short_answer' &&
    studentTrimmed.length < 10 &&
    keyTrimmed.length > 35;

  // Normalize conceptual coverage: matching ~65% of unique rubric/key concepts in a student's own
  // words represents strong mastery rather than penalizing phrasing differences against a textbook key.
  let awardedRatio = 0;
  if (!hasRealContent || isTooShort || effectiveCoverage < 0.2) {
    awardedRatio = 0;
  } else if (effectiveCoverage >= 0.65) {
    // Strong conceptual match -> 80% to 100%
    awardedRatio = Math.min(1, 0.8 + ((effectiveCoverage - 0.65) / 0.35) * 0.2);
  } else if (effectiveCoverage >= 0.42) {
    // Good conceptual match -> 60% to 79%
    awardedRatio = 0.6 + ((effectiveCoverage - 0.42) / 0.23) * 0.19;
  } else {
    // Partial conceptual match -> 35% to 59%
    awardedRatio = 0.35 + ((effectiveCoverage - 0.2) / 0.22) * 0.24;
  }

  // Round cleanly to nearest 0.5 mark for natural teacher/student grading
  const awardedMarks = awardedRatio === 0 ? 0 : Math.min(maxMarks, Math.max(0.5, roundToHalf(maxMarks * awardedRatio)));
  const finalRatio = maxMarks > 0 ? Math.round((awardedMarks / maxMarks) * 100) / 100 : 0;
  const coveragePercent = Math.round(finalRatio * 100);

  const matchedKeywords = Array.from(
    new Set((nonPromptMatchedList.length > 0 ? nonPromptMatchedList : matched).map((c) => c.label))
  ).slice(0, 6);
  const missingKeywords = Array.from(
    new Set(
      missing
        .filter((c) => !c.isPromptEcho)
        .sort((a, b) => b.weight - a.weight)
        .map((c) => c.label)
    )
  ).slice(0, 5);

  let band: AnswerGradeBand = 'incorrect';
  if (finalRatio >= 0.75) band = 'correct';
  else if (finalRatio > 0) band = 'partial';

  const status: 'graded' | 'pending_review' = options?.isOfficialSubmission ? 'pending_review' : 'graded';

  let note = '';
  if (awardedMarks === 0) {
    note = isPurePromptCopy
      ? 'Response only repeats the question prompt without explaining the concept.'
      : isTooShort
      ? 'Response is too brief to demonstrate the required concept.'
      : 'Response does not match key rubric concepts from the answer key.';
  } else if (band === 'correct') {
    note = `Strong conceptual match (${awardedMarks}/${maxMarks} marks)${matchedKeywords.length ? ` — matched: ${matchedKeywords.join(', ')}.` : '.'}`;
  } else {
    note = `Partial conceptual credit (${awardedMarks}/${maxMarks} marks)${matchedKeywords.length ? ` — matched: ${matchedKeywords.join(', ')}` : ''}${missingKeywords.length ? ` · missing: ${missingKeywords.join(', ')}.` : '.'}`;
  }

  return {
    scoreRatio: finalRatio,
    awardedMarks,
    maxMarks,
    coveragePercent,
    band,
    status,
    matchedKeywords,
    missingKeywords,
    note,
    isExactMatch: false,
  };
}
