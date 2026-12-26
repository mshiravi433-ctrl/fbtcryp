import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fmtCompact, fmtNum, fmtPct } from '../lib/format';
import { useReducedMotion } from 'framer-motion';
import { getTokenProfile } from '../lib/tokenProfile';

function safeHref(url) {
  try {
    const parsed = new URL(String(url || '').trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch { return null; }
}

function plainText(value) {
  if (typeof value !== 'string') return '';
  if (typeof DOMParser === 'undefined') return value.replace(/<[^>]*>/g, '').trim();
  const doc = new DOMParser().parseFromString(value, 'text/html');
  doc.querySelectorAll('script, style').forEach((node) => node.remove());
  return doc.body.textContent.trim();
}

/**
 * Splits description text into sequential readable lines so the dossier
 * writes line-by-line (خط به خط) over time while keeping the full text in DOM.
 */
function splitIntoLines(rawText) {
  const clean = String(rawText || '').trim();
  if (!clean) return [];
  const sentences = clean
    .split(/(?<=[.!?؟؛])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const lines = [];
  for (const sentence of sentences) {
    if (sentence.length <= 105) {
      lines.push(sentence);
    } else {
      const words = sentence.split(/\s+/);
      let current = '';
      for (const word of words) {
        if (current && (current.length + 1 + word.length) > 92) {
          lines.push(current);
          current = word;
        } else {
          current = current ? `${current} ${word}` : word;
        }
      }
      if (current) lines.push(current);
    }
  }
  return lines.length ? lines : [clean];
}

/** A single project profile; descriptions are source text, never generated claims. */
export default function TokenIdentity({ coin }) {
  const { t, i18n } = useTranslation();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!coin?.id) return undefined;
    const controller = new AbortController();
    setProfile(null);
    setLoading(true);
    getTokenProfile(coin.id, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) { setProfile(result); setLoading(false); }
    });
    return () => controller.abort();
  }, [coin?.id]);

  const detail = profile?.id === coin?.id ? profile : null;
  const language = String(i18n?.resolvedLanguage || i18n?.language || 'en').split('-')[0].toLowerCase();
  const localized = plainText(detail?.descriptions?.[language]);
  const english = plainText(detail?.descriptions?.en || coin?.description);
  const description = localized || english;
  const descriptionLanguage = localized ? language : 'en';
  const lines = useMemo(() => splitIntoLines(description), [description]);
  const [activeLine, setActiveLine] = useState(0);
  const still = useReducedMotion();

  useEffect(() => {
    if (still || lines.length <= 1) {
      setActiveLine(lines.length);
      return undefined;
    }
    setActiveLine(0);
    const timer = setInterval(() => {
      setActiveLine((prev) => {
        if (prev >= lines.length - 1) {
          clearInterval(timer);
          return lines.length - 1;
        }
        return prev + 1;
      });
    }, 520);
    return () => clearInterval(timer);
  }, [lines, still]);

  const homepage = safeHref(detail?.homepage || coin?.homepage);
  const whitepaper = safeHref(detail?.whitepaper);
  const turnover = Number.isFinite(coin?.volume) && coin.volume >= 0 && coin?.mcap > 0 ? coin.volume / coin.mcap : null;
  const facts = useMemo(() => [
    detail?.genesisDate && [t('coin.identity.genesisDate'), detail.genesisDate],
    detail?.categories?.length && [t('coin.identity.categories'), detail.categories.join(' · ')],
    detail?.platforms?.length && [t('coin.identity.networks'), detail.platforms.join(' · ')]
  ].filter(Boolean), [detail, t]);

  return (
    <article className="coin-identity coin-id-profile coin-id-glass-card" data-testid="coin-identity">
      <header className="coin-id-profile-head coin-id-head">
        <div className="coin-id-head-main">
          <span className="coin-id-head-orb" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2 4 6v6c0 5.2 3.4 9.9 8 11 4.6-1.1 8-5.8 8-11V6l-8-4Z" />
              <path d="M9 12h6M12 9v6" />
            </svg>
          </span>
          <div>
            <span className="coin-id-eyebrow">{t('coin.identity.identity')}</span>
            <h3>{coin?.name} <span>{coin?.symbol}</span></h3>
          </div>
        </div>
        {detail && <span className="coin-id-source coin-id-rank-pill" data-testid="coin-identity-source">CoinGecko</span>}
      </header>

      <dl className="coin-id-market-snapshot" data-testid="identity-market-snapshot">
        {[
          [t('coin.mcap'), fmtCompact(coin?.mcap)],
          [t('coin.volume'), fmtCompact(coin?.volume)],
          [t('coin.identity.circulating'), fmtNum(coin?.supply)],
          [t('coin.identity.fromAth'), fmtPct(coin?.athChange)],
          [t('coin.identity.turnover'), Number.isFinite(turnover * 100) && turnover != null ? `${(turnover * 100).toFixed(2)}%` : '—']
        ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="mono" dir="ltr">{value}</dd></div>)}
      </dl>
      <p className="coin-evidence-note">{t('coin.identity.turnoverHint')} · {t('coin.identity.missingData')}</p>
      {!loading && !description && <p className="coin-id-note" role="status">{t('coin.identity.noDescription')}</p>}

      {loading && !description && <p className="coin-id-note" role="status">{t('common.loading')}</p>}

      {description && (
        <details className="coin-id-description coin-id-terminal" open>
          <summary>{t('coin.identity.aboutTitle')}</summary>
          <p
            className="coin-id-copy coin-id-typing coin-id-line-writer"
            lang={descriptionLanguage}
            dir="auto"
            data-testid="coin-identity-description"
            data-line-count={lines.length}
          >
            {lines.map((line, idx) => {
              const state = idx < activeLine ? 'is-done' : idx === activeLine ? 'is-typing' : 'is-queued';
              return (
                <span
                  key={`${idx}-${line.slice(0, 12)}`}
                  className={`coin-id-line ${state}`}
                  style={{ '--line-idx': idx }}
                >
                  {line}
                  {idx < lines.length - 1 ? ' ' : ''}
                </span>
              );
            })}
          </p>
        </details>
      )}

      {facts.length > 0 && (
        <dl className="coin-id-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd dir="auto">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      {(homepage || whitepaper) && (
        <div className="coin-id-links" data-testid="coin-identity-links">
          {homepage && (
            <a
              className="coin-id-link coin-id-action-btn coin-id-action-btn--site"
              href={homepage}
              target="_blank"
              rel="noopener noreferrer nofollow"
              data-testid="coin-identity-homepage"
            >
              <span className="coin-id-action-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M3.6 9h16.8M3.6 15h16.8" />
                  <path d="M12 3a14.5 14.5 0 0 0 0 18 14.5 14.5 0 0 0 0-18Z" />
                </svg>
              </span>
              {t('coin.identity.officialSite')}
              <span className="coin-id-action-ext" aria-hidden="true">↗</span>
            </a>
          )}
          {whitepaper && (
            <a
              className="coin-id-link coin-id-action-btn coin-id-action-btn--paper"
              href={whitepaper}
              target="_blank"
              rel="noopener noreferrer nofollow"
            >
              <span className="coin-id-action-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <path d="M14 2v6h6M8 13h8M8 17h5" />
                </svg>
              </span>
              {t('coin.identity.whitepaper')}
              <span className="coin-id-action-ext" aria-hidden="true">↗</span>
            </a>
          )}
        </div>
      )}
    </article>
  );
}
