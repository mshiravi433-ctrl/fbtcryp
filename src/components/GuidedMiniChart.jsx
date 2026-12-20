import { useId } from "react";

export function GuidedMiniChart({ chart, label }) {
  const id = useId().replace(/:/g, "");
  const all = (chart.points || []).filter(
    (p) => Number.isFinite(p.t) && Number.isFinite(p.p),
  );
  if (all.length < 2) return null;
  const rows =
    all.length > 96
      ? Array.from(
          { length: 96 },
          (_, i) => all[Math.round((i * (all.length - 1)) / 95)],
        )
      : all;
  const min = Math.min(...all.map((p) => p.p)),
    max = Math.max(...all.map((p) => p.p)),
    range = Math.max(max - min, Math.abs(max) * 0.001, 1e-9);
  const t0 = rows[0].t,
    span = Math.max(rows.at(-1).t - t0, 1e-9);
  const points = rows
    .map(
      (p) =>
        `${8 + ((p.t - t0) / span) * 304},${77 - ((p.p - min) / range) * 64}`,
    )
    .join(" ");
  return (
    <figure className="gfc-chart">
      <figcaption>
        {chart.label} · {label}
      </figcaption>
      <svg viewBox="0 0 320 88" role="img" aria-label={chart.label}>
        <defs>
          <linearGradient id={id}>
            <stop stopColor="#62dcca" />
            <stop offset="1" stopColor="#af8dec" />
          </linearGradient>
        </defs>
        <polyline
          points={points}
          fill="none"
          stroke={`url(#${id})`}
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div dir="ltr">
        <span>{min.toLocaleString("en-US", { maximumFractionDigits: 6 })}</span>
        <span>{max.toLocaleString("en-US", { maximumFractionDigits: 6 })}</span>
      </div>
    </figure>
  );
}

