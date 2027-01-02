import { apiClient } from "@shared/api/axios.js";

// Текст помилки — від сервера, якщо він є.
const call = async (request) => {
  try {
    return (await request).data;
  } catch (err) {
    throw new Error(err.response?.data?.error?.message || "Не вдалося виконати дію", { cause: err });
  }
};

export const deleteMessage = (id) => call(apiClient.delete(`/api/messages/${id}`));
export const deleteDirectMessage = (id) => call(apiClient.delete(`/api/messages/dm/${id}`));
export const sendReport = (body) => call(apiClient.post("/api/reports", body));
export const fetchReports = () => call(apiClient.get("/api/moderation/reports"));
export const fetchModLog = () => call(apiClient.get("/api/moderation/log"));
export const resolveReport = (id, action) =>
  call(apiClient.post(`/api/moderation/reports/${id}/resolve`, { action }));
export const fetchReportImage = (id) =>
  call(apiClient.get(`/api/moderation/reports/${id}/image`, { responseType: "blob" }));
