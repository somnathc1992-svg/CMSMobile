import * as SecureStore from "expo-secure-store";

export const API_BASE_URL = "https://konnect.varatechnology.com";
export const ACCESS_KEY = "cms_access_token";
export const REFRESH_KEY = "cms_refresh_token";
export const SCOPE_ID_KEY = "cms_active_owner_id";
export const SCOPE_NAME_KEY = "cms_active_owner_name";

export async function apiRequest(path, options = {}, onLogout = null) {
  let accessToken = await SecureStore.getItemAsync(ACCESS_KEY);
  const refreshToken = await SecureStore.getItemAsync(REFRESH_KEY);
  const activeOwnerId = (await SecureStore.getItemAsync(SCOPE_ID_KEY)) || "ALL";

  const headers = {
    "Content-Type": "application/json",
    "X-Active-Owner": activeOwnerId,
    ...(options.headers || {}),
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
  };

  let res = await fetch(`${API_BASE_URL}${path}`, { ...options, headers });

  if (res.status === 401 && refreshToken) {
    const refreshRes = await fetch(`${API_BASE_URL}/api/token/refresh/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh: refreshToken }),
    });
    if (refreshRes.ok) {
      const refreshData = await refreshRes.json();
      if (refreshData.access) {
        accessToken = refreshData.access;
        await SecureStore.setItemAsync(ACCESS_KEY, accessToken);
        res = await fetch(`${API_BASE_URL}${path}`, {
          ...options,
          headers: { ...headers, Authorization: `Bearer ${accessToken}` },
        });
      }
    }
  }

  if (res.status === 401 && onLogout) {
    await onLogout();
  }

  return res;
}