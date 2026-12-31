import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Modal,
  FlatList,
  StatusBar,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { apiRequest } from "./api";
import { triggerSuccessHaptic, triggerErrorHaptic, triggerLightHaptic } from "./haptics";

const EMPTY_LIST = [];

function normalizeRecipientChips(recipients = [], fallbackTo = "") {
  const seen = new Set();
  const chips = [];

  for (const r of Array.isArray(recipients) ? recipients : []) {
    const email = (typeof r === "string" ? r : r?.email || "").trim();
    const name = (typeof r === "object" ? r?.name || "" : "").trim();
    if (email && !seen.has(email.toLowerCase())) {
      seen.add(email.toLowerCase());
      chips.push({ email, name });
    }
  }

  if (!chips.length && fallbackTo) {
    for (const part of String(fallbackTo).split(",")) {
      const email = part.trim();
      if (email && !seen.has(email.toLowerCase())) {
        seen.add(email.toLowerCase());
        chips.push({ email, name: "" });
      }
    }
  }

  return chips;
}

function areChipsEqual(a = [], b = []) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      (a[i]?.email || "").toLowerCase() !== (b[i]?.email || "").toLowerCase() ||
      (a[i]?.name || "") !== (b[i]?.name || "")
    ) {
      return false;
    }
  }
  return true;
}

