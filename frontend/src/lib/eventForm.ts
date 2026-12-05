// Client-side mirror of the backend's createEventBodySchema, so organizers see
// errors before the poster upload and on-chain registration run.

export interface EventFormValues {
  name: string;
  description: string;
  location: string;
  /** `datetime-local` value, in the organizer's local time. */
  eventDate: string;
  saleDeadline: string;
  ticketPrice: string;
  maxResalePrice: string;
  totalCapacity: string;
}

export const POSTER_MAX_BYTES = 5 * 1024 * 1024;
export const POSTER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export type EventFormErrors = Partial<Record<keyof EventFormValues | 'poster', string>>;

export function validateEventForm(
  v: EventFormValues,
  poster: { type: string; size: number } | null,
  nowMs = Date.now(),
): EventFormErrors {
  const errors: EventFormErrors = {};
  const name = v.name.trim();
  if (name.length < 3 || name.length > 120) errors.name = 'Name must be 3 to 120 characters';
  const description = v.description.trim();
  if (description.length < 10 || description.length > 2000) {
    errors.description = 'Description must be 10 to 2000 characters';
  }
  const location = v.location.trim();
  if (location.length < 2 || location.length > 200) errors.location = 'Location must be 2 to 200 characters';

  const eventDate = new Date(v.eventDate).getTime();
  const saleDeadline = new Date(v.saleDeadline).getTime();
  if (!v.eventDate || Number.isNaN(eventDate)) errors.eventDate = 'Pick the event date and time';
  else if (eventDate <= nowMs) errors.eventDate = 'Event date must be in the future';
  if (!v.saleDeadline || Number.isNaN(saleDeadline)) errors.saleDeadline = 'Pick the sale deadline';
  else if (saleDeadline <= nowMs) errors.saleDeadline = 'Sale deadline must be in the future';
  else if (!errors.eventDate && saleDeadline > eventDate) {
    errors.saleDeadline = 'Sale deadline cannot be after the event date';
  }

  const price = Number(v.ticketPrice);
  if (v.ticketPrice.trim() === '' || !Number.isFinite(price) || price < 0) {
    errors.ticketPrice = 'Ticket price must be 0 or more';
  }
  const cap = Number(v.maxResalePrice);
  if (v.maxResalePrice.trim() === '' || !Number.isFinite(cap) || cap < 0) {
    errors.maxResalePrice = 'Resale cap must be 0 or more';
  } else if (!errors.ticketPrice && cap < price) {
    errors.maxResalePrice = 'Resale cap cannot be less than the ticket price';
  }
  const capacity = Number(v.totalCapacity);
  if (!Number.isInteger(capacity) || capacity < 1) errors.totalCapacity = 'Capacity must be a whole number of at least 1';

  if (!poster) errors.poster = 'Upload a poster image';
  else if (!POSTER_TYPES.includes(poster.type)) errors.poster = 'Poster must be JPEG, PNG or WebP';
  else if (poster.size > POSTER_MAX_BYTES) errors.poster = 'Poster must be 5 MB or smaller';

  return errors;
}

/** Field names and formats the backend's multer + zod handler expects. */
export function toEventFormData(v: EventFormValues, poster: Blob, posterName: string): FormData {
  const form = new FormData();
  form.set('name', v.name.trim());
  form.set('description', v.description.trim());
  form.set('location', v.location.trim());
  form.set('eventDate', new Date(v.eventDate).toISOString());
  form.set('saleDeadline', new Date(v.saleDeadline).toISOString());
  form.set('ticketPrice', String(Number(v.ticketPrice)));
  form.set('maxResalePrice', String(Number(v.maxResalePrice)));
  form.set('totalCapacity', String(Number(v.totalCapacity)));
  form.set('poster', poster, posterName);
  return form;
}
