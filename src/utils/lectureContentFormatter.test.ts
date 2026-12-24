import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatLectureBodyLines,
  parseInlineRichText,
  parseLectureSections,
} from './lectureContentFormatter.ts';

test('parseLectureSections converts raw slide delimiters into structured slide cards with titles', () => {
  const raw = [
    '--- Slide 1 ---',
    'Information Security & CIA Triad',
    'Confidentiality: Prevents unauthorized disclosure of sensitive data. Integrity: Ensures accuracy and completeness. Availability: Guarantees timely access to authorized users.',
    'Speaker Notes: Emphasize defense in depth.',
    '',
    '--- Slide 2 ---',
    'States of Digital Data',
    'Data at Rest (stored on hard drives and databases)Data in Transit (moving across networks)Data in Use (actively processed in RAM)',
  ].join('\n');

  const sections = parseLectureSections(raw);
  assert.equal(sections.length, 2);

  assert.equal(sections[0].kind, 'slide');
  assert.equal(sections[0].badgeLabel, 'Slide 1');
  assert.equal(sections[0].slideNumber, 1);
  assert.equal(sections[0].title, 'Information Security & CIA Triad');
  assert.equal(sections[0].blocks[0].type, 'bullet_list');
  if (sections[0].blocks[0].type === 'bullet_list') {
    assert.deepEqual(sections[0].blocks[0].items, [
      {
        term: 'Confidentiality',
        separator: ':',
        body: 'Prevents unauthorized disclosure of sensitive data.',
      },
      {
        term: 'Integrity',
        separator: ':',
        body: 'Ensures accuracy and completeness.',
      },
      {
        term: 'Availability',
        separator: ':',
        body: 'Guarantees timely access to authorized users.',
      },
    ]);
  }
  assert.deepEqual(sections[0].blocks[1], {
    type: 'speaker_notes',
    text: 'Emphasize defense in depth.',
  });

  assert.equal(sections[1].kind, 'slide');
  assert.equal(sections[1].badgeLabel, 'Slide 2');
  assert.equal(sections[1].title, 'States of Digital Data');
  assert.equal(sections[1].blocks[0].type, 'bullet_list');
  if (sections[1].blocks[0].type === 'bullet_list') {
    assert.deepEqual(sections[1].blocks[0].items, [
      {
        term: 'Data at Rest',
        separator: '',
        body: '(stored on hard drives and databases)',
      },
      {
        term: 'Data in Transit',
        separator: '',
        body: '(moving across networks)',
      },
      {
        term: 'Data in Use',
        separator: '',
        body: '(actively processed in RAM)',
      },
    ]);
  }
});

test('parseLectureSections does not promote first definition line to title when slide lacks a standalone heading', () => {
  const raw = [
    '--- Slide 3 ---',
    'Confidentiality: Protects secrets.',
    'Integrity: Prevents tampering.',
    'Availability: Keeps services online.',
  ].join('\n');

  const sections = parseLectureSections(raw);
  assert.equal(sections.length, 1);
  assert.equal(sections[0].title, undefined);
  assert.equal(sections[0].blocks.length, 1);
  assert.equal(sections[0].blocks[0].type, 'bullet_list');
  if (sections[0].blocks[0].type === 'bullet_list') {
    assert.equal(sections[0].blocks[0].items.length, 3);
    assert.equal(sections[0].blocks[0].items[0].term, 'Confidentiality');
    assert.equal(sections[0].blocks[0].items[1].term, 'Integrity');
    assert.equal(sections[0].blocks[0].items[2].term, 'Availability');
  }
});

test('formatLectureBodyLines preserves normal prose, URLs, and timestamps without false splitting', () => {
  const blocks = formatLectureBodyLines([
    'Visit https://owasp.org/Top10 before the 10:30 lab session to review vulnerability categories.',
    'Buffer overflows occur when unbounded writes overwrite adjacent stack memory frames.',
  ]);

  assert.deepEqual(blocks, [
    {
      type: 'paragraph',
      text: 'Visit https://owasp.org/Top10 before the 10:30 lab session to review vulnerability categories.',
    },
    {
      type: 'paragraph',
      text: 'Buffer overflows occur when unbounded writes overwrite adjacent stack memory frames.',
    },
  ]);
});

test('formatLectureBodyLines splits run-on parenthetical terms even with nested parentheses and lead-ins', () => {
  const blocks = formatLectureBodyLines([
    'Data States: Data at Rest (encrypted disks (AES-256)) Data in Transit (TLS 1.3 channels) Data in Use (runtime memory)',
  ]);

  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks[0], { type: 'subheading', text: 'Data States:' });
  assert.equal(blocks[1].type, 'bullet_list');
  if (blocks[1].type === 'bullet_list') {
    assert.deepEqual(blocks[1].items, [
      { term: 'Data at Rest', separator: '', body: '(encrypted disks (AES-256))' },
      { term: 'Data in Transit', separator: '', body: '(TLS 1.3 channels)' },
      { term: 'Data in Use', separator: '', body: '(runtime memory)' },
    ]);
  }
});

test('formatLectureBodyLines parses Markdown tables, tab tables, and fenced code blocks without breaking colons', () => {
  const blocks = formatLectureBodyLines([
    '| Threat | Severity | Control |',
    '| :--- | :---: | ---: |',
    '| **SQLi** | *High* | <u>Prepared Statements</u> |',
    '| XSS | Medium | Output Encoding |',
    '',
    '```python',
    'def check_user(user_id: int) -> bool:',
    '    return user_id > 0',
    '```',
  ]);

  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks[0], {
    type: 'table',
    headers: ['Threat', 'Severity', 'Control'],
    rows: [
      ['**SQLi**', '*High*', '<u>Prepared Statements</u>'],
      ['XSS', 'Medium', 'Output Encoding'],
    ],
    alignments: ['left', 'center', 'right'],
  });
  assert.deepEqual(blocks[1], {
    type: 'code',
    language: 'python',
    code: 'def check_user(user_id: int) -> bool:\n    return user_id > 0',
  });
});

test('parseLectureSections renders legacy CSV sheets as tables', () => {
  const sections = parseLectureSections('--- Sheet: Matrix ---\nRole,Access\nAdmin,Full\nStudent,Read');
  assert.equal(sections.length, 1);
  assert.equal(sections[0].blocks[0].type, 'table');
  if (sections[0].blocks[0].type === 'table') {
    assert.deepEqual(sections[0].blocks[0].headers, ['Role', 'Access']);
    assert.deepEqual(sections[0].blocks[0].rows, [
      ['Admin', 'Full'],
      ['Student', 'Read'],
    ]);
  }
});

test('parseInlineRichText tokenizes bold, italic, underline, code, and preserves snake_case identifiers', () => {
  const tokens = parseInlineRichText(
    'Use **<u>strong emphasis</u>**, *italic*, `my_var_name`, and user_role_id safely.'
  );
  assert.deepEqual(tokens, [
    { type: 'text', text: 'Use ' },
    {
      type: 'bold',
      children: [{ type: 'underline', children: [{ type: 'text', text: 'strong emphasis' }] }],
    },
    { type: 'text', text: ', ' },
    { type: 'italic', children: [{ type: 'text', text: 'italic' }] },
    { type: 'text', text: ', ' },
    { type: 'code', text: 'my_var_name' },
    { type: 'text', text: ', and user_role_id safely.' },
  ]);
});
