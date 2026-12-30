import assert from 'node:assert/strict';
import { test } from 'node:test';
import { creditPreview, isStampCard, maskPhone, phoneInputMask, progressText, stampFilled, textOn } from './loyalty.ts';

test('phone masks', () => {
  assert.equal(maskPhone('+5531999990001'), '(31) 9••••-0001');
  assert.equal(maskPhone(null), '');
  assert.equal(phoneInputMask('31999990000'), '(31) 99999-0000');
  assert.equal(phoneInputMask('+55 31 99999-0000'), '(31) 99999-0000');
  assert.equal(phoneInputMask('319'), '(31) 9');
});

test('credit preview and progress copy', () => {
  assert.equal(creditPreview({ ruleType: 'per_visit', amountPerPointCents: null }, 0), 1);
  assert.equal(creditPreview({ ruleType: 'per_amount', amountPerPointCents: 1000 }, 2599), 2);
  assert.equal(creditPreview({ ruleType: 'per_amount', amountPerPointCents: 1000 }, 999), 0);
  assert.equal(progressText(8, 10), '8/10 — faltam 2 pro prêmio');
  assert.equal(progressText(11, 10), '11/10 — prêmio liberado!');
});

test('text contrast over the program color', () => {
  assert.equal(textOn('#ffffff'), '#000000');
  assert.equal(textOn('#111827'), '#ffffff');
  assert.equal(textOn('#facc15'), '#000000');
});

test('stamp card: per_visit up to 12, filled capped at the goal', () => {
  assert.equal(isStampCard({ ruleType: 'per_visit', goal: 12 }), true);
  assert.equal(isStampCard({ ruleType: 'per_visit', goal: 13 }), false);
  assert.equal(isStampCard({ ruleType: 'per_amount', goal: 7 }), false);
  assert.equal(stampFilled(3, 7), 3);
  assert.equal(stampFilled(11, 7), 7);
});
