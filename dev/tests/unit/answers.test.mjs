import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, distance, checkAnswer, suggestForLabels } from '../../../js/answers.js';

const result = (...a) => checkAnswer(...a).result;

test('case, spacing, hyphens, apostrophes, accents and a leading article are ignored', () => {
  assert.equal(normalize("  The  Bowman’s-Capsule. "), 'bowmans capsule');
  assert.equal(result('LEFT  VENTRICLE', ['Left ventricle']), 'correct');
  assert.equal(result("bowman's capsule", ['Bowmans capsule']), 'correct');
  assert.equal(result('T tubule', ['T-tubule']), 'correct');
  assert.equal(result('Meniere disease', ['Ménière disease']), 'correct');
  assert.equal(normalize('a'), 'a'); // an article alone is still an answer
});

test('articles before a term that itself starts with a letter: the A band', () => {
  for (const typed of ['A band', 'the A band', 'an A band']) assert.equal(result(typed, ['A band']), 'correct', typed);
  assert.equal(result('I band', ['A band'], ['A band', 'I band']), 'wrong');
  assert.deepEqual(checkAnswer('the A band', ['I band'], ['A band', 'I band']), { result: 'wrong', confusedWith: 'A band' });
});

test('"&", optional spaces, and an explanation in parentheses', () => {
  assert.equal(result('flexion and extension', ['Flexion & extension']), 'correct');
  assert.equal(result('anteroposterior', ['Antero-posterior']), 'correct');
  assert.equal(result('antero posterior', ['Anteroposterior']), 'correct');
  assert.equal(result('atrophy', ['Atrophy (shrinking of cells)']), 'correct');
  assert.equal(result('atrophy (shrinking of cells)', ['Atrophy (shrinking of cells)']), 'correct');
  assert.equal(result('shrinking of cells', ['Atrophy (shrinking of cells)']), 'wrong');
  assert.equal(result('anything', ['(only a note)']), 'wrong');
});

test('any accepted answer matches', () => {
  const answers = ['Zygomatic bone', 'Zygoma', 'Cheekbone'];
  for (const a of answers) assert.equal(result(a.toLowerCase(), answers), 'correct');
  assert.equal(result('maxilla', answers), 'wrong');
});

test('small misspellings are close, never correct', () => {
  assert.equal(result('clavical', ['Clavicle']), 'wrong'); // two edits in a short word
  assert.equal(result('clavicel', ['Clavicle']), 'close'); // swapped letters
  assert.equal(result('gastrocnemeus', ['Gastrocnemius']), 'close');
  assert.equal(result('ileum', ['Ilium']), 'close');       // the reason close is not correct
  assert.equal(result('rib', ['Rim']), 'wrong');           // short words need an exact match
});

test('an answer that belongs to another structure is wrong, not close', () => {
  const r = checkAnswer('ileum', ['Ilium'], ['Ilium', 'Ileum']);
  assert.deepEqual(r, { result: 'wrong', confusedWith: 'Ileum' });
  assert.equal(result('adduction', ['Abduction'], ['Adduction']), 'wrong');
});

test('blank and punctuation-only answers are blank', () => {
  assert.equal(result('', ['x']), 'blank');
  assert.equal(result(' ?! ', ['x']), 'blank');
});

test('edit distance and label suggestions', () => {
  assert.equal(distance('', 'abc'), 3);
  assert.equal(distance('kitten', 'sitting'), 3);
  assert.equal(distance('ab', 'ba'), 1);
  assert.deepEqual([suggestForLabels(8, 8), suggestForLabels(8, 10), suggestForLabels(7, 10)], ['good', 'hard', 'again']);
});