export default function SendEmailScreen({
  initialTo = "",
  initialRecipients = EMPTY_LIST,
  initialSubject = "",
  initialBody = "",
  userEmail = "",
  onBack,
  onLogout,
}) {
  const insets = useSafeAreaInsets();
  const bottomInsetPadding = Math.max(insets.bottom, 6);

  const recipientsSignature = JSON.stringify(
    Array.isArray(initialRecipients)
      ? initialRecipients.map((r) =>
          typeof r === "string"
            ? { email: r, name: "" }
            : { email: r?.email || "", name: r?.name || "" }
        )
      : []
  );

  const normalizedInitialChips = useMemo(
    () => normalizeRecipientChips(initialRecipients, initialTo),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recipientsSignature, initialTo]
  );

  const [senders, setSenders] = useState([]);
  const [selectedSender, setSelectedSender] = useState(null);
  const [senderPickerOpen, setSenderPickerOpen] = useState(false);

  const [toChips, setToChips] = useState(() => normalizedInitialChips);
  const [toInput, setToInput] = useState("");

  const [ccChips, setCcChips] = useState([]);
  const [ccInput, setCcInput] = useState("");

  const [bccChips, setBccChips] = useState([]);
  const [bccInput, setBccInput] = useState("");

  const [subject, setSubject] = useState(initialSubject || "");
  const [body, setBody] = useState(initialBody || "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const prevInitialChipsRef = useRef(normalizedInitialChips);
  const prevInitialSubjectRef = useRef(initialSubject || "");
  const prevInitialBodyRef = useRef(initialBody || "");

  useEffect(() => {
    if (!areChipsEqual(prevInitialChipsRef.current, normalizedInitialChips)) {
      prevInitialChipsRef.current = normalizedInitialChips;
      setToChips(normalizedInitialChips);
    }
  }, [normalizedInitialChips]);

  useEffect(() => {
    const nextSubject = initialSubject || "";
    if (prevInitialSubjectRef.current !== nextSubject) {
      prevInitialSubjectRef.current = nextSubject;
      setSubject(nextSubject);
    }
  }, [initialSubject]);

  useEffect(() => {
    const nextBody = initialBody || "";
    if (prevInitialBodyRef.current !== nextBody) {
      prevInitialBodyRef.current = nextBody;
      setBody(nextBody);
    }
  }, [initialBody]);

  useEffect(() => {
    let active = true;
    const loadSenders = async () => {
      try {
        const res = await apiRequest("/api/email/senders/", {}, onLogout);
        if (res.ok && active) {
          const data = await res.json();
          const list = Array.isArray(data.senders) ? data.senders : [];
          setSenders(list);
          if (list.length > 0) {
            setSelectedSender((prev) => prev || list[0]);
          }
        }
      } catch {
        // Fallback if endpoint unavailable
      }
    };
    loadSenders();
    return () => {
      active = false;
    };
  }, [onLogout]);

  const commitTypedEmail = (rawText, chips, setChips, setInput) => {
    const parts = rawText
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!parts.length) return;

    const existing = new Set(chips.map((c) => c.email.toLowerCase()));
    const next = [...chips];
    for (const em of parts) {
      if (em.includes("@") && !existing.has(em.toLowerCase())) {
        existing.add(em.toLowerCase());
        next.push({ email: em, name: "" });
      }
    }
    setChips(next);
    setInput("");
  };

  const removeChip = (emailToRemove, chips, setChips) => {
    setChips(chips.filter((c) => c.email.toLowerCase() !== emailToRemove.toLowerCase()));
  };

  const insertDividerLine = async () => {
    await triggerLightHaptic();
    const divider = "\n────────────────────────\n";
    setBody((prev) => (prev ? `${prev}${divider}` : divider.trim()));
  };

  const handleSend = async () => {
    setError("");

    const finalTo = [...toChips];
    if (toInput.trim() && toInput.includes("@")) {
      const em = toInput.trim();
      if (!finalTo.some((c) => c.email.toLowerCase() === em.toLowerCase())) {
        finalTo.push({ email: em, name: "" });
      }
    }

    const finalCc = ccChips.map((c) => c.email);
    if (ccInput.trim() && ccInput.includes("@")) finalCc.push(ccInput.trim());

    const finalBcc = bccChips.map((c) => c.email);
    if (bccInput.trim() && bccInput.includes("@")) finalBcc.push(bccInput.trim());

    if (!finalTo.length) {
      await triggerErrorHaptic();
      setError("Please add at least one recipient.");
      return;
    }
    if (!subject.trim()) {
      await triggerErrorHaptic();
      setError("Please enter a subject.");
      return;
    }

    setSending(true);
    try {
      const res = await apiRequest(
        "/api/send-email/",
        {
          method: "POST",
          body: JSON.stringify({
            sender_id: selectedSender?.id || "",
            to_emails: finalTo,
            cc_emails: finalCc,
            bcc_emails: finalBcc,
            subject: subject.trim(),
            body,
          }),
        },
        onLogout
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        await triggerErrorHaptic();
        setError(data.error || "Could not send email.");
        return;
      }

      await triggerSuccessHaptic();
      Alert.alert(
        "Email Scheduled",
        `Your email to ${finalTo.length} recipient(s) has been scheduled.`,
        [{ text: "OK", onPress: onBack }]
      );
    } catch {
      await triggerErrorHaptic();
      setError("Unable to send email right now.");
    } finally {
      setSending(false);
    }
  };

  const renderSelectizeBox = ({
    label,
    chips,
    setChips,
    inputVal,
    setInputVal,
    placeholder,
  }) => (
    <View style={{ marginBottom: 14 }}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{label}</Text>
        {chips.length > 0 ? (
          <Text style={styles.countTag}>{chips.length} selected</Text>
        ) : null}
      </View>

      <View style={styles.selectizeBox}>
        {chips.length > 0 ? (
          <View style={styles.chipsWrap}>
            {chips.map((chip) => (
              <View key={chip.email} style={styles.recipientChip}>
                <Text style={styles.recipientChipText} numberOfLines={1}>
                  {chip.name ? `${chip.name} <${chip.email}>` : chip.email}
                </Text>
                <TouchableOpacity
                  onPress={() => removeChip(chip.email, chips, setChips)}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Ionicons name="close-circle" size={16} color="#1d4ed8" />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        ) : null}

        <TextInput
          style={styles.selectizeInput}
          placeholder={chips.length ? "Add another email..." : placeholder}
          placeholderTextColor="#94a3b8"
          autoCapitalize="none"
          keyboardType="email-address"
          value={inputVal}
          onChangeText={(txt) => {
            if (txt.endsWith(",") || txt.endsWith(" ")) {
              commitTypedEmail(txt, chips, setChips, setInputVal);
            } else {
              setInputVal(txt);
            }
          }}
          onSubmitEditing={() => commitTypedEmail(inputVal, chips, setChips, setInputVal)}
          onBlur={() => commitTypedEmail(inputVal, chips, setChips, setInputVal)}
        />
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
    <StatusBar barStyle="dark-content" backgroundColor="#f5f7fa" translucent={false}/>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View style={styles.topBar}>
          <TouchableOpacity style={styles.backBtn} onPress={onBack}>
            <Ionicons name="arrow-back" size={20} color="#1e293b" />
            <Text style={styles.backBtnText}>Back</Text>
          </TouchableOpacity>
          <Text style={styles.title}>Send Email</Text>
          <View style={{ width: 56 }} />
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <Text style={styles.label}>From</Text>
            <TouchableOpacity
              style={styles.fromDropdown}
              onPress={() => senders.length > 0 && setSenderPickerOpen(true)}
              activeOpacity={0.8}
            >
              <Ionicons name="mail-outline" size={17} color="#2563eb" />
              <Text style={styles.fromText} numberOfLines={1}>
                {selectedSender
                  ? `${selectedSender.label} (${selectedSender.email})`
                  : userEmail || "Default Sender"}
              </Text>
              {senders.length > 1 ? (
                <Ionicons name="chevron-down" size={17} color="#64748b" />
              ) : null}
            </TouchableOpacity>

            {renderSelectizeBox({
              label: "To",
              chips: toChips,
              setChips: setToChips,
              inputVal: toInput,
              setInputVal: setToInput,
              placeholder: "Type email and press comma or enter",
            })}

            {renderSelectizeBox({
              label: "CC",
              chips: ccChips,
              setChips: setCcChips,
              inputVal: ccInput,
              setInputVal: setCcInput,
              placeholder: "Optional CC email",
            })}

            {renderSelectizeBox({
              label: "BCC",
              chips: bccChips,
              setChips: setBccChips,
              inputVal: bccInput,
              setInputVal: setBccInput,
              placeholder: "Optional BCC email",
            })}

            <Text style={styles.label}>Subject</Text>
            <TextInput
              style={styles.input}
              placeholder="Enter subject"
              placeholderTextColor="#94a3b8"
              value={subject}
              onChangeText={setSubject}
            />

            <View style={styles.labelRow}>
              <Text style={styles.label}>Message</Text>
              <TouchableOpacity style={styles.dividerInsertBtn} onPress={insertDividerLine}>
                <Ionicons name="remove-outline" size={15} color="#334155" />
                <Text style={styles.dividerInsertText}>Insert Divider</Text>
              </TouchableOpacity>
            </View>

            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Write your message..."
              placeholderTextColor="#94a3b8"
              multiline
              textAlignVertical="top"
              value={body}
              onChangeText={setBody}
            />

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <TouchableOpacity
              style={[styles.sendBtn, sending && { opacity: 0.7 }]}
              onPress={handleSend}
              disabled={sending}
            >
              {sending ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <>
                  <Ionicons name="send-outline" size={18} color="#fff" />
                  <Text style={styles.sendBtnText}>Send Email</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal
        visible={senderPickerOpen}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setSenderPickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Sender</Text>
              <TouchableOpacity onPress={() => setSenderPickerOpen(false)}>
                <Ionicons name="close" size={22} color="#64748b" />
              </TouchableOpacity>
            </View>
            <FlatList
              data={senders}
              keyExtractor={(item) => String(item.id)}
              renderItem={({ item }) => {
                const isCurrent = selectedSender?.id === item.id;
                return (
                  <TouchableOpacity
                    style={[styles.senderRow, isCurrent && styles.senderRowActive]}
                    onPress={() => {
                      setSelectedSender(item);
                      setSenderPickerOpen(false);
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.senderLabel}>{item.label}</Text>
                      <Text style={styles.senderEmail}>{item.email}</Text>
                    </View>
                    {isCurrent ? (
                      <Ionicons name="checkmark" size={18} color="#2563eb" />
                    ) : null}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f5f7fa"},
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 4, width: 64 },
  backBtnText: { color: "#1e293b", fontWeight: "600", fontSize: 15 },
  title: { fontSize: 17, fontWeight: "700", color: "#0f172a" },
  card: {
    margin: 16,
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  label: {
    fontSize: 12,
    fontWeight: "700",
    color: "#334155",
    marginBottom: 6,
  },
  countTag: {
    fontSize: 11.5,
    fontWeight: "700",
    color: "#2563eb",
  },
  dividerInsertBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    marginBottom: 6,
  },
  dividerInsertText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#334155",
  },
  fromDropdown: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 14,
  },
  fromText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: "600",
    color: "#0f172a",
  },
  selectizeBox: {
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 9,
    padding: 8,
  },
  chipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 6,
  },
  recipientChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#dbeafe",
    borderWidth: 1,
    borderColor: "#93c5fd",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    maxWidth: "100%",
  },
  recipientChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#1e3a8a",
    flexShrink: 1,
  },
  selectizeInput: {
    fontSize: 13.5,
    color: "#0f172a",
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  input: {
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#0f172a",
    marginBottom: 14,
  },
  textArea: {
    minHeight: 150,
  },
  errorText: {
    color: "#dc2626",
    fontSize: 12.5,
    fontWeight: "600",
    marginBottom: 12,
  },
  sendBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#2563eb",
    paddingVertical: 13,
    borderRadius: 10,
  },
  sendBtnText: {
    color: "#fff",
    fontSize: 15,
    fontWeight: "700",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    padding: 16,
  },
  modalCard: {
    backgroundColor: "#fff",
    borderRadius: 14,
    maxHeight: "70%",
    overflow: "hidden",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  modalTitle: { fontSize: 16, fontWeight: "700", color: "#0f172a" },
  senderRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  senderRowActive: { backgroundColor: "#eff6ff" },
  senderLabel: { fontSize: 14, fontWeight: "700", color: "#0f172a" },
  senderEmail: { fontSize: 12.5, color: "#64748b", marginTop: 2 },
});
