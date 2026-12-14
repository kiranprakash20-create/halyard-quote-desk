'use strict';
// Messy quote-request emails: details in an unusual order, weights the shipper
// doesn't know yet, lower-case typing, ZIPs only, pickup windows.
// Rule for every case: if the email doesn't say it, the field is Missing (null).
// Run with:  node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseEmail } = require('../public/parser.js');

// Fixed "today" so date results don't drift: Thursday, Dec 3, 2026.
const NOW = new Date(2026, 11, 3, 10, 0, 0);
const p = (text) => parseEmail(text, NOW);
const v = (f) => (f ? f.value : null);

// ---------- Messy emails that must read correctly ----------

test('1. delivery mentioned first, pickup later as "picking up at"', () => {
  const r = p(
    'Hi team,\n' +
    'We need this delivered to Atlanta, GA 30318 by the 11th. Picking up at our plant in Dallas, TX on 12/9. ' +
    '38,500 lbs on 20 pallets.\nThanks, Marisol'
  );
  assert.equal(v(r.pickup), 'Dallas, TX');
  assert.equal(v(r.delivery), 'Atlanta, GA 30318');
  assert.equal(v(r.weight), '38,500 lbs');
  assert.equal(r.pickupDate.iso, '2026-12-09');
});

test('2. destination first, then "load is in"', () => {
  const r = p('Going to Denver, CO. Load is in Fresno, CA, ready Monday. 42k lbs of produce, reefer at 34F.');
  assert.equal(v(r.pickup), 'Fresno, CA');
  assert.equal(v(r.delivery), 'Denver, CO');
  assert.equal(v(r.weight), '42,000 lbs');
  assert.equal(r.pickupDate.iso, '2026-12-07');
});

test('3. weight TBD with only a maximum given: weight is Missing, not the maximum', () => {
  const r = p(
    'Pickup: Reno, NV\n' +
    'Delivery: Boise, ID\n' +
    'Weight: TBD (shipper will confirm, max 42,000 lbs)\n' +
    'Pickup date: 12/10'
  );
  assert.equal(v(r.pickup), 'Reno, NV');
  assert.equal(v(r.delivery), 'Boise, ID');
  assert.equal(r.weight, null);
  assert.equal(r.pickupDate.iso, '2026-12-10');
});

test('4. shipper does not know the weight yet, says "under 44,000 lbs": Missing', () => {
  const r = p(
    'Need a dry van Memphis, TN to Nashville, TN on Dec 8. ' +
    "Shipper doesn't know the weight yet, but it will be under 44,000 lbs."
  );
  assert.equal(v(r.pickup), 'Memphis, TN');
  assert.equal(v(r.delivery), 'Nashville, TN');
  assert.equal(r.weight, null);
  assert.equal(r.pickupDate.iso, '2026-12-08');
});

test('5. weight label says "will advise" and pallets have a per-piece weight: still Missing', () => {
  const r = p(
    'Shipper: Portland, OR\n' +
    'Consignee: Seattle, WA\n' +
    'Weight: will advise\n' +
    'PU date: Dec 9\n' +
    'Notes: pallets are around 900 lbs each, count not final'
  );
  assert.equal(v(r.pickup), 'Portland, OR');
  assert.equal(v(r.delivery), 'Seattle, WA');
  assert.equal(r.weight, null);
  assert.equal(r.pickupDate.iso, '2026-12-09');
});

test('6. labelled weight "approx 38k" with no unit is shown without inventing a unit', () => {
  const r = p('Destination: Chicago, IL\nWeight: approx 38k\nOrigin: Laredo, TX\nReady: 12/14');
  assert.equal(v(r.pickup), 'Laredo, TX');
  assert.equal(v(r.delivery), 'Chicago, IL');
  assert.equal(v(r.weight), '38,000 (unit not stated)');
  assert.equal(r.weight.lbs, null);
  assert.equal(r.pickupDate.iso, '2026-12-14');
});

test('7. all lower case, typed in a hurry', () => {
  const r = p('hi need a quote dallas tx to atlanta ga 40000 lbs pickup 12/9 thx');
  assert.equal(v(r.pickup), 'Dallas, TX');
  assert.equal(v(r.delivery), 'Atlanta, GA');
  assert.equal(v(r.weight), '40,000 lbs');
  assert.equal(r.pickupDate.iso, '2026-12-09');
});

test('8. ZIP codes only, no city names', () => {
  const r = p('PU 75207 DEL 30318, 40,000 lbs, pickup Tuesday');
  assert.equal(v(r.pickup), 'ZIP 75207');
  assert.equal(v(r.delivery), 'ZIP 30318');
  assert.equal(v(r.weight), '40,000 lbs');
  assert.equal(r.pickupDate.iso, '2026-12-08');
});

