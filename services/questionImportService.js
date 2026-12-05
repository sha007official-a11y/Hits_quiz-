const fs = require('fs');
const path = require('path');
const { parse: parseCsv } = require('csv-parse/sync');
const XLSX = require('xlsx');
const mammoth = require('mammoth');
const { PDFParse } = require('pdf-parse');
const { db } = require('../config/database');
const {
  normalizeQuestionTextKey,
  resolveOrCreateTargetSet,
  validateAndDedupeBatchAgainstSet,
} = require('./questionSetService');

const VALID_ANSWERS = new Set(['A', 'B', 'C', 'D']);

const insertBankQuestionStmt = db.prepare(
  `INSERT INTO questions
     (quiz_id, question_set_id, question_text, option_a, option_b, option_c, option_d, correct_answer, marks, status)
   VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'approved')`
);

const touchQuestionSetUpdatedStmt = db.prepare(
  `UPDATE question_sets SET updated_at = datetime('now') WHERE id = ?`
);

const countAllQuestionsStmt = db.prepare(
  `SELECT COUNT(*) AS total
   FROM questions q
   LEFT JOIN question_sets qs ON qs.id = q.question_set_id
   WHERE q.status = 'approved'
     AND (q.question_set_id IS NULL OR qs.is_archived = 0)`
);

function createImportError(message, extra = {}) {
  const err = new Error(message);
  err.status = 400;
  Object.assign(err, extra);
  return err;
}

/**
 * Validates file signature / magic bytes against the declared extension.
 */
function validateQuestionFileFormat(filePath, ext) {
  const stats = fs.statSync(filePath);
  if (stats.size === 0) {
    throw createImportError('The uploaded file is empty.');
  }

  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(Math.min(stats.size, 8192));
  try {
    fs.readSync(fd, buf, 0, buf.length, 0);
  } finally {
    fs.closeSync(fd);
  }

  const isZip =
    buf.length >= 4 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07) &&
    (buf[3] === 0x04 || buf[3] === 0x06 || buf[3] === 0x08);

  const isOle2 =
    buf.length >= 8 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0 &&
    buf[4] === 0xa1 &&
    buf[5] === 0xb1 &&
    buf[6] === 0x1a &&
    buf[7] === 0xe1;

  const isPdf =
    buf.length >= 5 &&
    buf[0] === 0x25 &&
    buf[1] === 0x50 &&
    buf[2] === 0x44 &&
    buf[3] === 0x46 &&
    buf[4] === 0x2d;

  if (ext === '.xlsx' || ext === '.docx') {
    if (!isZip) {
      throw createImportError(
        `Invalid ${ext} file format. File contents do not match an Office Open XML document.`
      );
    }
    return;
  }

  if (ext === '.xls') {
    if (!isOle2) {
      throw createImportError(
        'Invalid .xls file format. File contents do not match a legacy Excel (.xls) workbook.'
      );
    }
    return;
  }

  if (ext === '.pdf') {
    if (!isPdf) {
      throw createImportError(
        'Invalid .pdf file format. File contents do not match a valid PDF document.'
      );
    }
    return;
  }

  if (ext === '.csv' || ext === '.txt') {
    if (isZip || isOle2 || isPdf || buf.includes(0x00)) {
      throw createImportError(
        `Invalid ${ext} file format. Binary content is not allowed in a ${ext} file.`
      );
    }
    return;
  }

  throw createImportError(
    'Unsupported file format. Supported formats: .csv, .xlsx, .xls, .pdf, .docx, .txt.'
  );
}

function normalizeAnswerValue(raw) {
  const cleaned = String(raw ?? '').trim().toUpperCase();
  if (!cleaned) return '';

  if (VALID_ANSWERS.has(cleaned)) {
    return cleaned;
  }

  const match = cleaned.match(/^(?:OPTION\s*)?\(?([A-D])\)?(?:[.):\s].*)?$/);
  if (match && VALID_ANSWERS.has(match[1])) {
    return match[1];
  }

  return '';
}

