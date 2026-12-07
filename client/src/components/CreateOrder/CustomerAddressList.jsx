import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MapPin, Trash2, ChevronDown, Plus } from "lucide-react";
import { formatAddressLabel, isSameAddress } from "../../utils/addressLabel.js";
import OwnerDialog, { useOwnerDialog } from "../../pages/OwnerSettings/OwnerDialog.jsx";

// Список прошлых адресов клиента (под полями «Телефон / Клиент»).
// Клик по строке подставляет адрес в форму; выбранный (совпадает с полями) отмечен.
// Кнопка «Добавить новый адрес» (onNew) очищает поля адреса в форме.
// Кнопка «Удалить» → confirm (OwnerDialog) → onDelete(a) скрывает адрес на сервере.
const VISIBLE = 3;

const LOCALES = { ru: "ru-RU", lv: "lv-LV", en: "en-GB" };

function formatDate(value, lang) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(LOCALES[String(lang || "").slice(0, 2)] || "ru-RU", {
    day: "numeric",
    month: "short",
  });
}

const CustomerAddressList = ({ addresses = [], formData, onPick, onNew, onDelete }) => {
  const { t, i18n } = useTranslation();
  const { dialog, close: closeDialog, ui } = useOwnerDialog();
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState(null);
  const [busyKey, setBusyKey] = useState(null);
  const timer = useRef(null);

  useEffect(() => () => timer.current && clearTimeout(timer.current), []);

  const showNotice = (text) => {
    setNotice(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setNotice(null), 3500);
  };

  const handleDelete = async (a) => {
    if (!onDelete || busyKey) return;

    const label = formatAddressLabel(a) || "—";
    const ok = await ui.confirm({
      tone: "danger",
      title: t("createOrder.addresses.deleteConfirmTitle", {
        defaultValue: "Скрыть адрес?",
      }),
      message: t("createOrder.addresses.deleteConfirmMessage", {
        defaultValue:
          "Адрес «{{address}}» больше не будет предлагаться в форме. История заказов не изменится.",
        address: label,
      }),
      confirmText: t("createOrder.addresses.delete", { defaultValue: "Удалить адрес" }),
      cancelText: t("createOrder.buttons.cancel", { defaultValue: "Отмена" }),
    });
    if (!ok) return;

    const key = `${a.street}|${a.house}|${a.building}|${a.apart}`;
    const wasSelected = isSameAddress(a, formData);
    setBusyKey(key);
    try {
      const result = await onDelete(a);
      if (result?.ok === false) {
        showNotice(
          t("createOrder.addresses.deleteError", {
            defaultValue: "Не удалось скрыть адрес. Попробуйте ещё раз",
          })
        );
        return;
      }
      if (wasSelected && onNew) onNew();
    } finally {
      setBusyKey(null);
    }
  };

  if (!addresses.length && !dialog) return null;

  const shown = expanded ? addresses : addresses.slice(0, VISIBLE);
  const hidden = addresses.length - shown.length;

  return (
    <>
      {addresses.length > 0 && (
        <div className="co-addr-list-wrap">
          <div className="co-addr-list" role="radiogroup">
            {shown.map((a, i) => {
              const on = isSameAddress(a, formData);
              const rowKey = `${a.street}|${a.house}|${a.building}|${a.apart}`;
              const details = [
                a.floor && `${t("createOrder.fields.floor")}: ${a.floor}`,
                a.code && `${t("createOrder.fields.code")}: ${a.code}`,
              ]
                .filter(Boolean)
                .join(" · ");
              const date = formatDate(a.lastAt, i18n.language);
              return (
                <div
                  key={rowKey}
                  className={`co-addr-row${on ? " is-active" : ""}`}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className="co-addr-row-main"
                    onClick={() => onPick(a)}
                  >
                    <span className="co-addr-radio" aria-hidden="true">
                      {on && <i />}
                    </span>
                    <span className="co-addr-row-text">
                      <span className="co-addr-row-title">
                        {formatAddressLabel(a)}
                        {i === 0 && (
                          <span className="co-addr-row-tag">
                            {t("createOrder.addresses.last", { defaultValue: "Последний" })}
                          </span>
                        )}
                      </span>
                      {details && <span className="co-addr-row-details">{details}</span>}
                    </span>
                    <span className="co-addr-row-meta">
                      <b>
                        {t("createOrder.addresses.orders", {
                          n: a.count,
                          defaultValue: "Заказов: {{n}}",
                        })}
                      </b>
                      {date}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="co-addr-row-del"
                    onClick={() => handleDelete(a)}
                    disabled={busyKey === rowKey}
                    title={t("createOrder.addresses.delete", { defaultValue: "Удалить адрес" })}
                    aria-label={t("createOrder.addresses.delete", { defaultValue: "Удалить адрес" })}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
            {(hidden > 0 || expanded) && addresses.length > VISIBLE && (
              <button
                type="button"
                className="co-addr-more"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
              >
                {expanded
                  ? t("createOrder.addresses.showLess", { defaultValue: "Свернуть" })
                  : t("createOrder.addresses.showMore", {
                      n: hidden,
                      defaultValue: "Показать ещё {{n}}",
                    })}
                <ChevronDown size={14} aria-hidden="true" className={expanded ? "is-up" : ""} />
              </button>
            )}
            {onNew && (
              <button type="button" className="co-addr-new" onClick={onNew}>
                <Plus size={14} aria-hidden="true" />
                {t("createOrder.addresses.new", { defaultValue: "Добавить новый адрес" })}
              </button>
            )}
          </div>
          {notice && (
            <div className="co-addr-notice" role="status">
              <MapPin size={14} aria-hidden="true" />
              {notice}
            </div>
          )}
        </div>
      )}
      <OwnerDialog dialog={dialog} onClose={closeDialog} t={t} />
    </>
  );
};

export default CustomerAddressList;
