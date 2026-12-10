import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import AssetIcon from "./AssetIcon.jsx";
import { lockBodyScroll } from "../lib/scrollLock.js";

/** A searchable, keyboard accessible picker. Keys remain contract/mint identities;
 * presentation shows names and curated artwork, not pasted addresses. */
export default function GuidedAssetPicker({
  id,
  label,
  options,
  value,
  onChange,
  disabled = false,
  locale = "en",
  kind = "token",
}) {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState("");
  const trigger = useRef(null),
    search = useRef(null),
    panel = useRef(null),
    uid = useId();
  const fa = locale.startsWith("fa"),
    selected = options.find((o) => o.value === value);
  const filtered = options.filter((o) =>
    `${o.label} ${o.symbol || ""} ${o.name || ""}`
      .normalize("NFKC")
      .toLowerCase()
      .includes(query.trim().normalize("NFKC").toLowerCase()),
  );
  const close = () => setOpen(false);
  useEffect(() => {
    if (!open) return;
    const unlock = lockBodyScroll(),
      previous = document.activeElement;
    search.current?.focus();
    const key = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
      if (e.key === "Tab") {
        const nodes = [
          ...panel.current.querySelectorAll("button:not(:disabled),input"),
        ];
        const first = nodes[0],
          last = nodes.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      unlock();
      document.removeEventListener("keydown", key);
      (trigger.current || previous)?.focus?.();
    };
  }, [open]);
  useEffect(() => {
    setOpen(false);
    setQuery("");
  }, [id, disabled]);
  const icon = (o) => (
    <AssetIcon
      kind={kind === "chain" ? "chain" : "token"}
      chainId={o.chainId === "900001" ? "solana" : o.chainId}
      symbol={o.symbol || o.label}
      size={34}
    />
  );
  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? `${uid}-list` : undefined}
        aria-haspopup="dialog"
        aria-label={label}
        className="gfc-picker-trigger"
        disabled={disabled}
        onClick={() => {
          setQuery("");
          setOpen(true);
        }}
      >
        {selected ? (
          icon(selected)
        ) : (
          <span className="gfc-picker-placeholder" aria-hidden="true">
            ◇
          </span>
        )}
        <span>{selected?.label || label}</span>
        <span aria-hidden="true">⌄</span>
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="gfc-picker-overlay"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) close();
            }}
          >
            <section
              ref={panel}
              role="dialog"
              aria-modal="true"
              aria-labelledby={`${uid}-title`}
              className="gfc-picker-dialog"
              dir={fa ? "rtl" : "ltr"}
            >
              <header>
                <div>
                  <small>
                    {fa
                      ? "انتخاب از فهرست پشتیبانی‌شده"
                      : "Supported assets only"}
                  </small>
                  <h3 id={`${uid}-title`}>{label}</h3>
                </div>
                <button
                  type="button"
                  onClick={close}
                  aria-label={fa ? "بستن" : "Close"}
                >
                  ×
                </button>
              </header>
              <input
                ref={search}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  fa ? "جست‌وجوی نام یا نماد…" : "Search name or symbol…"
                }
                aria-label={fa ? "جست‌وجو" : "Search"}
              />
              <div
                className="gfc-picker-list"
                id={`${uid}-list`}
                role="listbox"
                aria-label={label}
              >
                {filtered.map((o) => (
                  <button
                    type="button"
                    key={o.value}
                    role="option"
                    aria-selected={o.value === value}
                    data-value={o.value}
                    onClick={() => {
                      onChange(o.value);
                      close();
                    }}
                  >
                    {icon(o)}
                    <span>
                      <strong>{o.symbol || o.label}</strong>
                      {o.name && o.name !== o.symbol && <small>{o.name}</small>}
                    </span>
                    <span aria-hidden="true">
                      {o.value === value ? "✓" : "›"}
                    </span>
                  </button>
                ))}
                {!filtered.length && (
                  <p role="status">
                    {fa
                      ? "موردی یافت نشد؛ جست‌وجو را تغییر بده."
                      : "No matches. Try a different search."}
                  </p>
                )}
              </div>
              <footer>
                {fa
                  ? `${filtered.length} گزینه · نیازی به آدرس قرارداد نیست`
                  : `${filtered.length} options · no contract address required`}
              </footer>
            </section>
          </div>,
          document.body,
        )}
    </>
  );
}
