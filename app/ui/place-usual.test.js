// Picking a country at first start offers that country's usual currency and time zone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { usualFor } from './place-usual.js';

test('India offers rupees and Asia/Kolkata; a country with many zones offers its main one', () => {
  assert.deepEqual(usualFor('IN'), { currency: 'INR', timeZone: 'Asia/Kolkata' });
  assert.deepEqual(usualFor('US'), { currency: 'USD', timeZone: 'America/New_York' });
  assert.equal(usualFor('DE').currency, 'EUR'); assert.equal(usualFor('GB').timeZone, 'Europe/London');
});
test('this computer\'s own zone wins when it is one of the country\'s zones; an unknown country offers nothing', () => {
  assert.equal(usualFor('US', 'America/Los_Angeles').timeZone, 'America/Los_Angeles');
  assert.equal(usualFor('IN', 'Europe/Paris').timeZone, 'Asia/Kolkata');
  assert.deepEqual(usualFor('ZZ'), { currency: '', timeZone: '' });
});
