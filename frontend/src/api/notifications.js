import { api } from "./client";

function toQuery(params = {}) {
  const entries = Object.entries(params).filter(([, v]) => v != null && v !== "");
  if (!entries.length) return "";
  return "?" + new URLSearchParams(entries).toString();
}

export const notificationsApi = {
  list: (params = {}) => api.get(`/notifications/${toQuery(params)}`),
  detail: (id) => api.get(`/notifications/${id}/`),
  unread: (params = {}) => api.get(`/notifications/unread/${toQuery(params)}`),
  unreadCount: (params = {}) =>
    api.get(`/notifications/unread-count/${toQuery(params)}`),
  byPriority: (priority, params = {}) =>
    api.get(`/notifications/priority/${priority}/${toQuery(params)}`),

  markRead: (id) => api.post(`/notifications/${id}/read/`, {}),
  markAllRead: (params = {}) =>
    api.post(`/notifications/read-all/${toQuery(params)}`, {}),

  // Hard delete (permanent)
  hardRemove: (id) => api.delete(`/notifications/${id}/?hard=true`),
  hardRemoveAll: (params = {}) =>
    api.delete(`/notifications/clear-all/${toQuery(params)}`),

  // Create a notification (used to notify admin about deletions, etc.)
  create: (payload = {}) => api.post("/notifications/", payload),

  // Convenience: notify the admin team about an event
  notifyAdmin: (payload = {}) =>
    api.post("/notifications/", { ...payload, audience: "admin" }),
};