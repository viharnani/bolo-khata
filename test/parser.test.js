import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, matchCustomers, findAmount, normalize, translit } from '../public/parser.js';

const amt = (s) => findAmount(normalize(s).split(' '))?.value;

test('amounts: digits, Hindi words, English words, fractions', () => {
  assert.equal(amt('340'), 340);
  assert.equal(amt('do sau'), 200);
  assert.equal(amt('dedh sau'), 150);
  assert.equal(amt('dhaai sau'), 250);
  assert.equal(amt('saadhe teen sau'), 350);
  assert.equal(amt('teen hazaar'), 3000);
  assert.equal(amt('two hundred fifty'), 250);
  assert.equal(amt('do kilo atta 120 ka'), 120);
  assert.equal(amt('₹1,250'), 1250);
});

test('credit in Hinglish with items', () => {
  const r = parse('Ramesh ko 340 ka udhaar, do kilo atta aur tel');
  assert.equal(r.intent, 'credit');
  assert.equal(r.name, 'Ramesh');
  assert.equal(r.amount, 340);
  assert.deepEqual(r.items, ['2 kilo atta', 'tel']);
});

test('credit in Devanagari (what hi-IN speech recognition returns)', () => {
  const r = parse('रमेश को ३४० का उधार');
  assert.equal(r.intent, 'credit');
  assert.equal(r.name, 'Ramesh');
  assert.equal(r.amount, 340);
});

test('payment variants', () => {
  for (const s of ['Ramesh ne 200 diye', 'Ramesh se 200 mile', 'Ramesh ne 200 jama kiye', 'Ramesh paid 200', 'रमेश ने 200 दिए']) {
    const r = parse(s);
    assert.equal(r.intent, 'payment', s);
    assert.equal(r.amount, 200, s);
  }
});

test('two-word names and English order', () => {
  const r = parse('Sunita Devi ko paanch sau ka udhaar');
  assert.equal(r.name, 'Sunita Devi');
  assert.equal(r.amount, 500);
  const e = parse('give Mohan 120 credit for milk');
  assert.equal(e.intent, 'credit');
  assert.equal(e.name, 'Mohan');
  assert.deepEqual(e.items, ['milk']);
});

test('questions and commands', () => {
  assert.equal(parse('Ramesh ka hisaab').intent, 'balance');
  assert.equal(parse('Ramesh ka kitna baaki hai').name, 'Ramesh');
  assert.equal(parse('aaj kitna udhaar gaya').intent, 'today');
  assert.equal(parse('sabse zyada baaki kiska hai').intent, 'top');
  assert.equal(parse('galat hai, cancel karo').intent, 'undo');
  assert.equal(parse('haan').intent, 'confirm');
  assert.equal(parse('nahi').intent, 'reject');
});

test('missing parts are reported, not guessed', () => {
  assert.equal(parse('340 ka udhaar').reason, 'name');
  assert.equal(parse('Ramesh ko udhaar likho').reason, 'amount');
});

test('Kaun sa Ramesh: ambiguous names return every candidate', () => {
  const cs = [{ name: 'Ramesh Kumar' }, { name: 'Ramesh Gupta' }, { name: 'Suresh' }];
  assert.equal(matchCustomers('Ramesh', cs).length, 2);
  assert.equal(matchCustomers('Ramesh Gupta', cs).length, 1);
  assert.equal(matchCustomers('Suresh', cs)[0].name, 'Suresh');
  assert.equal(matchCustomers('Mohammad', [{ name: 'Mohammed' }]).length, 1);
});

test('Devanagari names become everyday Roman spellings', () => {
  for (const [hi, en] of [['रमेश', 'ramesh'], ['सुनीता', 'sunita'], ['मोहन', 'mohan'], ['लक्ष्मी', 'lakshmi'], ['इरफ़ान', 'irfan'], ['गुप्ता', 'gupta'], ['सुनीता देवी', 'sunita devi']])
    assert.equal(translit(hi), en, hi);
  assert.equal(parse('सुनीता देवी ने 500 दिए').name, 'Sunita Devi');
});
