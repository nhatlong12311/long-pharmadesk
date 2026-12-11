'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {create, parsePack} = require('../catalog.js');

test('public catalog has exactly seven text fields per code in B C E F I K L order', () => {
  const context = {inventoryCatalog: {create: rows => rows}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../catalog-data.js'), 'utf8'), context);
  const rows = context.pharmaCatalog;
  assert.ok(rows.length > 5000);
  assert.ok(rows.every(row => row.length === 7 && row.every(v => typeof v === 'string')));
  assert.equal(new Set(rows.map(row => row[0].trim().toLowerCase())).size, rows.length);
  const source = create(rows);
  assert.equal(source.size, rows.length);
  assert.deepEqual(source.find({code: '  duphat201 ', unit: 'vien'}), {
    code:'DUPHAT201', name:'Duphaston', ingredient:'Dydrogesteron', strength:'10mg',
    unit:'Viên', packText:'Hộp 1 vỉ x 20 viên', manufacturer:'Abbott Biologicals B.V'
  });
  assert.equal(source.find({code:'UTMG T201'}).strength, '100mg');
  assert.equal(source.find({code:'UTMGT201'}).strength, '200mg');
  assert.equal(source.find({code:'UTMGT201', unit:'Ống'}), null);
});

test('missing, ambiguous or differently punctuated codes do not receive a conversion', () => {
  const row = ['A.1','A','AA','2mg','Viên','Hộp 12 viên','X'];
  const source = create([row, ['00B', ...row.slice(1)], ['00B','B',...row.slice(2)]]);
  for (const code of ['00B', '', 'A1', 'A-1']) {
    const item = {code, name:'A', unit:'Viên', pack:[]};
    assert.equal(source.prepare(item), item);
  }
  const manual = Object.freeze({code:'A.1', unit:'Viên', pack:[{name:'Hộp',factor:10},{name:'Đơn vị lẻ',factor:1}]});
  const result = source.prepare(manual);
  assert.equal(result.pack, manual.pack);
  assert.equal(result.catalog.ingredient, 'AA');
  assert.equal(manual.catalog, undefined);
});

test('pack quantities respect the counting unit and reject inconsistent or mixed blister sizes', () => {
  assert.deepEqual(parsePack('Hộp 1 vỉ × 20 viên', 'Viên'), {factor:20,blister:20});
  assert.deepEqual(parsePack('Hộp 15 viên (1 vỉ 7 viên + 1 vỉ 8 viên)', 'Viên'), {factor:15,blister:0});
  assert.deepEqual(parsePack('Hộp 14 viên (1 vỉ 7 viên + 1 vỉ 8 viên)', 'Viên'), {factor:0,blister:0});
  assert.equal(parsePack('Thùng/80 chai x 100ml', 'chai').factor, 80);
  assert.equal(parsePack('Thùng 12 Chai x 1000ml', 'ml').factor, 0);
  assert.equal(parsePack('Hộp 50 ống x 5ml', 'Ống').factor, 50);
  assert.equal(parsePack('Hộp 50 ống x 5ml', 'Viên').factor, 0);
  assert.equal(parsePack('Hộp 2 vỉ, 3 vỉ x 10 viên', 'Viên').factor, 0);
});
