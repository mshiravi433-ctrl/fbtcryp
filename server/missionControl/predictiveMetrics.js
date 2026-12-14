/** Binary-event forecast scores. Probability means P(the declared direction),
 * not confidence in prose. Scores are not P&L and grant no financial authority.
 */
export function scoreForecast(direction, probability, baselinePrice, actualPrice, baselineProbability = 0.5) {
  if (!['up', 'down', 'flat'].includes(direction) || ![probability, baselineProbability].every(p => Number.isFinite(p) && p >= 0 && p <= 1)
    || ![baselinePrice, actualPrice].every(p => Number.isFinite(p) && p > 0)) throw new Error('INVALID_FORECAST_SCORE_INPUT');
  const actualDirection = actualPrice > baselinePrice ? 'up' : actualPrice < baselinePrice ? 'down' : 'flat';
  const correct = Number(direction === actualDirection);
  const returnPct = (actualPrice / baselinePrice - 1) * 100;
  return { actualDirection, correct, brier: (probability - correct) ** 2,
    neutralBrier: (0.5 - correct) ** 2, priorBrier: (baselineProbability - correct) ** 2,
    returnPct: Number.isFinite(returnPct) ? returnPct : null };
}
export function summarizeForecastScores(rows = []) {
  if (!rows.length) return { samples: 0, accuracy: null, brier: null, neutralBrier: null, priorBrier: null,
    brierSkillVsNeutral: null, brierSkillVsPrior: null, calibrationError: null, calibration: [] };
  const avg = key => rows.reduce((sum, r) => sum + r[key], 0) / rows.length;
  const bins = Array.from({ length: 10 }, (_, i) => ({ lower: i / 10, upper: (i + 1) / 10, samples: 0, probabilitySum: 0, correctSum: 0 }));
  for (const row of rows) {
    const b = bins[Math.min(9, Math.floor(row.probability * 10))];
    b.samples++; b.probabilitySum += row.probability; b.correctSum += row.correct;
  }
  const calibration = bins.filter(b => b.samples).map(b => ({ lower: b.lower, upper: b.upper, samples: b.samples,
    meanProbability: b.probabilitySum / b.samples, observedFrequency: b.correctSum / b.samples }));
  const brier = avg('brier'), neutralBrier = avg('neutralBrier'), priorBrier = avg('priorBrier');
  return { samples: rows.length, accuracy: avg('correct'), brier, neutralBrier, priorBrier,
    brierSkillVsNeutral: neutralBrier > 0 ? 1 - brier / neutralBrier : null,
    brierSkillVsPrior: priorBrier > 0 ? 1 - brier / priorBrier : null,
    calibrationError: calibration.reduce((sum, b) => sum + b.samples * Math.abs(b.meanProbability - b.observedFrequency), 0) / rows.length, calibration };
}
