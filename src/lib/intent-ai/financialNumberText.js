/** Shared lexical normalization, not an exchange-rate or amount calculator.
 * Keep decimal quantities as text. Only well-formed thousands grouping is
 * removed; ambiguous decimal commas and fractions remain visibly unsupported
 * rather than letting a regex extract their positive numeric tail.
 */
export function normalizeFinancialNumberText(value = '') {
  return String(value)
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x0966))
    .replace(/[০-৯]/g, d => String(d.charCodeAt(0) - 0x09e6))
    .replace(/[−﹣－]/gu, '-')
    .replace(/([+-])\s+(?=\d)/gu, '$1')
    .replace(/(?<![\p{L}\p{N}.,/])[.٫](?=\d)/gu, '0.')
    .replace(/(?<=\d)٫(?=\d)/gu, '.')
    .replace(/(?<=\d)٬(?=\d)/gu, ',')
    .replace(/(?<=\d)\s*\/\s*(?=\d)/gu, '/')
    .replace(/(?<![\p{L}\p{N}.,/])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\p{N}.,/])/gu, n => n.replace(/,/g, ''));
}

// Neither 1/2 nor -100 may silently become 2 or 100. No capture groups, so
// consumers may embed this in their own currency/unit capture expressions.
export const FINANCIAL_NUMBER_SOURCE = String.raw`(?<![\p{L}\p{N}.,/+\-])\d+(?:\.\d+)?(?![\p{N}.,/])`;
