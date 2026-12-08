'use strict';

// Self-contained factory: the generator embeds this exact source in n8n Code nodes.
// No filesystem, credentials, network, business names or external dependencies.
function createAvailability() {
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const minuteMs = 60000;
  function check(condition, message) {
    if (!condition) throw new Error(message);
  }
  function id(value) { return typeof value === 'string' && value.trim().length > 0; }
  function dateValue(value) {
    check(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), 'Fecha inválida');
    const time = Date.parse(value + 'T00:00:00Z');
    check(Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value, 'Fecha inválida');
    return time;
  }
  function minute(value) {
    check(typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value), 'Hora inválida (HH:mm)');
    return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  }
  function range(value) {
    check(value && typeof value === 'object', 'Franja inválida');
    const start = minute(value.start), end = minute(value.end);
    check(end > start, 'La franja debe terminar después de comenzar, en el mismo día');
    return { start, end };
  }
  function schedule(value) {
    check(value && typeof value === 'object' && !Array.isArray(value), 'Falta jornada');
    const out = {};
    for (const [day, ranges] of Object.entries(value)) {
      check(days.includes(day) && Array.isArray(ranges), 'Jornada inválida');
      out[day] = ranges.map(range).sort((a, b) => a.start - b.start);
      out[day].forEach((r, i, all) => check(i === 0 || all[i - 1].end <= r.start, 'Jornadas superpuestas'));
    }
    return out;
  }
  function unique(items, key) {
    check(items.every(x => x && id(x[key])) && new Set(items.map(x => x[key])).size === items.length,
      'Identificadores inválidos o repetidos: ' + key);
  }
  // Resolve wall-clock time with IANA rules. Refuse ambiguous/nonexistent local times.
  function clock(timezone) {
    let formatter;
    try {
      formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
      });
    } catch { throw new Error('Zona horaria inválida'); }
    function wall(ms) {
      const p = Object.fromEntries(formatter.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
      return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
    }
    const cache = new Map();
    function resolve(date, minutes) {
      const target = dateValue(date) + minutes * minuteMs;
      if (cache.has(target)) return cache.get(target);
      const offsets = new Set([-36, -12, 0, 12, 36].map(hours => {
        const sample = target + hours * 3600000;
        return wall(sample) - sample;
      }));
      const matches = [...offsets].map(offset => target - offset).filter(ms => wall(ms) === target);
      check(matches.length === 1, 'Hora local ambigua o inexistente; no se ofrece disponibilidad');
      cache.set(target, matches[0]);
      return matches[0];
    }
    function iso(ms) {
      const local = wall(ms), offsetMinutes = Math.round((local - ms) / minuteMs);
      const abs = Math.abs(offsetMinutes);
      const offset = (offsetMinutes < 0 ? '-' : '+') + String(Math.floor(abs / 60)).padStart(2, '0') + ':' + String(abs % 60).padStart(2, '0');
      return new Date(local).toISOString().slice(0, 19) + offset;
    }
    return { resolve, iso };
  }
  function timestamp(value) {
    check(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(value), 'Timestamp inválido o sin zona');
    dateValue(value.slice(0, 10));
    const ms = Date.parse(value);
    check(Number.isFinite(ms), 'Timestamp inválido');
    return ms;
  }
  function prepare(config, query) {
    check(config && query && typeof query === 'object', 'Falta configuración o consulta');
    check(id(config.id) && query.businessId === config.id, 'Negocio desconocido');
    const day = days[new Date(dateValue(query.date)).getUTCDay()];
    check(id(config.timezone), 'Falta zona horaria');
    const tz = clock(config.timezone);
    check(Number.isInteger(config.slotStepMinutes) && config.slotStepMinutes > 0 && config.slotStepMinutes <= 1440, 'Paso de candidatos inválido');
    check(Array.isArray(config.services) && config.services.length > 0, 'Faltan servicios');
    unique(config.services, 'id');
    config.services.forEach(s => check(Number.isInteger(s.durationMinutes) && s.durationMinutes > 0 && s.durationMinutes <= 1440, 'Duración inválida'));
    const service = config.services.find(s => s.id === query.serviceId);
    check(service, 'Servicio desconocido');
    check(Array.isArray(config.professionals) && config.professionals.length > 0, 'Faltan profesionales');
    unique(config.professionals, 'id');
    unique(config.professionals, 'calendarRef');
    const opening = schedule(config.openingHours)[day] || [];
    const requested = query.timeWindow == null ? { start: 0, end: 1440 } : range(query.timeWindow);
    const professionals = config.professionals.map(p => {
      check(Array.isArray(p.serviceIds) && p.serviceIds.every(s => config.services.some(v => v.id === s)), 'Servicios del profesional inválidos');
      const working = schedule(p.workingHours)[day] || [];
      return { ...p, working };
    });
    if (query.professionalId != null) {
      check(id(query.professionalId) && professionals.some(p => p.id === query.professionalId && p.serviceIds.includes(service.id)), 'Profesional desconocido o no habilitado');
    }
    const selected = professionals.filter(p => p.serviceIds.includes(service.id) && (query.professionalId == null || p.id === query.professionalId));
    const preparedProfessionals = selected.map(p => {
      const windows = [];
      for (const local of opening) for (const work of p.working) {
        const start = Math.max(local.start, work.start, requested.start);
        const end = Math.min(local.end, work.end, requested.end);
        if (start < end) windows.push({ start, end, anchor: local.start });
      }
      return { id: p.id, name: p.name, calendarRef: p.calendarRef, windows };
    });
    return {
      businessId: config.id, date: query.date, serviceId: service.id, timezone: config.timezone,
      durationMinutes: service.durationMinutes, slotStepMinutes: config.slotStepMinutes,
      timeMin: tz.iso(tz.resolve(query.date, 0)), timeMax: tz.iso(tz.resolve(query.date, 1440)),
      professionals: preparedProfessionals
    };
  }
  function normalize(prepared, response) {
    let coverageOk = false;
    try {
      coverageOk = timestamp(response.timeMin) <= timestamp(prepared.timeMin) && timestamp(response.timeMax) >= timestamp(prepared.timeMax);
    } catch { /* A missing/unverified response is never free. */ }
    return prepared.professionals.map(p => {
      const result = { professionalId: p.id, status: 'error', code: 'invalid_coverage', busy: [] };
      if (!coverageOk) return result;
      const calendar = response?.calendars?.[p.calendarRef];
      if (!calendar) return { ...result, code: 'missing_calendar' };
      if (calendar.status !== 'ok' || (calendar.errors != null && (!Array.isArray(calendar.errors) || calendar.errors.length > 0))) {
        return { ...result, code: 'calendar_error' };
      }
      try {
        check(Array.isArray(calendar.busy), 'Faltan bloques');
        const busy = calendar.busy.map(b => {
          const start = timestamp(b.start), end = timestamp(b.end);
          check(start < end, 'Bloque inválido');
          return { start, end };
        });
        return { professionalId: p.id, status: 'ok', busy };
      } catch { return { ...result, code: 'invalid_busy' }; }
    });
  }
  function calculate(prepared, calendars) {
    const tz = clock(prepared.timezone), slots = [], errors = [];
    for (const p of prepared.professionals) {
      const calendar = calendars.find(c => c.professionalId === p.id);
      if (!calendar || calendar.status !== 'ok') {
        errors.push({ professionalId: p.id, code: calendar?.code || 'missing_calendar' });
        continue;
      }
      const seen = new Set();
      for (const w of p.windows) {
        // Grid anchored at each business opening, independent of the query's start.
        const first = w.anchor + Math.ceil((w.start - w.anchor) / prepared.slotStepMinutes) * prepared.slotStepMinutes;
        for (let m = first; m + prepared.durationMinutes <= w.end; m += prepared.slotStepMinutes) {
          const start = tz.resolve(prepared.date, m), end = start + prepared.durationMinutes * minuteMs;
          const wallEnd = tz.resolve(prepared.date, m + prepared.durationMinutes);
          check(end === wallEnd, 'Cambio de zona dentro del turno; disponibilidad no verificable');
          if (!seen.has(start) && !calendar.busy.some(b => start < b.end && end > b.start)) {
            slots.push({ professionalId: p.id, start: tz.iso(start), end: tz.iso(end) });
            seen.add(start);
          }
        }
      }
    }
    slots.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.professionalId.localeCompare(b.professionalId));
    return {
      businessId: prepared.businessId, date: prepared.date, serviceId: prepared.serviceId, timezone: prepared.timezone,
      status: errors.length === 0 ? 'complete' : errors.length === prepared.professionals.length ? 'unverifiable' : 'partial',
      slots, errors
    };
  }
  function run(config, query, response) {
    const prepared = prepare(config, query);
    return calculate(prepared, normalize(prepared, response));
  }
  return { prepare, normalize, calculate, run };
}

module.exports = { createAvailability };
