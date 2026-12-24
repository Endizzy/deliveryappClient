import React from "react";
import { useTranslation } from "react-i18next";
import styles from "./Loader.module.css";

const VARIANTS = new Set(["journal", "page", "rows", "seam", "locator", "button", "thread"]);

function RowBones({ count }) {
  return (
    <div className={styles.rows} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div className={styles.row} key={i} style={{ animationDelay: `${i * 0.12}s` }}>
          <span className={styles.bone} style={{ width: i % 2 === 0 ? "42%" : "34%" }} />
          <span className={styles.boneShort} />
        </div>
      ))}
    </div>
  );
}

const Loader = ({
  variant = "journal",
  label,
  hint,
  rows = 3,
  surface = "theme",
  compact = false,
  className = "",
}) => {
  const { t } = useTranslation();
  const kind = VARIANTS.has(variant) ? variant : "journal";
  const tone = surface === "light" ? styles.light : styles.theme;
  const title = label || (kind === "button" ? "" : t("loadingSpin.title"));
  const rowCount = Math.max(1, Math.min(6, rows));

  if (kind === "button") {
    return (
      <span className={`${styles.buttonMark} ${className}`} aria-hidden="true">
        <i />
      </span>
    );
  }

  if (kind === "thread") {
    return (
      <div
        className={`${styles.thread} ${tone} ${className}`}
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label={title}
      >
        <i />
      </div>
    );
  }

  if (kind === "locator") {
    return (
      <div
        className={`${styles.locator} ${tone} ${className}`}
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        <span className={styles.locatorTrack} aria-hidden="true">
          <i />
        </span>
        {title ? <span className={styles.locatorLabel}>{title}</span> : null}
      </div>
    );
  }

  if (kind === "seam") {
    return (
      <div
        className={`${styles.seam} ${tone} ${className}`}
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        <div className={styles.seamInner}>
          <div className={styles.seamLine} aria-hidden="true" />
          <div className={styles.seamLabel}>{title}</div>
        </div>
      </div>
    );
  }

  if (kind === "page") {
    return (
      <div
        className={`${styles.pageWait} ${compact ? styles.compact : ""} ${tone} ${className}`}
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        <div className={styles.dots} aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        {title ? <div className={styles.caption}>{title}</div> : null}
      </div>
    );
  }

  if (kind === "rows") {
    return (
      <div
        className={`${styles.block} ${styles.rowsBlock} ${tone} ${className}`}
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        <RowBones count={rowCount} />
        {title ? <div className={styles.caption}>{title}</div> : null}
      </div>
    );
  }

  return (
    <div
      className={`${styles.block} ${styles.journalBlock} ${tone} ${className}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className={styles.log} aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div className={styles.logRow} key={i}>
            <i className={styles.tick} />
            <b className={styles.grow} style={{ animationDelay: `${i * 0.16}s` }} />
          </div>
        ))}
      </div>
      {title ? <div className={styles.caption}>{title}</div> : null}
      {hint ? <div className={styles.hint}>{hint}</div> : null}
    </div>
  );
};

export default Loader;
