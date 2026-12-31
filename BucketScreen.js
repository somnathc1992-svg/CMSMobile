import React, { useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Platform,
  Share,
  StatusBar,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { File, Paths } from "expo-file-system";
import * as FileSystemLegacy from "expo-file-system/legacy";
import { apiRequest } from "./api";
import { triggerLightHaptic, triggerSuccessHaptic, triggerErrorHaptic } from "./haptics";
import {
  requestLocalNotificationPermission,
  notifyDownloadProgress,
  notifyDownloadComplete,
  dismissDownloadNotification,
} from "./notifications";

function decodeBase64ToBytes(base64Str) {
  const clean = String(base64Str || "").replace(/\s+/g, "");
  if (typeof globalThis.atob === "function") {
    const binary = globalThis.atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const lookup = new Uint8Array(256);
  for (let i = 0; i < chars.length; i += 1) {
    lookup[chars.charCodeAt(i)] = i;
  }

  let bufferLength = (clean.length * 3) / 4;
  if (clean.endsWith("==")) bufferLength -= 2;
  else if (clean.endsWith("=")) bufferLength -= 1;

  const bytes = new Uint8Array(bufferLength);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const encoded1 = lookup[clean.charCodeAt(i)];
    const encoded2 = lookup[clean.charCodeAt(i + 1)];
    const encoded3 = lookup[clean.charCodeAt(i + 2)];
    const encoded4 = lookup[clean.charCodeAt(i + 3)];

    bytes[p++] = (encoded1 << 2) | (encoded2 >> 4);
    if (clean[i + 2] !== "=") {
      bytes[p++] = ((encoded2 & 15) << 4) | (encoded3 >> 2);
    }
    if (clean[i + 3] !== "=") {
      bytes[p++] = ((encoded3 & 3) << 6) | encoded4;
    }
  }
  return bytes;
}

function formatAddressParts(addr) {
  if (!addr || typeof addr !== "object") return "";
  return [
    addr.line1 || addr.address_line_1,
    addr.line2 || addr.address_line_2,
    addr.city || addr.city_name,
    addr.state || addr.state_name,
    addr.country || addr.country_name,
    addr.pincode || addr.pin_code,
  ]
    .map((p) => String(p || "").trim())
    .filter(Boolean)
    .join(", ");
}

function formatSingleContactBlock(contact) {
  if (!contact) return "";
  const lines = [];
  const pushUnique = (line) => {
    if (line && !lines.includes(line)) {
      lines.push(line);
    }
  };

  pushUnique(contact.full_name || "Contact");
  if (contact.designation) pushUnique(`Designation: ${contact.designation}`);
  if (contact.company) pushUnique(`Company: ${contact.company}`);
  if (contact.department) pushUnique(`Department: ${contact.department}`);
  if (contact.phone) pushUnique(`Mobile: ${contact.phone}`);
  if (contact.email) pushUnique(`Email: ${contact.email}`);

  if (Array.isArray(contact.phones)) {
    contact.phones.forEach((p) => {
      if (p?.value) pushUnique(`${p.type || "Phone"}: ${p.value}`);
    });
  }

  if (Array.isArray(contact.emails)) {
    contact.emails.forEach((e) => {
      if (e?.email) pushUnique(`${e.type || "Email"}: ${e.email}`);
    });
  }

  if (Array.isArray(contact.company_addresses)) {
    contact.company_addresses.forEach((a) => {
      const formatted = formatAddressParts(a);
      if (formatted) pushUnique(`Company Address: ${formatted}`);
    });
  }

  if (Array.isArray(contact.residence_addresses)) {
    contact.residence_addresses.forEach((a) => {
      const formatted = formatAddressParts(a);
      if (formatted) pushUnique(`Residence Address: ${formatted}`);
    });
  }

  if (contact.website) pushUnique(`Website: ${contact.website}`);
  return lines.join("\n");
}

function formatMultipleContactsShareMessage(list) {
  return (Array.isArray(list) ? list : [])
    .map(formatSingleContactBlock)
    .filter(Boolean)
    .join("\n────────────────────────\n");
}

export default function BucketScreen({
  selectedContacts,
  onRemoveContact,
  onClearAll,
  onBack,
  onOpenEmailWithContacts,
  onLogout,
}) {
  const insets = useSafeAreaInsets();
  const bottomInsetPadding = Math.max(insets.bottom, 6);

  const [exportingType, setExportingType] = useState(null);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [downloadBanner, setDownloadBanner] = useState(null);

  const contactIds = selectedContacts.map((c) => c.id);

  const resolveDetailedContacts = async (items) => {
    const detailedList = [];
    for (const item of items) {
      if (!item?.id) {
        detailedList.push(item);
        continue;
      }
      try {
        const res = await apiRequest(`/api/contacts/${item.id}/`, {}, onLogout);
        if (res.ok) {
          const fullData = await res.json();
          detailedList.push({ ...item, ...fullData });
        } else {
          detailedList.push(item);
        }
      } catch {
        detailedList.push(item);
      }
    }
    return detailedList;
  };

  const saveFileToDeviceStorage = async ({ base64, filename, mimeType }) => {
    const cleanBase64 = String(base64 || "").replace(/\s+/g, "");

    if (Platform.OS === "android") {
      const saf = FileSystemLegacy.StorageAccessFramework;
      const initialDownloadUri =
        saf && typeof saf.getUriForDirectoryInRoot === "function"
          ? saf.getUriForDirectoryInRoot("Download")
          : undefined;

      const permission = await saf.requestDirectoryPermissionsAsync(initialDownloadUri);
      if (!permission.granted) {
        throw new Error("Storage permission was not granted to save to Download folder.");
      }

      const baseName = filename.replace(/\.[^/.]+$/, "");
      const createdUri = await saf.createFileAsync(
        permission.directoryUri,
        baseName,
        mimeType
      );

      await FileSystemLegacy.writeAsStringAsync(createdUri, cleanBase64, {
        encoding: FileSystemLegacy.EncodingType.Base64,
      });

      const locationMsg = `Downloaded ${filename} to Download folder.`;
      setDownloadBanner({ type: "success", text: locationMsg });
      await notifyDownloadComplete({
        filename,
        uri: createdUri,
        mimeType,
      });
      await triggerSuccessHaptic();
      return;
    }

    const targetFile = new File(Paths.document, filename);
    if (targetFile.exists) {
      targetFile.delete();
    }
    targetFile.create({ intermediates: true, overwrite: true });
    targetFile.write(decodeBase64ToBytes(cleanBase64));

    const locationMsg = `Downloaded ${filename} to Files app.`;
    setDownloadBanner({ type: "success", text: locationMsg });
    await notifyDownloadComplete({
      filename,
      uri: targetFile.uri,
      mimeType,
    });
    await triggerSuccessHaptic();
  };

  const handleExportRegisteredPdf = async () => {
    if (!contactIds.length) {
      await triggerErrorHaptic();
      Alert.alert("Empty Bucket", "Please select at least one contact first.");
      return;
    }

    const filename = "Registered_Report.pdf";
    await triggerLightHaptic();
    await requestLocalNotificationPermission();
    setExportingType("pdf");
    setDownloadBanner({
      type: "downloading",
      text: `Downloading ${filename}...`,
    });
    await notifyDownloadProgress(filename);

    try {
      const res = await apiRequest(
        "/api/contacts/bucket/export-pdf/",
        {
          method: "POST",
          body: JSON.stringify({
            contact_ids: contactIds,
            heading: "Registered Report",
          }),
        },
        onLogout
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.base64) {
        setDownloadBanner(null);
        await dismissDownloadNotification();
        await triggerErrorHaptic();
        Alert.alert("Download Failed", data.error || "Could not create PDF.");
        return;
      }

      await saveFileToDeviceStorage({
        base64: data.base64,
        filename: data.filename || filename,
        mimeType: "application/pdf",
      });
    } catch (err) {
      setDownloadBanner(null);
      await dismissDownloadNotification();
      await triggerErrorHaptic();
      Alert.alert("Download Failed", err?.message || "Unable to download PDF.");
    } finally {
      setExportingType(null);
    }
  };

  const handleExportExcel = async () => {
    if (!contactIds.length) {
      await triggerErrorHaptic();
      Alert.alert("Empty Bucket", "Please select at least one contact first.");
      return;
    }

    const filename = "Contacts_Export.xlsx";
    await triggerLightHaptic();
    await requestLocalNotificationPermission();
    setExportingType("excel");
    setDownloadBanner({
      type: "downloading",
      text: `Downloading ${filename}...`,
    });
    await notifyDownloadProgress(filename);

    try {
      const res = await apiRequest(
        "/api/contacts/bucket/export-excel/",
        {
          method: "POST",
          body: JSON.stringify({
            contact_ids: contactIds,
          }),
        },
        onLogout
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.base64) {
        setDownloadBanner(null);
        await dismissDownloadNotification();
        await triggerErrorHaptic();
        Alert.alert("Download Failed", data.error || "Could not create Excel file.");
        return;
      }

      await saveFileToDeviceStorage({
        base64: data.base64,
        filename: data.filename || filename,
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
    } catch (err) {
      setDownloadBanner(null);
      await dismissDownloadNotification();
      await triggerErrorHaptic();
      Alert.alert("Download Failed", err?.message || "Unable to download Excel.");
    } finally {
      setExportingType(null);
    }
  };

  const handleSendEmailAction = async () => {
    if (!selectedContacts.length) {
      await triggerErrorHaptic();
      Alert.alert("Empty Bucket", "Please select at least one contact first.");
      return;
    }

    await triggerLightHaptic();
    const recipients = selectedContacts
      .filter((c) => c.email && String(c.email).trim())
      .map((c) => ({
        name: c.full_name || "",
        email: String(c.email).trim(),
      }));

    if (!recipients.length) {
      await triggerErrorHaptic();
      Alert.alert(
        "No Email Addresses",
        "None of the selected contacts have an email address."
      );
      return;
    }

    if (typeof onOpenEmailWithContacts === "function") {
      onOpenEmailWithContacts(recipients);
    }
  };

  const handleShareSelectedContacts = async () => {
    if (!selectedContacts.length || sharingBusy) {
      if (!selectedContacts.length) {
        await triggerErrorHaptic();
        Alert.alert("Empty Bucket", "Please select at least one contact first.");
      }
      return;
    }

    await triggerLightHaptic();
    setSharingBusy(true);
    let shareBody = "";
    try {
      const fullContacts = await resolveDetailedContacts(selectedContacts);
      shareBody = formatMultipleContactsShareMessage(fullContacts);
    } catch {
      shareBody = formatMultipleContactsShareMessage(selectedContacts);
    } finally {
      setSharingBusy(false);
    }

    Alert.alert(
      "Share Contacts",
      `Choose how to share ${selectedContacts.length} selected contact(s):`,
      [
        {
          text: "Share via Konnect APP",
          onPress: () => {
            if (typeof onOpenEmailWithContacts === "function") {
              onOpenEmailWithContacts([], {
                subject: `Shared Contacts (${selectedContacts.length})`,
                body: shareBody,
              });
            }
          },
        },
        {
          text: "Share via mobile app",
          onPress: async () => {
            try {
              await Share.share({
                message: shareBody,
                title: "Shared Contacts",
              });
            } catch {
              await triggerErrorHaptic();
              Alert.alert("Share Failed", "Unable to open mobile share menu.");
            }
          },
        },
        { text: "Cancel", style: "cancel" },
      ]
    );
  };

  const handleConfirmClear = async () => {
    if (!selectedContacts.length) return;
    await triggerLightHaptic();
    Alert.alert(
      "Clear Bucket",
      `Remove all ${selectedContacts.length} selected contact(s)?`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Clear", style: "destructive", onPress: onClearAll },
      ]
    );
  };

  const isBusy = exportingType !== null || sharingBusy;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.backBtn} onPress={onBack}>
          <Ionicons name="arrow-back" size={20} color="#334155" />
          <Text style={styles.backBtnText}>Back</Text>
        </TouchableOpacity>

        <View style={styles.headerTitleWrap}>
          <Ionicons name="people-outline" size={18} color="#334155" />
          <Text style={styles.headerTitle}>Selected ({selectedContacts.length})</Text>
        </View>

        <TouchableOpacity
          style={[styles.clearBtn, !selectedContacts.length && styles.disabledBtn]}
          onPress={handleConfirmClear}
          disabled={!selectedContacts.length}
        >
          <Ionicons
            name="trash-outline"
            size={16}
            color={selectedContacts.length ? "#334155" : "#94a3b8"}
          />
          <Text
            style={[styles.clearBtnText, !selectedContacts.length && styles.disabledText]}
          >
            Clear
          </Text>
        </TouchableOpacity>
      </View>

      {downloadBanner ? (
        <View
          style={[
            styles.statusBanner,
            downloadBanner.type === "success"
              ? styles.statusBannerSuccess
              : styles.statusBannerDownloading,
          ]}
        >
          {downloadBanner.type === "downloading" ? (
            <ActivityIndicator size="small" color="#334155" />
          ) : (
            <Ionicons name="checkmark-circle" size={18} color="#15803d" />
          )}
          <Text
            style={[
              styles.statusBannerText,
              downloadBanner.type === "success"
                ? styles.statusBannerTextSuccess
                : styles.statusBannerTextDownloading,
            ]}
            numberOfLines={2}
          >
            {downloadBanner.text}
          </Text>
        </View>
      ) : null}

      <View style={styles.actionsCard}>
        <TouchableOpacity
          style={styles.actionTile}
          onPress={handleExportRegisteredPdf}
          disabled={isBusy || !selectedContacts.length}
        >
          {exportingType === "pdf" ? (
            <ActivityIndicator size="small" color="#334155" />
          ) : (
            <Ionicons name="document-text-outline" size={20} color="#334155" />
          )}
          <Text style={styles.actionTileText}>PDF</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionTile}
          onPress={handleExportExcel}
          disabled={isBusy || !selectedContacts.length}
        >
          {exportingType === "excel" ? (
            <ActivityIndicator size="small" color="#334155" />
          ) : (
            <Ionicons name="grid-outline" size={20} color="#334155" />
          )}
          <Text style={styles.actionTileText}>Excel</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionTile}
          onPress={handleSendEmailAction}
          disabled={isBusy || !selectedContacts.length}
        >
          <Ionicons name="mail-outline" size={20} color="#334155" />
          <Text style={styles.actionTileText}>Email</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionTile}
          onPress={handleShareSelectedContacts}
          disabled={isBusy || !selectedContacts.length}
        >
          {sharingBusy ? (
            <ActivityIndicator size="small" color="#334155" />
          ) : (
            <Ionicons name="share-social-outline" size={20} color="#334155" />
          )}
          <Text style={styles.actionTileText}>Share</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={selectedContacts}
        keyExtractor={(item) => String(item.id)}
        style={{ flex: 1, marginTop: 10 }}
        contentContainerStyle={{ paddingBottom: bottomInsetPadding }}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="people-outline" size={40} color="#94a3b8" />
            <Text style={styles.emptyTitle}>No contacts selected</Text>
            <Text style={styles.emptySub}>
              Press and hold a contact to select it for export or email.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.cardRow}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={styles.name}>{item.full_name}</Text>
                {item.designation || item.company ? (
                  <Text style={styles.sub}>
                    {[item.designation, item.company].filter(Boolean).join(" • ")}
                  </Text>
                ) : null}
                {item.phone ? <Text style={styles.detail}>📞 {item.phone}</Text> : null}
                {item.email ? <Text style={styles.detail}>✉️ {item.email}</Text> : null}
              </View>

              <TouchableOpacity
                style={styles.removeChip}
                onPress={() => onRemoveContact(item.id)}
              >
                <Ionicons name="close" size={16} color="#475569" />
              </TouchableOpacity>
            </View>
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f5f7fa",
    paddingHorizontal: 16,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  backBtnText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#334155",
  },
  headerTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#0f172a",
  },
  clearBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  clearBtnText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#334155",
  },
  disabledBtn: {
    backgroundColor: "#f1f5f9",
    borderColor: "#e2e8f0",
  },
  disabledText: {
    color: "#94a3b8",
  },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 10,
  },
  statusBannerDownloading: {
    backgroundColor: "#f8fafc",
    borderColor: "#cbd5e1",
  },
  statusBannerSuccess: {
    backgroundColor: "#f0fdf4",
    borderColor: "#bbf7d0",
  },
  statusBannerText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "600",
  },
  statusBannerTextDownloading: {
    color: "#334155",
  },
  statusBannerTextSuccess: {
    color: "#15803d",
  },
  actionsCard: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    padding: 10,
  },
  actionTile: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  actionTileText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#334155",
    textAlign: "center",
  },
  card: {
    backgroundColor: "#ffffff",
    padding: 12,
    borderRadius: 8,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#e5e7eb",
  },
  cardRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  name: {
    fontSize: 16,
    fontWeight: "700",
    color: "#111827",
  },
  sub: {
    fontSize: 13,
    color: "#4b5563",
    marginTop: 2,
  },
  detail: {
    fontSize: 13,
    color: "#374151",
    marginTop: 4,
  },
  removeChip: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: "#f1f5f9",
  },
  emptyBox: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 64,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#334155",
  },
  emptySub: {
    fontSize: 13,
    color: "#64748b",
    textAlign: "center",
  },
});
