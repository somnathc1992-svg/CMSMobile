import { Platform, Linking } from "react-native";
import * as Notifications from "expo-notifications";

const SYNC_CHANNEL_ID = "contact-sync";
const DOWNLOAD_CHANNEL_ID = "file-downloads";

const SYNC_NOTIF_ID = "contact-sync-status";
const DOWNLOAD_NOTIF_ID = "bucket-file-download";

let handlerSet = false;
let channelsCreated = false;
let onSyncTapCallback = null;

function initNotificationHandler() {
  if (handlerSet) return;
  handlerSet = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
  } catch {
    // Non-blocking
  }
}

export async function ensureNotificationChannels() {
  initNotificationHandler();
  if (Platform.OS !== "android" || channelsCreated) return;
  try {
    await Notifications.setNotificationChannelAsync(SYNC_CHANNEL_ID, {
      name: "Contact Sync",
      importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 120],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
    await Notifications.setNotificationChannelAsync(DOWNLOAD_CHANNEL_ID, {
      name: "File Downloads",
      importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 120],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
    channelsCreated = true;
  } catch {
    // Non-blocking
  }
}

export async function clearAllNotifications() {
  initNotificationHandler();
  try {
    await Notifications.dismissAllNotificationsAsync();
  } catch {
    // Non-blocking
  }
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch {
    // Non-blocking
  }
}

export async function requestLocalNotificationPermission() {
  await ensureNotificationChannels();
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (
      perm.granted ||
      perm.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
    ) {
      return true;
    }
    const req = await Notifications.requestPermissionsAsync();
    return Boolean(
      req.granted ||
        req.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
    );
  } catch {
    return false;
  }
}

async function showSingleNotification({
  identifier,
  channelId,
  title,
  body,
  data = {},
}) {
  const safeTitle = String(title || "").trim();
  const safeBody = String(body || "").trim();
  if (!safeTitle || !safeBody) return;

  await ensureNotificationChannels();

  try {
    await Notifications.dismissNotificationAsync(identifier);
  } catch {
    // Ignore if none exists yet
  }

  try {
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: {
        title: safeTitle,
        body: safeBody,
        data,
        ...(Platform.OS === "android" ? { channelId } : {}),
      },
      trigger: null,
    });
  } catch {
    // Keep in-app banner working even if native notification fails
  }
}

export async function sendNativeSyncNotification(title, body) {
  await showSingleNotification({
    identifier: SYNC_NOTIF_ID,
    channelId: SYNC_CHANNEL_ID,
    title,
    body,
    data: { source: "contact_sync_logs" },
  });
}

export async function notifySyncStatus(type, message, pushBanner) {
  const safeMsg = String(message || "").trim();
  if (!safeMsg) return;

  if (typeof pushBanner === "function") {
    pushBanner(type, safeMsg);
  }

  const title =
    type === "success"
      ? "Contact Sync Complete"
      : type === "error"
      ? "Contact Sync Failed"
      : "Contact Sync";

  await sendNativeSyncNotification(title, safeMsg);
}

export async function notifyDownloadProgress(filename) {
  const safeName = String(filename || "file").trim();
  await showSingleNotification({
    identifier: DOWNLOAD_NOTIF_ID,
    channelId: DOWNLOAD_CHANNEL_ID,
    title: "Downloading...",
    body: `Downloading ${safeName}...`,
    data: { source: "file_download_progress", filename: safeName },
  });
}

export async function notifyDownloadComplete({ filename, uri, mimeType }) {
  const safeName = String(filename || "file").trim();
  await showSingleNotification({
    identifier: DOWNLOAD_NOTIF_ID,
    channelId: DOWNLOAD_CHANNEL_ID,
    title: "Downloaded",
    body: `${safeName} saved. Tap to open.`,
    data: {
      source: "file_download_open",
      filename: safeName,
      uri: uri || "",
      mimeType: mimeType || "*/*",
    },
  });
}

export async function dismissDownloadNotification() {
  try {
    await Notifications.dismissNotificationAsync(DOWNLOAD_NOTIF_ID);
  } catch {
    // Non-blocking
  }
}

async function openDownloadedFile(uri, mimeType) {
  if (!uri) return;
  try {
    if (Platform.OS === "android") {
      try {
        const IntentLauncher = require("expo-intent-launcher");
        await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
          data: uri,
          flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
          type: mimeType || "*/*",
        });
        return;
      } catch {
        // Fallback if expo-intent-launcher is not installed
      }
    }
    const supported = await Linking.canOpenURL(uri);
    if (supported) {
      await Linking.openURL(uri);
    }
  } catch {
    // Non-blocking
  }
}

export function registerNotificationResponseHandler(onSyncTap) {
  initNotificationHandler();
  onSyncTapCallback = typeof onSyncTap === "function" ? onSyncTap : null;

  let sub = null;
  try {
    sub = Notifications.addNotificationResponseReceivedListener((response) => {
      try {
        const data = response?.notification?.request?.content?.data;
        if (data?.source === "contact_sync_logs" && typeof onSyncTapCallback === "function") {
          onSyncTapCallback();
        } else if (data?.source === "file_download_open" && data?.uri) {
          void openDownloadedFile(data.uri, data.mimeType);
        }
      } catch {
        // Never crash on notification tap
      }
    });
  } catch {
    sub = null;
  }

  return () => {
    onSyncTapCallback = null;
    try {
      sub?.remove();
    } catch {
      // Non-blocking
    }
  };
}

// Backwards-compatible alias for existing imports
export const registerSyncNotificationResponseHandler =
  registerNotificationResponseHandler;
