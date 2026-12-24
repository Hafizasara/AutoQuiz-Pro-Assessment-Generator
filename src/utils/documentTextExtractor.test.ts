import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  convertHtmlToLectureContent,
  extractDocxContentAndFigures,
  extractFiguresFromPptxBuffer,
  extractPptxContentAndFigures,
  extractTextFromPptxBuffer,
  extractTextFromSpreadsheetBuffer,
  isBinaryGarbageText,
  isPlaceholderMaterialText,
  normalizeExtractedText,
  sanitizeLectureTextForAi,
} from './documentTextExtractor.ts';

test('extractTextFromPptxBuffer extracts ordered slide text, speaker notes, and XML entities', async () => {
  const zip = new JSZip();
  zip.file(
    'ppt/slides/slide2.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
     <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
            xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
       <p:cSld><p:spTree>
         <p:sp><p:txBody>
           <a:p><a:r><a:t>CIA Triad: Confidentiality &amp; Integrity</a:t></a:r></a:p>
           <a:p><a:r><a:t>RBAC &lt; ABAC in some dynamic environments.</a:t></a:r></a:p>
         </p:txBody></p:sp>
       </p:spTree></p:cSld>
     </p:sld>`
  );
  zip.file(
    'ppt/slides/slide1.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
     <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
            xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
       <p:cSld><p:spTree>
         <p:sp><p:txBody>
           <a:p><a:r><a:t>Week 3: Access Control Models</a:t></a:r></a:p>
         </p:txBody></p:sp>
       </p:spTree></p:cSld>
     </p:sld>`
  );
  zip.file(
    'ppt/notesSlides/notesSlide1.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
     <p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
              xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
       <p:cSld><p:spTree>
         <p:sp><p:txBody>
           <a:p><a:r><a:t>Emphasize Bell-LaPadula no read up, no write down.</a:t></a:r></a:p>
           <a:p><a:r><a:t>1</a:t></a:r></a:p>
         </p:txBody></p:sp>
       </p:spTree></p:cSld>
     </p:notes>`
  );

  const pptxBytes = await zip.generateAsync({ type: 'uint8array' });
  const extracted = await extractTextFromPptxBuffer(pptxBytes);

  assert.ok(extracted.indexOf('--- Slide 1 ---') < extracted.indexOf('--- Slide 2 ---'));
  assert.match(extracted, /Week 3: Access Control Models/);
  assert.match(extracted, /Speaker Notes: Emphasize Bell-LaPadula no read up, no write down\./);
  assert.match(extracted, /Confidentiality & Integrity/);
  assert.match(extracted, /RBAC < ABAC/);
});

test('extractTextFromSpreadsheetBuffer extracts readable Markdown table sections per sheet', () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['Threat', 'Mitigation'],
    ['SQL Injection', 'Parameterized queries'],
    ['XSS', 'Output encoding'],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Controls');
  const bytes = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);

  const extracted = extractTextFromSpreadsheetBuffer(bytes);
  assert.match(extracted, /--- Sheet: Controls ---/);
  assert.match(extracted, /\|\s*Threat\s*\|\s*Mitigation\s*\|/);
  assert.match(extracted, /\|\s*SQL Injection\s*\|\s*Parameterized queries\s*\|/);
  assert.match(extracted, /\|\s*XSS\s*\|\s*Output encoding\s*\|/);
});

test('isPlaceholderMaterialText catches fake placeholders, empty text, and raw binary PDF/ZIP dumps', () => {
  assert.equal(isPlaceholderMaterialText(''), true);
  assert.equal(isPlaceholderMaterialText('   '), true);
  assert.equal(
    isPlaceholderMaterialText(
      '[Indexed PDF Document: Information_Security.pdf (2.4 MB)]\n\nDocument Title: Information Security\nFormat: PDF Document\nFile contents indexed and available for Gemini AI question generation.'
    ),
    true
  );
  assert.equal(
    isPlaceholderMaterialText(
      '[Attached SLIDES Assessment Reference: Lecture_04.pptx (1.1 MB)]\nUploaded for Official Assessment / Exam Publishing.'
    ),
    true
  );
  assert.equal(isPlaceholderMaterialText('Uploaded file reference: lecture1.pdf'), true);
  assert.equal(isPlaceholderMaterialText('%PDF-1.7\n%\x80\x81\x82\x83'), true);
  assert.equal(isPlaceholderMaterialText('PK\u0003\u0004binaryzip'), true);
  assert.equal(isBinaryGarbageText('Normal lecture notes about TLS handshakes and Diffie-Hellman.'), false);
  assert.equal(
    isPlaceholderMaterialText(
      'Bell-LaPadula enforces confidentiality with two properties: the simple security property (no read up) and the star property (no write down).'
    ),
    false
  );
});

test('normalizeExtractedText trims, collapses blank lines, and reports truncation', () => {
  const result = normalizeExtractedText('Line 1   \n\n\n\nLine 2\u0000\t\tEnd', 100);
  assert.equal(result.text, 'Line 1\n\nLine 2 End');
  assert.equal(result.truncated, false);

  const long = normalizeExtractedText('A'.repeat(150), 50);
  assert.equal(long.text.length, 50);
  assert.equal(long.truncated, true);
});

test('extractTextFromPptxBuffer extracts SmartArt diagram and chart text', async () => {
  const zip = new JSZip();
  zip.file(
    'ppt/slides/slide1.xml',
    `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Stack Frame Layout</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
  );
  zip.file(
    'ppt/diagrams/data1.xml',
    `<dgm:dataModel xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><dgm:ptLst><dgm:pt><dgm:t><a:p><a:r><a:t>Return Address Overwrite</a:t></a:r></a:p></dgm:t></dgm:pt></dgm:ptLst></dgm:dataModel>`
  );
  zip.file(
    'ppt/charts/chart1.xml',
    `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>Exploit Mitigation Adoption</a:t></a:r></a:p></c:rich></c:tx></c:title></c:chart></c:chartSpace>`
  );

  const pptxBytes = await zip.generateAsync({ type: 'uint8array' });
  const extracted = await extractTextFromPptxBuffer(pptxBytes);

  assert.match(extracted, /Stack Frame Layout/);
  assert.match(extracted, /Return Address Overwrite/);
  assert.match(extracted, /Exploit Mitigation Adoption/);
});