test('9. pickup window "12/9-12/10" shows both days and the email wording', () => {
  const r = p('Fort Worth, TX to Little Rock, AR, 30,000 lbs, pickup 12/9-12/10, deliver 12/12');
  assert.equal(v(r.pickup), 'Fort Worth, TX');
  assert.equal(v(r.delivery), 'Little Rock, AR');
  assert.equal(v(r.weight), '30,000 lbs');
  assert.equal(r.pickupDate.iso, '2026-12-09');
  assert.equal(r.pickupDate.isoEnd, '2026-12-10');
  assert.equal(r.pickupDate.said, '12/9-12/10');
});

test('10. labelled lines in reverse order, delivery date listed before pickup date', () => {
  const r = p(
    'Weight: 18,000 lbs\n' +
    'Delivery date: 12/15\n' +
    'Deliver to: Phoenix, AZ\n' +
    'Pickup date: 12/11\n' +
    'Pickup: El Paso, TX'
  );
  assert.equal(v(r.pickup), 'El Paso, TX');
  assert.equal(v(r.delivery), 'Phoenix, AZ');
  assert.equal(v(r.weight), '18,000 lbs');
  assert.equal(r.pickupDate.iso, '2026-12-11');
});

test('11. forwarded reply: pickup date TBD, only a delivery date given', () => {
  const r = p(
    '---------- Forwarded message ----------\n' +
    '> Pickup: Houston, TX\n' +
    '> Delivery: New Orleans, LA\n' +
    '> Pickup date: TBD\n' +
    '> Delivery date: 12/12\n' +
    '> 40000 lbs'
  );
  assert.equal(v(r.pickup), 'Houston, TX');
  assert.equal(v(r.delivery), 'New Orleans, LA');
  assert.equal(v(r.weight), '40,000 lbs');
  assert.equal(r.pickupDate, null);
});

test('12. ZIPs only, delivery before pickup ("to ... from ..."), weight TBD', () => {
  const r = p('Need a reefer to 75201 from 43215. Earliest pickup Nov 14, weight TBD, about 10 pallets.');
  assert.equal(v(r.pickup), 'ZIP 43215');
  assert.equal(v(r.delivery), 'ZIP 75201');
  assert.equal(r.pickupDate.iso, '2026-11-14');
  assert.equal(r.weight, null);
});

test('13. "Weight: 38,000" with no unit is flagged so the broker asks the shipper', () => {
  const r = p('Pickup: Dallas, TX\nDelivery: Atlanta, GA\nWeight: 38,000\nPickup date: 12/9');
  assert.equal(v(r.weight), '38,000 (unit not stated)');
  assert.equal(r.weight.unitMissing, true);
  assert.equal(r.weight.lbs, null); // the unit is never guessed
  // The other fields read exactly as before.
  assert.equal(v(r.pickup), 'Dallas, TX');
  assert.equal(v(r.delivery), 'Atlanta, GA');
  assert.equal(r.pickupDate.iso, '2026-12-09');
});

test('14. "Weight: 38,000 lbs" states the unit, so it is not flagged', () => {
  const r = p('Pickup: Dallas, TX\nDelivery: Atlanta, GA\nWeight: 38,000 lbs\nPickup date: 12/9');
  assert.equal(v(r.weight), '38,000 lbs');
  assert.notEqual(r.weight.unitMissing, true);
  assert.equal(r.weight.lbs, 38000);
});

// ---------- Guards: these must NOT be guessed ----------

test('guard: an approximate weight is still the weight; a trailer max next to it is not', () => {
  const r = p('Savannah, GA to Charlotte, NC, about 36,000 lbs (trailer max 45,000 lbs), picks up 12/7');
  assert.equal(v(r.weight), '36,000 lbs');
});

test('guard: a 5-digit street number is not read as a ZIP', () => {
  const r = p('Pickup at 12345 Main Street, delivery somewhere in the southeast, 20,000 lbs');
  assert.equal(r.pickup, null);
  assert.equal(r.delivery, null);
});

test('guard: lower-case words that look like state codes do not become places', () => {
  const r = p('hi, ok to go in or out? me and dan can do it, let me know');
  assert.equal(r.pickup, null);
  assert.equal(r.delivery, null);
});

test('guard: "Dec 9 - 22 pallets" is a pallet count, not a pickup window', () => {
  const r = p('Tulsa, OK to Omaha, NE, pickup Dec 9 - 22 pallets, weight unknown');
  assert.equal(r.pickupDate.iso, '2026-12-09');
  assert.equal(r.pickupDate.isoEnd, undefined);
  assert.equal(r.weight, null);
});