function normalizeMarksValue(raw) {
  const str = String(raw ?? '').trim();
  if (!str) return null;
  const num = Number.parseInt(str, 10);
  if (!Number.isInteger(num) || num < 1 || String(num) !== str) {
    const match = str.match(/(\d+)/);
    if (!match) return null;
    const parsed = Number.parseInt(match[1], 10);
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
  }
  return num;
}

function finalizeExtractedQuestion(candidate, fallbackIndex) {
  const questionText = String(candidate.question_text ?? '').trim();
  const optionA = String(candidate.option_a ?? '').trim();
  const optionB = String(candidate.option_b ?? '').trim();
  const optionC = String(candidate.option_c ?? '').trim();
  const optionD = String(candidate.option_d ?? '').trim();
  const correctAnswer = normalizeAnswerValue(candidate.correct_answer);
  const marks = normalizeMarksValue(candidate.marks);

  const issues = [];
  if (!questionText) issues.push('Question text is missing');
  if (!optionA) issues.push('Option A is missing');
  if (!optionB) issues.push('Option B is missing');
  if (!optionC) issues.push('Option C is missing');
  if (!optionD) issues.push('Option D is missing');
  if (!correctAnswer) issues.push('Answer Required');

  let status = 'Ready';
  if (!correctAnswer && (!optionA || !optionB || !optionC || !optionD)) {
    status = 'Incomplete Options & Answer Required';
  } else if (!correctAnswer) {
    status = 'Answer Required';
  } else if (!optionA || !optionB || !optionC || !optionD || !questionText) {
    status = 'Incomplete Options';
  }

  return {
    temp_id: fallbackIndex,
    question_number:
      String(candidate.question_number ?? '').trim() || `Q${fallbackIndex}`,
    question_text: questionText,
    option_a: optionA,
    option_b: optionB,
    option_c: optionC,
    option_d: optionD,
    correct_answer: correctAnswer,
    marks,
    marks_missing: marks === null,
    status,
    issues,
    is_valid: issues.length === 0 && marks !== null,
  };
}

function readStructuredSpreadsheetRows(filePath, ext) {
  if (ext === '.csv') {
    const rawText = fs.readFileSync(filePath, 'utf8');
    if (!rawText.trim()) {
      throw createImportError('The uploaded CSV file contains no data.');
    }
    try {
      return parseCsv(rawText, {
        columns: false,
        bom: true,
        skip_empty_lines: false,
        relax_column_count: true,
        trim: false,
      });
    } catch (err) {
      throw createImportError(`Unable to parse CSV file: ${err.message}`);
    }
  }

  let workbook;
  try {
    workbook = XLSX.readFile(filePath, {
      raw: false,
      cellText: true,
      cellDates: false,
    });
  } catch (err) {
    throw createImportError(`Unable to read Excel workbook: ${err.message}`);
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw createImportError('The uploaded Excel workbook contains no worksheets.');
  }

  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet || !sheet['!ref']) {
    throw createImportError('The uploaded Excel worksheet is empty.');
  }

  const range = XLSX.utils.decode_range(sheet['!ref']);
  const rows = [];
  for (let r = range.s.r; r <= range.e.r; r += 1) {
    const row = [];
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr];
      if (!cell) {
        row.push('');
      } else if (typeof cell.w === 'string') {
        row.push(cell.w);
      } else if (cell.v !== undefined && cell.v !== null) {
        row.push(String(cell.v));
      } else {
        row.push('');
      }
    }
    rows.push(row);
  }
  return rows;
}

const HEADER_ALIASES = {
  question_number: ['question_number', 'question_no', 'q_no', 'qno', 'no', '#'],
  question_text: ['question_text', 'question', 'q_text', 'prompt'],
  option_a: ['option_a', 'opt_a', 'a', 'choice_a'],
  option_b: ['option_b', 'opt_b', 'b', 'choice_b'],
  option_c: ['option_c', 'opt_c', 'c', 'choice_c'],
  option_d: ['option_d', 'opt_d', 'd', 'choice_d'],
  correct_answer: ['correct_answer', 'answer', 'ans', 'correct', 'key'],
  marks: ['marks', 'mark', 'points', 'score'],
};

