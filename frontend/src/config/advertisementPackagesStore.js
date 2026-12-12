// src/config/advertisementPackagesStore.js
// ============================================================
// FIX #11 (race): hydrate ya zamani HAIANDIKI juu ya mabadiliko mapya.
//    hydrateGuard inazuia tu cache ya matokeo; write() hutokea ndani ya
//    _hydrate... kabla guard haijaona generation. mutationVersion +
//    pendingMutations: kama mutation ilianza/iliisha wakati GET ilikuwa
//    njiani, GET hiyo inaachwa.
// ============================================================
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { guarded } from "./hydrateGuard.js";

const KEY = "sokomkononi_advertisement_packages_v1";
const EV = "sokomkononi:advertisement-packages-updated";
const BASE = "/advertisement-fees/packages/";

// ── Mutation tracking (FIX #11) ──────────────────────────────
let mutationVersion = 0;
let pendingMutations = 0;

async function tracked(fn) {
  pendingMutations += 1;
  mutationVersion += 1;
  try {
    return await fn();
  } finally {
    mutationVersion += 1;
    pendingMutations -= 1;
  }
}

// ============================================================
// LOCAL STORAGE
// ============================================================
function read() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p : [];
  } catch {
    return [];
  }
}

function write(list) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(list));
  window.dispatchEvent(new Event(EV));
}

// ============================================================
// NORMALIZER
// ============================================================
function norm(raw) {
  if (!raw) return null;
  const hours = Number(raw.duration_hours) || 0;
  return {
    id: raw.id,
    name: raw.name,
    hours,
    days: Math.round(hours / 24) || 1,
    price: Number(raw.price) || 0,
    pricing: raw.pricing || null,
    description: raw.description || "",
    isActive: raw.is_active !== false,
    ordering: Number(raw.ordering) || 0,
  };
}

// ============================================================
// SYNCHRONOUS READS
// ============================================================
export function getAdvertisementPackages() {
  return read();
}

// ============================================================
// HYDRATE — deduped via guarded() + stale-write protection
// ============================================================
async function _hydrateAdvertisementPackagesFromApi() {
  const versionAtStart = mutationVersion;
  try {
    const d = await api.get(`${BASE}?page_size=200`);

    if (pendingMutations > 0 || mutationVersion !== versionAtStart) {
      console.info("[advertisementPackagesStore] stale hydrate ignored (mutation during fetch)");
      return { ok: true, skipped: true };
    }

    const list = Array.isArray(d) ? d : d?.results || [];
    write(list.map(norm).filter(Boolean));
    return { ok: true, count: list.length };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export const hydrateAdvertisementPackagesFromApi = guarded(
  _hydrateAdvertisementPackagesFromApi,
  { key: "advertisementPackagesStore:hydrate" }
);

// ============================================================
// ADD
// ============================================================
export function addAdvertisementPackageAsync({ name, hours, price, ordering }) {
  return tracked(async () => {
    const cleanName = (name || "").trim();
    if (!cleanName) {
      return { ok: false, error: new Error("Name required") };
    }
    const cleanHours = Number(hours) || 24;
    const cleanPrice = Number(price) || 0;
    if (cleanPrice < 0) {
      return { ok: false, error: new Error("Price must be >= 0") };
    }

    try {
      const raw = await api.post(BASE, {
        name: cleanName,
        duration_hours: cleanHours,
        price: cleanPrice,
        is_active: true,
        ordering: Number(ordering) || 0,
      });

      const created = norm(raw);

      if (!created) {
        try {
          await hydrateAdvertisementPackagesFromApi.forceRefresh();
        } catch {
          /* ignore */
        }
        return {
          ok: false,
          error: new Error("Backend returned invalid package payload"),
        };
      }

      write([...read(), created]);
      return { ok: true, package: created };
    } catch (err) {
      return { ok: false, error: err };
    }
  });
}

// ============================================================
// UPDATE — generic updater
// ============================================================
export function updateAdvertisementPackageAsync(id, patch) {
  return tracked(async () => {
    try {
      const body = {};
      if (patch.name != null) body.name = patch.name;
      if (patch.hours != null) body.duration_hours = Number(patch.hours);
      if (patch.price != null) body.price = Number(patch.price);
      if (patch.ordering != null) body.ordering = Number(patch.ordering);
      if (patch.isActive != null) body.is_active = patch.isActive;
      const raw = await api.patch(`${BASE}${id}/`, body);
      const updated = norm(raw);
      if (updated) {
        write(read().map((p) => (p.id === id ? updated : p)));
      }
      return { ok: true, package: updated };
    } catch (err) {
      return { ok: false, error: err };
    }
  });
}

// ============================================================
// RENAME
// ============================================================
export async function renameAdvertisementPackageAsync(id, name) {
  const clean = (name || "").trim();
  if (!clean) return { ok: false, error: new Error("Name required") };
  return updateAdvertisementPackageAsync(id, { name: clean });
}

// ============================================================
// REMOVE
// ============================================================
export function removeAdvertisementPackageAsync(id) {
  return tracked(async () => {
    try {
      await api.delete(`${BASE}${id}/`);
      write(read().filter((p) => p.id !== id));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err };
    }
  });
}

// ============================================================
// TOGGLE — washa/zima (server-side flip kupitia /toggle/)
// ============================================================
export function toggleAdvertisementPackageAsync(id) {
  return tracked(async () => {
    try {
      const shown = read().find((p) => p.id === id);
      if (!shown) {
        return { ok: false, error: new Error("Package not found in cache") };
      }

      // Toggle ya seva "inageuza" tu: soma hali ya sasa kwanza.
      const d = await api.get(`${BASE}?page_size=200`);
      const list = Array.isArray(d) ? d : d?.results || [];
      const current = list.map(norm).find((p) => p && p.id === id);
      if (!current) {
        write(read().filter((p) => p.id !== id));
        return { ok: false, error: new Error("Package hii haipo tena kwenye seva.") };
      }
      write(read().map((p) => (p.id === id ? current : p)));
      if (current.isActive !== shown.isActive) {
        return { ok: false, error: new Error("Hali ilikuwa imebadilika kwenye seva. Sasa unaona hali mpya; bofya tena kama bado unataka kuibadilisha.") };
      }

      const raw = await api.post(`${BASE}${id}/toggle/`, {});
      const updated = {
        ...current,
        isActive: raw?.is_active ?? !current.isActive,
      };
      write(read().map((p) => (p.id === id ? updated : p)));
      return { ok: true, isActive: updated.isActive };
    } catch (err) {
      return { ok: false, error: err };
    }
  });
}

// ============================================================
// HOOK
// ============================================================
export function useAdvertisementPackages() {
  const [list, setList] = useState(() => read());
  useEffect(() => {
    hydrateAdvertisementPackagesFromApi();
    const sync = () => setList(read());
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
    };
  }, []);
  return list;
}