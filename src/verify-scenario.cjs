'use strict';

// Independent expected slots come from fixtures, not from the availability algorithm.
function verifyScenario(result, expected, query, durationMinutes) {
  const expectedSlots = Object.entries(expected.starts).flatMap(([professionalId, starts]) => starts.map(time => {
    const start = `${query.date}T${time}:00-03:00`;
    const end = new Date(Date.parse(start) + durationMinutes * 60000).toISOString();
    return `${professionalId}|${Date.parse(start)}|${Date.parse(end)}`;
  })).sort();
  const actualSlots = result.slots.map(s => `${s.professionalId}|${Date.parse(s.start)}|${Date.parse(s.end)}`).sort();
  const actualErrors = result.errors.map(e => e.professionalId).sort();
  if (result.status !== expected.status || JSON.stringify(actualSlots) !== JSON.stringify(expectedSlots) ||
      JSON.stringify(actualErrors) !== JSON.stringify([...expected.errorProfessionals].sort())) {
    throw new Error('El resultado no coincide con el escenario esperado');
  }
  return { passed: true, slots: result.slots.length, status: result.status };
}

module.exports = { verifyScenario };
