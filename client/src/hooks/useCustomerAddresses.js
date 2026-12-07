import { useCallback, useEffect, useState } from "react";

// Прошлые адреса доставки клиента (для чипов под полем телефона).
// Грузим по тому же правилу, что и историю заказов: только когда номер
// выглядит полным, с debounce. Ошибка не показывается — чипы просто не появятся,
// ввод адреса вручную работает как раньше.
// hideAddress — скрыть адрес на сервере и убрать из локального списка
// (current_orders не меняется).
export default function useCustomerAddresses({
  phone,
  API,
  authHeaders,
  handleUnauthorized,
}) {
  const [addresses, setAddresses] = useState([]);

  const reload = useCallback(async () => {
    const raw = (phone || "").replace(/\s/g, "");
    if (!/^\+?\d{8,15}$/.test(raw)) {
      setAddresses([]);
      return;
    }
    try {
      const res = await fetch(
        `${API}/customers/${encodeURIComponent(raw)}/addresses?limit=6`,
        { headers: authHeaders }
      );
      if (res.status === 401) return handleUnauthorized();
      const data = await res.json();
      setAddresses(
        res.ok && data?.ok && Array.isArray(data.items) ? data.items : []
      );
    } catch {
      setAddresses([]);
    }
  }, [phone, API, authHeaders, handleUnauthorized]);

  useEffect(() => {
    const raw = (phone || "").replace(/\s/g, "");
    if (!/^\+?\d{8,15}$/.test(raw)) {
      setAddresses([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `${API}/customers/${encodeURIComponent(raw)}/addresses?limit=6`,
          { headers: authHeaders }
        );
        if (res.status === 401) return handleUnauthorized();
        const data = await res.json();
        if (cancelled) return;
        setAddresses(
          res.ok && data?.ok && Array.isArray(data.items) ? data.items : []
        );
      } catch {
        if (!cancelled) setAddresses([]);
      }
    }, 350);

    // Быстрая правка номера не должна оставить на экране адреса чужого клиента
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [phone, API, authHeaders, handleUnauthorized]);

  const hideAddress = useCallback(
    async (a) => {
      const raw = (phone || "").replace(/\s/g, "");
      if (!a || !/^\+?\d{8,15}$/.test(raw)) return { ok: false };

      const key = [a.street, a.house, a.building, a.apart]
        .map((x) => String(x || "").trim().toLowerCase())
        .join("|");

      // Оптимистично убираем из списка
      setAddresses((prev) =>
        prev.filter((item) => {
          const k = [item.street, item.house, item.building, item.apart]
            .map((x) => String(x || "").trim().toLowerCase())
            .join("|");
          return k !== key;
        })
      );

      try {
        const res = await fetch(
          `${API}/customers/${encodeURIComponent(raw)}/addresses/hide`,
          {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({
              street: a.street ?? "",
              house: a.house ?? "",
              building: a.building ?? "",
              apart: a.apart ?? "",
            }),
          }
        );
        if (res.status === 401) {
          handleUnauthorized();
          return { ok: false };
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          // Откат: перезагрузить список с сервера
          await reload();
          return { ok: false, error: data?.error || "hide failed" };
        }
        return { ok: true };
      } catch {
        await reload();
        return { ok: false, error: "network" };
      }
    },
    [phone, API, authHeaders, handleUnauthorized, reload]
  );

  return { addresses, hideAddress, reload };
}
