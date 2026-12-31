import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  ScrollView,
  Modal,
  Image,
  StyleSheet,
  ActivityIndicator,
  Linking,
  Alert,
  Clipboard,
  Share,
  BackHandler,
  StatusBar,
} from "react-native";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFonts } from "expo-font";
import * as SecureStore from "expo-secure-store";
import * as Location from "expo-location";
import * as Contacts from "expo-contacts/legacy";
import {
  API_BASE_URL,
  ACCESS_KEY,
  REFRESH_KEY,
  SCOPE_ID_KEY,
  SCOPE_NAME_KEY,
  apiRequest,
} from "./api";
import LoginScreen, { KONNECT_SCRIPT_STYLE } from "./LoginScreen";
import ChangePasswordScreen from "./ChangePasswordScreen";
import ContactFormScreen from "./ContactFormScreen";
import SendEmailScreen from "./SendEmailScreen";
import BucketScreen from "./BucketScreen";
import SyncHistoryScreen from "./SyncHistoryScreen";
import {
  triggerSelectionHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  triggerErrorHaptic,
} from "./haptics";
import {
  requestLocalNotificationPermission,
  sendNativeSyncNotification,
  notifySyncStatus,
  registerSyncNotificationResponseHandler,
  clearAllNotifications,
} from "./notifications";

const EMPTY_RECIPIENTS = [];
const DEFAULT_PAGE_SIZE = 50;
const BUCKET_STORAGE_KEY = "cms_bucket_selected_contacts";
const SYNC_LOGS_STORAGE_KEY = "cms_sync_history_logs";

const SORT_FIELDS = [
  { key: "first_name", label: "First Name" },
  { key: "last_name", label: "Last Name" },
  { key: "company", label: "Company Name" },
  { key: "created_date", label: "Created Date" },
  { key: "designation", label: "Designation" },
];

const MODAL_FIELDS = [
  { key: "first_name", label: "First Name", kind: "text" },
  { key: "middle_name", label: "Middle Name", kind: "text" },
  { key: "last_name", label: "Last Name", kind: "text" },
  { key: "email", label: "Email", kind: "text" },
  { key: "phone", label: "Mobile", kind: "text" },
  { key: "company", label: "Company", kind: "select" },
  { key: "designation", label: "Designation", kind: "select" },
  { key: "groups", label: "Groups", kind: "select" },
  { key: "tags", label: "Tags", kind: "select" },
  { key: "prefix", label: "Prefix", kind: "select" },
  { key: "importance", label: "Importance", kind: "select" },
  { key: "met_by", label: "Met By", kind: "select" },
  { key: "company_city", label: "Company City", kind: "select" },
  { key: "company_state", label: "Company State", kind: "select" },
  { key: "company_country", label: "Company Country", kind: "select" },
  { key: "residence_city", label: "Residence City", kind: "select" },
  { key: "residence_state", label: "Residence State", kind: "select" },
  { key: "residence_country", label: "Residence Country", kind: "select" },
];

const FILTER_CONDITIONS = [
  { value: "is", label: "Is", multiple: false, needsValue: true },
  { value: "is_any_of", label: "Is Any Of", multiple: true, needsValue: true },
  { value: "is_not", label: "Is Not", multiple: true, needsValue: true },
  { value: "is_empty", label: "Is Empty", multiple: false, needsValue: false },
];

function withTimeout(promise, ms, label = "Request timed out") {
  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => reject(new Error(label)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timerId) clearTimeout(timerId);
  });
}

function getFieldMeta(fieldKey) {
  return MODAL_FIELDS.find((f) => f.key === fieldKey) || MODAL_FIELDS[5];
}

function getConditionMeta(operatorValue) {
  return FILTER_CONDITIONS.find((c) => c.value === operatorValue) || FILTER_CONDITIONS[0];
}

function createEmptyDraftRow(fieldKey = "company") {
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    field: fieldKey,
    operator: "is",
    selectedValues: [],
  };
}

