import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toLatinDigits, normKey, htmlToText, parseTomanAmount, cleanText } from '../src/text.ts';

test('toLatinDigits converts Persian and Arabic-Indic digits', () => {
  assert.equal(toLatinDigits('۱۲۳ و ٤٥٦'), '123 و 456');
});

test('cleanText decodes entities and collapses whitespace', () => {
  assert.equal(cleanText('  وب،&zwnj; برنامه&zwnj;نویسی \n و   نرم&zwnj;افزار '), 'وب،‌ برنامه‌نویسی و نرم‌افزار');
});

test('normKey ignores ZWNJ, Arabic letter variants, case and punctuation', () => {
  assert.equal(normKey('برنامه‌نويس  Python!'), normKey('برنامه نویس python'));
});

test('normKey unifies Arabic kaf with Persian kaf', () => {
  assert.equal(normKey('كارشناس'), normKey('کارشناس'));
});

test('htmlToText keeps line breaks between blocks and list items', () => {
  assert.equal(htmlToText('<div><strong>شرح</strong><br>خط دوم</div><ul><li>Python</li><li>Django</li></ul>'), 'شرح\nخط دوم\n- Python\n- Django');
});

test('parseTomanAmount reads a Persian formatted amount', () => {
  assert.equal(parseTomanAmount('از ۳۰,۰۰۰,۰۰۰ تومان'), 30_000_000);
});

test('parseTomanAmount returns null when there is no number', () => {
  assert.equal(parseTomanAmount('توافقی'), null);
});
