'use strict';
// The "Shipper phoned?" form: what a broker types when a shipper calls.
// ZIP codes are required; pickup date and trailer type may be left empty
// and then show as Missing. Nothing is guessed, corrected or sent.
// Run with:  node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkPhoneRequest, phoneDateRange } = require('../public/parser.js');

// Fixed "today" so date results don't drift: Thursday, Dec 3, 2026.
const NOW = new Date(2026, 11, 3, 10, 0, 0);
const check = (input) => checkPhoneRequest(input, NOW);
const ok = { pickupZip: '43215', deliveryZip: '75201' };

// ---------- A good request ----------

test('phone: all four fields filled adds a complete request', () => {
  const r = check({ ...ok, pickupDate: '2026-12-18', trailer: 'Reefer' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, {});
  assert.deepEqual(r.request, {
    pickup: 'ZIP 43215',
    delivery: 'ZIP 75201',
    pickupDate: 'Fri, Dec 18, 2026',
    pickupDateIso: '2026-12-18',
    trailer: 'Reefer',
  });
});

test('phone: empty date and trailer stay empty (shown as Missing), never guessed', () => {
  const r = check({ pickupZip: ' 43215 ', deliveryZip: '75201', pickupDate: '', trailer: '' });
  assert.equal(r.ok, true);
  assert.equal(r.request.pickup, 'ZIP 43215'); // spaces around the ZIP are trimmed
  assert.equal(r.request.pickupDate, null);
  assert.equal(r.request.pickupDateIso, null);
  assert.equal(r.request.trailer, null);
});

test('phone: ZIP+4 codes are accepted and kept as typed', () => {
  const r = check({ pickupZip: '43215-1234', deliveryZip: '75201-0001' });
  assert.equal(r.ok, true);
  assert.equal(r.request.pickup, 'ZIP 43215-1234');
  assert.equal(r.request.delivery, 'ZIP 75201-0001');
});

test('phone: every trailer type in the list is accepted', () => {
  for (const t of ['Dry van', 'Reefer', 'Flatbed', 'Step deck', 'Other']) {
    assert.equal(check({ ...ok, trailer: t }).request.trailer, t);
  }
});

// ---------- Empty ZIP codes ----------

test('phone: empty pickup ZIP shows an error and nothing is added', () => {
  const r = check({ pickupZip: '', deliveryZip: '75201', pickupDate: '', trailer: '' });
  assert.equal(r.ok, false);
  assert.equal(r.errors.pickupZip, 'Enter the pickup ZIP code: 5 digits, like 43215.');
  assert.equal(r.errors.deliveryZip, undefined);
  assert.equal(r.request, undefined);
});

test('phone: empty delivery ZIP shows an error (spaces only counts as empty)', () => {
  const r = check({ pickupZip: '43215', deliveryZip: '   ' });
  assert.equal(r.ok, false);
  assert.equal(r.errors.deliveryZip, 'Enter the delivery ZIP code: 5 digits, like 43215.');
  assert.equal(r.errors.pickupZip, undefined);
});

test('phone: both ZIPs empty shows both errors; no input at all does not crash', () => {
  for (const input of [{}, null, undefined, { pickupZip: null, deliveryZip: undefined }]) {
    const r = check(input);
    assert.equal(r.ok, false);
    assert.ok(r.errors.pickupZip);
    assert.ok(r.errors.deliveryZip);
  }
});

// ---------- Wrong ZIP codes ----------

test('phone: a ZIP that is not 5 digits is refused, not corrected', () => {
  for (const bad of ['4321', '432155', 'abcde', '43 215', 'Dallas', '43215-12', '43215 1234', 'ZIP 43215', '٤٣٢١٥']) {
    const r = check({ pickupZip: bad, deliveryZip: '75201' });
    assert.equal(r.ok, false, bad);
    assert.match(r.errors.pickupZip, /5 digits/, bad);
  }
});

test('phone: 00000 is refused as not a real ZIP code, also as ZIP+4', () => {
  assert.equal(check({ pickupZip: '00000', deliveryZip: '75201' }).errors.pickupZip,
    '00000 is not a real ZIP code. Check the pickup ZIP.');
  assert.match(check({ pickupZip: '43215', deliveryZip: '00000-1234' }).errors.deliveryZip, /not a real ZIP/);
  // A real ZIP that starts with zeros is fine (Holtsville, NY).
  assert.equal(check({ pickupZip: '00501', deliveryZip: '75201' }).ok, true);
});

test('phone: the same pickup and delivery ZIP is refused as a likely slip', () => {
  const r = check({ pickupZip: '43215', deliveryZip: '43215' });
  assert.equal(r.ok, false);
  assert.equal(r.errors.deliveryZip, 'Pickup and delivery are both 43215. Check the ZIP codes.');
  // Same 5-digit ZIP with different +4 extensions is still the same place.
  assert.equal(check({ pickupZip: '43215-0001', deliveryZip: '43215-0002' }).ok, false);
});

test('phone: a bad ZIP is reported on its own, not also as "same ZIP"', () => {
  const r = check({ pickupZip: '4321', deliveryZip: '4321' });
  assert.match(r.errors.pickupZip, /5 digits/);
  assert.match(r.errors.deliveryZip, /5 digits/);
});

// ---------- Pickup date ----------

test('phone: today and exactly one year ahead are accepted', () => {
  assert.equal(check({ ...ok, pickupDate: '2026-12-03' }).request.pickupDateIso, '2026-12-03');
  assert.equal(check({ ...ok, pickupDate: '2027-12-03' }).request.pickupDateIso, '2027-12-03');
});

test('phone: a pickup date that has already passed is refused', () => {
  const r = check({ ...ok, pickupDate: '2026-12-02' });
  assert.equal(r.ok, false);
  assert.equal(r.errors.pickupDate,
    'That pickup date (Wed, Dec 2, 2026) has already passed. Choose today or later, or leave it empty.');
});

test('phone: a pickup date more than a year away is refused (likely a wrong year)', () => {
  const r = check({ ...ok, pickupDate: '2062-12-18' });
  assert.equal(r.ok, false);
  assert.match(r.errors.pickupDate, /more than a year away/);
  assert.equal(check({ ...ok, pickupDate: '2027-12-04' }).ok, false);
});

test('phone: a half-typed date is an error, never quietly saved as Missing', () => {
  // The browser gives an empty value for "12/__/2026", but says the input is incomplete.
  const r = check({ ...ok, pickupDate: '', pickupDateIncomplete: true });
  assert.equal(r.ok, false);
  assert.equal(r.errors.pickupDate, 'That date is not complete. Finish it, or clear it if the date is not known.');
});

test('phone: an impossible or badly formatted date is refused', () => {
  for (const bad of ['2026-02-30', '2026-13-01', '12/18/2026', 'next Friday', '2026-1-5']) {
    assert.ok(check({ ...ok, pickupDate: bad }).errors.pickupDate, bad);
  }
});

test('phone: the date picker range runs from today to one year ahead', () => {
  assert.deepEqual(phoneDateRange(NOW), { min: '2026-12-03', max: '2027-12-03' });
});

// ---------- Trailer type ----------

test('phone: a trailer type that is not in the list is refused', () => {
  assert.equal(check({ ...ok, trailer: 'Spaceship' }).errors.trailer, 'Choose a trailer type from the list.');
});

// ---------- Several problems at once ----------

test('phone: every problem is reported together, so the broker fixes them in one go', () => {
  const r = check({ pickupZip: '', deliveryZip: '123', pickupDate: '2020-01-01', trailer: 'Boat' });
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys(r.errors).sort(), ['deliveryZip', 'pickupDate', 'pickupZip', 'trailer']);
});