function mapStructuredHeaders(headerRow) {
  const normalized = headerRow.map((h) =>
    String(h ?? '')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_')
  );

  const indexMap = {};
  for (const [canonical, aliases] of Object.entries(HEADER_ALIASES)) {
    const foundIdx = normalized.findIndex((col) => aliases.includes(col));
    if (foundIdx !== -1) {
      indexMap[canonical] = foundIdx;
    }
  }

  const requiredCols = ['question_text', 'option_a', 'option_b', 'option_c', 'option_d'];
  const missing = requiredCols.filter((c) => !(c in indexMap));
  if (missing.length > 0) {
    throw createImportError(
      `Missing required column(s): ${missing.join(', ')}. Expected columns: question_text, option_a, option_b, option_c, option_d, correct_answer, marks.`
    );
  }

  return indexMap;
}

function extractQuestionsFromSpreadsheet(filePath, ext) {
  const rows = readStructuredSpreadsheetRows(filePath, ext);
  if (!rows.length) {
    throw createImportError('The uploaded spreadsheet is empty.');
  }

  const colMap = mapStructuredHeaders(rows[0]);
  const extracted = [];

  rows.slice(1).forEach((row) => {
    const isBlank = row.every((cell) => String(cell ?? '').trim() === '');
    if (isBlank) return;

    extracted.push(
      finalizeExtractedQuestion(
        {
          question_number:
            'question_number' in colMap ? row[colMap.question_number] : '',
          question_text: row[colMap.question_text],
          option_a: row[colMap.option_a],
          option_b: row[colMap.option_b],
          option_c: row[colMap.option_c],
          option_d: row[colMap.option_d],
          correct_answer:
            'correct_answer' in colMap ? row[colMap.correct_answer] : '',
          marks: 'marks' in colMap ? row[colMap.marks] : '',
        },
        extracted.length + 1
      )
    );
  });

  if (extracted.length === 0) {
    throw createImportError('No question rows were found in the uploaded file.');
  }

  return extracted;
}

/**
 * Splits lines containing inline options like "A. Foo  B. Bar  C. Baz  D. Qux".
 */
function expandInlineTokens(line) {
  // Split before option markers B/C/D when multiple options sit on one line
  return line
    .replace(/\s+(?=(?:\(?[B-D]\)|[B-D][.)])\s+)/gi, '\n')
    .replace(/\s+(?=(?:Correct\s*Answer|Answer|Ans|Marks?)\s*[:.-])/gi, '\n')
    .split('\n');
}

function extractInlineMarks(text) {
  if (!text) return { cleaned: text, marks: null };
  let foundMarks = null;
  const cleaned = text
    .replace(/(?:\(|\[)\s*(\d+)\s*marks?\s*(?:\)|\])/gi, (_, num) => {
      foundMarks = Number.parseInt(num, 10);
      return '';
    })
    .trim();
  return { cleaned, marks: foundMarks };
}

/**
 * Deterministic question-paper parser for TXT, DOCX, and PDF text.
 * Never invents missing answers or options.
 */
