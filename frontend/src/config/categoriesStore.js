// ============================================================
// categoriesStore.js
//
// Marekebisho:
//  - Ongeza bulkToggleActiveAsync(keys, active)
//  - Ongeza bulkTogglePopularAsync(keys, popular)
//  - Ongeza bulkRemoveCategoriesAsync(keys, listingsByKey)
//  - listingsCount kutoka backend (`listings_count`) + fetchCategoryStats()
//  - Server inakataa kufuta category yenye listings (409 HAS_LISTINGS)
//
// Marekebisho ya hivi karibuni:
//  - tryApi: 404 HAICHUKULIWI kama mafanikio (501 pekee ndiyo local-only)
//  - reorderCategoriesAsync: inatuma id, si key (backend inalinganisha na id)
//  - hydrateCategoriesFromApi: GET ikishindwa, HATUTUMII seed yenye id=null
// ============================================================
import { useEffect, useState } from "react";
import {
  Home, Building2, Store, Factory,
  Trees, TreePine, Mountain, Waves,
  Car, Truck, Bike, Bus, Ship, Plane, Tractor, Fuel,
  Briefcase, ShoppingBag, Package, Boxes, Box, Container,
  HandHelping, Wrench, Hammer, Scissors, Stethoscope,
  GraduationCap, Shield, Sparkles, BookOpen, PenTool, Palette,
  Coffee, Utensils, UtensilsCrossed, Pizza, IceCream,
  Shirt, Crown, Award, Star, Gem, Watch, Glasses, Backpack,
  Sofa, Bed, Armchair, Bath, Refrigerator, Tv,
  Smartphone, Laptop, Monitor, Camera, Headphones, Cpu, Plug, Wifi,
  PawPrint, Dog, Cat, Fish, Bird, Bug,
  Leaf, Flower, Flower2,
  Coins, CreditCard, Wallet, TrendingUp, BarChart3,
  Key, Lock, DoorOpen, Sun, Moon, Cloud, Umbrella,
  Lightbulb, Zap, Droplet, Flame, Heart, Tag,
  Layers, Grid3x3, LayoutGrid,
  Music, Mic, Video, Film, Gamepad2,
  Dumbbell, Activity, PersonStanding,
  Users,
} from "lucide-react";
import { categoriesApi } from "../api/categories.js";
import { api } from "../api/client.js";
import { CATEGORY_EXTRA, getPostingConfig } from "./categorySchemas.js";
import { resolveConfiguredFields } from "./fieldLibrary.js";

export { getPostingConfig };

const STORAGE_KEY = "sokomkononi_categories_v2";
const LABELS_KEY = "sokomkononi_category_labels_v1";
const UPDATE_EVENT = "sokomkononi:categories-updated";

