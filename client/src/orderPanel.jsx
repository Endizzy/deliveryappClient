import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Trash2, History, ArrowUp, ArrowDown } from 'lucide-react';
import { useNavigate } from "react-router-dom";
import "./orderPanel.css";
import Header from "./components/Header/Header.jsx";
import Footer from "./components/Footer/Footer.jsx";
import { useSound } from "./provider/SoundContext.jsx";
import { useNow } from "./provider/TimeContext";
import { formatDuration, formatClockTime } from "./utils/time/time.js";
import { useTranslation } from "react-i18next";
import FilterPanel from "./components/FilterPanel/FilterPanel.jsx";
import Loader from "./components/Loader/Loader.jsx";
import DayPicker, { formatDayKey } from "./components/OrderPanel/DayPicker.jsx";
import { useFilterStore } from "./store/filterStore";

import {
  connect as wsConnect,
  subscribe as wsSubscribe,
  onOpen as wsOnOpen,
} from "./wsClient.js";

const API = import.meta.env.VITE_API_URL;

// утилиты
const byNewest = (a, b) => {
  const ad = new Date(a.createdAt).getTime() || 0;
  const bd = new Date(b.createdAt).getTime() || 0;
  if (bd !== ad) return bd - ad;
  return (b.id || 0) - (a.id || 0);
};

// Предзаказы: сверху те, что раньше попадут в активные, то есть ближайшие по
// дате и времени, на которые назначен заказ (scheduledAt). Заказы без даты
// уходят вниз, при равном времени порядок стабильный: раньше созданный выше.
const byScheduledSoonest = (a, b) => {
  // new Date(null) = 1970 год, поэтому пустую дату проверяем явно
  const at = a.scheduledAt ? new Date(a.scheduledAt).getTime() : NaN;
  const bt = b.scheduledAt ? new Date(b.scheduledAt).getTime() : NaN;
  const aOk = Number.isFinite(at);
  const bOk = Number.isFinite(bt);
  if (aOk && bOk && at !== bt) return at - bt;
  if (aOk !== bOk) return aOk ? -1 : 1;
  const ac = new Date(a.createdAt).getTime() || 0;
  const bc = new Date(b.createdAt).getTime() || 0;
  if (ac !== bc) return ac - bc;
  return (a.id || 0) - (b.id || 0);
};

function mergeById(oldArr = [], newArr = [], compare = byNewest) {
  const map = new Map(oldArr.map((o) => [o.id, o]));
  newArr.forEach((o) => map.set(o.id, o));
  return Array.from(map.values()).sort(compare);
}

// Допустимые статусы заказа (совпадают с EditOrder и серверным PATCH)
const ORDER_STATUSES = ["new", "preparing", "ready", "enroute", "completed", "cancelled"];

// ── Выбор курьера в таблице ───────────────────────────────────────────────
// Цвет курьера задаётся при создании его аккаунта (users.color). Текст на нём
// берём тёмным или белым по яркости фона; если цвет не распознан (не hex) —
// возвращаем null, и бейдж остаётся нейтральным.
function courierTextColor(color) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || "").trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luma > 0.6 ? "#1e293b" : "#ffffff";
}

const normalizeHex = (color) => {
  const s = String(color || "").trim();
  return courierTextColor(s) ? (s.startsWith("#") ? s : `#${s}`) : null;
};

// Бейдж курьера оформлен как бейдж статуса: светлая заливка цветом курьера и
// более тёмный текст того же оттенка. Возвращает null, если цвета нет.
function courierPillStyle(color) {
  const hex = normalizeHex(color);
  if (!hex) return null;
  let h = hex.slice(1);
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  const dark = ch.map((v) => Math.round(v * 0.6));
  return {
    background: `rgba(${ch[0]}, ${ch[1]}, ${ch[2]}, 0.18)`,
    color: `rgb(${dark[0]}, ${dark[1]}, ${dark[2]})`,
  };
}

// Позиция выпадающего меню (position: fixed) относительно кнопки: вниз, а если
// снизу не хватает места и сверху его больше — вверх (привязка по bottom, высоту
// считать не нужно). Если не помещается ни там, ни там — ограничиваем высоту,
// внутри меню появится прокрутка.
function computeMenuPos(rect, itemCount) {
  const menuH = Math.min(itemCount * 32 + 12, 320);
  const spaceBelow = window.innerHeight - rect.bottom - 12;
  const up = spaceBelow < menuH && rect.top > spaceBelow;
  const room = up ? rect.top - 16 : spaceBelow - 4;
  const menuW = Math.max(rect.width, 170);
  return {
    up,
    top: rect.bottom + 4,
    bottom: window.innerHeight - rect.top + 4,
    left: Math.max(8, Math.min(rect.left, window.innerWidth - menuW - 8)),
    width: rect.width,
    maxHeight: Math.max(120, Math.min(room, 320)),
  };
}

const isValidCurrentOrder = (o) =>
  o && typeof o === "object" &&
  typeof o.id !== "undefined" &&
  !!o.createdAt &&
  (o.orderType === "active" || o.orderType === "preorder");