function parseQuestionPaperText(rawText) {
  const normalizedText = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ');

  const rawLines = normalizedText.split('\n');
  const lines = [];
  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    expandInlineTokens(trimmed).forEach((sub) => {
      const s = sub.trim();
      if (s) lines.push(s);
    });
  }

  const questions = [];
  let current = null;
  let activeField = null; // 'question' | 'A' | 'B' | 'C' | 'D'

  const qStartRegex =
    /^(?:Q(?:uestion)?\s*\.?\s*(\d+)|(\d+))\s*(?:[.):-])\s*(.+)$/i;
  const optionRegex = /^(?:Option\s*)?(?:\(([A-Da-d])\)|([A-Da-d])[.):])\s*(.*)$/i;
  const answerRegex =
    /^(?:Correct\s*Answer|Answer|Ans|Key)\s*[:.-]?\s*(.*)$/i;
  const marksRegex = /^Marks?\s*[:.-]?\s*(\d+)\b/i;

  function flushCurrent() {
    if (!current) return;
    const hasMeaningfulContent =
      current.question_text.trim() ||
      current.option_a.trim() ||
      current.option_b.trim() ||
      current.option_c.trim() ||
      current.option_d.trim();
    if (hasMeaningfulContent) {
      questions.push(finalizeExtractedQuestion(current, questions.length + 1));
    }
    current = null;
    activeField = null;
  }

  for (const line of lines) {
    if (!line) {
      continue;
    }

    const qMatch = line.match(qStartRegex);
    if (qMatch) {
      // Avoid mistaking "1." inside an already started question if options haven't appeared?
      // Question numbers start a new block cleanly.
      flushCurrent();
      const qNum = qMatch[1] || qMatch[2];
      const { cleaned, marks } = extractInlineMarks(qMatch[3]);
      current = {
        question_number: `Q${qNum}`,
        question_text: cleaned,
        option_a: '',
        option_b: '',
        option_c: '',
        option_d: '',
        correct_answer: '',
        marks,
      };
      activeField = 'question';
      continue;
    }

    if (!current) {
      continue;
    }

    const ansMatch = line.match(answerRegex);
    if (ansMatch) {
      const { cleaned, marks } = extractInlineMarks(ansMatch[1]);
      if (marks !== null && current.marks === null) {
        current.marks = marks;
      }
      current.correct_answer = normalizeAnswerValue(cleaned);
      activeField = null;
      continue;
    }

    const marksMatch = line.match(marksRegex);
    if (marksMatch) {
      current.marks = Number.parseInt(marksMatch[1], 10);
      activeField = null;
      continue;
    }

    const optMatch = line.match(optionRegex);
    if (optMatch) {
      const letter = (optMatch[1] || optMatch[2]).toUpperCase();
      const { cleaned, marks } = extractInlineMarks(optMatch[3]);
      if (marks !== null && current.marks === null) {
        current.marks = marks;
      }
      const key = `option_${letter.toLowerCase()}`;
      current[key] = cleaned;
      activeField = letter;
      continue;
    }

    // Continuation line for multi-line question text or option text
    const { cleaned, marks } = extractInlineMarks(line);
    if (marks !== null && current.marks === null) {
      current.marks = marks;
    }
    if (activeField === 'question') {
      current.question_text = `${current.question_text} ${cleaned}`.trim();
    } else if (activeField && ['A', 'B', 'C', 'D'].includes(activeField)) {
      const key = `option_${activeField.toLowerCase()}`;
      current[key] = `${current[key]} ${cleaned}`.trim();
    }
  }

  flushCurrent();
  return questions;
}

async function extractTextFromDocument(filePath, ext) {
  if (ext === '.txt') {
    return fs.readFileSync(filePath, 'utf8');
  }

  if (ext === '.docx') {
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value || '';
  }

  if (ext === '.pdf') {
    const buffer = fs.readFileSync(filePath);
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      const cleaned = String(result.text || '')
        .replace(/^--\s*\d+\s+of\s+\d+\s*--$/gm, '')
        .trim();

      if (cleaned.length < 15) {
        throw createImportError(
          'No selectable text was found in this PDF. It appears to be a scanned/image-based PDF; OCR is required to extract questions.'
        );
      }

      return cleaned;
    } finally {
      await parser.destroy();
    }
  }

  throw createImportError(`Unsupported text document format: ${ext}`);
}

/**
 * Extracts questions from CSV, XLSX, XLS, PDF, DOCX, or TXT for admin review.
 * Does not persist to the Question Bank until reviewed and approved.
 */
