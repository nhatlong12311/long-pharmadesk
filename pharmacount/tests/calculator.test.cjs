'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {create} = require('../calculator.js');

function enter(keys, calculator = create()) {
  for (const key of keys) calculator.press(key);
  return calculator.read();
}

test('a shelf calculation updates the expression and count on each keystroke', () => {
  const calc = create();
  const empty = {expression:'', result:'0', value:null, error:''};
  assert.deepEqual(calc.read(), empty);
  const result = {expression:'7 × 4 × 5 + 12', result:'152', value:152, error:''};
  assert.deepEqual(enter('7*4*5+12'), result);
  assert.equal(enter('7*4', calc).value, 28);
  assert.equal(enter('*5', calc).value, 140);
  assert.equal(enter('+1', calc).value, 141);
  assert.deepEqual(calc.press('2'), result);
  assert.equal(enter('+8', calc).value, 160);
  assert.deepEqual(calc.press('AC'), empty);
});

test('operators respect precedence, left associativity, signed quantities and zero', () => {
  for (const [keys,expected] of [
    ['2+3*4',14], ['24/4/3',2], ['24/4*3',18], ['10-2-3',5],
    ['-2*3-5',-11], ['3-5*2',-7], ['8-8',0], ['0',0], ['2+/-*3',6]
  ]) assert.equal(enter(keys).value, expected, keys);
});

test('optional equals turns the current live total into the next operand', () => {
  const calc = create();
  assert.equal(enter('9*6+4*5*6', calc).value, 174);
  assert.deepEqual(calc.press('='), {expression:'174', result:'174', value:174, error:''});
  assert.deepEqual(enter('*2', calc), {expression:'174 × 2', result:'348', value:348, error:''});
  assert.equal(enter('9*6+4*5*6*2').value, 294);
  assert.equal(enter('3-7=*2').value, -8);
  assert.equal(enter('3-3=+5').value, 5);
  assert.equal(enter('1/3=*3').value, 1);
  assert.equal(enter('1/3==*3=+1').value, 2);
});

test('editing or clearing a folded result never reuses a hidden operand', () => {
  const calc = create();
  assert.equal(enter('4*5=8', calc).value, 8);
  assert.equal(enter('=.5*2', calc).value, 1);
  enter('/3=*', calc);
  assert.equal(calc.press('Backspace').result, '0,333333333333…');
  assert.deepEqual(calc.press('Backspace'), create().read());
  enter('7/2=', calc);
  assert.deepEqual(calc.press('AC'), create().read());
  assert.equal(enter('4*5', calc).value, 20);
});

test('equals cannot fold pending or invalid calculations and bounds fraction growth', () => {
  for (const keys of ['', '-', '2+', '3.', '5/0', '9007199254740991+1']) {
    const calc = create();
    const before = enter(keys, calc);
    assert.equal(before.value, null);
    assert.deepEqual(calc.press('='), before);
  }
  assert.equal(enter('1/3=' + '*3=/3='.repeat(300) + '*3').value, 1);
  const huge = enter('1' + '/10000000000='.repeat(40));
  assert.match(huge.error, /quá dài/);
  assert.equal(huge.value, null);
});

test('decimal and repeating fractions remain exact and never round into a count', () => {
  assert.deepEqual(enter('7/2'), {expression:'7 ÷ 2', result:'3,5', value:null, error:''});
  assert.equal(enter('1/3*3').value, 1);
  assert.equal(enter('1/3+1/3+1/3').value, 1);
  assert.equal(enter('.1+.2+.7').value, 1);
  assert.equal(enter('1/0.5').value, 2);
  assert.equal(enter('0.99999999999999999').value, null);
  assert.equal(enter('1/3').result, '0,333333333333…');
});

test('unfinished input, operator replacement and deletion allow corrections before applying', () => {
  const calc = create();
  assert.equal(enter('-', calc).value, null);
  assert.deepEqual(enter('7*', calc), {expression:'−7 ×', result:'−7', value:null, error:''});
  assert.equal(enter('2', calc).value, -14);
  assert.equal(calc.press('Backspace').value, null);
  assert.equal(enter('+9', calc).value, 2);
  assert.equal(enter('..', calc).value, null);
  assert.equal(calc.press('Backspace').value, 2);
  assert.equal(calc.press('Backspace').value, null);
  assert.equal(calc.press('Backspace').value, -7);
});

test('division by zero, unsafe results and oversized input cannot be transferred', () => {
  const calc = create();
  assert.match(enter('4/0', calc).error, /chia cho 0/);
  assert.equal(calc.read().value, null);
  calc.press('Backspace');
  assert.equal(calc.press('2').value, 2);
  assert.equal(enter('9007199254740991').value, Number.MAX_SAFE_INTEGER);
  for (const keys of ['9007199254740991+1','-9007199254740991-1','0/0','1+'.repeat(500)]) {
    const result = enter(keys);
    assert.equal(result.value, null);
    assert.ok(result.error);
    assert.ok(result.expression.length < 600);
  }
  const before = calc.read();
  for (const invalid of ['2+99','1e3','(','NaN','Infinity',null]) assert.deepEqual(calc.press(invalid), before);
});