const OrderPanel = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState("active");
  const [companyId, setCompanyId] = useState(null);
  const [openFilterColumn, setOpenFilterColumn] = useState(null);

  // id заказа, у которого открыт дропдаун смены статуса, и позиция меню (fixed)
  const [statusMenuFor, setStatusMenuFor] = useState(null);
  const [menuPos, setMenuPos] = useState(null); // { top, left, width }
  // id заказов, по которым сейчас идёт запрос смены статуса (блокируем повторные клики)
  const [statusSaving, setStatusSaving] = useState(() => new Set());
  const menuRef = useRef(null);

  // Выбор курьера прямо в таблице (аналогично статусу)
  const [couriers, setCouriers] = useState([]); // [{ id, nickname, color }]
  const [courierMenuFor, setCourierMenuFor] = useState(null);
  const [courierMenuPos, setCourierMenuPos] = useState(null);
  const [courierSaving, setCourierSaving] = useState(() => new Set());
  const courierMenuRef = useRef(null);

  // Выбор ресторана комплектации прямо в таблице (аналогично курьеру)
  const [pickupPoints, setPickupPoints] = useState([]); // [{ id, nickname }]
  const [pickupMenuFor, setPickupMenuFor] = useState(null);
  const [pickupMenuPos, setPickupMenuPos] = useState(null);
  const [pickupSaving, setPickupSaving] = useState(() => new Set());
  const pickupMenuRef = useRef(null);

  // Открыть/закрыть меню статуса; позицию считаем от кнопки (для fixed-портала)
  const toggleStatusMenu = (e, orderId) => {
    e.stopPropagation();
    if (statusMenuFor === orderId) {
      setStatusMenuFor(null);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    // Меню по умолчанию раскрывается вниз. Если под кнопкой не хватает места
    // (последние строки таблицы, низкое окно) и сверху места больше —
    // раскрываем вверх: привязываемся к нижнему краю меню (bottom), так что
    // высоту считать не нужно.
    const menuH = ORDER_STATUSES.length * 32 + 12; // с запасом
    const spaceBelow = window.innerHeight - r.bottom - 12;
    const openUp = spaceBelow < menuH && r.top > spaceBelow;
    const menuW = Math.max(r.width, 160);
    // Совсем низкое окно: не помещается ни снизу, ни сверху — ограничиваем
    // высоту меню доступным местом, внутри появится прокрутка
    const room = openUp ? r.top - 16 : spaceBelow - 4;
    setCourierMenuFor(null);
    setPickupMenuFor(null);
    setMenuPos({
      maxHeight: room < menuH ? Math.max(room, 120) : null,
      up: openUp,
      top: r.bottom + 4,
      bottom: window.innerHeight - r.top + 4,
      // не даём меню уйти за правый край окна
      left: Math.max(8, Math.min(r.left, window.innerWidth - menuW - 8)),
      width: r.width,
    });
    setStatusMenuFor(orderId);
  };

  // Получить фильтры из Zustand store
  const filters = useFilterStore((state) => state.filters);
  const hasActiveFilters = useFilterStore((state) => state.hasActiveFilters);

  const applyFilters = (ordersToFilter) => {
    return ordersToFilter.filter((order) => {
      // Фильтр по статусу
      if (filters.status.length > 0 && !filters.status.includes(order.status)) {
        return false;
      }

      // Фильтр по ресторану
      if (filters.restaurant.length > 0) {
        if (!filters.restaurant.includes(order.pickupName)) {
          return false;
        }
      }

      // Фильтр по курьеру
      if (filters.courier.length > 0) {
        if (!filters.courier.includes(order.courierName)) {
          return false;
        }
      }

      return true;
    });
  };

  const now = useNow();
  const getOrderDuration = (order, nowMs) => {
    if (!order?.createdAt) return "";
    const start = new Date(order.createdAt).getTime();
    if (Number.isNaN(start)) return "";

    const end = order.completedAt ? new Date(order.completedAt).getTime() : nowMs;
    return formatDuration(end - start);
  };

  const { notifier } = useSound();

  const token = useMemo(
    () => localStorage.getItem("token") || sessionStorage.getItem("token"),
    []
  );
  const authHeaders = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);

  const [ordersByTab, setOrdersByTab] = useState({
    active: [],
    preorders: [],
    completed: [],
  });

  // ── Режим истории ────────────────────────────────────────────────────────
  // historyDate = null — обычная работа (три живые вкладки).
  // Иначе показываем снапшот выбранного операционного дня. Держим его в
  // отдельном срезе, а не в ordersByTab: живые вкладки продолжают обновляться
  // по WS в фоне, поэтому возврат к сегодняшнему дню мгновенный, а события
  // сегодняшних заказов не подмешиваются в архив.
  const [historyDate, setHistoryDate] = useState(null);
  const [historyOrders, setHistoryOrders] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const isHistory = historyDate != null;

  // Бейджи вкладок считают заказы после тех же фильтров, что и таблица:
  // если выбран курьер и видно только его 5 заказов, счётчик тоже 5.
  const tabs = [
    { key: "active", label: t("orderPanel.tabs.active"), count: applyFilters(ordersByTab.active).length },
    { key: "preorders", label: t("orderPanel.tabs.preorders"), count: applyFilters(ordersByTab.preorders).length },
    { key: "completed", label: t("orderPanel.tabs.completed"), count: applyFilters(ordersByTab.completed).length },
  ];

  // Status DNA + liquid blob: индикатор под активной вкладкой
  const tabGroupRef = useRef(null);
  const tabBlobRef = useRef(null);
  const tabBtnRefs = useRef({});

  useLayoutEffect(() => {
    const group = tabGroupRef.current;
    const blob = tabBlobRef.current;
    if (!group || !blob) return;

    const placeBlob = () => {
      if (isHistory) {
        blob.style.opacity = "0";
        return;
      }
      const btn = tabBtnRefs.current[activeTab];
      if (!btn) {
        blob.style.opacity = "0";
        return;
      }
      const groupRect = group.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      blob.style.opacity = "1";
      blob.style.left = `${btnRect.left - groupRect.left}px`;
      blob.style.width = `${btnRect.width}px`;
    };

    placeBlob();
    window.addEventListener("resize", placeBlob);
    return () => window.removeEventListener("resize", placeBlob);
  }, [
    activeTab,
    isHistory,
    tabs[0].count,
    tabs[1].count,
    tabs[2].count,
    tabs[0].label,
    tabs[1].label,
    tabs[2].label,
  ]);

  // 24-часовой формат из общей утилиты (h23: без AM/PM и без "24:15" в en-US)
  const safeTime = (iso) => formatClockTime(iso, i18n.language);

  // localized month/day only
  const safeDate = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    let str = d.toLocaleDateString(i18n.language, { month: "2-digit", day: "2-digit" });
    return str.replace(/\.$/, "");
  };

  // combining date and time when needed (fallback)
  const safeDateTime = (iso) => {
    if (!iso) return "";
    const date = safeDate(iso);
    const time = safeTime(iso);
    return date && time ? `${date} ${time}` : date || time;
  };

  const formatPaymentMethod = (v) => {
    const key = String(v ?? "").trim().toLowerCase();
    // Пустая ячейка выглядит так, будто колонки нет вовсе, и скрывает проблему
    // с данными. Показываем прочерк — сразу видно, что метод не пришёл.
    if (!key) return "—";
    return t(`orderPanel.payment.${key}`, { defaultValue: String(v) });
  };

  const formatOrderStatus = (v) => {
    const key = String(v || "").toLowerCase();
    return t(`orderPanel.status.${key}`, { defaultValue: v || "" });
  };

  // companyId
  useEffect(() => {
    if (!token) { navigate("/login"); return; }
    (async () => {
      try {
        const r = await fetch(`${API}/profile`, { headers: authHeaders });
        if (r.status === 401) { navigate("/login"); return; }
        const d = await r.json();
        if (d.ok) {
          const cid = d.user?.companyId ?? d.user?.company_id ?? null;
          setCompanyId(typeof cid === "number" ? cid : Number(cid));
        }
      } catch (e) {
        console.error("profile", e);
      }
    })();
  }, [token, navigate]); // eslint-disable-line

  async function loadTab(tab) {
  const res = await fetch(`${API}/current-orders?tab=${tab}`, { headers: authHeaders });
  const data = await res.json();
  if (!res.ok || !data.ok) throw new Error(data.error || t("orderPanel.errors.loadOrdersFailed"));
  const items = data.items || [];
  // Предзаказы держим в том же порядке, что и на экране: ближайшая выдача сверху
  const sorted =
    tab === "preorders" ? [...items].sort(byScheduledSoonest) : items;
  setOrdersByTab((prev) => ({ ...prev, [tab]: sorted }));
}

  // Архив за один операционный день. Заказы за прошедший день не меняются
  // сами по себе, поэтому грузим один раз при выборе даты.
  useEffect(() => {
    if (!historyDate || !token) return;
    let cancelled = false;

    setHistoryLoading(true);
    setHistoryError("");

    (async () => {
      try {
        const res = await fetch(
          `${API}/current-orders?tab=history&date=${encodeURIComponent(historyDate)}`,
          { headers: authHeaders }
        );
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.ok) {
          throw new Error(data.error || t("orderPanel.errors.loadOrdersFailed"));
        }
        setHistoryOrders(data.items || []);
      } catch (e) {
        if (cancelled) return;
        setHistoryOrders([]);
        setHistoryError(e.message || t("orderPanel.errors.loadOrdersFailed"));
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    })();

    // Быстрое переключение дат не должно оставлять гонку: ответ на устаревший
    // запрос игнорируем, иначе в таблицу может лечь чужой день.
    return () => { cancelled = true; };
  }, [historyDate, token]); // eslint-disable-line

  // Возврат к сегодняшнему дню: чистим снапшот, чтобы при следующем открытии
  // не мелькнул прошлый день.
  const exitHistory = () => {
    setHistoryDate(null);
    setHistoryOrders([]);
    setHistoryError("");
  };

  function upsertOrderToTabs(order) {
    const status = String(order.status || "").toLowerCase();

    // отменённый заказ убираем из всех вкладок
    if (status === "cancelled") {
      removeOrderFromTabs(order.id);
      return;
    }

    // вкладка определяется в первую очередь статусом, затем типом заказа
    const tabKey =
      status === "completed"
        ? "completed"
        : order.orderType === "preorder"
          ? "preorders"
          : "active";

    setOrdersByTab((prev) => {
      const next = { ...prev };
      // убрать заказ из всех остальных вкладок (на случай смены статуса/типа)
      ["active", "preorders", "completed"].forEach((k) => {
        if (k !== tabKey) {
          next[k] = (next[k] || []).filter((x) => x.id !== order.id);
        }
      });
      next[tabKey] = mergeById(
        next[tabKey],
        [order],
        tabKey === "preorders" ? byScheduledSoonest : byNewest
      );
      return next;
    });
  }

  function removeOrderFromTabs(orderId) {
    setOrdersByTab((prev) => ({
      ...prev,
      active: (prev.active || []).filter((x) => x.id !== orderId),
      preorders: (prev.preorders || []).filter((x) => x.id !== orderId),
      completed: (prev.completed || []).filter((x) => x.id !== orderId),
    }));
    // Удалённый заказ убираем и из архива: он больше не существует, и попытка
    // открыть его из истории привела бы к 404. Остальные события WS архива
    // не касаются — это снапшот дня.
    setHistoryOrders((prev) => prev.filter((x) => x.id !== orderId));
  }

  // Быстрая смена статуса прямо из таблицы (без захода в EditOrder).
  //
  // Идёт через отдельный маршрут PUT /:id/status, который меняет ТОЛЬКО статус.
  // Раньше здесь собирался полный payload и отправлялся в PUT /:id, а тот
  // пересчитывает заказ целиком: заново считает позиции и заново подтягивает
  // скидку клиента. Из-за applyCustomerDiscount:false скидка обнулялась, и
  // завершённый заказ показывался по полной цене.
  //
  // Оптимистично обновляем UI, при ошибке — откат.
  async function changeStatus(order, newStatus) {
    setStatusMenuFor(null);
    if (!newStatus || newStatus === order.status) return;

    setStatusSaving((prev) => new Set(prev).add(order.id));

    // оптимистичное обновление: cancelled/completed уедут в нужную вкладку сами.
    // В архиве заказ из списка не убираем — день фиксирован, а закрытие
    // забытого заказа должно быть видно тут же, а не после перезахода.
    if (isHistory) {
      setHistoryOrders((prev) =>
        prev.map((x) => (x.id === order.id ? { ...x, status: newStatus } : x))
      );
    } else {
      upsertOrderToTabs({ ...order, status: newStatus });
    }

    try {
      const res = await fetch(`${API}/current-orders/${order.id}/status`, {
        method: "PUT",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "status update failed");
      // сервер вернёт свежий item и разошлёт order_updated — WS подтвердит состояние
      // для живых вкладок; архив WS не трогает, поэтому кладём ответ вручную
      if (isHistory && data.item) {
        setHistoryOrders((prev) =>
          prev.map((x) => (x.id === data.item.id ? data.item : x))
        );
      }
    } catch (e) {
      console.error("changeStatus", e);
      // откат: перечитываем то, что сейчас на экране
      if (isHistory) {
        setHistoryOrders((prev) =>
          prev.map((x) => (x.id === order.id ? order : x))
        );
      } else {
        loadTab(activeTab).catch(() => {});
      }
      alert(t("orderPanel.errors.statusUpdateFailed", { defaultValue: "Не удалось изменить статус" }));
    } finally {
      setStatusSaving((prev) => {
        const next = new Set(prev);
        next.delete(order.id);
        return next;
      });
    }
  }

  // Список курьеров компании (имя + цвет аккаунта) для выпадающего списка.
  // Ошибка загрузки не критична: панель работает как раньше, а в списке будет
  // только «Неназначен» и текущий курьер заказа.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`${API}/order-support/couriers`, { headers: authHeaders });
        if (!r.ok) return;
        const d = await r.json();
        if (!cancelled && d?.ok && Array.isArray(d.items)) setCouriers(d.items);
      } catch (e) {
        console.warn("load couriers", e);
      }
    })();
    return () => { cancelled = true; };
  }, [token]); // eslint-disable-line

  // Открыть/закрыть меню курьера; позицию считаем от кнопки (fixed-портал)
  const toggleCourierMenu = (e, orderId) => {
    e.stopPropagation();
    if (courierMenuFor === orderId) {
      setCourierMenuFor(null);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    setCourierMenuPos(computeMenuPos(r, couriers.length + 1));
    setStatusMenuFor(null);
    setPickupMenuFor(null);
    setCourierMenuFor(orderId);
  };

  // Быстрая смена курьера прямо из таблицы.
  //
  // Идёт через отдельный маршрут PUT /:id/courier, который меняет ТОЛЬКО
  // курьера (суммы и скидки не пересчитываются). Сервер сам рассылает по WS
  // order_updated с признаком courierAssigned и отправляет push новому курьеру —
  // точно так же, как при назначении через EditOrder.
  //
  // Оптимистично обновляем UI, при ошибке — откат.
  async function changeCourier(order, newCourierId) {
    setCourierMenuFor(null);
    const nextId = newCourierId == null ? null : newCourierId;
    if (String(nextId ?? "") === String(order.courierId ?? "")) return;

    const nick = couriers.find((c) => String(c.id) === String(nextId))?.nickname || "";
    const optimistic = { ...order, courierId: nextId, courierName: nextId == null ? "" : nick };

    setCourierSaving((prev) => new Set(prev).add(order.id));

    if (isHistory) {
      setHistoryOrders((prev) => prev.map((x) => (x.id === order.id ? optimistic : x)));
    } else {
      upsertOrderToTabs(optimistic);
    }

    try {
      const res = await fetch(`${API}/current-orders/${order.id}/courier`, {
        method: "PUT",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ courierId: nextId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "courier update failed");
      // живые вкладки подтвердит WS; архив WS не трогает — кладём ответ вручную
      if (isHistory && data.item) {
        setHistoryOrders((prev) => prev.map((x) => (x.id === data.item.id ? data.item : x)));
      }
    } catch (e) {
      console.error("changeCourier", e);
      if (isHistory) {
        setHistoryOrders((prev) => prev.map((x) => (x.id === order.id ? order : x)));
      } else {
        loadTab(activeTab).catch(() => {});
      }
      alert(t("orderPanel.errors.courierUpdateFailed", { defaultValue: "Не удалось изменить курьера" }));
    } finally {
      setCourierSaving((prev) => {
        const next = new Set(prev);
        next.delete(order.id);
        return next;
      });
    }
  }

  // Список ресторанов компании для выпадающего списка. Тот же маршрут, что в
  // CreateOrder/EditOrder. Ошибка загрузки не критична: панель работает как
  // раньше, а в списке будет только текущий ресторан заказа.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`${API}/order-support/pickup-points`, { headers: authHeaders });
        if (!r.ok) return;
        const d = await r.json();
        if (!cancelled && d?.ok && Array.isArray(d.items)) setPickupPoints(d.items);
      } catch (e) {
        console.warn("load pickup points", e);
      }
    })();
    return () => { cancelled = true; };
  }, [token]); // eslint-disable-line

  // Открыть/закрыть меню ресторана; позицию считаем от кнопки (fixed-портал)
  const togglePickupMenu = (e, orderId) => {
    e.stopPropagation();
    if (pickupMenuFor === orderId) {
      setPickupMenuFor(null);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    setPickupMenuPos(computeMenuPos(r, pickupPoints.length + 1));
    setStatusMenuFor(null);
    setCourierMenuFor(null);
    setPickupMenuFor(orderId);
  };

  // Быстрая смена ресторана прямо из таблицы.
  //
  // Идёт через отдельный маршрут PUT /:id/pickup, который меняет ТОЛЬКО
  // ресторан комплектации. Сервер сам рассылает по WS order_updated с заказом
  // целиком — другие панели и курьерское приложение обновятся без перезагрузки.
  //
  // Оптимистично обновляем UI, при ошибке — откат.
  async function changePickup(order, newPickupId) {
    setPickupMenuFor(null);
    if (newPickupId == null) return;
    if (String(newPickupId) === String(order.pickupId ?? "")) return;

    const name = pickupPoints.find((p) => String(p.id) === String(newPickupId))?.nickname || "";
    const optimistic = { ...order, pickupId: newPickupId, pickupName: name };

    setPickupSaving((prev) => new Set(prev).add(order.id));

    if (isHistory) {
      setHistoryOrders((prev) => prev.map((x) => (x.id === order.id ? optimistic : x)));
    } else {
      upsertOrderToTabs(optimistic);
    }

    try {
      const res = await fetch(`${API}/current-orders/${order.id}/pickup`, {
        method: "PUT",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ pickupId: newPickupId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "pickup update failed");
      // живые вкладки подтвердит WS; архив WS не трогает — кладём ответ вручную
      if (isHistory && data.item) {
        setHistoryOrders((prev) => prev.map((x) => (x.id === data.item.id ? data.item : x)));
      }
    } catch (e) {
      console.error("changePickup", e);
      if (isHistory) {
        setHistoryOrders((prev) => prev.map((x) => (x.id === order.id ? order : x)));
      } else {
        loadTab(activeTab).catch(() => {});
      }
      alert(t("orderPanel.errors.pickupUpdateFailed", { defaultValue: "Не удалось изменить ресторан" }));
    } finally {
      setPickupSaving((prev) => {
        const next = new Set(prev);
        next.delete(order.id);
        return next;
      });
    }
  }

  // Закрытие меню ресторана: клик вне (кнопки и самого меню), Escape, скролл,
  // ресайз. Прокрутка внутри самого меню его не закрывает.
  useEffect(() => {
    if (pickupMenuFor == null) return;
    const onDocClick = (e) => {
      const onButton = e.target.closest?.(".pickup-badge-btn");
      const inMenu = pickupMenuRef.current && pickupMenuRef.current.contains(e.target);
      if (!onButton && !inMenu) setPickupMenuFor(null);
    };
    const onKey = (e) => e.key === "Escape" && setPickupMenuFor(null);
    const close = () => setPickupMenuFor(null);
    const onScroll = (e) => {
      const tg = e.target;
      if (tg && tg.nodeType && pickupMenuRef.current && pickupMenuRef.current.contains(tg)) return;
      close();
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [pickupMenuFor]);

  // Закрытие меню курьера: клик вне (кнопки и самого меню), Escape, скролл
  // страницы, ресайз. Прокрутка внутри самого меню его не закрывает.
  useEffect(() => {
    if (courierMenuFor == null) return;
    const onDocClick = (e) => {
      const onButton = e.target.closest?.(".courier-badge-btn");
      const inMenu = courierMenuRef.current && courierMenuRef.current.contains(e.target);
      if (!onButton && !inMenu) setCourierMenuFor(null);
    };
    const onKey = (e) => e.key === "Escape" && setCourierMenuFor(null);
    const close = () => setCourierMenuFor(null);
    const onScroll = (e) => {
      const tg = e.target;
      if (tg && tg.nodeType && courierMenuRef.current && courierMenuRef.current.contains(tg)) return;
      close();
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [courierMenuFor]);

  // Закрытие меню статуса: клик вне (кнопки и самого меню), Escape, скролл, ресайз.
  useEffect(() => {
    if (statusMenuFor == null) return;
    const onDocClick = (e) => {
      const onButton = e.target.closest?.(".status-badge-btn");
      const inMenu = menuRef.current && menuRef.current.contains(e.target);
      if (!onButton && !inMenu) setStatusMenuFor(null);
    };
    const onKey = (e) => e.key === "Escape" && setStatusMenuFor(null);
    const close = () => setStatusMenuFor(null);
    // прокрутка внутри самого меню (низкое окно) его не закрывает
    const onScroll = (e) => {
      const tg = e.target;
      if (tg && tg.nodeType && menuRef.current && menuRef.current.contains(tg)) return;
      close();
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    // fixed-меню не «поедет» за таблицей при скролле — просто закрываем
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [statusMenuFor]);

  // когда есть companyId — подключаем общий WS-клиент.
  // Ресинк (loadTab × 3) выполняется на КАЖДЫЙ (ре)коннект сокета — так
  // пропущенные за время разрыва события перекрываются свежим снапшотом.
  useEffect(() => {
    if (!token || !companyId) return;

    const resync = () => {
      loadTab("active").catch(console.error);
      loadTab("preorders").catch(console.error);
      loadTab("completed").catch(console.error);
    };

    const offMessage = wsSubscribe((msg) => {
      if (typeof msg.companyId === "number" && msg.companyId !== companyId) return;

      if ((msg.type === "order_created" || msg.type === "order_updated") && msg.order) {
        if (isValidCurrentOrder(msg.order)) {
          upsertOrderToTabs(msg.order);

          if (msg.type === "order_created") {
            const eid = msg.eventId || `order:${msg.order.id}`;
            notifier.playOnce(eid);
          }
        }
        return;
      }

      if (msg.type === "order_deleted" && msg.orderId) {
        removeOrderFromTabs(msg.orderId);
        return;
      }
    });

    // onOpen вызовется сразу, если сокет уже открыт, и на каждый реконнект
    const offOpen = wsOnOpen(resync);
    resync(); // первичная загрузка, не дожидаясь установления WS
    wsConnect();

    const onUnauthorized = () => navigate("/login");
    window.addEventListener("ws-unauthorized", onUnauthorized);

    return () => {
      offMessage();
      offOpen();
      window.removeEventListener("ws-unauthorized", onUnauthorized);
      // сокет НЕ закрываем: он общий для всего приложения (карта и др.)
    };
  }, [token, companyId]); // eslint-disable-line

  const getStatusColor = (status) => {
    switch (status) {
      case "new": return "status-new";
      case "preparing": return "status-preparing";
      case "enroute": return "status-inprogress";
      case "ready": return "status-ready";
      case "cancelled": return "status-cancelled"; // красный — необратимое закрытие заказа
      default: return "status-default";
    }
  };

  // В режиме истории вкладки не участвуют: показываем снапшот выбранного дня
  const unfilteredOrders = isHistory ? historyOrders : (ordersByTab[activeTab] || []);
  let orders = applyFilters(unfilteredOrders);

  // Вкладка «Предзаказы»: по умолчанию ближайшие к активации сверху.
  // Явная сортировка по времени там тоже идёт по дате/времени предзаказа,
  // а не по моменту создания: именно оно показано в колонке времени.
  const isPreordersView = !isHistory && activeTab === "preorders";
  if (isPreordersView && !filters.timeSort) {
    orders = [...orders].sort(byScheduledSoonest);
  }

  // Сортировка по времени
  if (filters.timeSort) {
    orders = [...orders].sort((a, b) => {
      if (isPreordersView) {
        const cmp = byScheduledSoonest(a, b);
        return filters.timeSort === "asc" ? cmp : -cmp;
      }
      const at = new Date(a.createdAt).getTime();
      const bt = new Date(b.createdAt).getTime();
      return filters.timeSort === "asc" ? at - bt : bt - at;
    });
  }

  // Сортировка по сумме
  if (filters.amountSort) {
    orders = [...orders].sort((a, b) => {
      const aa = a.amountTotal || 0;
      const ba = b.amountTotal || 0;
      return filters.amountSort === "asc" ? aa - ba : ba - aa;
    });
  }

  return (
    <div className="order-panel">
      <Header />

      <div className="nav-tabs-wrap">
        <nav className="nav-tabs">
          <div className="nav-tabs-side">
            {/* В архиве прошедшего дня создавать заказ нельзя: он всё равно
                попал бы в сегодняшний день и запутал бы отчёт */}
            <button
              type="button"
              className="nav-chip nav-chip--primary"
              onClick={() => navigate("/createOrder")}
              disabled={isHistory}
              title={
                isHistory
                  ? t("orderPanel.history.createBlocked", {
                      defaultValue: "Сначала вернитесь к сегодняшнему дню",
                    })
                  : undefined
              }
            >
              {t("orderPanel.actions.createOrder")}
            </button>
          </div>

          <div
            className="nav-tab-group"
            ref={tabGroupRef}
            data-tone={!isHistory ? activeTab : ""}
          >
            <div className="nav-tab-blob" ref={tabBlobRef} aria-hidden />
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                ref={(el) => {
                  tabBtnRefs.current[tab.key] = el;
                }}
                className={`nav-tab nav-tab--tone-${tab.key} ${
                  !isHistory && activeTab === tab.key ? "active" : ""
                }`}
                onClick={() => {
                  // Клик по обычной вкладке — это и есть выход из архива
                  if (isHistory) exitHistory();
                  setActiveTab(tab.key);
                }}
              >
                {tab.label}
                {tab.count > 0 && <span className="tab-badge">{tab.count}</span>}
              </button>
            ))}
          </div>

          <div className="nav-tabs-side nav-tabs-side--end">
            <DayPicker
              value={historyDate}
              onChange={(key) => (key ? setHistoryDate(key) : exitHistory())}
              t={t}
              locale={i18n.language}
            />
          </div>
        </nav>
      </div>

      <div className="orders-container">
        {historyLoading && (
          <Loader
            variant="thread"
            label={t("orderPanel.history.loading", { defaultValue: "Загружаем заказы за день…" })}
          />
        )}
        {isHistory && (
          <div className="history-bar">
            <span className="history-bar-text">
              <History size={16} />
              {historyLoading
                ? t("orderPanel.history.loading", { defaultValue: "Загружаем заказы за день…" })
                : historyError
                  ? historyError
                  : t("orderPanel.history.banner", {
                      defaultValue:
                        "Просмотр за {{date}}. Новые заказы создавать нельзя.",
                      date: formatDayKey(historyDate, i18n.language),
                      count: unfilteredOrders.length,
                    })}
            </span>
            <button type="button" className="history-bar-btn" onClick={exitHistory}>
              {t("orderPanel.history.backToToday", {
                defaultValue: "Вернуться к сегодняшнему дню",
              })}
            </button>
          </div>
        )}

        <div className="orders-table">
          <div className="table-header">
            <div className="header-number">№</div>
            <div
              className={`header-cell filter-header ${
                filters.status.length > 0 ? "active" : ""
              } ${openFilterColumn === "status" ? "open" : ""}`}
              data-filter-col="status"
              aria-haspopup="dialog"
              aria-expanded={openFilterColumn === "status"}
              onClick={() => setOpenFilterColumn((c) => (c === "status" ? null : "status"))}
              role="button"
              tabIndex={0}
              onKeyDown={(e) =>
                e.key === "Enter" && setOpenFilterColumn((c) => (c === "status" ? null : "status"))
              }
            >
              <span className="header-label">{t("orderPanel.table.status")}</span>
              {filters.status.length > 0 && (
                <span className="filter-chip">{filters.status.length}</span>
              )}
              <ChevronDown className="filter-chevron" size={18} />
            </div>
            <div
              className={`header-cell filter-header ${
                filters.timeSort ? "active" : ""
              } ${openFilterColumn === "time" ? "open" : ""}`}
              data-filter-col="time"
              aria-haspopup="dialog"
              aria-expanded={openFilterColumn === "time"}
              onClick={() => setOpenFilterColumn((c) => (c === "time" ? null : "time"))}
              role="button"
              tabIndex={0}
              onKeyDown={(e) =>
                e.key === "Enter" && setOpenFilterColumn((c) => (c === "time" ? null : "time"))
              }
            >
              <span className="header-label">{t("orderPanel.table.time")}</span>
              {filters.timeSort && (
                <span className="filter-chip">
                  {filters.timeSort === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                </span>
              )}
              <ChevronDown className="filter-chevron" size={18} />
            </div>
            <div className="header-cell">{t("orderPanel.table.address")}</div>
            <div className="header-cell">{t("orderPanel.table.customer")}</div>
            <div
              className={`header-cell filter-header ${
                filters.amountSort ? "active" : ""
              } ${openFilterColumn === "amount" ? "open" : ""}`}
              data-filter-col="amount"
              aria-haspopup="dialog"
              aria-expanded={openFilterColumn === "amount"}
              onClick={() => setOpenFilterColumn((c) => (c === "amount" ? null : "amount"))}
              role="button"
              tabIndex={0}
              onKeyDown={(e) =>
                e.key === "Enter" && setOpenFilterColumn((c) => (c === "amount" ? null : "amount"))
              }
            >
              <span className="header-label">{t("orderPanel.table.amount")}</span>
              {filters.amountSort && (
                <span className="filter-chip">
                  {filters.amountSort === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                </span>
              )}
              <ChevronDown className="filter-chevron" size={18} />
            </div>
            <div
              className={`header-cell filter-header ${
                filters.restaurant.length > 0 ? "active" : ""
              } ${openFilterColumn === "restaurant" ? "open" : ""}`}
              data-filter-col="restaurant"
              aria-haspopup="dialog"
              aria-expanded={openFilterColumn === "restaurant"}
              onClick={() => setOpenFilterColumn((c) => (c === "restaurant" ? null : "restaurant"))}
              role="button"
              tabIndex={0}
              onKeyDown={(e) =>
                e.key === "Enter" && setOpenFilterColumn((c) => (c === "restaurant" ? null : "restaurant"))
              }
            >
              <span className="header-label">{t("orderPanel.table.restaurant")}</span>
              {filters.restaurant.length > 0 && (
                <span className="filter-chip">{filters.restaurant.length}</span>
              )}
              <ChevronDown className="filter-chevron" size={18} />
            </div>
            <div
              className={`header-cell filter-header ${
                filters.courier.length > 0 ? "active" : ""
              } ${openFilterColumn === "courier" ? "open" : ""}`}
              data-filter-col="courier"
              aria-haspopup="dialog"
              aria-expanded={openFilterColumn === "courier"}
              onClick={() => setOpenFilterColumn((c) => (c === "courier" ? null : "courier"))}
              role="button"
              tabIndex={0}
              onKeyDown={(e) =>
                e.key === "Enter" && setOpenFilterColumn((c) => (c === "courier" ? null : "courier"))
              }
            >
              <span className="header-label">{t("orderPanel.table.courier")}</span>
              {filters.courier.length > 0 && (
                <span className="filter-chip">{filters.courier.length}</span>
              )}
              <ChevronDown className="filter-chevron" size={18} />
            </div>
            <div className="header-cell">{t("orderPanel.table.dispatcher")}</div>
          </div>

          <div className="table-body">
            {orders.map((order) => (
              <div
                key={order.id}
                className="table-row row-clickable"
                onClick={() => navigate(`/editOrder/${order.id}`)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => (e.key === "Enter" ? navigate(`/editOrder/${order.id}`) : null)}
              >
                <div className="cell order-number">
                  <span className="order-id">{order.orderSeq ?? order.orderNo ?? order.id}</span>
                </div>

                <div className="cell status-cell" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`status-badge status-badge-btn ${getStatusColor(order.status)}`}
                    disabled={statusSaving.has(order.id)}
                    title={formatOrderStatus(order.status)}
                    onClick={(e) => toggleStatusMenu(e, order.id)}
                  >
                    {order.status === "cancelled" && <Trash2 size={13} />}
                    <span className="status-badge-label">{formatOrderStatus(order.status)}</span>
                    <ChevronDown size={14} />
                  </button>
                </div>

                <div className="cell time-cell">
                  <div className="time-info">
                    <div className="time-created-row">
                      <span className="time">{safeTime(order.createdAt)}</span>
                      <span className="time-duration">{getOrderDuration(order, now)}</span>
                    </div>
                    <div className="time-shedule-row">
                      <span className="scheduled-date">{safeDate(order.scheduledAt)}</span>
                      <span className="scheduled-time">{safeTime(order.scheduledAt)}</span>
                    </div>
                  </div>
                </div>

                <div className="cell address-cell">
                  <span className="address">{order.address}</span>
                </div>

                <div className="cell customer-cell">
                  <div className="customer-info">
                    <span className="name">{order.customer} / {order.phone}</span>
                    <span className="payment">
                      {formatPaymentMethod(order.paymentMethod ?? order.payment)}
                    </span>
                  </div>
                </div>

                <div className="cell amount-cell">
                  <span className="amount">
                    €{order.amountTotal?.toFixed?.(2) ?? order.amountTotal}
                  </span>
                </div>

                {(() => {
                  // Завершённым и отменённым заказам ресторан не меняют —
                  // для них остаётся обычный текст
                  const finished = order.status === "completed" || order.status === "cancelled";
                  if (finished) {
                    return (
                      <div className="cell items-cell">
                        <span className="items">{order.pickupName}</span>
                      </div>
                    );
                  }
                  const label =
                    order.pickupName ||
                    t("orderPanel.pickup.unassigned", { defaultValue: "Выбрать" });
                  return (
                    <div className="cell items-cell" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className={`pickup-badge pickup-badge-btn ${order.pickupName ? "" : "is-unassigned"}`}
                        title={label}
                        disabled={pickupSaving.has(order.id)}
                        onClick={(e) => togglePickupMenu(e, order.id)}
                      >
                        <span className="pickup-badge-label">{label}</span>
                        <ChevronDown size={14} />
                      </button>
                    </div>
                  );
                })()}

                {(() => {
                  // Завершённым и отменённым заказам курьера не назначают —
                  // для них остаётся обычный текст
                  const finished = order.status === "completed" || order.status === "cancelled";
                  const unassignedLabel = t("orderPanel.courier.unassigned", { defaultValue: "Неназначен" });
                  const label = order.courierName || unassignedLabel;
                  if (finished) {
                    return (
                      <div className="cell courier-cell">
                        <span className="courier">{order.courierName || "—"}</span>
                      </div>
                    );
                  }
                  const badgeStyle =
                    courierPillStyle(
                      couriers.find((c) => String(c.id) === String(order.courierId))?.color
                    ) || undefined;
                  return (
                    <div className="cell courier-cell" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className={`courier-badge courier-badge-btn ${order.courierId == null ? "is-unassigned" : ""}`}
                        style={badgeStyle}
                        title={label}
                        disabled={courierSaving.has(order.id)}
                        onClick={(e) => toggleCourierMenu(e, order.id)}
                      >
                        <span className="courier-badge-label">{label}</span>
                        <ChevronDown size={14} />
                      </button>
                    </div>
                  );
                })()}

                {/* Кто принял заказ. У заказов, созданных до появления этой
                    логики, автор не записан — прочерк честнее пустой ячейки:
                    видно, что данных нет, а не что колонка сломалась. */}
                <div className="cell dispatcher-cell">
                  <span className="dispatcher">
                    {order.dispatcherName?.trim() ? order.dispatcherName : "—"}
                  </span>
                </div>
              </div>
            ))}

            {historyLoading && orders.length === 0 && (
              <Loader
                variant="rows"
                surface="light"
                rows={4}
                label={t("orderPanel.history.loading", { defaultValue: "Загружаем заказы за день…" })}
              />
            )}

            {orders.length === 0 && !historyLoading && (
              <div className="owner-empty">
                {isHistory
                  ? t("orderPanel.history.empty", {
                      defaultValue: "За этот день заказов нет",
                    })
                  : t("orderPanel.empty")}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* <footer className="footer-section">
        <div className="footer-section__text">
          <h1>{t("orderPanel.footer.demo")}</h1>
        </div>
      </footer> */}
      <Footer></Footer>

      {openFilterColumn && (
        <FilterPanel
          orders={unfilteredOrders}
          columnName={openFilterColumn}
          onClose={() => setOpenFilterColumn(null)}
        />
      )}

      {/* Меню смены статуса — в портале с position:fixed, чтобы не обрезалось
          overflow таблицы и не перекрывалось соседними строками */}
      {/* Меню выбора курьера: тот же приём — fixed-портал; фон пункта — цвет
          курьера из его аккаунта */}
      {/* Меню выбора ресторана: тот же приём — fixed-портал, оформление как у
          меню курьера, но без цветных точек (у ресторанов цвета нет) */}
      {pickupMenuFor != null && pickupMenuPos && (() => {
        const menuOrder = orders.find((o) => o.id === pickupMenuFor);
        if (!menuOrder) return null;
        const curId = menuOrder.pickupId == null ? null : String(menuOrder.pickupId);
        // Ресторан заказа мог быть отключён и не попасть в список активных —
        // показываем его первым, чтобы текущее значение не пропало из меню
        const hasCurrent = curId == null || pickupPoints.some((p) => String(p.id) === curId);
        const list = hasCurrent
          ? pickupPoints
          : [{ id: menuOrder.pickupId, nickname: menuOrder.pickupName || `#${curId}` }, ...pickupPoints];
        return createPortal(
          <div
            ref={pickupMenuRef}
            className="status-menu courier-menu pickup-menu"
            role="listbox"
            style={{
              ...(pickupMenuPos.up ? { bottom: pickupMenuPos.bottom } : { top: pickupMenuPos.top }),
              left: pickupMenuPos.left,
              minWidth: Math.max(pickupMenuPos.width, 170),
              maxHeight: pickupMenuPos.maxHeight,
              overflowY: "auto",
            }}
          >
            {list.map((p) => {
              const isCurrent = curId === String(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  role="option"
                  aria-selected={isCurrent}
                  className={`status-menu-item courier-menu-item ${isCurrent ? "current" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    changePickup(menuOrder, p.id);
                  }}
                >
                  {p.nickname}
                </button>
              );
            })}
          </div>,
          document.body
        );
      })()}

      {courierMenuFor != null && courierMenuPos && (() => {
        const menuOrder = orders.find((o) => o.id === courierMenuFor);
        if (!menuOrder) return null;
        const curId = menuOrder.courierId == null ? null : String(menuOrder.courierId);
        // Курьер заказа мог быть отключён и не попасть в список активных —
        // показываем его первым, чтобы текущее значение не пропало из меню
        const hasCurrent = curId == null || couriers.some((c) => String(c.id) === curId);
        const list = hasCurrent
          ? couriers
          : [{ id: menuOrder.courierId, nickname: menuOrder.courierName || `#${curId}`, color: null, inactive: true }, ...couriers];
        return createPortal(
          <div
            ref={courierMenuRef}
            className="status-menu courier-menu"
            role="listbox"
            style={{
              ...(courierMenuPos.up ? { bottom: courierMenuPos.bottom } : { top: courierMenuPos.top }),
              left: courierMenuPos.left,
              minWidth: Math.max(courierMenuPos.width, 170),
              maxHeight: courierMenuPos.maxHeight,
              overflowY: "auto",
            }}
          >
            <button
              type="button"
              role="option"
              aria-selected={curId == null}
              className={`status-menu-item courier-menu-item ${curId == null ? "current" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                changeCourier(menuOrder, null);
              }}
            >
              <span className="status-dot status-default" />
              {t("orderPanel.courier.unassigned", { defaultValue: "Неназначен" })}
            </button>
            {list.map((c) => {
              const dot = normalizeHex(c.color);
              const isCurrent = curId === String(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  role="option"
                  aria-selected={isCurrent}
                  className={`status-menu-item courier-menu-item ${isCurrent ? "current" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    changeCourier(menuOrder, c.id);
                  }}
                >
                  <span
                    className={`status-dot ${dot ? "" : "status-default"}`}
                    style={dot ? { background: dot } : undefined}
                  />
                  {c.nickname}
                </button>
              );
            })}
          </div>,
          document.body
        );
      })()}

      {statusMenuFor != null && menuPos && (() => {
        const menuOrder = orders.find((o) => o.id === statusMenuFor);
        if (!menuOrder) return null;
        return createPortal(
          <div
            ref={menuRef}
            className="status-menu"
            role="listbox"
            style={{
              ...(menuPos.up ? { bottom: menuPos.bottom } : { top: menuPos.top }),
              left: menuPos.left,
              minWidth: Math.max(menuPos.width, 160),
              ...(menuPos.maxHeight ? { maxHeight: menuPos.maxHeight, overflowY: "auto" } : null),
            }}
          >
            {ORDER_STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                role="option"
                aria-selected={s === menuOrder.status}
                className={`status-menu-item ${s === menuOrder.status ? "current" : ""} ${s === "cancelled" ? "danger" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  changeStatus(menuOrder, s);
                }}
              >
                {s === "cancelled" ? (
                  <Trash2 size={14} className="status-menu-ico" />
                ) : (
                  <span className={`status-dot ${getStatusColor(s)}`} />
                )}
                {formatOrderStatus(s)}
              </button>
            ))}
          </div>,
          document.body
        );
      })()}
    </div>
  );
};

export default OrderPanel;