async function extractQuestionsFromFile(filePath, originalName, options = {}) {
  const ext = path.extname(originalName || filePath || '').toLowerCase();
  validateQuestionFileFormat(filePath, ext);

  let questions;
  if (ext === '.csv' || ext === '.xlsx' || ext === '.xls') {
    questions = extractQuestionsFromSpreadsheet(filePath, ext);
  } else {
    const text = await extractTextFromDocument(filePath, ext);
    questions = parseQuestionPaperText(text);
  }

  if (!questions || questions.length === 0) {
    throw createImportError(
      'No questions could be extracted from the uploaded file. Please verify the question formatting (e.g., Q1., A., B., C., D., Answer:, Marks:).'
    );
  }

  // Flag duplicates within the file and optionally against a target existing question set
  const targetSetId = Number.parseInt(options.questionSetId, 10);
  const existingKeys = new Set();
  if (Number.isInteger(targetSetId) && targetSetId > 0) {
    const rows = db
      .prepare("SELECT question_text FROM questions WHERE question_set_id = ? AND status = 'approved'")
      .all(targetSetId);
    for (const r of rows) {
      existingKeys.add(normalizeQuestionTextKey(r.question_text));
    }
  }

  const seenInFile = new Set();
  let duplicateCount = 0;
  questions = questions.map((q) => {
    const key = normalizeQuestionTextKey(q.question_text);
    const inFileDup = Boolean(key && seenInFile.has(key));
    const inSetDup = Boolean(key && existingKeys.has(key));
    if (key) seenInFile.add(key);

    const isDuplicate = inFileDup || inSetDup;
    if (isDuplicate) duplicateCount += 1;

    return {
      ...q,
      is_duplicate: isDuplicate,
      duplicate_reason: inFileDup
        ? 'Duplicate within uploaded file'
        : inSetDup
          ? 'Already exists in selected question set'
          : '',
    };
  });

  const readyCount = questions.filter((q) => q.is_valid).length;
  const answerRequiredCount = questions.filter((q) => !q.correct_answer).length;
  const incompleteOptionsCount = questions.filter(
    (q) => !q.option_a || !q.option_b || !q.option_c || !q.option_d || !q.question_text
  ).length;
  const marksMissingCount = questions.filter((q) => q.marks === null).length;

  return {
    fileType: ext.replace('.', '').toUpperCase(),
    summary: {
      totalExtracted: questions.length,
      readyCount,
      needsReviewCount: questions.length - readyCount,
      answerRequiredCount,
      incompleteOptionsCount,
      marksMissingCount,
      duplicateCount,
    },
    questions,
  };
}

/**
 * Validates and saves admin-approved questions into the target Question Set.
 */
function saveApprovedQuestions(questions, options = {}) {
  if (!Array.isArray(questions) || questions.length === 0) {
    throw createImportError('Select at least one valid question to import into the Question Bank.');
  }

  const saveTx = db.transaction(() => {
    const targetSet = resolveOrCreateTargetSet({
      question_set_id: options.question_set_id,
      set_title: options.set_title,
      set_description: options.set_description,
    });

    const { accepted, skippedDuplicateCount } = validateAndDedupeBatchAgainstSet(
      questions,
      targetSet.id,
      { skipDuplicates: Boolean(options.skip_duplicates) }
    );

    const insertedIds = [];
    for (const item of accepted) {
      const res = insertBankQuestionStmt.run(
        targetSet.id,
        item.question_text,
        item.option_a,
        item.option_b,
        item.option_c,
        item.option_d,
        item.correct_answer,
        item.marks
      );
      insertedIds.push(Number(res.lastInsertRowid));
    }

    touchQuestionSetUpdatedStmt.run(targetSet.id);
    return { targetSet, insertedIds, skippedDuplicateCount };
  });

  const { targetSet, insertedIds, skippedDuplicateCount } = saveTx();
  return {
    importedCount: insertedIds.length,
    insertedIds,
    skippedDuplicateCount,
    questionSet: {
      id: targetSet.id,
      title: targetSet.title,
      description: targetSet.description,
    },
    totalBankQuestions: countAllQuestionsStmt.get().total,
  };
}

function addSingleQuestion(payload) {
  const result = saveApprovedQuestions([payload], {
    question_set_id: payload.question_set_id,
    set_title: payload.set_title,
    set_description: payload.set_description,
  });
  return {
    id: result.insertedIds[0],
    questionSet: result.questionSet,
    totalBankQuestions: result.totalBankQuestions,
  };
}

function escapeLikePattern(term) {
  return term.replace(/[\\%_]/g, '\\$&');
}