const CATEGORY_TRANSLATIONS = {
  nyumba: {
    label: { sw: "Nyumba & Majengo", en: "Houses & Buildings" },
    description: { sw: "Pata nyumba, apartments, na majengo yote Tanzania", en: "Find houses, apartments, and buildings across Tanzania" },
    iconKey: "Home",
    extra: CATEGORY_EXTRA["nyumba"] || [],
  },
  viwanja: {
    label: { sw: "Viwanja & Mashamba", en: "Plots & Land" },
    description: { sw: "Viwanja vya makazi, kilimo, na biashara", en: "Residential, agricultural, and commercial plots" },
    iconKey: "Trees",
    extra: CATEGORY_EXTRA["viwanja"] || [],
  },
  magari: {
    label: { sw: "Magari", en: "Cars" },
    description: { sw: "Magari mapya na yaliyotumika Tanzania", en: "New and used cars in Tanzania" },
    iconKey: "Car",
    extra: CATEGORY_EXTRA["magari"] || [],
  },
  biashara: {
    label: { sw: "Biashara Zinazouzwa", en: "Businesses for Sale" },
    description: { sw: "Biashara zinazouzwa - maduka, migahawa, n.k.", en: "Businesses for sale - shops, restaurants, etc." },
    iconKey: "Briefcase",
    extra: CATEGORY_EXTRA["biashara"] || [],
  },
  mashine: {
    label: { sw: "Mashine", en: "Machinery" },
    description: { sw: "Mashine za kuchapa, kudarizi, kilimo, na viwanda", en: "Printing, embroidering, agricultural, and industrial machinery" },
    iconKey: "Wrench",
    extra: CATEGORY_EXTRA["mashine"] || [],
  },
  "vifaa-vizito": {
    label: { sw: "Vifaa vizito", en: "Heavy Equipment" },
    description: { sw: "Vifaa vizito vya ujenzi, kilimo, na viwanda", en: "Construction, agricultural, and industrial heavy equipment" },
    iconKey: "Tractor",
    extra: CATEGORY_EXTRA["vifaa-vizito"] || [],
  },
  pikipiki: {
    label: { sw: "Pikipiki", en: "Motorcycles" },
    description: { sw: "Pikipiki za aina zote Tanzania", en: "All types of motorcycles in Tanzania" },
    iconKey: "Bike",
    extra: CATEGORY_EXTRA["pikipiki"] || [],
  },
  mabasi: {
    label: { sw: "Mabasi", en: "Buses" },
    description: { sw: "Mabasi ya abiria na mizigo", en: "Passenger and cargo buses" },
    iconKey: "Bus",
    extra: CATEGORY_EXTRA["mabasi"] || [],
  },
  samani: {
    label: { sw: "Samani", en: "Furniture" },
    description: { sw: "Samani za nyumbani na ofisi", en: "Home and office furniture" },
    iconKey: "Sofa",
    extra: CATEGORY_EXTRA["samani"] || [],
  },
  "vifaa-vya-elektroniki": {
    label: { sw: "Vifaa vya Elektroniki", en: "Electronics" },
    description: { sw: "Simu, kompyuta, TV na vifaa vingine", en: "Phones, computers, TVs and other electronics" },
    iconKey: "Tv",
    extra: CATEGORY_EXTRA["vifaa-vya-elektroniki"] || [],
  },
  mifugo: {
    label: { sw: "Mifugo", en: "Livestock" },
    description: { sw: "Ng'ombe, mbuzi, kuku na mifugo mingine", en: "Cows, goats, chickens and other livestock" },
    iconKey: "PawPrint",
    extra: CATEGORY_EXTRA["mifugo"] || [],
  },
  "vifaa-vya-nyumbani": {
    label: { sw: "Vifaa vya Nyumbani", en: "Home Appliances" },
    description: { sw: "Friji, jiko, mashine za kufulia", en: "Fridges, stoves, washing machines" },
    iconKey: "Refrigerator",
    extra: CATEGORY_EXTRA["vifaa-vya-nyumbani"] || [],
  },
  fashion: {
    label: { sw: "Fashion", en: "Fashion" },
    description: { sw: "Nguo, viatu, mikoba na vifaa vya urembo", en: "Clothes, shoes, bags and accessories" },
    iconKey: "Shirt",
    extra: CATEGORY_EXTRA["fashion"] || [],
  },
  jobs: {
    label: { sw: "Ajira", en: "Jobs" },
    description: { sw: "Nafasi za kazi na watafuta kazi Tanzania", en: "Job openings and job seekers in Tanzania" },
    iconKey: "Users",
    extra: CATEGORY_EXTRA["jobs"] || [],
  },
  "mali-nyinginezo": {
    label: { sw: "Mali Nyinginezo", en: "Other Items" },
    description: { sw: "Mali na bidhaa nyingine zisizo kwenye kategoria zilizopo", en: "Other items that don't fit any existing category" },
    iconKey: "Boxes",
    extra: CATEGORY_EXTRA["mali-nyinginezo"] || [],
  },
  huduma: {
    label: { sw: "Huduma", en: "Services" },
    description: { sw: "Huduma za kitaalamu na za kila siku", en: "Professional and everyday services" },
    iconKey: "HandHelping",
    extra: CATEGORY_EXTRA["huduma"] || [],
  },
};

const SEED_LABEL_BY_KEY = Object.fromEntries(Object.entries(CATEGORY_TRANSLATIONS).map(([k, v]) => [k, v.label]));
const SEED_DESCRIPTION_BY_KEY = Object.fromEntries(Object.entries(CATEGORY_TRANSLATIONS).map(([k, v]) => [k, v.description]));
const SEED_ICON_BY_KEY = Object.fromEntries(Object.entries(CATEGORY_TRANSLATIONS).map(([k, v]) => [k, v.iconKey]));
const SEED_EXTRA_BY_KEY = Object.fromEntries(Object.entries(CATEGORY_TRANSLATIONS).map(([k, v]) => [k, v.extra]));

