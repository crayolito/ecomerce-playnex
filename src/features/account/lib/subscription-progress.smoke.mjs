/**
 * Smoke tests de umbrales de renovación (sin framework).
 * node src/features/account/lib/subscription-progress.smoke.mjs
 */

function parseAccountDateUtc(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) throw new Error(`fecha inválida ${isoDate}`);
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function daysUntilCutoff(fechaCorteIso, today) {
  const cutoff = parseAccountDateUtc(fechaCorteIso);
  const todayUtc = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate(),
  );
  return Math.round((cutoff.getTime() - todayUtc) / (24 * 60 * 60 * 1000));
}

function renewalUrgency(daysLeft) {
  if (daysLeft > 7) return "ok";
  if (daysLeft >= 3) return "soon";
  return "urgent";
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const today = new Date(Date.UTC(2026, 11, 1)); // 2026-12-01

assert(daysUntilCutoff("2026-12-12", today) === 11, "11 días → ok");
assert(renewalUrgency(11) === "ok", "urgency >7");
assert(renewalUrgency(7) === "soon", "urgency 7");
assert(renewalUrgency(3) === "soon", "urgency 3");
assert(renewalUrgency(2) === "urgent", "urgency 2");
assert(renewalUrgency(0) === "urgent", "urgency 0");
assert(renewalUrgency(-1) === "urgent", "urgency vencida");
assert(daysUntilCutoff("2026-11-30", today) === -1, "vencida -1");

console.log("subscription-progress.smoke.mjs: ok");
