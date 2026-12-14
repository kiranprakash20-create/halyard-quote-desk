'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseEmail } = require('../public/parser.js');

// Fixed "today" so date results don't drift: Thursday, Dec 3, 2026.
const NOW = new Date(2026, 11, 3, 10, 0, 0);
const p = (text) => parseEmail(text, NOW);
const v = (f) => (f ? f.value : null);

test('labelled email', () => {
  const r = p('Pickup: Dallas, TX 75207\nDelivery: Atlanta, GA 30318\nWeight: 38,500 lbs\nPickup date: 12/9');
  assert.equal(v(r.pickup), 'Dallas, TX 75207');
  assert.equal(v(r.delivery), 'Atlanta, GA 30318');
  assert.equal(v(r.weight), '38,500 lbs');
  assert.equal(r.pickupDate.iso, '2026-12-09');
});

test('messy free text with k-lbs and a weekday', () => {
  const r = p('hey guys need a reefer out of Fresno CA going to Denver, CO. about 42k lbs of produce, ready to load this Friday.');
  assert.equal(v(r.pickup), 'Fresno, CA');
  assert.equal(v(r.delivery), 'Denver, CO');
  assert.equal(v(r.weight), '42,000 lbs');
  assert.equal(r.pickupDate.iso, '2026-12-04');
});

test('arrow lane, per-piece weights, delivery-only date is not the pickup date', () => {
  const r = p('Looking for pricing on Chicago, IL -> Columbus, OH. 2 pallets, 900 lbs each, total 1,800 lbs. Pick up date TBD, must deliver by Dec 18.');
  assert.equal(v(r.pickup), 'Chicago, IL');
  assert.equal(v(r.delivery), 'Columbus, OH');
  assert.equal(v(r.weight), '1,800 lbs');
  assert.equal(r.pickupDate, null);
});

test('everything missing', () => {
  const r = p('Hi, can you send me your rates? Thanks, Bob');
  assert.equal(r.pickup, null);
  assert.equal(r.delivery, null);
  assert.equal(r.weight, null);
  assert.equal(r.pickupDate, null);
});

test('"from X to Y" in a sentence, month name date', () => {
  const r = p('We have a load from Memphis, TN to St. Louis, MO picking up December 10th, 24,000 pounds.');
  assert.equal(v(r.pickup), 'Memphis, TN');
  assert.equal(v(r.delivery), 'St. Louis, MO');
  assert.equal(v(r.weight), '24,000 lbs');
  assert.equal(r.pickupDate.iso, '2026-12-10');
});

test('pickup and delivery dates on separate lines', () => {
  const r = p('PU Houston TX 12/7\nDEL New Orleans LA 12/8\n40000#');
  assert.equal(v(r.pickup), 'Houston, TX');
  assert.equal(v(r.delivery), 'New Orleans, LA');
  assert.equal(v(r.weight), '40,000 lbs');
  assert.equal(r.pickupDate.iso, '2026-12-07');
});

test('delivery date first, then pickup date', () => {
  const r = p('Need it delivered 12/15 in Phoenix, AZ. Picks up 12/12 in El Paso, TX.');
  assert.equal(v(r.pickup), 'El Paso, TX');
  assert.equal(v(r.delivery), 'Phoenix, AZ');
  assert.equal(r.pickupDate.iso, '2026-12-12');
});

test('email header dates and signature cities are ignored', () => {
  const r = p('From: Ana\nSent: Monday, November 30, 2026 9:14 AM\nSubject: quote\n\nHow much for 10 tons?\n\nAna\nAcme Widgets, Reno, NV');
  assert.equal(r.pickupDate, null);
  assert.equal(r.pickup, null);
  assert.equal(r.delivery, null);
  assert.equal(v(r.weight), '10 tons (≈ 20,000 lbs)');
});

test('TBD labelled values count as missing', () => {
  const r = p('Origin: TBD\nDestination: Boise, ID\nWeight: n/a');
  assert.equal(r.pickup, null);
  assert.equal(v(r.delivery), 'Boise, ID');
  assert.equal(r.weight, null);
});

test('a January date asked in December rolls to next year', () => {
  const r = p('Pickup Jan 5 from Tulsa, OK to Omaha, NE');
  assert.equal(r.pickupDate.iso, '2027-01-05');
});

test('ASAP is reported, not invented', () => {
  const r = p('Need a truck ASAP, Reno NV to Boise ID, 12000 lbs');
  assert.equal(r.pickupDate.value, 'ASAP (no date given)');
  assert.equal(v(r.pickup), 'Reno, NV');
  assert.equal(v(r.delivery), 'Boise, ID');
});

test('labelled value with a date in it keeps only the place', () => {
  const r = p('Pickup: 1200 Industrial Blvd, Dallas, TX on 12/9\nDeliver to: Memphis, TN');
  assert.equal(v(r.pickup), '1200 Industrial Blvd, Dallas, TX');
  assert.equal(v(r.delivery), 'Memphis, TN');
  assert.equal(r.pickupDate.iso, '2026-12-09');
});

test('quoted reply text still reads, kg converted', () => {
  const r = p('> Shipper: Laredo, TX\n> Consignee: Monterrey, NL\n> 15000 kg\n> Ready 2026-12-14');
  assert.equal(v(r.pickup), 'Laredo, TX');
  assert.equal(v(r.delivery), 'Monterrey, NL');
  assert.equal(v(r.weight), '15,000 kg (≈ 33,069 lbs)');
  assert.equal(r.pickupDate.iso, '2026-12-14');
});

test('empty and odd input does not throw', () => {
  for (const t of ['', '   ', null, undefined, '::::', '1/2 truck', 'x'.repeat(50000)]) {
    assert.doesNotThrow(() => p(t));
  }
});