export const SEED_CATEGORIES = Object.entries(CATEGORY_TRANSLATIONS).map(([key, v], idx) => ({
  id: null,
  key,
  slug: key,
  name: v.label.sw,
  label: v.label,
  description: v.description,
  iconKey: v.iconKey,
  imageUrl: null,
  isPopular: true,
  active: true,
  ordering: idx,
  extra: v.extra,
}));

export const BACKEND_SLUG_TO_SEED_KEY = {
  "nyumba-majengo": "nyumba",
  "viwanja-mashamba": "viwanja",
  "magari": "magari",
  "biashara-zinazouzwa": "biashara",
  "mashine-heavy-equipment": "mashine",
  "pikipiki": "pikipiki",
  "mabasi": "mabasi",
  "samani": "samani",
  "vifaa-vya-elektroniki": "vifaa-vya-elektroniki",
  "mifugo": "mifugo",
  "vifaa-vya-nyumbani": "vifaa-vya-nyumbani",
  "houses-buildings": "nyumba",
  "houses--buildings": "nyumba",
  "nyumba--majengo": "nyumba",
  "plots-land": "viwanja",
  "viwanja--mashamba": "viwanja",
  "businesses-for-sale": "biashara",
  "business-for-sale": "biashara",
  "biashara--zinazouzwa": "biashara",
  "machinery-heavy-equipment": "mashine",
  "mashine--heavy-equipment": "mashine",
  "cars": "magari",
  "motorcycles": "pikipiki",
  "buses": "mabasi",
  "furniture": "samani",
  "electronics": "vifaa-vya-elektroniki",
  "livestock": "mifugo",
  "home-appliances": "vifaa-vya-nyumbani",
  "vifaa--vya-elektroniki": "vifaa-vya-elektroniki",
  "vifaa--vya-nyumbani": "vifaa-vya-nyumbani",
  "fashion": "fashion",
  "mavazi": "fashion",
  "jobs": "jobs",
  "job": "jobs",
  "ajira": "jobs",
  "kazi": "jobs",
  "mali-nyinginezo": "mali-nyinginezo",
  "mali-nyingine": "mali-nyinginezo",
  "other": "mali-nyinginezo",
  "others": "mali-nyinginezo",
  "other-items": "mali-nyinginezo",
  "huduma": "huduma",
  "services": "huduma",
  "vifaa-vizito": "vifaa-vizito",
  "heavy-equipment": "vifaa-vizito",
  "service": "huduma",
};

export const AVAILABLE_ICONS = {
  Home, Building2, Store, Factory,
  Trees, TreePine, Mountain, Waves,
  Car, Truck, Bike, Bus, Ship, Plane, Tractor, Fuel,
  Briefcase, ShoppingBag, Package, Boxes, Box, Container,
  HandHelping, Wrench, Hammer, Scissors, Stethoscope,
  GraduationCap, Shield, Sparkles, BookOpen, PenTool, Palette,
  Coffee, Utensils, UtensilsCrossed, Pizza, IceCream,
  Shirt, Crown, Award, Star, Gem, Watch, Glasses, Backpack,
  Sofa, Bed, Armchair, Bath, Refrigerator, Tv,
  Smartphone, Laptop, Monitor, Camera, Headphones, Cpu, Plug, Wifi,
  PawPrint, Dog, Cat, Fish, Bird, Bug,
  Leaf, Flower, Flower2,
  Coins, CreditCard, Wallet, TrendingUp, BarChart3,
  Key, Lock, DoorOpen, Sun, Moon, Cloud, Umbrella,
  Lightbulb, Zap, Droplet, Flame, Heart, Tag,
  Layers, Grid3x3, LayoutGrid,
  Music, Mic, Video, Film, Gamepad2,
  Dumbbell, Activity, PersonStanding,
  Users,
};

export function getCategoryIcon(iconKey) {
  return AVAILABLE_ICONS[iconKey] || Home;
}

function readFromStorage() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAll(list) {
  if (typeof window === "undefined") return;
  const seen = new Map();
  (Array.isArray(list) ? list : []).forEach((c) => {
    if (c && c.key) seen.set(c.key, c);
  });
  const deduped = Array.from(seen.values());
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(deduped));
  window.dispatchEvent(new Event(UPDATE_EVENT));
}