test('sanitizeLectureTextForAi strips file metadata banners while keeping real lecture text', () => {
  assert.equal(
    sanitizeLectureTextForAi(
      '[Indexed SLIDES Document: 5 Lecture6.pptx (95 KB)]\n\nDocument Title: 5 Lecture6\nFormat: SLIDES Document\nFile Size: 95 KB\nUploaded: 12/23/2026\nFile contents indexed and available for Gemini AI study tools.'
    ),
    ''
  );

  const mixed = sanitizeLectureTextForAi(
    '=== 5 Lecture6 (SLIDES) ===\nDocument Title: 5 Lecture6\nFormat: SLIDES Document\nA buffer overflow happens when data written to a stack buffer exceeds its allocated bounds and corrupts adjacent memory such as the saved return address.\nASLR and stack canaries mitigate exploitation.'
  );
  assert.equal(
    mixed,
    'A buffer overflow happens when data written to a stack buffer exceeds its allocated bounds and corrupts adjacent memory such as the saved return address.\nASLR and stack canaries mitigate exploitation.'
  );
});

test('extractFiguresFromPptxBuffer extracts slide-linked raster figures and skips repeated master logos', async () => {
  const zip = new JSZip();
  const fakePng = new Uint8Array(2048);
  fakePng[0] = 0x89;
  fakePng[1] = 0x50;
  fakePng[2] = 0x4e;
  fakePng[3] = 0x47;
  zip.file('ppt/media/diagram1.png', fakePng);
  zip.file('ppt/media/logo.png', fakePng);

  for (let i = 1; i <= 5; i += 1) {
    zip.file(`ppt/slides/slide${i}.xml`, `<p:sld><p:cSld><p:spTree/></p:cSld></p:sld>`);
    const extraDiagramRel =
      i === 2
        ? `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/diagram1.png"/>`
        : '';
    zip.file(
      `ppt/slides/_rels/slide${i}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.png"/>${extraDiagramRel}</Relationships>`
    );
  }

  const pptxBytes = await zip.generateAsync({ type: 'uint8array' });
  const figures = await extractFiguresFromPptxBuffer(pptxBytes);

  assert.equal(figures.length, 1);
  assert.equal(figures[0].slideNumber, 2);
  assert.match(figures[0].dataUrl, /^data:image\/png;base64,/);
});

