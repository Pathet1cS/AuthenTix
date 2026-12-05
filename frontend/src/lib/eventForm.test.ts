import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toEventFormData, validateEventForm, type EventFormValues } from './eventForm.ts';

const NOW = Date.parse('2026-12-01T00:00:00Z');
const good: EventFormValues = {
  name: 'Jakarta Fest',
  description: 'Two days of live music',
  location: 'Jakarta',
  eventDate: '2026-12-20T19:00',
  saleDeadline: '2026-12-19T19:00',
  ticketPrice: '0.1',
  maxResalePrice: '0.15',
  totalCapacity: '500',
};
const poster = { type: 'image/png', size: 1000 };

test('accepts a valid form', () => {
  assert.deepEqual(validateEventForm(good, poster, NOW), {});
});

test('mirrors the backend rules', () => {
  const e = validateEventForm(
    {
      ...good,
      name: 'ab',
      description: 'short',
      saleDeadline: '2026-12-21T19:00',
      maxResalePrice: '0.05',
      totalCapacity: '1.5',
    },
    { type: 'image/gif', size: 10 },
    NOW,
  );
  assert.ok(e.name && e.description && e.saleDeadline && e.maxResalePrice && e.totalCapacity && e.poster);
  assert.match(validateEventForm(good, null, NOW).poster!, /Upload/);
  assert.match(validateEventForm(good, { type: 'image/png', size: 6 * 1024 * 1024 }, NOW).poster!, /5 MB/);
  assert.match(validateEventForm({ ...good, eventDate: '2026-11-01T00:00' }, poster, NOW).eventDate!, /future/);
});

test('free events are allowed', () => {
  assert.deepEqual(validateEventForm({ ...good, ticketPrice: '0', maxResalePrice: '0' }, poster, NOW), {});
});

test('toEventFormData sends ISO dates, numbers and the poster file', () => {
  const form = toEventFormData(good, new Blob(['x'], { type: 'image/png' }), 'p.png');
  assert.equal(form.get('eventDate'), new Date(good.eventDate).toISOString());
  assert.equal(form.get('ticketPrice'), '0.1');
  assert.equal(form.get('totalCapacity'), '500');
  assert.equal((form.get('poster') as File).name, 'p.png');
});
