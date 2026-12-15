import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchOptions } from '../src/names.ts';

const OPTS = [
  { value: 'sales', label: 'فروش و بازاریابی' },
  { value: 'visitor', label: 'فروش و بازاریابی - ویزیتور' },
  { value: 'developer', label: 'توسعه نرم افزار و برنامه نویسی', labelEn: 'Software Development' },
  { value: 'py', label: 'برنامه‌نویسی Python و Django' },
];
const vals = (q: string) => matchOptions(q, OPTS).map((o) => o.value);

test('an exact label, English label or value gives only that option', () => {
  assert.deepEqual(vals('فروش و بازاریابی'), ['sales']);
  assert.deepEqual(vals('software development'), ['developer']);
  assert.deepEqual(vals('visitor'), ['visitor']);
});

test('otherwise every option that contains the words counts, whatever the spacing', () => {
  assert.deepEqual(vals('فروش'), ['sales', 'visitor']);
  assert.deepEqual(vals('برنامه‌نویسی'), ['developer', 'py']);
});

test('whole words only, and a Persian skill spelling matches the Latin one', () => {
  assert.deepEqual(vals('فرو'), []);
  assert.deepEqual(vals('پایتون'), ['py']);
  assert.deepEqual(vals('  '), []);
});