test('convertHtmlToLectureContent preserves tables, bold, italic, underline, and inline figures', async () => {
  const sampleBase64 = Buffer.from(new Uint8Array(500).fill(65)).toString('base64');
  const html = `
    <h2>Memory Protection</h2>
    <p>Stack frames use <strong>canaries</strong>, <em>ASLR</em>, and <u>NX bits</u>.</p>
    <table>
      <tr><th>Control</th><th>Goal</th></tr>
      <tr><td><strong>ASLR</strong></td><td>Randomize <u>addresses</u></td></tr>
      <tr><td><em>DEP/NX</em></td><td>Prevent stack execution</td></tr>
    </table>
    <p><img src="data:image/png;base64,${sampleBase64}" alt="Stack Diagram" /></p>
  `;

  const result = await convertHtmlToLectureContent(html, { extractFigures: true });
  assert.match(result.text, /## Memory Protection/);
  assert.match(result.text, /\*\*canaries\*\*/);
  assert.match(result.text, /\*ASLR\*/);
  assert.match(result.text, /<u>NX bits<\/u>/);
  assert.match(result.text, /\|\s*Control\s*\|\s*Goal\s*\|/);
  assert.match(result.text, /\|\s*\*\*ASLR\*\*\s*\|\s*Randomize <u>addresses<\/u>\s*\|/);
  assert.match(result.text, /!\[Stack Diagram\]\(fig:fig_doc_1\)/);
  assert.equal(result.figures.length, 1);
  assert.equal(result.figures[0].id, 'fig_doc_1');
});

test('extractPptxContentAndFigures preserves slide tables, bold/italic/underline runs, and inline picture refs', async () => {
  const zip = new JSZip();
  const fakePng = new Uint8Array(600).fill(137);
  zip.file('ppt/media/chart1.png', fakePng);
  zip.file(
    'ppt/slides/_rels/slide1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
     <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
       <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/chart1.png"/>
     </Relationships>`
  );
  zip.file(
    'ppt/slides/slide1.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
     <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
            xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
       <p:cSld><p:spTree>
         <p:sp><p:txBody>
           <a:p><a:r><a:rPr b="1"/><a:t>Access Control Summary</a:t></a:r></a:p>
           <a:p>
             <a:r><a:rPr i="1"/><a:t>Least privilege</a:t></a:r>
             <a:r><a:t> and </a:t></a:r>
             <a:r><a:rPr u="sng"/><a:t>auditability</a:t></a:r>
           </a:p>
         </p:txBody></p:sp>
         <p:graphicFrame><a:graphic><a:graphicData>
           <a:tbl>
             <a:tr>
               <a:tc><a:txBody><a:p><a:r><a:t>Model</a:t></a:r></a:p></a:txBody></a:tc>
               <a:tc><a:txBody><a:p><a:r><a:t>Rule</a:t></a:r></a:p></a:txBody></a:tc>
             </a:tr>
             <a:tr>
               <a:tc><a:txBody><a:p><a:r><a:rPr b="1"/><a:t>RBAC</a:t></a:r></a:p></a:txBody></a:tc>
               <a:tc><a:txBody><a:p><a:r><a:t>Role-based permissions</a:t></a:r></a:p></a:txBody></a:tc>
             </a:tr>
           </a:tbl>
         </a:graphicData></a:graphic></p:graphicFrame>
         <p:pic><p:blipFill><a:blip r:embed="rId5"/></p:blipFill></p:pic>
       </p:spTree></p:cSld>
     </p:sld>`
  );

  const bytes = await zip.generateAsync({ type: 'uint8array' });
  const result = await extractPptxContentAndFigures(bytes);

  assert.match(result.text, /\*\*Access Control Summary\*\*/);
  assert.match(result.text, /\*Least privilege\* and <u>auditability<\/u>/);
  assert.match(result.text, /\|\s*Model\s*\|\s*Rule\s*\|/);
  assert.match(result.text, /\|\s*\*\*RBAC\*\*\s*\|\s*Role-based permissions\s*\|/);
  assert.match(result.text, /!\[Figure 1 \(Slide 1\)\]\(fig:fig_s1_1\)/);
  assert.equal(result.figures.length, 1);
});

test('extractDocxContentAndFigures extracts styles, bold/italic/underline, bullet lists, tables, and inline figures', async () => {
  const zip = new JSZip();
  const fakePng = new Uint8Array(600).fill(65);
  fakePng[0] = 0x89;
  fakePng[1] = 0x50;
  fakePng[2] = 0x4e;
  fakePng[3] = 0x47;
  zip.file('word/media/architecture.png', fakePng);

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
     <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
       <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/architecture.png"/>
     </Relationships>`
  );

  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
     <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
       <w:style w:type="paragraph" w:styleId="Title">
         <w:name w:val="Title"/>
         <w:rPr><w:b/></w:rPr>
       </w:style>
       <w:style w:type="paragraph" w:styleId="Heading3">
         <w:name w:val="heading 3"/>
         <w:pPr><w:outlineLvl w:val="2"/></w:pPr>
         <w:rPr><w:b/></w:rPr>
       </w:style>
     </w:styles>`
  );

  zip.file(
    'word/numbering.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
     <w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
       <w:abstractNum w:abstractNumId="1">
         <w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl>
       </w:abstractNum>
       <w:num w:numId="5"><w:abstractNumId w:val="1"/></w:num>
     </w:numbering>`
  );

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
     <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
                 xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"
                 xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
                 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                 xmlns:v="urn:schemas-microsoft-com:vml">
       <w:body>
         <w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Introduction to Information Security</w:t></w:r></w:p>
         <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Definition:</w:t></w:r></w:p>
         <w:p>
           <w:r><w:t>Protects </w:t></w:r>
           <w:r><w:rPr><w:i/></w:rPr><w:t>confidential</w:t></w:r>
           <w:r><w:t> and </w:t></w:r>
           <w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>critical</w:t></w:r>
           <w:r><w:t> assets.</w:t></w:r>
         </w:p>
         <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="5"/></w:numPr></w:pPr><w:r><w:t>Unauthorized access</w:t></w:r></w:p>
         <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="5"/></w:numPr></w:pPr><w:r><w:t>Disclosure</w:t></w:r></w:p>
         <w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr><w:r><w:t>Data States</w:t></w:r></w:p>
         <w:tbl>
           <w:tr>
             <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>State</w:t></w:r></w:p></w:tc>
             <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Meaning</w:t></w:r></w:p></w:tc>
             <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Example</w:t></w:r></w:p></w:tc>
           </w:tr>
           <w:tr>
             <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Data at Rest</w:t></w:r></w:p></w:tc>
             <w:tc><w:p><w:r><w:t>Data stored somewhere</w:t></w:r></w:p></w:tc>
             <w:tc><w:p><w:r><w:t>Database, hard drive</w:t></w:r></w:p></w:tc>
           </w:tr>
         </w:tbl>
         <w:p>
           <mc:AlternateContent>
             <mc:Choice><w:drawing><a:blip r:embed="rId4"/></w:drawing></mc:Choice>
             <mc:Fallback><v:imagedata r:id="rId4"/><w:t>FallbackDuplicateText</w:t></mc:Fallback>
           </mc:AlternateContent>
         </w:p>
       </w:body>
     </w:document>`
  );

  const bytes = await zip.generateAsync({ type: 'uint8array' });
  const result = await extractDocxContentAndFigures(bytes);

  assert.match(result.text, /^# Introduction to Information Security/m);
  assert.match(result.text, /\*\*Definition:\*\*/);
  assert.match(result.text, /\*confidential\* and <u>critical<\/u> assets\./);
  assert.match(result.text, /- Unauthorized access\n- Disclosure/);
  assert.match(result.text, /### Data States/);
  assert.match(result.text, /\|\s*\*\*State\*\*\s*\|\s*\*\*Meaning\*\*\s*\|\s*\*\*Example\*\*\s*\|/);
  assert.match(result.text, /\|\s*\*\*Data at Rest\*\*\s*\|\s*Data stored somewhere\s*\|\s*Database, hard drive\s*\|/);
  assert.match(result.text, /!\[Figure 1\]\(fig:fig_doc_1\)/);
  assert.ok(!result.text.includes('FallbackDuplicateText'));
  assert.equal(result.figures.length, 1);
  assert.equal(result.figures[0].id, 'fig_doc_1');
});
