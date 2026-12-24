import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTextPdfDocument } from './exporters.ts';

test('buildTextPdfDocument renders rich markdown headings, bold/italic/underline/code, lists, tables, and figure fallbacks into valid PDF output', () => {
  const markdown = [
    '# Introduction to Information Security',
    '## 1. What is Information Security?',
    '**Definition:** Protects *confidential*, <u>integral</u>, and `available` systems.',
    '- Unauthorized access',
    '- Disclosure',
    '- Modification',
    '### Data States',
    '| **State** | **Meaning** | **Example** |',
    '| --- | --- | --- |',
    '| **Data at Rest** | Data stored somewhere | Database, hard drive |',
    '| **Data in Transit** | Data moving through a network | Sending an email |',
    '| **Data in Process** | Data currently being processed | Data in RAM/CPU |',
    '![CIA Architecture Diagram](fig:fig_doc_1)',
  ].join('\n\n');

  const pdf = buildTextPdfDocument(
    'ST-01 — CIA Triad',
    'Shared Module 2 Reading Material',
    markdown,
    'Punjab Tianjin University of Technology',
    [
      {
        id: 'fig_doc_1',
        caption: 'CIA Architecture Diagram',
        dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      },
    ]
  );

  assert.ok(pdf.getNumberOfPages() >= 1);
  const bytes = new Uint8Array(pdf.output('arraybuffer'));
  const header = new TextDecoder().decode(bytes.subarray(0, 5));
  assert.equal(header, '%PDF-');
  assert.ok(bytes.length > 1500);
});
