import { api } from "./client";

function toQuery(params = {}) {
  const entries = Object.entries(params).filter(([, v]) => v != null && v !== "");
  if (!entries.length) return "";
  return "?" + new URLSearchParams(entries).toString();
}

export const financeApi = {
  dashboard: (period = "all") => api.get(`/finance/dashboard/${toQuery({ period })}`),
  overviewStats: () => api.get("/finance/overview-stats/"),
  revenue: ({ period = "all", source = "all" } = {}) =>
    api.get(`/finance/revenue/${toQuery({ period, source })}`),
  // Jibu limepangwa kurasa (page_size chaguo-msingi 50, juu 200).
  myTransactions: (params = {}) =>
    api.get(`/finance/my-transactions/${toQuery(params)}`),
};