function listQuestionBank({ search = '', page = 1, limit = 20, all = false, questionSetId = null } = {}) {
  const trimmedSearch = typeof search === 'string' ? search.trim() : '';
  const parsedSetId = Number.parseInt(questionSetId, 10);
  const hasSetFilter = Number.isInteger(parsedSetId) && parsedSetId > 0;

  const baseWhere = `
    q.status = 'approved'
    AND (q.question_set_id IS NULL OR qs.is_archived = 0)
    ${hasSetFilter ? 'AND q.question_set_id = ?' : ''}
  `;
  const baseParams = hasSetFilter ? [parsedSetId] : [];

  if (all) {
    const questions = db
      .prepare(
        `SELECT q.id, q.question_set_id, qs.title AS set_title, q.question_text, q.option_a, q.option_b,
                q.option_c, q.option_d, q.correct_answer, q.marks, q.status, q.created_at
         FROM questions q
         LEFT JOIN question_sets qs ON qs.id = q.question_set_id
         WHERE ${baseWhere}
         ORDER BY COALESCE(q.question_set_id, 0) ASC, q.id DESC`
      )
      .all(...baseParams);
    return {
      questions,
      pagination: {
        page: 1,
        limit: questions.length,
        total: questions.length,
        totalPages: 1,
      },
    };
  }

  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
  const offset = (safePage - 1) * safeLimit;

  if (trimmedSearch) {
    const pattern = `%${escapeLikePattern(trimmedSearch)}%`;
    const total = db
      .prepare(
        `SELECT COUNT(*) AS total
         FROM questions q
         LEFT JOIN question_sets qs ON qs.id = q.question_set_id
         WHERE ${baseWhere}
           AND (q.question_text LIKE ? ESCAPE '\\'
             OR q.option_a LIKE ? ESCAPE '\\'
             OR q.option_b LIKE ? ESCAPE '\\'
             OR q.option_c LIKE ? ESCAPE '\\'
             OR q.option_d LIKE ? ESCAPE '\\'
             OR COALESCE(qs.title, '') LIKE ? ESCAPE '\\')`
      )
      .get(...baseParams, pattern, pattern, pattern, pattern, pattern, pattern).total;

    const questions = db
      .prepare(
        `SELECT q.id, q.question_set_id, qs.title AS set_title, q.question_text, q.option_a, q.option_b,
                q.option_c, q.option_d, q.correct_answer, q.marks, q.status, q.created_at
         FROM questions q
         LEFT JOIN question_sets qs ON qs.id = q.question_set_id
         WHERE ${baseWhere}
           AND (q.question_text LIKE ? ESCAPE '\\'
             OR q.option_a LIKE ? ESCAPE '\\'
             OR q.option_b LIKE ? ESCAPE '\\'
             OR q.option_c LIKE ? ESCAPE '\\'
             OR q.option_d LIKE ? ESCAPE '\\'
             OR COALESCE(qs.title, '') LIKE ? ESCAPE '\\')
         ORDER BY q.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...baseParams, pattern, pattern, pattern, pattern, pattern, pattern, safeLimit, offset);

    return {
      questions,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  const total = db
    .prepare(
      `SELECT COUNT(*) AS total
       FROM questions q
       LEFT JOIN question_sets qs ON qs.id = q.question_set_id
       WHERE ${baseWhere}`
    )
    .get(...baseParams).total;

  const questions = db
    .prepare(
      `SELECT q.id, q.question_set_id, qs.title AS set_title, q.question_text, q.option_a, q.option_b,
              q.option_c, q.option_d, q.correct_answer, q.marks, q.status, q.created_at
       FROM questions q
       LEFT JOIN question_sets qs ON qs.id = q.question_set_id
       WHERE ${baseWhere}
       ORDER BY q.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...baseParams, safeLimit, offset);

  return {
    questions,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

module.exports = {
  validateQuestionFileFormat,
  parseQuestionPaperText,
  extractQuestionsFromFile,
  saveApprovedQuestions,
  addSingleQuestion,
  listQuestionBank,
};
