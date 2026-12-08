'use strict';

// Adapter only: preserve Google's coverage and per-calendar errors.
// Never use the requested time range as evidence that a failed query succeeded.
function adaptGoogleFreeBusy(httpResponse, prepared) {
  if (!httpResponse || httpResponse.statusCode !== 200) return null;
  const body = httpResponse.body;
  if (!body || body.kind !== 'calendar#freeBusy' || !body.calendars || typeof body.calendars !== 'object' || Array.isArray(body.calendars)) return null;
  const calendars = {};
  for (const professional of prepared.professionals) {
    const entry = body.calendars[professional.calendarRef];
    if (!entry) continue;
    const hasErrors = entry.errors != null && (!Array.isArray(entry.errors) || entry.errors.length > 0);
    calendars[professional.calendarRef] = hasErrors
      ? { status: 'error' }
      : { status: 'ok', busy: entry.busy };
  }
  return { timeMin: body.timeMin, timeMax: body.timeMax, calendars };
}

module.exports = { adaptGoogleFreeBusy };
