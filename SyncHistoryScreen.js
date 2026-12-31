import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  Alert,
  StatusBar,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { apiRequest } from "./api";
import {
  triggerLightHaptic,
  triggerSuccessHaptic,
  triggerErrorHaptic,
} from "./haptics";

export default function SyncHistoryScreen({
  syncLogs = [],
  onUndoSuccess,
  onBack,
  onLogout,
  onNotify,
}) {
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, 12);
  const [undoingId, setUndoingId] = useState(null);

  const handleUndoSync = async (entry) => {
    if (!entry || entry.undone || undoingId) return;
    await triggerLightHaptic();

    const ids = Array.isArray(entry.created_ids) ? entry.created_ids : [];
    if (ids.length === 0) {
      Alert.alert("Nothing to Undo", "No newly created contacts were recorded in this sync.");
      return;
    }

    Alert.alert(
      "Undo Sync",
      `Remove ${ids.length} contact(s) added during this sync?`,
      [
        {
          text: "Cancel",
          style: "cancel",
          onPress: () => {
            void triggerLightHaptic();
          },
        },
        {
          text: "Undo",
          style: "destructive",
          onPress: async () => {
            setUndoingId(entry.id);
            onNotify?.("info", "Undoing synced contacts...");
            try {
              const res = await apiRequest(
                "/api/contacts/sync/undo/",
                {
                  method: "POST",
                  body: JSON.stringify({
                    log_id: entry.id,
                    contact_ids: ids,
                  }),
                },
                onLogout
              );

              const rawText = await res.text();
              let data = {};
              try {
                data = rawText ? JSON.parse(rawText) : {};
              } catch {
                data = {};
              }

              if (!res.ok || data.success === false) {
                await triggerErrorHaptic();
                const errMsg = data.error || data.detail || "Could not undo sync.";
                onNotify?.("error", errMsg);
                Alert.alert("Undo Failed", errMsg);
                return;
              }

              await triggerSuccessHaptic();
              onNotify?.(
                "success",
                `Undid sync (${data.deleted_count ?? ids.length} contact(s) removed).`
              );
              await onUndoSuccess?.(entry.id);
            } catch (err) {
              await triggerErrorHaptic();
              const errMsg = err?.message || "Error while undoing sync.";
              onNotify?.("error", errMsg);
              Alert.alert("Undo Error", errMsg);
            } finally {
              setUndoingId(null);
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.container}>
    <StatusBar barStyle="dark-content" backgroundColor="#f5f7fa" translucent={false}/>
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={async () => {
            await triggerLightHaptic();
            onBack?.();
          }}
        >
          <Ionicons name="arrow-back" size={18} color="#2563eb" />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Recent Sync Logs</Text>
        <View style={{ width: 52 }} />
      </View>

      <FlatList
        data={syncLogs}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={{ paddingBottom: bottomPadding + 16, paddingTop: 6 }}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="time-outline" size={32} color="#94a3b8" />
            <Text style={styles.emptyText}>No recent sync history yet.</Text>
          </View>
        }
        renderItem={({ item }) => {
          const isBusy = undoingId === item.id;
          const canUndo = !item.undone && Array.isArray(item.created_ids) && item.created_ids.length > 0;

          return (
            <View style={[styles.logCard, item.undone && styles.logCardUndone]}>
              <View style={styles.logTopRow}>
                <Text style={styles.logTime}>{item.timestamp || "Recent"}</Text>
                <Text style={[styles.statusBadge, item.undone ? styles.badgeUndone : styles.badgeDone]}>
                  {item.undone ? "Undone" : "Synced"}
                </Text>
              </View>

              <Text style={styles.logStats}>
                Added: {item.created ?? 0} · Duplicates skipped: {item.skipped_duplicates ?? 0}
              </Text>

              <View style={styles.logBottomRow}>
                <Text style={styles.logSub}>
                  {item.undone
                    ? `Removed ${item.created_ids?.length || 0} contact(s)`
                    : `${item.created_ids?.length || 0} undoable contact(s)`}
                </Text>

                <TouchableOpacity
                  style={[styles.undoBtn, (!canUndo || isBusy) && styles.undoBtnDisabled]}
                  disabled={!canUndo || isBusy}
                  onPress={() => handleUndoSync(item)}
                >
                  {isBusy ? (
                    <ActivityIndicator size="small" color="#dc2626" />
                  ) : (
                    <>
                      <Ionicons
                        name="arrow-undo"
                        size={14}
                        color={!canUndo ? "#94a3b8" : "#dc2626"}
                      />
                      <Text style={[styles.undoBtnText, !canUndo && styles.undoBtnTextDisabled]}>
                        {item.undone ? "Undone" : "Undo Sync"}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f5f7fa", paddingHorizontal: 16 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    backgroundColor: "#ffffff",
    marginHorizontal: -16,
    paddingHorizontal: 14,
  },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 },
  backText: { color: "#2563eb", fontSize: 14, fontWeight: "600" },
  headerTitle: { fontSize: 16, fontWeight: "700", color: "#0f172a" },
  emptyBox: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 60,
    gap: 8,
  },
  emptyText: { fontSize: 13.5, color: "#64748b", fontWeight: "500" },
  logCard: {
    backgroundColor: "#ffffff",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 12,
    marginBottom: 10,
  },
  logCardUndone: {
    backgroundColor: "#f8fafc",
    opacity: 0.85,
  },
  logTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  logTime: { fontSize: 12, fontWeight: "600", color: "#475569" },
  statusBadge: {
    fontSize: 10.5,
    fontWeight: "700",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  badgeDone: { backgroundColor: "#dcfce7", color: "#15803d" },
  badgeUndone: { backgroundColor: "#fee2e2", color: "#b91c1c" },
  logStats: { fontSize: 13.5, fontWeight: "600", color: "#0f172a", marginTop: 2 },
  logBottomRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 10,
  },
  logSub: { fontSize: 11.5, color: "#64748b" },
  undoBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
  },
  undoBtnDisabled: {
    backgroundColor: "#f1f5f9",
    borderColor: "#e2e8f0",
  },
  undoBtnText: { fontSize: 12, fontWeight: "700", color: "#dc2626" },
  undoBtnTextDisabled: { color: "#94a3b8" },
});