function formatDateDDMMYYYY(rawDate) {
  if (!rawDate) return "";
  const str = String(rawDate).trim();
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`;
  }
  const slashMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (slashMatch) {
    return `${slashMatch[1]}-${slashMatch[2]}-${slashMatch[3]}`;
  }
  return str;
}

function formatContactShareText(contact) {
  if (!contact) return "";
  const lines = [contact.full_name || "Contact"];
  if (contact.designation) lines.push(`Designation: ${contact.designation}`);
  if (contact.company) lines.push(`Company: ${contact.company}`);
  if (contact.department) lines.push(`Department: ${contact.department}`);
  if (contact.phone) lines.push(`Mobile: ${contact.phone}`);
  if (contact.email) lines.push(`Email: ${contact.email}`);
  if (contact.phones?.length) {
    contact.phones.forEach((p) => lines.push(`${p.type || "Phone"}: ${p.value}`));
  }
  if (contact.emails?.length) {
    contact.emails.forEach((e) => lines.push(`${e.type || "Email"}: ${e.email}`));
  }
  if (contact.addresses?.length) {
    contact.addresses.forEach((a) => lines.push(`${a.type || "Address"}: ${a.address}`));
  }
  if (contact.website) lines.push(`Website: ${contact.website}`);
  return lines.join("\n");
}

function sortContactsClientSide(list, sortBy, sortDir) {
  const arr = Array.isArray(list) ? [...list] : [];
  const dir = sortDir === "desc" ? -1 : 1;

  arr.sort((a, b) => {
    let valA = "";
    let valB = "";

    if (sortBy === "last_name") {
      const partsA = String(a?.full_name || "").trim().split(/\s+/);
      const partsB = String(b?.full_name || "").trim().split(/\s+/);
      valA = (partsA[partsA.length - 1] || "").toLowerCase();
      valB = (partsB[partsB.length - 1] || "").toLowerCase();
    } else if (sortBy === "company") {
      valA = String(a?.company || "").toLowerCase();
      valB = String(b?.company || "").toLowerCase();
    } else if (sortBy === "designation") {
      valA = String(a?.designation || "").toLowerCase();
      valB = String(b?.designation || "").toLowerCase();
    } else if (sortBy === "created_date") {
      valA = String(a?.created_date || a?.id || "");
      valB = String(b?.created_date || b?.id || "");
    } else {
      valA = String(a?.first_name || a?.full_name || "").toLowerCase();
      valB = String(b?.first_name || b?.full_name || "").toLowerCase();
    }

    if (valA < valB) return -1 * dir;
    if (valA > valB) return 1 * dir;
    return 0;
  });

  return arr;
}

function CMSMobileApp({ fontsLoaded }) {
  const insets = useSafeAreaInsets();
  const bottomInsetPadding = Math.max(insets.bottom, 1);
  const brandFontFamily = fontsLoaded ? "MySoul" : null;

  const [userProfile, setUserProfile] = useState({
    username: "",
    full_name: "",
    email: "",
  });
  const [accessToken, setAccessToken] = useState(null);
  const [refreshToken, setRefreshToken] = useState(null);
  const [booting, setBooting] = useState(true);

  const [search, setSearch] = useState("");
  const [contacts, setContacts] = useState([]);
  const [totalContactsCount, setTotalContactsCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [sortBy, setSortBy] = useState("first_name");
  const [sortDir, setSortDir] = useState("asc");
  const [sortModalVisible, setSortModalVisible] = useState(false);
  const [draftSortField, setDraftSortField] = useState("first_name");
  const [draftSortDir, setDraftSortDir] = useState("asc");

  const [bucketContacts, setBucketContacts] = useState([]);
  const [bucketOpen, setBucketOpen] = useState(false);
  const [selectingAll, setSelectingAll] = useState(false);

  const [selectedContact, setSelectedContact] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [appliedCriteria, setAppliedCriteria] = useState([]);
  const [filterModalVisible, setFilterModalVisible] = useState(false);
  const [draftRows, setDraftRows] = useState([createEmptyDraftRow("company")]);

  const [pickerState, setPickerState] = useState({
    visible: false,
    title: "",
    mode: null,
    rowId: null,
    allowCustomText: false,
    multiple: false,
    options: [],
    selected: [],
    query: "",
  });

  const [filterOptions, setFilterOptions] = useState({
    prefixes: [],
    companies: [],
    designations: [],
    importances: [],
    groups: [],
    tags: [],
    met_by: [],
    countries: [],
    states: [],
    cities: [],
  });

  const [editingContact, setEditingContact] = useState(null);
  const [autoScanCard, setAutoScanCard] = useState(false);
  const [composeEmailDraft, setComposeEmailDraft] = useState(null);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [syncHistoryOpen, setSyncHistoryOpen] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [ownersList, setOwnersList] = useState([]);
  const [activeOwnerId, setActiveOwnerId] = useState("ALL");
  const [activeOwnerName, setActiveOwnerName] = useState("All Owners");

  const [weatherInfo, setWeatherInfo] = useState({
    temp: "--°C",
    condition: "Locating...",
    location: "GPS...",
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [syncingContacts, setSyncingContacts] = useState(false);
  const [syncConfirmVisible, setSyncConfirmVisible] = useState(false);
  const [syncLogs, setSyncLogs] = useState([]);
  const [bannerNotice, setBannerNotice] = useState(null);
  const bannerTimerRef = useRef(null);

  const pushNotification = (type, message) => {
    if (!message) return;
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
    }
    setBannerNotice({ type: type || "info", message });
    bannerTimerRef.current = setTimeout(() => {
      setBannerNotice(null);
    }, 4500);
  };

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, []);

  const persistSyncLogs = async (nextLogs) => {
    try {
      await SecureStore.setItemAsync(SYNC_LOGS_STORAGE_KEY, JSON.stringify(nextLogs));
    } catch {
      // Non-blocking
    }
  };

  const handleUndoSyncSuccess = async (undoneLogId) => {
    const updated = syncLogs.map((item) =>
      item.id === undoneLogId ? { ...item, undone: true } : item
    );
    setSyncLogs(updated);
    await persistSyncLogs(updated);
    await fetchContacts(
      accessToken,
      search,
      refreshToken,
      appliedCriteria,
      activeOwnerId,
      1,
      sortBy,
      sortDir
    );
    await loadFilterOptions();
  };

  const normalizeDeviceContactForSync = (raw) => {
    const firstName = String(raw?.firstName || "").trim();
    const middleName = String(raw?.middleName || "").trim();
    const lastName = String(raw?.lastName || "").trim();
    const fullName = String(raw?.name || "").trim();
    const company = String(raw?.company || "").trim();
    const designation = String(raw?.jobTitle || "").trim();

    const phones = Array.isArray(raw?.phoneNumbers)
      ? raw.phoneNumbers
          .map((p) => {
            const digits = String(p?.number || "").replace(/\D/g, "");
            const dialDigits = String(p?.countryCode || "").replace(/\D/g, "");
            if (!digits) return null;
            return {
              number: digits,
              dial_code: dialDigits ? `+${dialDigits}` : "",
            };
          })
          .filter(Boolean)
      : [];

    const emails = Array.isArray(raw?.emails)
      ? raw.emails
          .map((e) => ({
            email: String(e?.email || "").trim().toLowerCase(),
          }))
          .filter((e) => e.email && e.email.includes("@"))
      : [];

    return {
      first_name: firstName,
      middle_name: middleName,
      last_name: lastName,
      full_name: fullName,
      company,
      designation,
      phones,
      emails,
    };
  };

  const executeManualContactSync = async () => {
    if (syncingContacts) return;
    setSyncConfirmVisible(false);
    setSyncingContacts(true);
    pushNotification("info", "Contact sync started...");

    try {
      const { status } = await Contacts.requestPermissionsAsync();
      if (status !== "granted") {
        await triggerErrorHaptic();
        await notifySyncStatus("error", "Contacts permission denied.", pushNotification);
        return;
      }

      await requestLocalNotificationPermission();
      await sendNativeSyncNotification("Contact Sync", "Contact sync started...");

      const { data } = await Contacts.getContactsAsync({
        fields: [
          Contacts.Fields.FirstName,
          Contacts.Fields.MiddleName,
          Contacts.Fields.LastName,
          Contacts.Fields.Name,
          Contacts.Fields.Company,
          Contacts.Fields.JobTitle,
          Contacts.Fields.PhoneNumbers,
          Contacts.Fields.Emails,
        ],
      });

      const prepared = (Array.isArray(data) ? data : [])
        .map(normalizeDeviceContactForSync)
        .filter((item) => item.phones.length > 0 || item.emails.length > 0);

      if (prepared.length === 0) {
        await triggerLightHaptic();
        await notifySyncStatus("info", "No contacts found to sync.", pushNotification);
        return;
      }

      const selectedOwnerIds =
        activeOwnerId && activeOwnerId !== "ALL"
          ? activeOwnerId
              .split(",")
              .map((s) => s.trim())
              .filter((s) => /^\d+$/.test(s))
          : [];

      const requestBody = {
        contacts: prepared,
        ...(selectedOwnerIds.length === 1
          ? { owner_id: Number(selectedOwnerIds[0]) }
          : {}),
      };

      const res = await apiRequest(
        "/api/contacts/sync/",
        {
          method: "POST",
          body: JSON.stringify(requestBody),
        },
        handleLogout
      );

      const rawText = await res.text();
      let result = {};
      try {
        result = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(
          `HTTP ${res.status}: ${rawText.slice(0, 180) || "Invalid response from server"}`
        );
      }

      if (!res.ok || !result.success) {
        await triggerErrorHaptic();
        const errMsg = result.error || result.detail || `Sync failed (${res.status}).`;
        await notifySyncStatus("error", errMsg, pushNotification);
        return;
      }

      const newLogEntry = {
        id: `sync_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toLocaleString(),
        created: result.created ?? 0,
        skipped_duplicates: result.skipped_duplicates ?? 0,
        skipped_invalid: result.skipped_invalid ?? 0,
        created_ids: Array.isArray(result.created_ids) ? result.created_ids : [],
        undone: false,
      };

      const nextLogs = [newLogEntry, ...syncLogs].slice(0, 30);
      setSyncLogs(nextLogs);
      await persistSyncLogs(nextLogs);

      await triggerSuccessHaptic();
      await notifySyncStatus(
        "success",
        `Sync complete: ${result.created ?? 0} added, ${result.skipped_duplicates ?? 0} duplicates skipped.`,
        pushNotification
      );

      try {
        await fetchContacts(
          accessToken,
          search,
          refreshToken,
          appliedCriteria,
          activeOwnerId,
          1,
          sortBy,
          sortDir
        );
        await loadFilterOptions();
      } catch (refreshErr) {
        console.warn("Post-sync refresh error:", refreshErr);
      }
    } catch (err) {
      await triggerErrorHaptic();
      console.error("Manual contact sync error:", err);
      await notifySyncStatus(
        "error",
        err?.message || "An unexpected error occurred while syncing contacts.",
        pushNotification
      );
    } finally {
      setSyncingContacts(false);
    }
  };

  const handleManualSyncPress = async () => {
    await triggerLightHaptic();
    setSidebarOpen(false);
    setSyncConfirmVisible(true);
  };

  useEffect(() => {
    if (booting || !accessToken) return;
    const unsubscribe = registerSyncNotificationResponseHandler(() => {
      setSyncHistoryOpen(true);
    });
    return unsubscribe;
  }, [booting, accessToken]);

  useEffect(() => {
    const onBackPress = () => {
      if (!accessToken) {
        return false;
      }
      if (syncConfirmVisible) {
        setSyncConfirmVisible(false);
        return true;
      }
      if (pickerState.visible) {
        setPickerState((prev) => ({ ...prev, visible: false }));
        return true;
      }
      if (sortModalVisible) {
        setSortModalVisible(false);
        return true;
      }
      if (profileModalOpen) {
        setProfileModalOpen(false);
        return true;
      }
      if (sidebarOpen) {
        setSidebarOpen(false);
        return true;
      }
      if (filterModalVisible) {
        setFilterModalVisible(false);
        return true;
      }
      if (syncHistoryOpen) {
        setSyncHistoryOpen(false);
        return true;
      }
      if (changePasswordOpen) {
        setChangePasswordOpen(false);
        return true;
      }
      if (composeEmailDraft !== null) {
        setComposeEmailDraft(null);
        return true;
      }
      if (bucketOpen) {
        setBucketOpen(false);
        return true;
      }
      if (editingContact !== null) {
        setAutoScanCard(false);
        setEditingContact(null);
        return true;
      }
      if (selectedContact) {
        setSelectedContact(null);
        return true;
      }
      return false;
    };

    const subscription = BackHandler.addEventListener("hardwareBackPress", onBackPress);
    return () => subscription.remove();
  }, [
    accessToken,
    syncConfirmVisible,
    pickerState.visible,
    sortModalVisible,
    profileModalOpen,
    sidebarOpen,
    filterModalVisible,
    syncHistoryOpen,
    changePasswordOpen,
    composeEmailDraft,
    bucketOpen,
    editingContact,
    selectedContact,
  ]);

  const bucketIdSet = useMemo(
    () => new Set(bucketContacts.map((c) => String(c.id))),
    [bucketContacts]
  );

  const isSelectionMode = bucketContacts.length > 0;

  const persistBucketToStorage = async (nextBucket) => {
    try {
      await SecureStore.setItemAsync(BUCKET_STORAGE_KEY, JSON.stringify(nextBucket));
    } catch {
      // Non-blocking
    }
  };

  const toggleContactInBucket = async (contactItem, isLongPress = false) => {
    if (isLongPress) {
      await triggerSelectionHaptic();
    } else {
      await triggerLightHaptic();
    }

    const idStr = String(contactItem.id);
    const exists = bucketIdSet.has(idStr);
    const nextBucket = exists
      ? bucketContacts.filter((c) => String(c.id) !== idStr)
      : [...bucketContacts, contactItem];

    setBucketContacts(nextBucket);
    await persistBucketToStorage(nextBucket);
  };

  const handleSelectAllAcrossPages = async () => {
    if (selectingAll) return;

    await triggerSelectionHaptic();
    setSelectingAll(true);
    try {
      const params = new URLSearchParams();
      params.append("fetch_all", "true");
      if (search && search.trim()) {
        params.append("search", search.trim());
      }
      if (appliedCriteria && appliedCriteria.length > 0) {
        params.append("criteria", JSON.stringify(appliedCriteria));
      }

      const res = await apiRequest(
        `/api/contacts/?${params.toString()}`,
        {
          headers: {
            "X-Active-Owner": activeOwnerId || "ALL",
          },
        },
        handleLogout
      );

      if (res.ok) {
        const data = await res.json();
        const allItems = Array.isArray(data.contacts) ? data.contacts : [];
        if (allItems.length > 0) {
          const byId = new Map(bucketContacts.map((c) => [String(c.id), c]));
          for (const item of allItems) {
            byId.set(String(item.id), item);
          }
          const merged = Array.from(byId.values());
          setBucketContacts(merged);
          await persistBucketToStorage(merged);
        }
      }
    } catch {
      await triggerErrorHaptic();
      Alert.alert("Select All Failed", "Could not fetch all matching contacts.");
    } finally {
      setSelectingAll(false);
    }
  };

  const removeContactFromBucket = async (contactId) => {
    await triggerLightHaptic();
    const nextBucket = bucketContacts.filter((c) => String(c.id) !== String(contactId));
    setBucketContacts(nextBucket);
    await persistBucketToStorage(nextBucket);
  };

  const clearBucketContacts = async () => {
    await triggerLightHaptic();
    setBucketContacts([]);
    await persistBucketToStorage([]);
  };

  // Fast initial restore: only reads local storage/tokens before clearing `booting`
  useEffect(() => {
    let active = true;

    const restoreSession = async () => {
      try {
        void clearAllNotifications();

        const savedBucketRaw = await SecureStore.getItemAsync(BUCKET_STORAGE_KEY);
        if (active && savedBucketRaw) {
          const parsedBucket = JSON.parse(savedBucketRaw);
          if (Array.isArray(parsedBucket)) {
            setBucketContacts(parsedBucket);
          }
        }

        const savedSyncLogsRaw = await SecureStore.getItemAsync(SYNC_LOGS_STORAGE_KEY);
        if (active && savedSyncLogsRaw) {
          const parsedLogs = JSON.parse(savedSyncLogsRaw);
          if (Array.isArray(parsedLogs)) {
            setSyncLogs(parsedLogs);
          }
        }

        const savedOwnerId = (await SecureStore.getItemAsync(SCOPE_ID_KEY)) || "ALL";
        const savedOwnerName =
          (await SecureStore.getItemAsync(SCOPE_NAME_KEY)) || "All Owners";
        if (active) {
          setActiveOwnerId(savedOwnerId);
          setActiveOwnerName(savedOwnerName);
        }

        const savedAccess = await SecureStore.getItemAsync(ACCESS_KEY);
        const savedRefresh = await SecureStore.getItemAsync(REFRESH_KEY);
        if (active && savedAccess) {
          setAccessToken(savedAccess);
          setRefreshToken(savedRefresh);
        }
      } catch (e) {
        console.error("Failed to restore session:", e);
      } finally {
        if (active) {
          setBooting(false);
        }
      }
    };

    void restoreSession();
    return () => {
      active = false;
    };
  }, []);

  // Load initial contacts, profile, and filter options after boot without blocking UI
  useEffect(() => {
    if (booting || !accessToken) return;

    let cancelled = false;
    void (async () => {
      const ok = await fetchContacts(
        accessToken,
        "",
        refreshToken,
        [],
        activeOwnerId,
        1,
        sortBy,
        sortDir
      );
      if (cancelled) return;
      if (!ok && refreshToken) {
        const refreshed = await tryRefreshToken(refreshToken);
        if (cancelled) return;
        if (refreshed) {
          await fetchContacts(refreshed, "", refreshToken, [], activeOwnerId, 1, sortBy, sortDir);
        } else {
          await handleLogout();
          return;
        }
      }
      if (!cancelled) {
        await loadUserOwnersAndProfile();
        await loadFilterOptions();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [booting, accessToken]);

  // Defer GPS + weather slightly after boot with strict timeout guards
  useEffect(() => {
    if (booting) return;
    const timer = setTimeout(() => {
      void loadDynamicGpsWeather();
    }, 250);
    return () => clearTimeout(timer);
  }, [booting]);

  const loadDynamicGpsWeather = async () => {
    try {
      const { status } = await withTimeout(
        Location.requestForegroundPermissionsAsync(),
        5000,
        "Location permission timeout"
      );
      if (status !== "granted") {
        setWeatherInfo({
          temp: "--°C",
          condition: "Permission Off",
          location: "Location Denied",
        });
        return;
      }

      const pos = await withTimeout(
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Low,
        }),
        6000,
        "GPS timeout"
      );
      const { latitude, longitude } = pos.coords;

      let placeLabel = `${latitude.toFixed(2)}, ${longitude.toFixed(2)}`;
      try {
        const geo = await withTimeout(
          Location.reverseGeocodeAsync({ latitude, longitude }),
          4000,
          "Geocode timeout"
        );
        if (geo && geo.length > 0) {
          const g = geo[0];
          placeLabel =
            [g.district || g.subregion || g.city, g.region]
              .filter(Boolean)
              .join(", ") || placeLabel;
        }
      } catch {
        // Fallback to coordinates label
      }

      const res = await withTimeout(
        fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code`
        ),
        6000,
        "Weather timeout"
      );
      if (res.ok) {
        const json = await res.json();
        const t = json?.current?.temperature_2m;
        const code = json?.current?.weather_code;
        const cond =
          code === 0 ? "Clear" : code <= 3 ? "Cloudy" : code >= 51 ? "Rain" : "Mild";
        setWeatherInfo({
          temp: typeof t === "number" ? `${Math.round(t)}°C` : "--°C",
          condition: cond,
          location: placeLabel,
        });
      } else {
        setWeatherInfo((prev) => ({ ...prev, location: placeLabel, condition: "Ready" }));
      }
    } catch {
      setWeatherInfo({
        temp: "--°C",
        condition: "GPS Unavailable",
        location: "Tap to retry GPS",
      });
    }
  };

  const loadUserOwnersAndProfile = async (fallbackUsername = "") => {
    try {
      const res = await apiRequest("/api/user/owners/", {}, handleLogout);
      if (res.ok) {
        const data = await res.json();
        setUserProfile({
          username: data.username || fallbackUsername,
          full_name: data.full_name || data.username || fallbackUsername,
          email: data.email || "",
        });
        setOwnersList(data.owners || []);
      }
    } catch {
      // Non-blocking
    }
  };

  const openScopeMultiPicker = async () => {
    await triggerLightHaptic();
    const selectedIds =
      activeOwnerId === "ALL"
        ? []
        : String(activeOwnerId)
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);

    const selectedNames = ownersList
      .filter((ow) => selectedIds.includes(String(ow.id)))
      .map((ow) => ow.name);

    setPickerState({
      visible: true,
      title: "Select Scope (Owners)",
      mode: "scope",
      rowId: null,
      allowCustomText: false,
      multiple: true,
      options: ownersList.map((ow) => ow.name),
      selected: selectedNames,
      query: "",
    });
  };

  const applyScopeSelection = async (selectedNames) => {
    let nextScopeId = "ALL";
    let nextScopeName = "All Owners";

    if (selectedNames.length > 0 && selectedNames.length < ownersList.length) {
      const matched = ownersList.filter((ow) => selectedNames.includes(ow.name));
      if (matched.length > 0) {
        nextScopeId = matched.map((ow) => String(ow.id)).join(",");
        nextScopeName = matched.map((ow) => ow.name).join(" + ");
      }
    }

    setActiveOwnerId(nextScopeId);
    setActiveOwnerName(nextScopeName);
    await SecureStore.setItemAsync(SCOPE_ID_KEY, nextScopeId);
    await SecureStore.setItemAsync(SCOPE_NAME_KEY, nextScopeName);
    await fetchContacts(
      accessToken,
      search,
      refreshToken,
      appliedCriteria,
      nextScopeId,
      1,
      sortBy,
      sortDir
    );
    await loadFilterOptions();
  };

  const loadFilterOptions = async () => {
    try {
      const res = await apiRequest("/api/contacts/filter-options/", {}, handleLogout);
      if (res.ok) {
        const data = await res.json();
        setFilterOptions({
          prefixes: data.prefixes || [],
          companies: data.companies || [],
          designations: data.designations || [],
          importances: data.importances || [],
          groups: data.groups || [],
          tags: data.tags || [],
          met_by: data.met_by || [],
          countries: data.countries || [],
          states: data.states || [],
          cities: data.cities || [],
        });
      }
    } catch {
      // Non-blocking
    }
  };

  const getDropdownOptionsForField = (fieldKey) => {
    if (fieldKey === "prefix") {
      return Array.from(new Set((filterOptions.prefixes || []).map((x) => x.name).filter(Boolean)));
    }
    if (fieldKey === "company") {
      return Array.from(new Set((filterOptions.companies || []).map((x) => x.name).filter(Boolean)));
    }
    if (fieldKey === "designation") {
      return Array.from(new Set((filterOptions.designations || []).map((x) => x.name).filter(Boolean)));
    }
    if (fieldKey === "importance") {
      return Array.from(new Set((filterOptions.importances || []).map((x) => x.name).filter(Boolean)));
    }
    if (fieldKey === "groups") {
      return Array.from(new Set((filterOptions.groups || []).map((x) => x.name).filter(Boolean)));
    }
    if (fieldKey === "tags") {
      return Array.from(new Set((filterOptions.tags || []).map((x) => x.name).filter(Boolean)));
    }
    if (fieldKey === "met_by") {
      return Array.from(new Set((filterOptions.met_by || []).map((x) => x.name).filter(Boolean)));
    }
    if (fieldKey === "company_city" || fieldKey === "residence_city") {
      return Array.from(new Set((filterOptions.cities || []).map((x) => x.name).filter(Boolean)));
    }
    if (fieldKey === "company_state" || fieldKey === "residence_state") {
      return Array.from(new Set((filterOptions.states || []).map((x) => x.name).filter(Boolean)));
    }
    if (fieldKey === "company_country" || fieldKey === "residence_country") {
      return Array.from(new Set((filterOptions.countries || []).map((x) => x.name).filter(Boolean)));
    }

    const names = [];
    for (const c of contacts) {
      if (fieldKey === "first_name" && c.full_name) {
        const parts = c.full_name.replace(/^\([^)]+\)\s*/, "").trim().split(/\s+/);
        if (parts[0]) names.push(parts[0]);
      } else if (fieldKey === "middle_name" && c.full_name) {
        const parts = c.full_name.replace(/^\([^)]+\)\s*/, "").trim().split(/\s+/);
        if (parts.length > 2) names.push(parts.slice(1, -1).join(" "));
      } else if (fieldKey === "last_name" && c.full_name) {
        const parts = c.full_name.replace(/^\([^)]+\)\s*/, "").trim().split(/\s+/);
        if (parts.length > 1) names.push(parts[parts.length - 1]);
      } else if (fieldKey === "email" && c.email) {
        names.push(c.email);
      } else if (fieldKey === "phone" && c.phone) {
        names.push(c.phone);
      }
    }
    return Array.from(new Set(names)).sort((a, b) => a.localeCompare(b));
  };

  const tryRefreshToken = async (currentRefresh) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/token/refresh/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh: currentRefresh }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data.access) {
        setAccessToken(data.access);
        await SecureStore.setItemAsync(ACCESS_KEY, data.access);
        return data.access;
      }
      return null;
    } catch {
      return null;
    }
  };

  const handleLoginSuccess = async ({ access, refresh, username }) => {
    setAccessToken(access);
    setRefreshToken(refresh);
    setUserProfile((prev) => ({ ...prev, username }));
    await fetchContacts(access, "", refresh, [], activeOwnerId, 1, sortBy, sortDir);
    await loadUserOwnersAndProfile(username);
    await loadFilterOptions();
    void loadDynamicGpsWeather();
  };

  const handleLogout = async () => {
    await triggerLightHaptic();
    await SecureStore.deleteItemAsync(ACCESS_KEY);
    await SecureStore.deleteItemAsync(REFRESH_KEY);
    setAccessToken(null);
    setRefreshToken(null);
    setSelectedContact(null);
    setEditingContact(null);
    setComposeEmailDraft(null);
    setChangePasswordOpen(false);
    setSyncHistoryOpen(false);
    setBucketOpen(false);
    setSidebarOpen(false);
    setProfileModalOpen(false);
    setSortModalVisible(false);
    setSyncConfirmVisible(false);
    setAppliedCriteria([]);
    setContacts([]);
    setTotalContactsCount(0);
    setCurrentPage(1);
    setTotalPages(1);
  };

  const fetchContacts = async (
    tokenToUse,
    query,
    currentRefresh = refreshToken,
    criteriaList = appliedCriteria,
    ownerScopeOverride = activeOwnerId,
    targetPage = 1,
    activeSortBy = sortBy,
    activeSortDir = sortDir
  ) => {
    setError("");
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.append("page", String(targetPage));
      params.append("page_size", String(DEFAULT_PAGE_SIZE));
      params.append("sort_by", activeSortBy || "first_name");
      params.append("sort_dir", activeSortDir || "asc");
      if (query && query.trim()) {
        params.append("search", query.trim());
      }
      if (criteriaList && criteriaList.length > 0) {
        params.append("criteria", JSON.stringify(criteriaList));
      }

      const qs = params.toString();
      const url = `${API_BASE_URL}/api/contacts/${qs ? `?${qs}` : ""}`;
      let res = await withTimeout(
        fetch(url, {
          headers: {
            Authorization: `Bearer ${tokenToUse}`,
            "X-Active-Owner": ownerScopeOverride || "ALL",
          },
        }),
        15000,
        "Contacts request timed out"
      );

      if (res.status === 401 && currentRefresh) {
        const newAccess = await tryRefreshToken(currentRefresh);
        if (newAccess) {
          res = await withTimeout(
            fetch(url, {
              headers: {
                Authorization: `Bearer ${newAccess}`,
                "X-Active-Owner": ownerScopeOverride || "ALL",
              },
            }),
            15000,
            "Contacts request timed out"
          );
        }
      }

      if (res.status === 401) {
        await handleLogout();
        setError("Session expired. Please log in again.");
        return false;
      }

      const data = await res.json();
      if (!res.ok) {
        setError("Failed to load contacts");
        return false;
      }

      const list = sortContactsClientSide(
        data.contacts || [],
        activeSortBy,
        activeSortDir
      );
      setContacts(list);
      setTotalContactsCount(
        typeof data.total_count === "number" ? data.total_count : list.length
      );
      setCurrentPage(data.page || targetPage);
      setTotalPages(Math.max(1, data.total_pages || 1));
      return true;
    } catch {
      setError("Error fetching contacts from API");
      return false;
    } finally {
      setLoading(false);
    }
  };

  const runSearchQuery = async (overrideQuery = search) => {
    await triggerLightHaptic();
    await fetchContacts(
      accessToken,
      overrideQuery,
      refreshToken,
      appliedCriteria,
      activeOwnerId,
      1,
      sortBy,
      sortDir
    );
  };

  const openSortModal = async () => {
    await triggerLightHaptic();
    setDraftSortField(sortBy);
    setDraftSortDir(sortDir);
    setSortModalVisible(true);
  };

  const applySortSelection = async () => {
    await triggerLightHaptic();
    setSortBy(draftSortField);
    setSortDir(draftSortDir);
    setSortModalVisible(false);
    await fetchContacts(
      accessToken,
      search,
      refreshToken,
      appliedCriteria,
      activeOwnerId,
      1,
      draftSortField,
      draftSortDir
    );
  };

  const openFilterModal = async () => {
    await triggerLightHaptic();
    if (appliedCriteria.length > 0) {
      setDraftRows(
        appliedCriteria.map((c, idx) => {
          const cond = getConditionMeta(c.operator);
          const rawVals = Array.isArray(c.value)
            ? c.value
            : c.value
            ? [String(c.value)]
            : [];
          return {
            id: `draft_${idx}_${Date.now()}`,
            field: c.field,
            operator: cond.value,
            selectedValues: cond.multiple ? rawVals : rawVals.slice(0, 1),
          };
        })
      );
    } else {
      setDraftRows([createEmptyDraftRow("company")]);
    }
    setFilterModalVisible(true);
  };

  const openFieldPicker = async (row) => {
    await triggerLightHaptic();
    setPickerState({
      visible: true,
      title: "Select Field",
      mode: "field",
      rowId: row.id,
      allowCustomText: false,
      multiple: false,
      options: MODAL_FIELDS.map((f) => f.label),
      selected: [getFieldMeta(row.field).label],
      query: "",
    });
  };

  const openOperatorPicker = async (row) => {
    await triggerLightHaptic();
    const currentCond = getConditionMeta(row.operator);
    setPickerState({
      visible: true,
      title: "Select Condition",
      mode: "operator",
      rowId: row.id,
      allowCustomText: false,
      multiple: false,
      options: FILTER_CONDITIONS.map((c) => c.label),
      selected: [currentCond.label],
      query: "",
    });
  };

  const openValuePicker = async (row) => {
    await triggerLightHaptic();
    const meta = getFieldMeta(row.field);
    const cond = getConditionMeta(row.operator);
    const opts = getDropdownOptionsForField(row.field);
    setPickerState({
      visible: true,
      title: `Select ${meta.label}`,
      mode: "value",
      rowId: row.id,
      allowCustomText: meta.kind === "text",
      multiple: cond.multiple,
      options: opts,
      selected: cond.multiple
        ? row.selectedValues || []
        : (row.selectedValues || []).slice(0, 1),
      query: "",
    });
  };

  const filteredPickerOptions = useMemo(() => {
    const q = (pickerState.query || "").trim().toLowerCase();
    if (!q) return pickerState.options;
    return pickerState.options.filter((opt) => String(opt).toLowerCase().includes(q));
  }, [pickerState.options, pickerState.query]);

  const handlePickSingleOption = async (pickedLabel) => {
    await triggerLightHaptic();
    const { rowId, mode } = pickerState;
    if (mode === "field") {
      const found = MODAL_FIELDS.find((f) => f.label === pickedLabel);
      if (found) {
        setDraftRows((prev) =>
          prev.map((r) =>
            r.id === rowId
              ? { ...r, field: found.key, operator: "is", selectedValues: [] }
              : r
          )
        );
      }
    } else if (mode === "operator") {
      const foundCond = FILTER_CONDITIONS.find((c) => c.label === pickedLabel);
      if (foundCond) {
        setDraftRows((prev) =>
          prev.map((r) => {
            if (r.id !== rowId) return r;
            const nextVals = !foundCond.needsValue
              ? []
              : !foundCond.multiple && r.selectedValues.length > 1
              ? r.selectedValues.slice(0, 1)
              : r.selectedValues;
            return { ...r, operator: foundCond.value, selectedValues: nextVals };
          })
        );
      }
    } else if (mode === "value") {
      setDraftRows((prev) =>
        prev.map((r) => (r.id === rowId ? { ...r, selectedValues: [pickedLabel] } : r))
      );
    }
    setPickerState((prev) => ({ ...prev, visible: false, query: "" }));
  };

  const handleToggleMultiValue = async (val) => {
    await triggerLightHaptic();
    setPickerState((prev) => {
      const exists = prev.selected.includes(val);
      const next = exists
        ? prev.selected.filter((x) => x !== val)
        : [...prev.selected, val];
      return { ...prev, selected: next };
    });
  };

  const confirmMultiValuePicker = async () => {
    await triggerLightHaptic();
    const { rowId, mode, selected } = pickerState;
    setPickerState((prev) => ({ ...prev, visible: false, query: "" }));

    if (mode === "scope") {
      await applyScopeSelection(selected);
      return;
    }

    setDraftRows((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, selectedValues: selected } : r))
    );
  };

  const applyCustomTypedValue = async () => {
    await triggerLightHaptic();
    const typed = (pickerState.query || "").trim();
    if (!typed) return;
    const { rowId, multiple } = pickerState;
    setDraftRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        if (!multiple) return { ...r, selectedValues: [typed] };
        const exists = r.selectedValues.includes(typed);
        return {
          ...r,
          selectedValues: exists ? r.selectedValues : [...r.selectedValues, typed],
        };
      })
    );
    setPickerState((prev) => ({ ...prev, visible: false, query: "" }));
  };

  const applyModalFilters = async () => {
    await triggerLightHaptic();
    const built = [];
    for (const row of draftRows) {
      const meta = getFieldMeta(row.field);
      const cond = getConditionMeta(row.operator);

      if (cond.needsValue && (!row.selectedValues || row.selectedValues.length === 0)) {
        continue;
      }

      const valToSend = !cond.needsValue
        ? ""
        : cond.multiple
        ? row.selectedValues
        : row.selectedValues[0];

      built.push({
        field: row.field,
        fieldLabel: meta.label,
        operator: cond.value,
        operatorLabel: cond.label,
        value: valToSend,
        displayValue: !cond.needsValue ? "(Empty)" : row.selectedValues.join(", "),
      });
    }

    setAppliedCriteria(built);
    setFilterModalVisible(false);
    await fetchContacts(
      accessToken,
      search,
      refreshToken,
      built,
      activeOwnerId,
      1,
      sortBy,
      sortDir
    );
  };

  const removeAppliedCriterion = async (indexToRemove) => {
    await triggerLightHaptic();
    const next = appliedCriteria.filter((_, idx) => idx !== indexToRemove);
    setAppliedCriteria(next);
    await fetchContacts(
      accessToken,
      search,
      refreshToken,
      next,
      activeOwnerId,
      1,
      sortBy,
      sortDir
    );
  };

  const clearAllCriteria = async () => {
    await triggerLightHaptic();
    setAppliedCriteria([]);
    setDraftRows([createEmptyDraftRow("company")]);
    setFilterModalVisible(false);
    await fetchContacts(
      accessToken,
      search,
      refreshToken,
      [],
      activeOwnerId,
      1,
      sortBy,
      sortDir
    );
  };

  const openContactDetail = async (contactId) => {
    await triggerLightHaptic();
    setError("");
    setDetailLoading(true);
    setSelectedContact({ id: contactId, full_name: "Loading..." });
    try {
      const res = await apiRequest(`/api/contacts/${contactId}/`, {}, handleLogout);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not load contact details");
        setSelectedContact(null);
      } else {
        setSelectedContact(data);
      }
    } catch {
      setError("Failed to load contact details");
      setSelectedContact(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const copyToClipboard = async (text, label = "Copied") => {
    if (!text) return;
    await triggerLightHaptic();
    Clipboard.setString(String(text));
    Alert.alert(label, `${text} copied to clipboard.`);
  };

  const makeCall = async (rawPhone) => {
    await triggerLightHaptic();
    const cleaned = rawPhone.replace(/[^+\d]/g, "");
    if (cleaned) Linking.openURL(`tel:${cleaned}`);
  };

  const handleEmailChoice = async (email) => {
    if (!email) return;
    await triggerLightHaptic();
    Alert.alert(
      "Send Email",
      `How would you like to email ${email}?`,
      [
        {
          text: "Send via Konnect App",
          onPress: async () => {
            await triggerLightHaptic();
            setComposeEmailDraft({ to: email, recipients: [], subject: "", body: "" });
          },
        },
        {
          text: "Send via Personal Email",
          onPress: async () => {
            await triggerLightHaptic();
            Linking.openURL(`mailto:${email}`);
          },
        },
        { text: "Cancel", style: "cancel" },
      ]
    );
  };

  const handleShareContact = async (contact) => {
    if (!contact) return;
    await triggerLightHaptic();
    const shareBody = formatContactShareText(contact);

    Alert.alert(
      "Share Contact",
      `Choose how to share ${contact.full_name || "this contact"}:`,
      [
        {
          text: "Via Konnect App Email",
          onPress: async () => {
            await triggerLightHaptic();
            setComposeEmailDraft({
              to: "",
              recipients: [],
              subject: `Contact Details: ${contact.full_name || ""}`.trim(),
              body: shareBody,
            });
          },
        },
        {
          text: "Via Mobile App",
          onPress: async () => {
            await triggerLightHaptic();
            try {
              await Share.share({
                message: shareBody,
                title: contact.full_name || "Contact Details",
              });
            } catch {
              Alert.alert("Share Failed", "Unable to open mobile share menu.");
            }
          },
        },
        { text: "Cancel", style: "cancel" },
      ]
    );
  };

  if (booting) {
    return (
      <SafeAreaView style={[styles.container, { justifyContent: "center", alignItems: "center" }]}>
        <StatusBar
        barStyle="dark-content"
        backgroundColor="#f5f7fa"
        translucent={false}
      />
        <ActivityIndicator size="large" color="#2563eb" />
      </SafeAreaView>
    );
  }

  if (!accessToken) {
    return (
      <LoginScreen
        onLoginSuccess={handleLoginSuccess}
        customFontFamily={brandFontFamily}
      />
    );
  }

  if (changePasswordOpen) {
    return (
      <ChangePasswordScreen
        onBack={() => setChangePasswordOpen(false)}
        onLogout={handleLogout}
      />
    );
  }

  if (syncHistoryOpen) {
    return (
      <SyncHistoryScreen
        syncLogs={syncLogs}
        onUndoSuccess={handleUndoSyncSuccess}
        onBack={() => setSyncHistoryOpen(false)}
        onLogout={handleLogout}
        onNotify={pushNotification}
      />
    );
  }

  if (composeEmailDraft !== null) {
    return (
      <SendEmailScreen
        initialTo={composeEmailDraft.to || ""}
        initialRecipients={composeEmailDraft.recipients || EMPTY_RECIPIENTS}
        initialSubject={composeEmailDraft.subject || ""}
        initialBody={composeEmailDraft.body || ""}
        userEmail={userProfile.email}
        onBack={() => setComposeEmailDraft(null)}
        onLogout={handleLogout}
      />
    );
  }

  if (bucketOpen) {
    return (
      <BucketScreen
        selectedContacts={bucketContacts}
        onRemoveContact={removeContactFromBucket}
        onClearAll={clearBucketContacts}
        onBack={() => setBucketOpen(false)}
        onOpenEmailWithContacts={(recipients = [], draftOverrides = {}) => {
          const cleanRecipients = Array.isArray(recipients) ? recipients : [];
          setBucketOpen(false);
          setComposeEmailDraft({
            to: cleanRecipients.map((r) => r.email).join(", "),
            recipients: cleanRecipients,
            subject: draftOverrides.subject || "",
            body: draftOverrides.body || "",
          });
        }}
        onLogout={handleLogout}
      />
    );
  }

  if (editingContact !== null) {
    return (
      <ContactFormScreen
        initialContact={editingContact?.id ? editingContact : null}
        autoLaunchCamera={autoScanCard}
        onCancel={() => {
          setAutoScanCard(false);
          setEditingContact(null);
        }}
        onSaved={async (savedId) => {
          setAutoScanCard(false);
          setEditingContact(null);
          await fetchContacts(
            accessToken,
            search,
            refreshToken,
            appliedCriteria,
            activeOwnerId,
            currentPage,
            sortBy,
            sortDir
          );
          await loadFilterOptions();
          if (savedId && selectedContact?.id === savedId) {
            await openContactDetail(savedId);
          } else {
            setSelectedContact(null);
          }
        }}
        onLogout={handleLogout}
      />
    );
  }

  if (selectedContact) {
    const formattedBirthday = formatDateDDMMYYYY(selectedContact.birthday);
    const formattedHeaderMetOn = formatDateDDMMYYYY(selectedContact.met_on);
    const groupList = Array.isArray(selectedContact.groups) ? selectedContact.groups : [];
    const tagList = Array.isArray(selectedContact.tags) ? selectedContact.tags : [];

    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor="#f5f7fa" translucent={false}/>
        <View style={styles.detailTopBar}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={async () => {
              await triggerLightHaptic();
              setSelectedContact(null);
            }}
          >
            <Ionicons name="arrow-back" size={18} color="#2563eb" />
            <Text style={styles.backBtnText}>Back to Contacts</Text>
          </TouchableOpacity>

          {!detailLoading && selectedContact?.id ? (
            <View style={styles.detailActionGroup}>
              <TouchableOpacity
                style={styles.shareBtn}
                onPress={() => handleShareContact(selectedContact)}
              >
                <Ionicons name="share-social-outline" size={15} color="#0f766e" />
                <Text style={styles.shareBtnText}>Share</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.editBtn}
                onPress={async () => {
                  await triggerLightHaptic();
                  setEditingContact(selectedContact);
                }}
              >
                <Ionicons name="create-outline" size={15} color="#1d4ed8" />
                <Text style={styles.editBtnText}>Edit</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {detailLoading ? (
          <ActivityIndicator size="large" color="#2563eb" style={{ marginTop: 30 }} />
        ) : (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: bottomInsetPadding + 12 }}
          >
            <View style={styles.detailHeaderCard}>
              <Text style={styles.detailName}>{selectedContact.full_name}</Text>
              {selectedContact.designation ? (
                <Text style={styles.sub}>{selectedContact.designation}</Text>
              ) : null}
              {selectedContact.company ? (
                <Text style={styles.companyHighlight}>{selectedContact.company}</Text>
              ) : null}
              {selectedContact.department ? (
                <Text style={styles.detail}>Department: {selectedContact.department}</Text>
              ) : null}

              <View style={styles.metaTagRow}>
                {selectedContact.importance ? (
                  <Text style={styles.metaChip}>Importance: {selectedContact.importance}</Text>
                ) : null}
                {formattedHeaderMetOn ? (
                  <Text style={styles.metaChip}>Met On: {formattedHeaderMetOn}</Text>
                ) : null}
                {formattedBirthday ? (
                  <Text style={styles.metaChip}>Birthday: {formattedBirthday}</Text>
                ) : null}
                {selectedContact.source_display ? (
                  <Text style={[styles.metaChip, styles.sourceChip]}>
                    Source: {selectedContact.source_display}
                  </Text>
                ) : null}
              </View>

              {selectedContact.website ? (
                <TouchableOpacity
                  onPress={async () => {
                    await triggerLightHaptic();
                    Linking.openURL(selectedContact.website);
                  }}
                  style={{ marginTop: 8 }}
                >
                  <Text style={styles.linkHint}>🌐 {selectedContact.website}</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {selectedContact.phones?.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Phone Numbers</Text>
                {selectedContact.phones.map((p, idx) => (
                  <View key={idx} style={styles.actionRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.badgeLabel}>{p.type}</Text>
                      <Text style={styles.actionValue}>📞 {p.value}</Text>
                    </View>
                    <View style={styles.btnPair}>
                      <TouchableOpacity
                        style={styles.smallActionBtn}
                        onPress={() => makeCall(p.value)}
                      >
                        <Text style={styles.linkHint}>Call</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.smallCopyBtn}
                        onPress={() => copyToClipboard(p.value, "Phone Copied")}
                      >
                        <Text style={styles.copyHint}>Copy</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {selectedContact.emails?.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Email Addresses</Text>
                {selectedContact.emails.map((e, idx) => (
                  <View key={idx} style={styles.actionRow}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={styles.badgeLabel}>{e.type || "Email"}</Text>
                      <Text style={styles.actionValue}>✉️ {e.email}</Text>
                    </View>
                    <View style={styles.btnPair}>
                      <TouchableOpacity
                        style={styles.smallActionBtn}
                        onPress={() => handleEmailChoice(e.email)}
                      >
                        <Text style={styles.linkHint}>Email</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.smallCopyBtn}
                        onPress={() => copyToClipboard(e.email, "Email Copied")}
                      >
                        <Text style={styles.copyHint}>Copy</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {selectedContact.addresses?.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Addresses</Text>
                {selectedContact.addresses.map((a, idx) => (
                  <View key={idx} style={styles.actionRow}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={styles.badgeLabel}>{a.type}</Text>
                      <Text style={styles.detail}>{a.address}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.smallCopyBtn}
                      onPress={() => copyToClipboard(a.address, "Address Copied")}
                    >
                      <Text style={styles.copyHint}>Copy</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}

            {(groupList.length > 0 || tagList.length > 0) && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Groups &amp; Tags</Text>

                {groupList.length > 0 ? (
                  <View style={styles.groupTagBlock}>
                    <Text style={styles.groupTagHeading}>Group:</Text>
                    <View style={styles.metaTagRow}>
                      {groupList.map((g, idx) => (
                        <Text key={`sec_grp_${idx}`} style={[styles.metaChip, styles.groupChip]}>
                          {g}
                        </Text>
                      ))}
                    </View>
                  </View>
                ) : null}

                {tagList.length > 0 ? (
                  <View style={[styles.groupTagBlock, groupList.length > 0 && { marginTop: 12 }]}>
                    <Text style={styles.groupTagHeading}>Tags:</Text>
                    <View style={styles.metaTagRow}>
                      {tagList.map((t, idx) => (
                        <Text key={`sec_tag_${idx}`} style={[styles.metaChip, styles.tagChip]}>
                          {t}
                        </Text>
                      ))}
                    </View>
                  </View>
                ) : null}
              </View>
            )}

            {selectedContact.met_by?.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Met By</Text>
                {selectedContact.met_by.map((m, idx) => {
                  const personName = m.met_by || m.name || "";
                  const formattedMetOn = formatDateDDMMYYYY(m.met_on);
                  if (!personName && !formattedMetOn) return null;
                  return (
                    <Text key={idx} style={styles.detail}>
                      {personName || "—"}
                      {formattedMetOn ? ` (${formattedMetOn})` : ""}
                    </Text>
                  );
                })}
              </View>
            )}

            {selectedContact.spouses?.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Spouse & Family</Text>
                {selectedContact.spouses.map((sp, idx) => {
                  const formattedAnniv = formatDateDDMMYYYY(sp.anniversary);
                  return (
                    <View key={idx} style={{ marginBottom: 6 }}>
                      {sp.name ? <Text style={styles.actionValue}>{sp.name}</Text> : null}
                      {formattedAnniv ? (
                        <Text style={styles.detail}>Anniversary: {formattedAnniv}</Text>
                      ) : null}
                      {sp.child_name ? (
                        <Text style={styles.detail}>Children: {sp.child_name}</Text>
                      ) : null}
                      {sp.phones?.length > 0 ? (
                        <Text style={styles.detail}>Phone: {sp.phones.join(", ")}</Text>
                      ) : null}
                      {sp.emails?.length > 0 ? (
                        <Text style={styles.detail}>Email: {sp.emails.join(", ")}</Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}

            {selectedContact.assistants?.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Assistants</Text>
                {selectedContact.assistants.map((asst, idx) => {
                  const asstName =
                    asst.name ||
                    [asst.first_name, asst.last_name].filter(Boolean).join(" ").trim() ||
                    "Assistant";
                  const asstRole = asst.assistant_type || asst.type || "";
                  const asstPhone = asst.phone || asst.phone_number || "";
                  return (
                    <View key={idx} style={{ marginBottom: 6 }}>
                      <Text style={styles.actionValue}>
                        {asstName}
                        {asstRole ? ` (${asstRole})` : ""}
                      </Text>
                      {asstPhone ? <Text style={styles.detail}>📞 {asstPhone}</Text> : null}
                      {asst.email ? <Text style={styles.detail}>✉️ {asst.email}</Text> : null}
                    </View>
                  );
                })}
              </View>
            )}

            {selectedContact.social_links?.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Social Links</Text>
                {selectedContact.social_links.map((s, idx) => (
                  <TouchableOpacity
                    key={idx}
                    onPress={async () => {
                      await triggerLightHaptic();
                      Linking.openURL(s.link);
                    }}
                    style={{ marginBottom: 4 }}
                  >
                    <Text style={styles.linkHint}>
                      {s.platform}: {s.link}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {(selectedContact.notes || selectedContact.remarks) ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Notes & Remarks</Text>
                {selectedContact.notes ? (
                  <Text style={styles.detail}>{selectedContact.notes}</Text>
                ) : null}
                {selectedContact.remarks ? (
                  <Text style={styles.detail}>Remarks: {selectedContact.remarks}</Text>
                ) : null}
              </View>
            ) : null}

            {selectedContact.owner ? (
              <View style={styles.bottomOwnerCard}>
                <Text style={styles.bottomOwnerLabel}>Owner</Text>
                <Text style={styles.bottomOwnerValue}>{selectedContact.owner}</Text>
              </View>
            ) : null}
          </ScrollView>
        )}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#f5f7fa" translucent={false}/>
      {bannerNotice ? (
        <View
          style={[
            styles.noticeToast,
            bannerNotice.type === "success" && styles.noticeToastSuccess,
            bannerNotice.type === "error" && styles.noticeToastError,
          ]}
        >
          <Ionicons
            name={
              bannerNotice.type === "success"
                ? "checkmark-circle"
                : bannerNotice.type === "error"
                ? "alert-circle"
                : "information-circle"
            }
            size={17}
            color={
              bannerNotice.type === "success"
                ? "#15803d"
                : bannerNotice.type === "error"
                ? "#b91c1c"
                : "#1d4ed8"
            }
          />
          <Text
            style={[
              styles.noticeToastText,
              bannerNotice.type === "success" && styles.noticeToastTextSuccess,
              bannerNotice.type === "error" && styles.noticeToastTextError,
            ]}
            numberOfLines={2}
          >
            {bannerNotice.message}
          </Text>
          <TouchableOpacity
            onPress={async () => {
              await triggerLightHaptic();
              setBannerNotice(null);
            }}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Ionicons name="close" size={16} color="#475569" />
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.headerBar}>
        <TouchableOpacity
          style={styles.menuBtn}
          onPress={async () => {
            await triggerLightHaptic();
            setSidebarOpen(true);
          }}
        >
          <Ionicons name="menu" size={20} color="#0f172a" />
        </TouchableOpacity>

        <Image
          source={require("./assets/apple-touch-icon.png")}
          style={styles.headerKIcon}
          resizeMode="contain"
        />

        <TouchableOpacity
          style={styles.weatherLocationPill}
          onPress={async () => {
            await triggerLightHaptic();
            void loadDynamicGpsWeather();
          }}
        >
          <Text style={styles.weatherText} numberOfLines={1}>
            {weatherInfo.temp} · 📍 {weatherInfo.location}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.profileAvatarBtn}
          onPress={async () => {
            await triggerLightHaptic();
            setProfileModalOpen(true);
          }}
        >
          <View style={styles.avatarCircle}>
            <Ionicons name="person" size={18} color="#2563eb" />
          </View>
        </TouchableOpacity>
      </View>

      <View style={styles.topBar}>
        <View style={styles.totalContactsBadge}>
          <Ionicons name="people" size={14} color="#2563eb" />
          <Text style={styles.totalContactsBadgeText}>
            {totalContactsCount} Total Contacts
          </Text>
        </View>

        <TouchableOpacity
          style={styles.topRoundBucketBtn}
          onPress={async () => {
            await triggerLightHaptic();
            setBucketOpen(true);
          }}
          activeOpacity={0.85}
          accessibilityLabel="Open Selected Contacts"
        >
          <Ionicons name="people" size={17} color="#ffffff" />
          <View style={styles.topRoundCountBadge}>
            <Text style={styles.topRoundCountText}>{bucketContacts.length}</Text>
          </View>
        </TouchableOpacity>
      </View>

      <View style={styles.searchRow}>
        <View style={styles.searchInputWrap}>
          <TextInput
            style={styles.searchInputField}
            placeholder="Search name, company, phone..."
            placeholderTextColor="#94a3b8"
            value={search}
            onChangeText={setSearch}
            returnKeyType="search"
            onSubmitEditing={() => runSearchQuery(search)}
          />
          {search.length > 0 ? (
            <TouchableOpacity
              onPress={async () => {
                await triggerLightHaptic();
                setSearch("");
                await runSearchQuery("");
              }}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Ionicons name="close-circle" size={17} color="#94a3b8" />
            </TouchableOpacity>
          ) : null}
        </View>

        <TouchableOpacity
          style={styles.searchIconBtn}
          onPress={() => runSearchQuery(search)}
          accessibilityLabel="Search"
        >
          <Ionicons name="search" size={18} color="#ffffff" />
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.iconActionBtn,
            appliedCriteria.length > 0 && styles.iconActionBtnActive,
          ]}
          onPress={openFilterModal}
          accessibilityLabel="Filter"
        >
          <Ionicons
            name="funnel-outline"
            size={18}
            color={appliedCriteria.length > 0 ? "#1d4ed8" : "#374151"}
          />
          {appliedCriteria.length > 0 ? (
            <View style={styles.miniBadge}>
              <Text style={styles.miniBadgeText}>{appliedCriteria.length}</Text>
            </View>
          ) : null}
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.iconActionBtn,
            (sortBy !== "first_name" || sortDir !== "asc") && styles.iconActionBtnActive,
          ]}
          onPress={openSortModal}
          accessibilityLabel="Sort By"
        >
          <Ionicons
            name="swap-vertical"
            size={18}
            color={sortBy !== "first_name" || sortDir !== "asc" ? "#1d4ed8" : "#374151"}
          />
        </TouchableOpacity>
      </View>

      {appliedCriteria.length > 0 ? (
        <View style={styles.activePillsWrap}>
          {appliedCriteria.map((c, idx) => (
            <View key={idx} style={styles.pill}>
              <Text style={styles.pillText} numberOfLines={2}>
                <Text style={styles.pillBold}>{c.fieldLabel}</Text> {c.operatorLabel}{" "}
                <Text style={styles.pillValue}>{c.displayValue}</Text>
              </Text>
              <TouchableOpacity onPress={() => removeAppliedCriterion(idx)}>
                <Ionicons name="close" size={14} color="#dc2626" />
              </TouchableOpacity>
            </View>
          ))}
          <TouchableOpacity onPress={clearAllCriteria} style={{ paddingVertical: 4 }}>
            <Text style={styles.clearAllLink}>Clear All</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {isSelectionMode ? (
        <View style={styles.selectAllBar}>
          <TouchableOpacity
            style={styles.selectAllTouch}
            onPress={handleSelectAllAcrossPages}
            disabled={selectingAll}
            activeOpacity={0.75}
          >
            <View style={[styles.checkboxBox, styles.checkboxBoxChecked]}>
              {selectingAll ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Ionicons name="checkmark" size={12} color="#ffffff" />
              )}
            </View>
            <Text style={styles.selectAllLabel}>
              {selectingAll ? "Selecting all..." : "Select All"}
            </Text>
          </TouchableOpacity>

          <View style={styles.selectionRightGroup}>
            <TouchableOpacity
              onPress={async () => {
                await triggerLightHaptic();
                setBucketOpen(true);
              }}
            >
              <Text style={styles.selectedSummaryLink}>
                {bucketContacts.length} selected →
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.clearSelectionXBtn}
              onPress={clearBucketContacts}
              accessibilityLabel="Clear selection"
            >
              <Ionicons name="close" size={15} color="#dc2626" />
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading && contacts.length === 0 ? (
        <ActivityIndicator size="large" style={{ marginTop: 20 }} />
      ) : null}

      <FlatList
        data={contacts}
        keyExtractor={(item) => String(item.id)}
        style={{ flex: 1, marginTop: 6 }}
        contentContainerStyle={{ paddingBottom: 12 }}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        removeClippedSubviews={true}
        renderItem={({ item }) => {
          const isSelected = bucketIdSet.has(String(item.id));
          return (
            <TouchableOpacity
              style={[styles.card, isSelected && styles.cardSelected]}
              onLongPress={() => toggleContactInBucket(item, true)}
              delayLongPress={250}
              onPress={() => {
                if (isSelectionMode) {
                  toggleContactInBucket(item, false);
                } else {
                  openContactDetail(item.id);
                }
              }}
              activeOpacity={0.8}
            >
              <View style={styles.cardRow}>
                <View style={{ flex: 1 }}>
                  <View style={styles.cardNameRow}>
                    <Text style={styles.name}>{item.full_name}</Text>
                    {item.source_display ? (
                      <Text style={styles.cardSourceTag}>{item.source_display}</Text>
                    ) : null}
                  </View>
                  {item.designation || item.company ? (
                    <Text style={styles.sub}>
                      {[item.designation, item.company].filter(Boolean).join(" • ")}
                    </Text>
                  ) : null}
                  {item.phone ? <Text style={styles.detail}>📞 {item.phone}</Text> : null}
                  {item.email ? <Text style={styles.detail}>✉️ {item.email}</Text> : null}
                </View>

                {isSelected ? (
                  <Ionicons name="checkmark-circle" size={20} color="#2563eb" />
                ) : null}
              </View>
            </TouchableOpacity>
          );
        }}
      />

      {totalContactsCount > 0 ? (
        <View style={styles.paginationBar}>
          <TouchableOpacity
            style={[styles.pageBtn, currentPage <= 1 && styles.pageBtnDisabled]}
            disabled={currentPage <= 1 || loading}
            onPress={async () => {
              await triggerLightHaptic();
              void fetchContacts(
                accessToken,
                search,
                refreshToken,
                appliedCriteria,
                activeOwnerId,
                currentPage - 1,
                sortBy,
                sortDir
              );
            }}
          >
            <Ionicons
              name="chevron-back"
              size={15}
              color={currentPage <= 1 ? "#94a3b8" : "#1d4ed8"}
            />
            <Text style={[styles.pageBtnText, currentPage <= 1 && styles.pageBtnTextDisabled]}>
              Prev
            </Text>
          </TouchableOpacity>

          <Text style={styles.pageInfoText}>
            Page {currentPage} of {totalPages} · Showing {contacts.length} of {totalContactsCount}
          </Text>

          <TouchableOpacity
            style={[styles.pageBtn, currentPage >= totalPages && styles.pageBtnDisabled]}
            disabled={currentPage >= totalPages || loading}
            onPress={async () => {
              await triggerLightHaptic();
              void fetchContacts(
                accessToken,
                search,
                refreshToken,
                appliedCriteria,
                activeOwnerId,
                currentPage + 1,
                sortBy,
                sortDir
              );
            }}
          >
            <Text
              style={[
                styles.pageBtnText,
                currentPage >= totalPages && styles.pageBtnTextDisabled,
              ]}
            >
              Next
            </Text>
            <Ionicons
              name="chevron-forward"
              size={15}
              color={currentPage >= totalPages ? "#94a3b8" : "#1d4ed8"}
            />
          </TouchableOpacity>
        </View>
      ) : null}

      {syncConfirmVisible ? (
        <Modal
          visible={true}
          animationType="fade"
          transparent={true}
          onRequestClose={() => setSyncConfirmVisible(false)}
        >
          <View style={styles.pickerBackdrop}>
            <View style={styles.confirmBoxCard}>
              <View style={styles.confirmIconWrap}>
                <Ionicons name="sync-outline" size={24} color="#2563eb" />
              </View>
              <Text style={styles.confirmTitle}>Confirm Contact Sync</Text>
              <Text style={styles.confirmDesc}>
                Import phone and cloud contacts into your database now?
              </Text>
              <View style={styles.confirmBtnRow}>
                <TouchableOpacity
                  style={styles.confirmCancelBtn}
                  onPress={async () => {
                    await triggerLightHaptic();
                    setSyncConfirmVisible(false);
                  }}
                >
                  <Text style={styles.confirmCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.confirmOkBtn}
                  onPress={async () => {
                    await triggerLightHaptic();
                    void executeManualContactSync();
                  }}
                >
                  <Text style={styles.confirmOkText}>Sync Now</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}

      {sortModalVisible ? (
        <Modal
          visible={true}
          animationType="fade"
          transparent={true}
          onRequestClose={() => setSortModalVisible(false)}
        >
          <View style={styles.pickerBackdrop}>
            <View style={styles.sortModalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Sort By</Text>
                <TouchableOpacity
                  onPress={async () => {
                    await triggerLightHaptic();
                    setSortModalVisible(false);
                  }}
                >
                  <Ionicons name="close" size={22} color="#64748b" />
                </TouchableOpacity>
              </View>

              <View style={styles.sortModalBody}>
                <Text style={styles.fieldCaption}>Sort Field</Text>
                <View style={styles.sortPillsWrap}>
                  {SORT_FIELDS.map((sf) => {
                    const isSelectedField = draftSortField === sf.key;
                    return (
                      <TouchableOpacity
                        key={sf.key}
                        style={[
                          styles.sortPillChip,
                          isSelectedField && styles.sortPillChipActive,
                        ]}
                        onPress={async () => {
                          await triggerLightHaptic();
                          setDraftSortField(sf.key);
                        }}
                      >
                        <Text
                          style={[
                            styles.sortPillText,
                            isSelectedField && styles.sortPillTextActive,
                          ]}
                        >
                          {sf.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.fieldCaption, { marginTop: 14 }]}>Order</Text>
                <View style={styles.sortDirRow}>
                  <TouchableOpacity
                    style={[
                      styles.sortDirBtn,
                      draftSortDir === "asc" && styles.sortDirBtnActive,
                    ]}
                    onPress={async () => {
                      await triggerLightHaptic();
                      setDraftSortDir("asc");
                    }}
                  >
                    <Ionicons
                      name="arrow-up"
                      size={15}
                      color={draftSortDir === "asc" ? "#ffffff" : "#334155"}
                    />
                    <Text
                      style={[
                        styles.sortDirText,
                        draftSortDir === "asc" && styles.sortDirTextActive,
                      ]}
                    >
                      Ascending
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.sortDirBtn,
                      draftSortDir === "desc" && styles.sortDirBtnActive,
                    ]}
                    onPress={async () => {
                      await triggerLightHaptic();
                      setDraftSortDir("desc");
                    }}
                  >
                    <Ionicons
                      name="arrow-down"
                      size={15}
                      color={draftSortDir === "desc" ? "#ffffff" : "#334155"}
                    />
                    <Text
                      style={[
                        styles.sortDirText,
                        draftSortDir === "desc" && styles.sortDirTextActive,
                      ]}
                    >
                      Descending
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.resetModalBtn}
                  onPress={async () => {
                    await triggerLightHaptic();
                    setDraftSortField("first_name");
                    setDraftSortDir("asc");
                  }}
                >
                  <Text style={styles.resetModalText}>Reset</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.applyModalBtn} onPress={applySortSelection}>
                  <Text style={styles.buttonText}>Apply</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}

       {sidebarOpen ? (
        <Modal
          visible={true}
          animationType="fade"
          transparent={true}
          onRequestClose={() => setSidebarOpen(false)}
        >
          <View style={styles.drawerBackdrop}>
            <SafeAreaView style={styles.drawerPanel}>
              <View style={styles.drawerBrandHeader}>
                <View style={styles.drawerBrandRow}>
                  <Image
                    source={require("./assets/kf_logo.png")}
                    style={styles.drawerLogo}
                    resizeMode="contain"
                  />
                  <View>
                    <Text
                      style={[
                        styles.drawerBrandTitle,
                        KONNECT_SCRIPT_STYLE,
                        brandFontFamily
                          ? { fontFamily: brandFontFamily, fontStyle: "normal" }
                          : null,
                      ]}
                    >
                      Konnect
                    </Text>
                    <Text style={styles.drawerBrandSub}>by Vara Technology</Text>
                  </View>
                </View>
                <TouchableOpacity
                  onPress={async () => {
                    await triggerLightHaptic();
                    setSidebarOpen(false);
                  }}
                >
                  <Ionicons name="close" size={22} color="#64748b" />
                </TouchableOpacity>
              </View>

              <Text style={styles.drawerSectionLabel}>PORTAL MENU</Text>

              <ScrollView style={{ flex: 1, marginTop: 6 }}>
                <TouchableOpacity
                  style={styles.drawerItem}
                  onPress={async () => {
                    await triggerLightHaptic();
                    setSidebarOpen(false);
                    setSelectedContact(null);
                    setEditingContact(null);
                    setAutoScanCard(false);
                  }}
                >
                  <Ionicons name="people-outline" size={18} color="#334155" />
                  <Text style={styles.drawerItemText}>Contacts</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.drawerItem}
                  onPress={async () => {
                    await triggerLightHaptic();
                    setSidebarOpen(false);
                    setBucketOpen(true);
                  }}
                >
                  <Ionicons name="people-outline" size={18} color="#334155" />
                  <Text style={styles.drawerItemText}>
                    Selected Contacts ({bucketContacts.length})
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.drawerItem}
                  onPress={async () => {
                    await triggerLightHaptic();
                    setSidebarOpen(false);
                    setSelectedContact(null);
                    setAutoScanCard(false);
                    setEditingContact({});
                  }}
                >
                  <Ionicons name="person-add-outline" size={18} color="#334155" />
                  <Text style={styles.drawerItemText}>Add Contact</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.drawerItem}
                  onPress={async () => {
                    await triggerLightHaptic();
                    setSidebarOpen(false);
                    setComposeEmailDraft({ to: "", recipients: [], subject: "", body: "" });
                  }}
                >
                  <Ionicons name="mail-outline" size={18} color="#334155" />
                  <Text style={styles.drawerItemText}>Send Email</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.drawerItem}
                  onPress={handleManualSyncPress}
                  disabled={syncingContacts}
                >
                  <Ionicons name="sync-outline" size={18} color="#334155" />
                  <Text style={styles.drawerItemText}>
                    {syncingContacts ? "Syncing Contacts..." : "Sync Contacts"}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.drawerItem}
                  onPress={async () => {
                    await triggerLightHaptic();
                    setSidebarOpen(false);
                    setSyncHistoryOpen(true);
                  }}
                >
                  <Ionicons name="time-outline" size={18} color="#334155" />
                  <Text style={styles.drawerItemText}>Sync Logs ({syncLogs.length})</Text>
                </TouchableOpacity>
              </ScrollView>

              <TouchableOpacity style={styles.drawerLogoutBtn} onPress={handleLogout}>
                <Ionicons name="log-out-outline" size={18} color="#dc2626" />
                <Text style={styles.drawerLogoutText}>Logout</Text>
              </TouchableOpacity>
            </SafeAreaView>

            <TouchableOpacity
              style={{ flex: 1 }}
              activeOpacity={1}
              onPress={async () => {
                await triggerLightHaptic();
                setSidebarOpen(false);
              }}
            />
          </View>
        </Modal>
      ) : null}

      {profileModalOpen ? (
        <Modal
          visible={true}
          animationType="fade"
          transparent={true}
          onRequestClose={() => setProfileModalOpen(false)}
        >
          <View style={styles.pickerBackdrop}>
            <View style={styles.profileModalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>User Profile</Text>
                <TouchableOpacity
                  onPress={async () => {
                    await triggerLightHaptic();
                    setProfileModalOpen(false);
                  }}
                >
                  <Ionicons name="close" size={22} color="#64748b" />
                </TouchableOpacity>
              </View>

              <View style={styles.profileBody}>
                <View style={styles.profileIdentityCard}>
                  <View style={styles.profileBigAvatar}>
                    <Ionicons name="person" size={24} color="#2563eb" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.profileFullName}>
                      {userProfile.full_name || userProfile.username || "User"}
                    </Text>
                    <Text style={styles.profileSubEmail}>
                      {userProfile.email || `@${userProfile.username || "member"}`}
                    </Text>
                  </View>
                </View>

                <Text style={styles.profileSectionCaption}>SCOPE (OWNER)</Text>
                <TouchableOpacity style={styles.standardMenuRow} onPress={openScopeMultiPicker}>
                  <View style={styles.standardRowIconBox}>
                    <Ionicons name="layers-outline" size={18} color="#2563eb" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.standardRowTitle}>Active Owners</Text>
                    <Text style={styles.standardRowValue} numberOfLines={1}>
                      {activeOwnerName}
                    </Text>
                  </View>
                  <Ionicons name="chevron-down" size={18} color="#64748b" />
                </TouchableOpacity>

                <Text style={styles.profileSectionCaption}>ACCOUNT</Text>
                <TouchableOpacity
                  style={styles.standardMenuRow}
                  onPress={async () => {
                    await triggerLightHaptic();
                    setProfileModalOpen(false);
                    setChangePasswordOpen(true);
                  }}
                >
                  <View style={styles.standardRowIconBox}>
                    <Ionicons name="key-outline" size={18} color="#2563eb" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.standardRowTitle}>Change Password</Text>
                    <Text style={styles.standardRowSub}>Update your login credentials</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color="#64748b" />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.standardMenuRow, styles.standardLogoutRow]}
                  onPress={async () => {
                    setProfileModalOpen(false);
                    await handleLogout();
                  }}
                >
                  <View style={[styles.standardRowIconBox, styles.logoutIconBox]}>
                    <Ionicons name="log-out-outline" size={18} color="#dc2626" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.standardLogoutTitle}>Logout</Text>
                    <Text style={styles.standardRowSub}>Sign out of Konnect Mobile</Text>
                  </View>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}

      {filterModalVisible ? (
        <Modal
          visible={true}
          animationType="slide"
          transparent={true}
          onRequestClose={() => setFilterModalVisible(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Filter Criteria</Text>
                <TouchableOpacity
                  onPress={async () => {
                    await triggerLightHaptic();
                    setFilterModalVisible(false);
                  }}
                >
                  <Ionicons name="close" size={22} color="#64748b" />
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                {draftRows.map((row, rowIndex) => {
                  const meta = getFieldMeta(row.field);
                  const cond = getConditionMeta(row.operator);
                  const valueLabel =
                    row.selectedValues && row.selectedValues.length > 0
                      ? row.selectedValues.join(", ")
                      : `Select ${meta.label}...`;

                  return (
                    <View key={row.id} style={styles.criteriaRowCard}>
                      <View style={styles.criteriaRowTop}>
                        <Text style={styles.rowBadge}>Rule #{rowIndex + 1}</Text>
                        {draftRows.length > 1 ? (
                          <TouchableOpacity
                            onPress={async () => {
                              await triggerLightHaptic();
                              setDraftRows((prev) => prev.filter((item) => item.id !== row.id));
                            }}
                          >
                            <Text style={styles.removeRowText}>Remove</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>

                      <Text style={styles.fieldCaption}>Field</Text>
                      <TouchableOpacity
                        style={styles.dropdownBox}
                        onPress={() => openFieldPicker(row)}
                      >
                        <Text style={styles.dropdownBoxText}>{meta.label}</Text>
                        <Ionicons name="chevron-down" size={16} color="#475569" />
                      </TouchableOpacity>

                      <Text style={styles.fieldCaption}>Condition</Text>
                      <TouchableOpacity
                        style={styles.dropdownBox}
                        onPress={() => openOperatorPicker(row)}
                      >
                        <Text style={styles.dropdownBoxText}>{cond.label}</Text>
                        <Ionicons name="chevron-down" size={16} color="#475569" />
                      </TouchableOpacity>

                      {cond.needsValue ? (
                        <>
                          <Text style={styles.fieldCaption}>
                            Value ({cond.multiple ? "Multi-select" : "Single-select"})
                          </Text>
                          <TouchableOpacity
                            style={[
                              styles.dropdownBox,
                              row.selectedValues?.length > 0 && styles.dropdownBoxSelected,
                            ]}
                            onPress={() => openValuePicker(row)}
                          >
                            <Text
                              style={[
                                styles.dropdownBoxText,
                                !row.selectedValues?.length && styles.placeholderText,
                              ]}
                              numberOfLines={2}
                            >
                              {valueLabel}
                            </Text>
                            <Ionicons name="chevron-down" size={16} color="#475569" />
                          </TouchableOpacity>
                        </>
                      ) : null}
                    </View>
                  );
                })}

                <TouchableOpacity
                  style={styles.addMoreBtn}
                  onPress={async () => {
                    await triggerLightHaptic();
                    setDraftRows((prev) => [...prev, createEmptyDraftRow("groups")]);
                  }}
                >
                  <Text style={styles.addMoreText}>+ Add More</Text>
                </TouchableOpacity>
              </ScrollView>

              <View style={styles.modalFooter}>
                <TouchableOpacity style={styles.resetModalBtn} onPress={clearAllCriteria}>
                  <Text style={styles.resetModalText}>Reset</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.applyModalBtn} onPress={applyModalFilters}>
                  <Text style={styles.buttonText}>Apply Filters</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}

      {pickerState.visible ? (
        <Modal
          visible={true}
          animationType="fade"
          transparent={true}
          onRequestClose={() => setPickerState((prev) => ({ ...prev, visible: false }))}
        >
          <View style={styles.pickerBackdrop}>
            <View style={styles.pickerCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{pickerState.title}</Text>
                <TouchableOpacity
                  onPress={async () => {
                    await triggerLightHaptic();
                    setPickerState((prev) => ({ ...prev, visible: false }));
                  }}
                >
                  <Ionicons name="close" size={22} color="#64748b" />
                </TouchableOpacity>
              </View>

              <View style={{ padding: 12, paddingBottom: 6 }}>
                <TextInput
                  style={styles.modalTextInput}
                  placeholder="Type to search dropdown..."
                  value={pickerState.query}
                  onChangeText={(q) => setPickerState((prev) => ({ ...prev, query: q }))}
                  autoFocus
                />
                {pickerState.allowCustomText && pickerState.query.trim().length > 0 ? (
                  <TouchableOpacity
                    style={styles.customValueBtn}
                    onPress={applyCustomTypedValue}
                  >
                    <Text style={styles.customValueBtnText}>
                      Use typed value: "{pickerState.query.trim()}"
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <FlatList
                data={filteredPickerOptions}
                keyExtractor={(item, idx) => `${idx}_${String(item)}`}
                style={{ maxHeight: 320, paddingHorizontal: 12 }}
                renderItem={({ item }) => {
                  const isChecked = pickerState.selected.includes(item);
                  return (
                    <TouchableOpacity
                      style={[styles.optionRow, isChecked && styles.optionRowSelected]}
                      onPress={() => {
                        if (pickerState.multiple) {
                          void handleToggleMultiValue(item);
                        } else {
                          void handlePickSingleOption(item);
                        }
                      }}
                    >
                      <Text
                        style={[
                          styles.optionRowText,
                          isChecked && styles.optionRowTextSelected,
                        ]}
                      >
                        {item}
                      </Text>
                      {pickerState.multiple && isChecked ? (
                        <Ionicons name="checkmark" size={16} color="#2563eb" />
                      ) : null}
                    </TouchableOpacity>
                  );
                }}
                ListEmptyComponent={
                  <Text style={styles.emptyOptionText}>No matching options</Text>
                }
              />

              {pickerState.multiple ? (
                <View style={styles.modalFooter}>
                  <TouchableOpacity
                    style={styles.resetModalBtn}
                    onPress={async () => {
                      await triggerLightHaptic();
                      setPickerState((prev) => ({ ...prev, selected: [] }));
                    }}
                  >
                    <Text style={styles.resetModalText}>
                      {pickerState.mode === "scope" ? "All Owners" : "Clear"}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.applyModalBtn}
                    onPress={confirmMultiValuePicker}
                  >
                    <Text style={styles.buttonText}>
                      {pickerState.mode === "scope" && pickerState.selected.length === 0
                        ? "Apply (All Owners)"
                        : `Done (${pickerState.selected.length})`}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          </View>
        </Modal>
      ) : null}

      <View style={[styles.bottomNav]}>
        <TouchableOpacity
          style={[styles.navItem, styles.navItemActive]}
          onPress={async () => {
            await triggerLightHaptic();
            setSelectedContact(null);
            setEditingContact(null);
            setAutoScanCard(false);
          }}
        >
          <Ionicons name="people-outline" size={19} color="#1d4ed8" />
          <Text style={[styles.navLabel, styles.navLabelActive]}>Contacts</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={async () => {
            await triggerLightHaptic();
            setSelectedContact(null);
            setAutoScanCard(true);
            setEditingContact({});
          }}
        >
          <Ionicons name="camera-outline" size={19} color="#475569" />
          <Text style={styles.navLabel}>Scan Card</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={async () => {
            await triggerLightHaptic();
            setSelectedContact(null);
            setAutoScanCard(false);
            setEditingContact({});
          }}
        >
          <Ionicons name="add-outline" size={20} color="#475569" />
          <Text style={styles.navLabel}>Add Contact</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    MySoul: require("./assets/fonts/MySoul-Regular.ttf"),
  });

  return (
    <SafeAreaProvider>
      <CMSMobileApp fontsLoaded={fontsLoaded} />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f5f7fa", paddingHorizontal: 16 },
  noticeToast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 8,
  },
  noticeToastSuccess: {
    backgroundColor: "#f0fdf4",
    borderColor: "#bbf7d0",
  },
  noticeToastError: {
    backgroundColor: "#fef2f2",
    borderColor: "#fecaca",
  },
  noticeToastText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: "#1e3a8a",
  },
  noticeToastTextSuccess: {
    color: "#166534",
  },
  noticeToastTextError: {
    color: "#991b1b",
  },
  headerBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 10,
    gap: 8,
  },
  menuBtn: {
    backgroundColor: "#f1f5f9",
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  weatherLocationPill: {
    flex: 1,
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  headerKIcon: {
    width: 26,
    height: 26,
    borderRadius: 6,
  },
  weatherText: {
    padding: 5,
    textAlign: "center",
    fontSize: 11,
    fontWeight: "600",
    color: "#334155",
  },
  profileAvatarBtn: { padding: 2 },
  avatarCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#dbeafe",
    borderWidth: 1.5,
    borderColor: "#2563eb",
    alignItems: "center",
    justifyContent: "center",
  },
  topBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    paddingRight: 4,
  },
  totalContactsBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#dbeafe",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
  },
  totalContactsBadgeText: { fontSize: 12.5, fontWeight: "700", color: "#1e40af" },
  topRoundBucketBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#6077db",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#1e3a8a",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  topRoundCountBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#dc2626",
    borderWidth: 1.5,
    borderColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  topRoundCountText: {
    color: "#ffffff",
    fontSize: 9.5,
    fontWeight: "800",
  },
  buttonText: { color: "#fff", fontWeight: "600", fontSize: 14 },
  error: { color: "#dc2626", marginTop: 8, marginBottom: 6 },
  searchRow: { flexDirection: "row", gap: 6, alignItems: "center" },
  searchInputWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 8,
    paddingHorizontal: 11,
    height: 44,
    gap: 6,
  },
  searchInputField: {
    flex: 1,
    fontSize: 14,
    color: "#0f172a",
    height: "100%",
  },
  searchIconBtn: {
    width: 42,
    height: 44,
    backgroundColor: "#2563eb",
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  iconActionBtn: {
    width: 42,
    height: 44,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  iconActionBtnActive: {
    backgroundColor: "#eff6ff",
    borderColor: "#2563eb",
  },
  miniBadge: {
    position: "absolute",
    top: -5,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#2563eb",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  miniBadgeText: {
    color: "#ffffff",
    fontSize: 9.5,
    fontWeight: "800",
  },
  confirmBoxCard: {
    backgroundColor: "#ffffff",
    borderRadius: 14,
    padding: 20,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  confirmIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "#eff6ff",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  confirmTitle: {
    fontSize: 16.5,
    fontWeight: "700",
    color: "#0f172a",
    marginBottom: 6,
  },
  confirmDesc: {
    fontSize: 13.5,
    color: "#475569",
    textAlign: "center",
    marginBottom: 18,
  },
  confirmBtnRow: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
  },
  confirmCancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    alignItems: "center",
    backgroundColor: "#f8fafc",
  },
  confirmCancelText: { fontSize: 13.5, fontWeight: "600", color: "#334155" },
  confirmOkBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 8,
    alignItems: "center",
    backgroundColor: "#2563eb",
  },
  confirmOkText: { fontSize: 13.5, fontWeight: "700", color: "#ffffff" },
  sortModalCard: {
    backgroundColor: "#ffffff",
    borderRadius: 14,
    overflow: "hidden",
  },
  sortModalBody: {
    padding: 16,
  },
  sortPillsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 4,
  },
  sortPillChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    backgroundColor: "#f8fafc",
  },
  sortPillChipActive: {
    backgroundColor: "#eff6ff",
    borderColor: "#2563eb",
  },
  sortPillText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#334155",
  },
  sortPillTextActive: {
    fontWeight: "700",
    color: "#1d4ed8",
  },
  sortDirRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
  sortDirBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 11,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    backgroundColor: "#f8fafc",
  },
  sortDirBtnActive: {
    backgroundColor: "#2563eb",
    borderColor: "#2563eb",
  },
  sortDirText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#334155",
  },
  sortDirTextActive: {
    color: "#ffffff",
  },
  activePillsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    marginTop: 10,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 16,
    paddingVertical: 5,
    paddingHorizontal: 10,
    maxWidth: "100%",
    gap: 6,
  },
  pillText: { fontSize: 12, color: "#334155", flexShrink: 1 },
  pillBold: { fontWeight: "700", color: "#0f172a" },
  pillValue: { fontWeight: "600", color: "#1d4ed8" },
  clearAllLink: { fontSize: 12, fontWeight: "700", color: "#dc2626", marginLeft: 4 },
  selectAllBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 8,
    marginBottom: 4,
  },
  selectAllTouch: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  selectionRightGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  clearSelectionXBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxBox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: "#94a3b8",
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxBoxChecked: {
    borderColor: "#2563eb",
    backgroundColor: "#2563eb",
  },
  selectAllLabel: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#1e3a8a",
  },
  selectedSummaryLink: {
    fontSize: 12,
    fontWeight: "700",
    color: "#1d4ed8",
  },
  card: {
    backgroundColor: "#fff",
    padding: 12,
    borderRadius: 8,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#e5e7eb",
  },
  cardSelected: {
    backgroundColor: "#eff6ff",
    borderColor: "#2563eb",
  },
  cardRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  name: { fontSize: 16, fontWeight: "700", color: "#111827" },
  sub: { fontSize: 13, color: "#4b5563", marginTop: 2 },
  detail: { fontSize: 13, color: "#374151", marginTop: 4 },
  paginationBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 4,
    gap: 6,
  },
  pageBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
  },
  pageBtnDisabled: { backgroundColor: "#f8fafc", borderColor: "#e2e8f0" },
  pageBtnText: { fontSize: 12, fontWeight: "700", color: "#1d4ed8" },
  pageBtnTextDisabled: { color: "#94a3b8" },
  pageInfoText: { fontSize: 11.5, fontWeight: "600", color: "#475569", flexShrink: 1, textAlign: "center" },
  detailTopBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 },
  backBtnText: { color: "#2563eb", fontSize: 15, fontWeight: "600" },
  detailActionGroup: { flexDirection: "row", alignItems: "center", gap: 8 },
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#f0fdfa",
    borderWidth: 1,
    borderColor: "#99f6e4",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
  },
  shareBtnText: { color: "#0f766e", fontSize: 13, fontWeight: "700" },
  editBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 6,
  },
  editBtnText: { color: "#1d4ed8", fontSize: 13, fontWeight: "700" },
  detailHeaderCard: {
    backgroundColor: "#fff",
    padding: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    marginBottom: 12,
  },
  detailName: { fontSize: 20, fontWeight: "700", color: "#111827" },
  companyHighlight: { fontSize: 14, fontWeight: "600", color: "#2563eb", marginTop: 4 },
  metaTagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  metaChip: {
    fontSize: 11,
    fontWeight: "600",
    color: "#334155",
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  bottomOwnerCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#fff",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    marginBottom: 12,
  },
  bottomOwnerLabel: {
    fontSize: 12,
    fontWeight: "600",
    textTransform: "uppercase",
    color: "#6b7280",
  },
  bottomOwnerValue: {
    fontSize: 13,
    fontWeight: "500",
    color: "#374151",
  },
  sectionCard: {
    backgroundColor: "#fff",
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    color: "#6b7280",
    marginBottom: 8,
  },
  actionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
  },
  btnPair: { flexDirection: "row", alignItems: "center", gap: 8 },
  smallActionBtn: {
    backgroundColor: "#eff6ff",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  smallCopyBtn: {
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  badgeLabel: { fontSize: 11, fontWeight: "600", color: "#6b7280" },
  actionValue: { fontSize: 14, color: "#111827", marginTop: 2 },
  linkHint: { fontSize: 12, fontWeight: "700", color: "#2563eb" },
  copyHint: { fontSize: 12, fontWeight: "700", color: "#475569" },
  drawerBackdrop: { flex: 1, flexDirection: "row", backgroundColor: "rgba(15, 23, 42, 0.5)" },
  drawerPanel: {
    width: "76%",
    maxWidth: 300,
    backgroundColor: "#fff",
    paddingHorizontal: 16,
  },
  drawerBrandHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  drawerBrandRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  drawerLogo: { width: 42, height: 42, borderRadius: 8 },
  drawerBrandTitle: { fontSize: 24 },
  drawerBrandSub: { fontSize: 11, color: "#64748b" },
  drawerSectionLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: "#94a3b8",
    letterSpacing: 0.8,
    marginTop: 14,
    marginBottom: 4,
    paddingHorizontal: 4,
  },
  drawerItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginBottom: 6,
    backgroundColor: "#f8fafc",
  },
  drawerItemText: { fontSize: 14, fontWeight: "600", color: "#1e293b" },
  drawerLogoutBtn: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
  },
  drawerLogoutText: { color: "#dc2626", fontWeight: "700", fontSize: 14 },
  profileModalCard: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  profileBody: { padding: 16 },
  profileIdentityCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    padding: 12,
  },
  profileBigAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#dbeafe",
    borderWidth: 1.5,
    borderColor: "#93c5fd",
    alignItems: "center",
    justifyContent: "center",
  },
  profileFullName: { fontSize: 15.5, fontWeight: "700", color: "#0f172a" },
  profileSubEmail: { fontSize: 12.5, color: "#64748b", marginTop: 2 },
  profileSectionCaption: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748b",
    letterSpacing: 0.6,
    marginTop: 14,
    marginBottom: 6,
  },
  standardMenuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 8,
  },
  standardRowIconBox: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: "#eff6ff",
    alignItems: "center",
    justifyContent: "center",
  },
  standardRowTitle: { fontSize: 13.5, fontWeight: "700", color: "#0f172a" },
  standardRowValue: { fontSize: 12.5, fontWeight: "600", color: "#2563eb", marginTop: 1 },
  standardRowSub: { fontSize: 11.5, color: "#64748b", marginTop: 1 },
  standardLogoutRow: { backgroundColor: "#fef2f2", borderColor: "#fecaca", marginBottom: 0 },
  logoutIconBox: { backgroundColor: "#fee2e2" },
  standardLogoutTitle: { fontSize: 13.5, fontWeight: "700", color: "#dc2626" },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.5)", justifyContent: "flex-end" },
  modalCard: {
    backgroundColor: "#f8fafc",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: "88%",
    paddingTop: 14,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  modalTitle: { fontSize: 17, fontWeight: "700", color: "#0f172a" },
  modalBody: { paddingHorizontal: 16, paddingTop: 12 },
  criteriaRowCard: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  criteriaRowTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  rowBadge: { fontSize: 12, fontWeight: "700", color: "#2563eb" },
  removeRowText: { fontSize: 12, fontWeight: "700", color: "#dc2626" },
  fieldCaption: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748b",
    textTransform: "uppercase",
    marginTop: 6,
    marginBottom: 4,
  },
  dropdownBox: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  dropdownBoxSelected: { backgroundColor: "#eff6ff", borderColor: "#93c5fd" },
  dropdownBoxText: { fontSize: 13, fontWeight: "600", color: "#0f172a", flex: 1 },
  placeholderText: { color: "#64748b", fontWeight: "500" },
  modalTextInput: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
    color: "#0f172a",
  },
  customValueBtn: {
    marginTop: 8,
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#93c5fd",
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  customValueBtnText: { fontSize: 12, fontWeight: "700", color: "#1d4ed8" },
  pickerBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    justifyContent: "center",
    padding: 16,
  },
  pickerCard: { backgroundColor: "#fff", borderRadius: 14, maxHeight: "80%", overflow: "hidden" },
  optionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  optionRowSelected: { backgroundColor: "#eff6ff" },
  optionRowText: { fontSize: 13, color: "#1e293b", flex: 1 },
  optionRowTextSelected: { fontWeight: "700", color: "#1d4ed8" },
  emptyOptionText: { textAlign: "center", paddingVertical: 20, color: "#64748b", fontSize: 13 },
  addMoreBtn: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "#2563eb",
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: "center",
    marginBottom: 16,
    backgroundColor: "#eff6ff",
  },
  addMoreText: { color: "#1d4ed8", fontWeight: "700", fontSize: 13 },
  modalFooter: {
    flexDirection: "row",
    gap: 10,
    padding: 14,
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
  },
  resetModalBtn: {
    paddingVertical: 13,
    paddingHorizontal: 18,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    alignItems: "center",
  },
  resetModalText: { fontWeight: "700", color: "#334155", fontSize: 14 },
  applyModalBtn: {
    flex: 1,
    backgroundColor: "#2563eb",
    paddingVertical: 13,
    borderRadius: 8,
    alignItems: "center",
  },
  bottomNav: {
    flexDirection: "row",
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
    paddingBottom: 6,
    marginHorizontal: -16,
    paddingHorizontal: 12,
  },
  navItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 3,
    borderRadius: 6,
  },
  navItemActive: { backgroundColor: "#eff6ff" },
  navLabel: { fontSize: 11, fontWeight: "600", color: "#475569", marginTop: 2 },
  navLabelActive: { color: "#1d4ed8", fontWeight: "700" },
  groupTagBlock: {
    gap: 6,
  },
  groupTagHeading: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#475569",
  },
  groupChip: {
    alignSelf: "flex-start",
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    color: "#1d4ed8",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: "hidden",
  },
  tagChip: {
    alignSelf: "flex-start",
    backgroundColor: "#fdf2f8",
    borderWidth: 1,
    borderColor: "#fbcfe8",
    color: "#be185d",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: "hidden",
  },
  cardNameRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  cardSourceTag: {
    fontSize: 9.5,
    fontWeight: "500",
    color: "#64748b",
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 999,
  },
  sourceChip: {
    backgroundColor: "#f1f5f9",
    color: "#475569",
  },
});