function readLabelOverrides() {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(LABELS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}
function saveLabelOverride(key, { label, description }) {
  if (typeof window === "undefined" || !key) return;
  try {
    const all = readLabelOverrides();
    all[key] = {
      label: label || all[key]?.label,
      description: description || all[key]?.description,
    };
    window.localStorage.setItem(LABELS_KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

export function getCategories() {
  return readFromStorage();
}
export function getActiveCategories() {
  return getCategories().filter((c) => c.active !== false);
}
export function getPopularCategories() {
  return getCategories().filter((c) => c.active !== false && c.isPopular === true);
}
export function getCategory(key) {
  if (!key) return null;
  return getCategories().find((c) => c.key === key) || null;
}
export function getCategoryById(id) {
  if (id == null) return null;
  return (
    getCategories().find(
      (c) => c.id === id || String(c.id) === String(id)
    ) || null
  );
}
export function getCategoryIdByKey(key) {
  const cat = getCategory(key);
  return cat?.id ?? null;
}
export function getCategoryLabel(key, lang = "sw") {
  const cat = getCategory(key);
  if (!cat) return key;
  return cat.label?.[lang] || cat.label?.sw || key;
}
export function getCategoryExtra(key) {
  const cat = getCategory(key);
  if (!cat || !Array.isArray(cat.extra)) return [];
  return cat.extra;
}
export function getCategoryFieldLabel(field, lang = "sw") {
  return field?.label?.[lang] || field?.label?.sw || field?.key || "";
}
export function getCategoryFieldPlaceholder(field, lang = "sw") {
  return field?.placeholder?.[lang] || field?.placeholder?.sw || "";
}
export function getCategoryOptionLabel(option, lang = "sw") {
  return option?.label?.[lang] || option?.label?.sw || option?.value || "";
}

export function initializeCategories(list) {
  const current = getCategories();
  if (current.length > 0) return current;
  const seed = Array.isArray(list) && list.length > 0 ? list : SEED_CATEGORIES;
  saveAll(seed);
  return seed;
}

export function resetCategories(list) {
  if (!Array.isArray(list)) return getCategories();
  saveAll(list);
  return list;
}

async function tryApi(apiCall, { onSuccess, onFail, optimistic, previous }) {
  try {
    const raw = await apiCall();
    onSuccess(raw);
    return { ok: true, data: raw };
  } catch (err) {
    // 501 = backend bado haija-implement endpoint hii — local-only ni sawa.
    // 404 HAICHUKULIWI kama mafanikio: inaweza kuwa category haipo, au
    // URL si sahihi. Lazima ionekane kama kosa ili UI isidanganye mtumiaji.
    if (err?.status === 501) {
      console.warn("[categoriesStore] endpoint haipo (501) — local-only");
      return { ok: true, warning: "local_only", data: optimistic };
    }
    onFail(err);
    return { ok: false, error: err };
  }
}

function toBackendPayload(category) {
  const existingExtra =
    category.extra &&
    typeof category.extra === "object" &&
    !Array.isArray(category.extra)
      ? category.extra
      : (category._backendExtra && typeof category._backendExtra === "object"
          ? category._backendExtra
          : {});

  return {
    name: category.label?.sw || category.key,
    slug: category.key,
    description: category.description?.sw || "",
    icon_key: category.iconKey || "",
    image_url: category.imageUrl || "",
    is_popular: !!category.isPopular,
    is_active: category.active !== false,
    extra: {
      ...existingExtra,
      name_en: category.label?.en || "",
      description_en: category.description?.en || "",
      // Andika fields_config TU admin alipoihariri (array). Vinginevyo
      // category za seed zingefutwa fields zake kwa `[]`.
      ...(Array.isArray(category.fieldsConfig)
        ? { fields_config: category.fieldsConfig }
        : {}),
    },
  };
}

export async function addCategoryAsync(category) {
  if (!category?.key)
    return { ok: false, error: new Error("key inahitajika") };
  const current = getCategories();
  if (current.some((c) => c.key === category.key)) {
    return {
      ok: false,
      error: new Error(`Category "${category.key}" ipo tayari`),
    };
  }
  const optimistic = {
    imageUrl: null,
    isPopular: false,
    active: true,
    extra: [],
    ordering: current.length,
    listingsCount: 0,
    ...category,
  };
  saveLabelOverride(category.key, category);
  saveAll([...current, optimistic]);

  return tryApi(() => api.post("/categories/", toBackendPayload(category)), {
    optimistic,
    previous: current,
    onSuccess: (raw) => {
      const created = normalizeCategoryFromApi(raw);
      if (created) {
        saveAll([
          ...current.filter((c) => c.key !== category.key),
          { ...created, ...preserveExtras(optimistic, created) },
        ]);
      }
    },
    onFail: () => saveAll(current),
  });
}

export async function updateCategoryAsync(key, patch) {
  const current = getCategories();
  const target = current.find((c) => c.key === key);
  if (!target) return { ok: false, error: new Error("Category haipo") };
  const optimistic = { ...target, ...patch };
  if (patch.label || patch.description) saveLabelOverride(key, optimistic);
  saveAll(current.map((c) => (c.key === key ? optimistic : c)));

  if (!target.id)
    return { ok: true, warning: "local_only", category: optimistic };

  const payload = {
    ...toBackendPayload(optimistic),
    slug: target.slug,
  };

  return tryApi(() => api.patch(`/categories/${target.id}/`, payload), {
    optimistic,
    previous: current,
    onSuccess: (raw) => {
      const updated = normalizeCategoryFromApi(raw);
      if (updated) {
        saveAll(
          current.map((c) =>
            c.key === key
              ? { ...updated, ...preserveExtras(optimistic, updated) }
              : c
          )
        );
      }
    },
    onFail: () => saveAll(current),
  });
}

export async function removeCategoryAsync(key) {
  const current = getCategories();
  const target = current.find((c) => c.key === key);
  if (!target) return { ok: false, error: new Error("Category haipo") };
  saveAll(current.filter((c) => c.key !== key));
  if (!target.id) return { ok: true, warning: "local_only" };

  return tryApi(() => api.delete(`/categories/${target.id}/`), {
    optimistic: null,
    previous: current,
    onSuccess: () => {},
    onFail: () => saveAll(current),
  });
}

export async function toggleCategoryActiveAsync(key) {
  const target = getCategory(key);
  if (!target) return { ok: false, error: new Error("Category haipo") };
  return updateCategoryAsync(key, { active: !target.active });
}
export async function toggleCategoryPopularAsync(key) {
  const target = getCategory(key);
  if (!target) return { ok: false, error: new Error("Category haipo") };
  return updateCategoryAsync(key, { isPopular: !target.isPopular });
}
export async function updateCategoryImageAsync(key, imageUrl) {
  return updateCategoryAsync(key, { imageUrl });
}

// ══════════════════════════════════════════════════════════
// BULK ACTIONS
// ══════════════════════════════════════════════════════════

/**
 * Bulk enable/disable categories.
 * @param {string[]} keys — category keys
 * @param {boolean} active — true = enable, false = disable
 */
export async function bulkToggleActiveAsync(keys, active) {
  if (!Array.isArray(keys) || keys.length === 0) {
    return { ok: false, error: new Error("keys tupu") };
  }

  const current = getCategories();
  const idByKey = new Map();
  for (const c of current) {
    if (keys.includes(c.key) && c.id) idByKey.set(c.key, c.id);
  }
  const ids = Array.from(idByKey.values());

  if (ids.length === 0) {
    return { ok: false, error: new Error("Hakuna category yenye backend id") };
  }

  // Optimistic update
  const updated = current.map((c) =>
    keys.includes(c.key) ? { ...c, active } : c
  );
  saveAll(updated);

  try {
    const res = await categoriesApi.bulk(
      active ? "enable" : "disable",
      ids
    );
    return { ok: true, count: res?.count ?? ids.length };
  } catch (err) {
    saveAll(current); // rollback
    return { ok: false, error: err };
  }
}

/**
 * Bulk mark/unmark popular categories.
 * @param {string[]} keys
 * @param {boolean} popular
 */
export async function bulkTogglePopularAsync(keys, popular) {
  if (!Array.isArray(keys) || keys.length === 0) {
    return { ok: false, error: new Error("keys tupu") };
  }

  const current = getCategories();
  const idByKey = new Map();
  for (const c of current) {
    if (keys.includes(c.key) && c.id) idByKey.set(c.key, c.id);
  }
  const ids = Array.from(idByKey.values());

  if (ids.length === 0) {
    return { ok: false, error: new Error("Hakuna category yenye backend id") };
  }

  const updated = current.map((c) =>
    keys.includes(c.key) ? { ...c, isPopular: popular } : c
  );
  saveAll(updated);

  try {
    const res = await categoriesApi.bulk(
      popular ? "mark_popular" : "unmark_popular",
      ids
    );
    return { ok: true, count: res?.count ?? ids.length };
  } catch (err) {
    saveAll(current);
    return { ok: false, error: err };
  }
}

/**
 * Bulk delete categories (soft delete).
 * @param {string[]} keys
 * @param {object} listingsByKey — { [key]: count } — kama listings zipo, hazifutwi
 */
export async function bulkRemoveCategoriesAsync(keys, listingsByKey = {}) {
  if (!Array.isArray(keys) || keys.length === 0) {
    return { ok: false, error: new Error("keys tupu") };
  }

  // Chuja keys zenye listings — hazifutwi
  const blocked = [];
  const deletable = [];
  for (const k of keys) {
    const count = Number(listingsByKey?.[k]) || 0;
    if (count > 0) blocked.push({ key: k, listingsCount: count });
    else deletable.push(k);
  }

  if (deletable.length === 0) {
    return {
      ok: false,
      error: new Error("Categories zote zilizochaguliwa zina listings."),
      blocked,
    };
  }

  const current = getCategories();
  const idByKey = new Map();
  for (const c of current) {
    if (deletable.includes(c.key) && c.id) idByKey.set(c.key, c.id);
  }
  const ids = Array.from(idByKey.values());

  // Optimistic — ondoa locally
  saveAll(current.filter((c) => !deletable.includes(c.key)));

  if (ids.length === 0) {
    return { ok: true, count: deletable.length, blocked, warning: "local_only" };
  }

  try {
    const res = await categoriesApi.bulk("delete", ids);
    // Server ni chanzo cha ukweli: inaweza kuruka categories zenye listings
    const skippedIds = new Set(
      (Array.isArray(res?.skipped) ? res.skipped : []).map((x) => String(x.id))
    );
    if (skippedIds.size > 0) {
      const restored = current.filter(
        (c) => !deletable.includes(c.key) || skippedIds.has(String(c.id))
      );
      saveAll(restored);
      for (const c of current) {
        if (skippedIds.has(String(c.id))) {
          const sk = res.skipped.find((x) => String(x.id) === String(c.id));
          blocked.push({ key: c.key, listingsCount: sk?.listings_count ?? 0 });
        }
      }
    }
    return {
      ok: true,
      count: res?.count ?? ids.length - skippedIds.size,
      blocked,
    };
  } catch (err) {
    saveAll(current); // rollback
    // 409 HAS_LISTINGS — server imekataa zote
    const skipped = err?.data?.skipped || err?.body?.skipped || [];
    for (const x of skipped) {
      const c = current.find((cc) => String(cc.id) === String(x.id));
      if (c) blocked.push({ key: c.key, listingsCount: x.listings_count ?? 0 });
    }
    return { ok: false, error: err, blocked };
  }
}

// ══════════════════════════════════════════════════════════
// STATS — GET /categories/stats/?days=N
// Inarudisha { available, categories:[{id,slug,total,new_recent,views,by_status}], totals }
// ══════════════════════════════════════════════════════════
export async function fetchCategoryStats(days = 30) {
  try {
    const data = await api.get(`/categories/stats/?days=${Number(days) || 30}`);
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err, unsupported: err?.status === 404 };
  }
}

// ══════════════════════════════════════════════════════════
// REORDER
// ══════════════════════════════════════════════════════════
export async function reorderCategoriesAsync(newOrder) {
  const order = (Array.isArray(newOrder) ? newOrder : []).map((item) =>
    typeof item === "string" ? item : item.key
  );
  if (order.length === 0)
    return { ok: false, error: new Error("order tupu") };

  const current = getCategories();

  const updated = current.map((c) => {
    const idx = order.indexOf(c.key);
    return idx >= 0 ? { ...c, ordering: idx } : c;
  });

  saveAll(updated);

  // Backend inalinganisha na id. Key (mfano "nyumba") si slug
  // ("nyumba-majengo") wala name ("Nyumba & Majengo"), kwa hiyo
  // tukituma key, kupanga kunaruka kimya. Tunatuma id.
  const byKey = new Map(current.map((c) => [c.key, c]));
  const orderIds = order.map((k) => byKey.get(k)?.id ?? k);

  try {
    await categoriesApi.reorder(orderIds);
    return { ok: true };
  } catch (err) {
    // 405 = endpoint haipo; 501 = bado haija-implement. 404 ni kosa
    // halisi (labda route si sahihi) — tusiiangalie kama local-only.
    if (err?.status === 405 || err?.status === 501) {
      console.warn("[categoriesStore] /reorder/ haipo — local-only");
      saveAll(current); // rollback local
      return { ok: false, warning: "local_only", error: err };
    }
    saveAll(current);
    return { ok: false, error: err };
  }
}

export function addCategory(category) {
  const current = getCategories();
  if (current.some((c) => c.key === category.key)) {
    throw new Error(`Category "${category.key}" already exists`);
  }
  const newCat = {
    imageUrl: null,
    isPopular: false,
    active: true,
    extra: [],
    ordering: current.length,
    ...category,
  };
  saveAll([...current, newCat]);
  return [...current, newCat];
}
export function updateCategory(key, patch) {
  const current = getCategories();
  const next = current.map((c) => (c.key === key ? { ...c, ...patch } : c));
  saveAll(next);
  return next;
}
export function toggleCategoryActive(key) {
  const current = getCategories();
  const next = current.map((c) =>
    c.key === key ? { ...c, active: c.active === false ? true : false } : c
  );
  saveAll(next);
  return next;
}
export function toggleCategoryPopular(key) {
  const current = getCategories();
  const next = current.map((c) =>
    c.key === key ? { ...c, isPopular: !c.isPopular } : c
  );
  saveAll(next);
  return next;
}
export function removeCategory(key, listingsCount = 0) {
  if (listingsCount > 0) {
    return {
      success: false,
      error: "HAS_LISTINGS",
      listingsCount,
      message: `Kuna listings ${listingsCount} zenye category hii. Ondoa/kwamisha listings hizo kwanza.`,
    };
  }
  const current = getCategories();
  const next = current.filter((c) => c.key !== key);
  saveAll(next);
  return { success: true, categories: next };
}
export function updateCategoryImage(key, imageUrl) {
  return updateCategory(key, { imageUrl });
}
export function hasCategoryImage(category) {
  return Boolean(category?.imageUrl && category.imageUrl.length > 0);
}

function toSlug(str) {
  return String(str || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

function normalizeCategoryFromApi(raw) {
  if (!raw) return null;
  const name = raw.name || "";
  const slug = raw.slug || toSlug(name);
  const seedKey = BACKEND_SLUG_TO_SEED_KEY[slug] || slug;

  const override = readLabelOverrides()[seedKey] || {};
  const seedLabel = SEED_LABEL_BY_KEY[seedKey];
  const seedDesc = SEED_DESCRIPTION_BY_KEY[seedKey];

  const extraData =
    raw.extra &&
    typeof raw.extra === "object" &&
    !Array.isArray(raw.extra)
      ? raw.extra
      : {};
  // null = haijawahi kuhaririwa (tumia seed); [] = admin ameondoa fields zote
  const fieldsConfig = Array.isArray(extraData.fields_config)
    ? extraData.fields_config
    : null;
  const nameEn =
    extraData.name_en ||
    raw.name_en ||
    override.label?.en ||
    seedLabel?.en ||
    name;
  const descEn =
    extraData.description_en ||
    raw.description_en ||
    override.description?.en ||
    seedDesc?.en ||
    raw.description ||
    "";

  const label = {
    sw: name || override.label?.sw || seedLabel?.sw || "",
    en: nameEn,
  };
  const description = {
    sw: raw.description || override.description?.sw || seedDesc?.sw || "",
    en: descEn,
  };

  return {
    id: raw.id,
    key: seedKey,
    slug,
    name,
    label,
    description,
    iconKey: raw.icon_key || SEED_ICON_BY_KEY[seedKey] || "Home",
    imageUrl: raw.image_url || null,
    isPopular: !!raw.is_popular,
    active: raw.is_active !== false,
    ordering: raw.ordering ?? 0,
    // null = backend haijatuma (toleo la zamani) → UI itatumia fallback
    listingsCount:
      raw.listings_count === undefined || raw.listings_count === null
        ? null
        : Number(raw.listings_count) || 0,
    extra: fieldsConfig
      ? resolveConfiguredFields(fieldsConfig, SEED_EXTRA_BY_KEY[seedKey])
      : SEED_EXTRA_BY_KEY[seedKey] || [],
    fieldsConfig,
    _backendExtra: extraData,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
  };
}

function preserveExtras(optimistic, fromApi) {
  return {
    extra: optimistic?.extra || fromApi?.extra || [],
    fieldsConfig: Array.isArray(optimistic?.fieldsConfig)
      ? optimistic.fieldsConfig
      : fromApi?.fieldsConfig ?? null,
    _backendExtra: fromApi?._backendExtra || optimistic?._backendExtra || {},
    iconKey: optimistic?.iconKey || fromApi?.iconKey || "Home",
    imageUrl: optimistic?.imageUrl || fromApi?.imageUrl || null,
    isPopular: optimistic?.isPopular ?? fromApi?.isPopular ?? false,
    label: optimistic?.label || fromApi?.label,
    description: optimistic?.description || fromApi?.description,
    listingsCount: fromApi?.listingsCount ?? optimistic?.listingsCount ?? null,
  };
}

export async function hydrateCategoriesFromApi() {
  try {
    const data = await categoriesApi.list({ page_size: 100 });
    const rawList = Array.isArray(data) ? data : data?.results || [];
    if (!rawList.length) {
      const everHydrated = window?.localStorage?.getItem(
        "sokomkononi_categories_ever_hydrated"
      ) === "1";
      if (everHydrated) {
        saveAll([]);
        return { source: "empty", count: 0 };
      }
      const seeded = initializeCategories();
      return { source: "seed", count: seeded.length };
    }
    try { window.localStorage.setItem("sokomkononi_categories_ever_hydrated", "1"); } catch {}

    const seen = new Map();
    rawList.forEach((raw) => {
      const normalized = normalizeCategoryFromApi(raw);
      if (!normalized) return;
      if (!seen.has(normalized.key)) {
        seen.set(normalized.key, normalized);
      }
    });
    const normalized = Array.from(seen.values());

    const merged = normalized;

    merged.sort((a, b) => {
      const ao = a.ordering ?? 999;
      const bo = b.ordering ?? 999;
      if (ao !== bo) return ao - bo;
      return String(a.key).localeCompare(String(b.key));
    });

    saveAll(merged);
    return { source: "api+seed", count: merged.length };
  } catch (err) {
    // GET imeshindwa: HATUTUMII seed yenye id=null kama list ya kuhariri.
    // Seed ina id=null, na edit zake hazihifadhiwi backend. Tunabadilisha
    // list kuwa tupu ili UI ionyeshe kosa na kuzima kitufe cha Hariri.
    console.warn("[categoriesStore] hydrate failed:", err);
    saveAll([]);
    return { source: "error", count: 0, error: err };
  }
}

let _categoriesHydratePromise = null;
function _dedupedCategoriesHydrate() {
  if (_categoriesHydratePromise) return _categoriesHydratePromise;
  _categoriesHydratePromise = hydrateCategoriesFromApi().finally(() => {
    _categoriesHydratePromise = null;
  });
  return _categoriesHydratePromise;
}

export function useCategories() {
  const [list, setList] = useState(() => getCategories());
  useEffect(() => {
    if (getCategories().length === 0) initializeCategories();
    _dedupedCategoriesHydrate();
    const sync = () => setList(getCategories());
    window.addEventListener("storage", sync);
    window.addEventListener(UPDATE_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(UPDATE_EVENT, sync);
    };
  }, []);
  return list;
}

export function useActiveCategories() {
  return useCategories().filter((c) => c.active !== false);
}
export function usePopularCategories() {
  return useCategories().filter(
    (c) => c.active !== false && c.isPopular === true
  );
}
export function useCategory(key) {
  const list = useCategories();
  if (!key) return null;
  return list.find((c) => c.key === key) || null;
}

export function getSeedKeyFromSlug(slug) {
  if (!slug) return slug;
  const norm = String(slug).trim().toLowerCase().replace(/-{2,}/g, "-");
  if (BACKEND_SLUG_TO_SEED_KEY[norm]) return BACKEND_SLUG_TO_SEED_KEY[norm];

  const stripped = norm.replace(/-/g, "");
  for (const [k, v] of Object.entries(BACKEND_SLUG_TO_SEED_KEY)) {
    if (k.replace(/-/g, "") === stripped) return v;
  }

  if (SEED_CATEGORIES.some((c) => c.key === norm)) return norm;

  return norm;
}

export function isKnownCategoryKey(maybeSlug) {
  const seedKey = getSeedKeyFromSlug(maybeSlug);
  return SEED_CATEGORIES.some((c) => c.key === seedKey);
}