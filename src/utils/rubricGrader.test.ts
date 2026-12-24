import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateQuestionAnswer } from './rubricGrader.ts';

test('Q7 CIA triad conceptual short answer receives strong/partial credit instead of 0', () => {
  const res = evaluateQuestionAnswer(
    {
      id: 'q7',
      type: 'short_answer',
      prompt: 'Briefly describe the difference between Confidentiality and Integrity within the CIA triad.',
      correctAnswer:
        'Confidentiality ensures that information is accessible only to those authorized to have access, preventing unauthorized disclosure. Integrity safeguards the accuracy and completeness of data, protecting it from unauthorized modification or tampering.',
      marks: 5,
    },
    'Confidentiality means data must not be breached and unauthorized use should not be possible while integrity means data must not be changed or disclosed.'
  );

  assert.ok(res.awardedMarks >= 2.5, `Expected >= 2.5 marks, got ${res.awardedMarks} (${res.note})`);
  assert.ok(res.band === 'partial' || res.band === 'correct', `Expected partial/correct, got ${res.band}`);
  assert.ok(res.matchedKeywords.length >= 2);
});

test('Q8 security controls vs usability conceptual short answer receives partial/good credit instead of 0', () => {
  const res = evaluateQuestionAnswer(
    {
      id: 'q8',
      type: 'short_answer',
      prompt: 'Explain why maintaining a balance between security controls and system usability is a major challenge in information security.',
      correctAnswer:
        'Strict security controls (such as complex multi-factor authentication or frequent password changes) often introduce friction for end-users, leading to frustration or workaround behaviors. Security professionals must balance robust protection mechanisms with practical usability to ensure compliance and productivity.',
      marks: 5,
    },
    'Maintain a balance between security controls and usability means data must be secure but also be available to users appropriately so it is a major challenge to create a balance so users will have privileges but also secured.'
  );

  assert.ok(res.awardedMarks >= 1.5, `Expected >= 1.5 marks, got ${res.awardedMarks} (${res.note})`);
  assert.notEqual(res.band, 'incorrect');
  assert.ok(res.matchedKeywords.length >= 2);
});

test('Completely wrong, refusal, or blank short answer receives 0 marks (red)', () => {
  const q = {
    id: 'q7',
    type: 'short_answer' as const,
    prompt: 'Briefly describe the difference between Confidentiality and Integrity within the CIA triad.',
    correctAnswer:
      'Confidentiality ensures that information is accessible only to those authorized to have access, preventing unauthorized disclosure. Integrity safeguards the accuracy and completeness of data, protecting it from unauthorized modification or tampering.',
    marks: 5,
  };

  const wrong = evaluateQuestionAnswer(q, 'CSS styles web pages with blue backgrounds, fonts, and responsive flexbox layouts.');
  assert.equal(wrong.awardedMarks, 0);
  assert.equal(wrong.band, 'incorrect');

  const idk = evaluateQuestionAnswer(q, "I don't know");
  assert.equal(idk.awardedMarks, 0);
  assert.equal(idk.band, 'incorrect');

  const blank = evaluateQuestionAnswer(q, '   ');
  assert.equal(blank.awardedMarks, 0);
  assert.equal(blank.band, 'incorrect');
});

test('Copying only the question prompt does not earn marks', () => {
  const res = evaluateQuestionAnswer(
    {
      id: 'q8',
      type: 'short_answer',
      prompt: 'Explain why maintaining a balance between security controls and system usability is a major challenge in information security.',
      correctAnswer:
        'Strict security controls such as multi-factor authentication introduce friction for end-users, leading to frustration and workaround behaviors. Balance robust protection with practical usability for compliance and productivity.',
      marks: 5,
    },
    'Maintaining a balance between security controls and system usability is a major challenge in information security.'
  );

  assert.equal(res.awardedMarks, 0);
  assert.equal(res.band, 'incorrect');
});

test('Conceptual coding answer with equivalent logic and rubric terms receives good marks', () => {
  const q = {
    id: 'c1',
    type: 'coding' as const,
    prompt: 'Write a function to check if a string is a palindrome ignoring case and spaces.',
    correctAnswer:
      "function isPalindrome(s) { const clean = s.toLowerCase().replace(/[^a-z0-9]/g, ''); return clean === clean.split('').reverse().join(''); }",
    rubric: 'normalize case, reverse string, return boolean comparison',
    marks: 10,
  };

  const student = evaluateQuestionAnswer(
    q,
    'def is_palindrome(text):\n  normalized = text.lower().replace(" ", "")\n  return normalized == normalized[::-1]'
  );
  assert.ok(student.awardedMarks >= 5, `Expected >= 5/10 marks, got ${student.awardedMarks} (${student.note})`);
  assert.notEqual(student.band, 'incorrect');

  const wrongCode = evaluateQuestionAnswer(q, 'SELECT * FROM users WHERE age > 18;');
  assert.equal(wrongCode.awardedMarks, 0);
  assert.equal(wrongCode.band, 'incorrect');
});

test('MCQ continues to enforce exact match', () => {
  const q = {
    id: 'm1',
    type: 'mcq' as const,
    prompt: 'Which CIA pillar prevents unauthorized modification?',
    correctAnswer: 'Integrity',
    marks: 5,
  };
  assert.equal(evaluateQuestionAnswer(q, 'Integrity').awardedMarks, 5);
  assert.equal(evaluateQuestionAnswer(q, 'Integrity ensures data is unaltered').awardedMarks, 0);
});
