import React, { useState, useEffect, useMemo } from "react";
import {
  ScrollView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  Modal,
  FlatList,
  StyleSheet,
  Alert,
  ActivityIndicator,
  StatusBar,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { API_BASE_URL, apiRequest } from "./api";
import { triggerSuccessHaptic, triggerErrorHaptic } from "./haptics";

const INITIAL_DIAL_CODES = [
  { code: "in", name: "India", dialCode: "+91", label: "India (+91)" },
];

const ASSISTANT_TYPES = ["Assistant", "Secretary", "Other"];
const SOCIAL_PLATFORMS = ["linkedin", "facebook", "whatsapp", "twitter", "instagram"];

const MONTHS = [
  "01", "02", "03", "04", "05", "06",
  "07", "08", "09", "10", "11", "12",
];
const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0"));
const YEARS = Array.from({ length: 85 }, (_, i) => String(2026 - i));

function showSwalAlert(title, message, buttons = [{ text: "OK" }]) {
  Alert.alert(title, message, buttons);
}

function makePhoneEntry(dial_code = "", number = "") {
  return { dial_code: dial_code || "", number: number || "" };
}

function makeAddressEntry(item = {}) {
  return {
    line1: item.line1 || item.address_line_1 || "",
    line2: item.line2 || item.address_line_2 || "",
    country: item.country || item.country_name || "",
    state: item.state || item.state_name || "",
    city: item.city || item.city_name || "",
    pincode: item.pincode || item.pin_code || "",
  };
}

function safePhoneList(rawList, fallbackNumber = "") {
  if (Array.isArray(rawList) && rawList.length > 0) {
    return rawList.map((item) =>
      makePhoneEntry(
        item?.dial_code || item?.dialer_code || "+91",
        item?.number || ""
      )
    );
  }
  return [makePhoneEntry("+91", fallbackNumber || "")];
}

function safeEmailList(rawList, fallbackEmail = "") {
  if (Array.isArray(rawList) && rawList.length > 0) {
    return rawList.map((e) =>
      typeof e === "string"
        ? { email: e, type: "" }
        : { email: e?.email || "", type: e?.type || "" }
    );
  }
  return [{ email: fallbackEmail || "", type: "" }];
}

export default function ContactFormScreen({
  initialContact = null,
  autoLaunchCamera = false,
  onCancel,
  onSaved,
  onLogout,
}) {
  const contactObj = initialContact && typeof initialContact === "object" ? initialContact : {};
  const isEdit = Boolean(contactObj?.id);

  const [dialCodeOptions, setDialCodeOptions] = useState(INITIAL_DIAL_CODES);
  const [defaultDialCode, setDefaultDialCode] = useState("+91");

  const [masters, setMasters] = useState({
    prefixes: [],
    companies: [],
    designations: [],
    importances: [],
    groups: [],
    tags: [],
    met_by: [],
    email_types: [],
    countries: [],
    states: [],
    cities: [],
    owners: [],
  });

  const [prefix, setPrefix] = useState(contactObj?.prefix || "");
  const [firstName, setFirstName] = useState(
    contactObj?.first_name || contactObj?.full_name?.split(" ")[0] || ""
  );
  const [middleName, setMiddleName] = useState(contactObj?.middle_name || "");
  const [lastName, setLastName] = useState(
    contactObj?.last_name ||
      contactObj?.full_name?.split(" ").slice(1).join(" ") ||
      ""
  );
  const [designation, setDesignation] = useState(contactObj?.designation || "");
  const [company, setCompany] = useState(contactObj?.company || "");

  const [mobileNumbers, setMobileNumbers] = useState(() =>
    safePhoneList(contactObj?.mobile_numbers, contactObj?.phone || "")
  );
  const [directNumbers, setDirectNumbers] = useState(() =>
    safePhoneList(contactObj?.direct_numbers, "")
  );
  const [emails, setEmails] = useState(() =>
    safeEmailList(contactObj?.emails, contactObj?.email || "")
  );
  const [selectedGroups, setSelectedGroups] = useState(
    Array.isArray(contactObj?.groups) ? contactObj.groups : []
  );
  const [selectedTags, setSelectedTags] = useState(
    Array.isArray(contactObj?.tags) ? contactObj.tags : []
  );

  const [duplicateNotice, setDuplicateNotice] = useState("");

  const [department, setDepartment] = useState(contactObj?.department || "");
  const [directFaxes, setDirectFaxes] = useState(() =>
    safePhoneList(contactObj?.direct_faxes, "")
  );
  const [companyPhones, setCompanyPhones] = useState(() =>
    safePhoneList(contactObj?.company_phones, "")
  );
  const [companyFaxes, setCompanyFaxes] = useState(() =>
    safePhoneList(contactObj?.company_faxes, "")
  );
  const [companyAddresses, setCompanyAddresses] = useState(() =>
    Array.isArray(contactObj?.company_addresses) && contactObj.company_addresses.length > 0
      ? contactObj.company_addresses.map(makeAddressEntry)
      : [makeAddressEntry()]
  );

  const [homePhones, setHomePhones] = useState(() =>
    safePhoneList(contactObj?.home_phones, "")
  );
  const [homeFaxes, setHomeFaxes] = useState(() =>
    safePhoneList(contactObj?.home_faxes, "")
  );
  const [residenceAddresses, setResidenceAddresses] = useState(() =>
    Array.isArray(contactObj?.residence_addresses) && contactObj.residence_addresses.length > 0
      ? contactObj.residence_addresses.map(makeAddressEntry)
      : [makeAddressEntry()]
  );

  const spouseObj = contactObj?.spouse && typeof contactObj.spouse === "object" ? contactObj.spouse : {};
  const [spousePrefix, setSpousePrefix] = useState(spouseObj?.prefix || "");
  const [spouseName, setSpouseName] = useState(spouseObj?.name || "");
  const [anniversaryDate, setAnniversaryDate] = useState(spouseObj?.anniversary || "");
  const [spouseMobiles, setSpouseMobiles] = useState(() =>
    safePhoneList(spouseObj?.mobiles, "")
  );
  const [spouseEmails, setSpouseEmails] = useState(() =>
    Array.isArray(spouseObj?.emails) && spouseObj.emails.length > 0
      ? spouseObj.emails.map((e) => (typeof e === "string" ? e : e?.email || ""))
      : [""]
  );
  const [childName, setChildName] = useState(spouseObj?.child_name || "");

  const [assistants, setAssistants] = useState(() =>
    Array.isArray(contactObj?.assistants) && contactObj.assistants.length > 0
      ? contactObj.assistants
      : [
          {
            assistant_type: "Assistant",
            first_name: "",
            last_name: "",
            email: "",
            dial_code: "+91",
            phone_number: "",
          },
        ]
  );

  const [importance, setImportance] = useState(contactObj?.importance || "");
  const [birthDate, setBirthDate] = useState(contactObj?.birthday || "");
  const [metByEntries, setMetByEntries] = useState(() =>
    Array.isArray(contactObj?.met_by) && contactObj.met_by.length > 0
      ? contactObj.met_by.map((m) => ({
          met_by: m?.met_by || m?.name || "",
          met_on: m?.met_on || "",
        }))
      : [{ met_by: "", met_on: "" }]
  );
  const [website, setWebsite] = useState(contactObj?.website || "");
  const [socialLinks, setSocialLinks] = useState(() =>
    Array.isArray(contactObj?.social_links) && contactObj.social_links.length > 0
      ? contactObj.social_links
      : [{ platform: "linkedin", link: "" }]
  );

  const [notes, setNotes] = useState(contactObj?.notes || "");
  const [remarks, setRemarks] = useState(contactObj?.remarks || "");
  const [selectedOwnerId, setSelectedOwnerId] = useState(
    contactObj?.owner_id ? String(contactObj.owner_id) : ""
  );

  const [dropdownModal, setDropdownModal] = useState({
    visible: false,
    title: "",
    options: [],
    selected: [],
    multiple: false,
    allowCustom: true,
    query: "",
    onApply: null,
  });

  const [dateModal, setDateModal] = useState({
    visible: false,
    title: "Select Date",
    year: "1990",
    month: "01",
    day: "01",
    onConfirm: null,
  });

  const [cardImages, setCardImages] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadDynamicDialCodes();
    loadFormMasters();
    if (autoLaunchCamera && !isEdit) {
      captureCardSide("front", true);
    }
  }, []);

  const loadDynamicDialCodes = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/static/assets/country.json`);
      if (!res.ok) return;
      const list = await res.json();
      if (!Array.isArray(list) || list.length === 0) return;

      const formatted = list
        .filter((c) => c && c.dialCode)
        .map((c) => {
          const primaryDial = String(c.dialCode).split(",")[0].trim();
          return {
            code: c.code || "",
            name: c.name || "",
            dialCode: primaryDial,
            label: `${c.name} (${primaryDial})`,
          };
        });

      if (formatted.length > 0) {
        const india = formatted.find((x) => x.code === "in" || x.dialCode === "+91");
        const rest = formatted.filter((x) => x !== india);
        setDialCodeOptions(india ? [india, ...rest] : formatted);
        if (india) setDefaultDialCode(india.dialCode);
      }
    } catch {
      // Keep fallback if unreachable
    }
  };

  const resolveDialCode = (pickedLabel) => {
    if (!pickedLabel) return defaultDialCode;
    const match = dialCodeOptions.find(
      (d) => d.label === pickedLabel || d.dialCode === pickedLabel
    );
    if (match) return match.dialCode;
    const parenMatch = String(pickedLabel).match(/\(([^)]+)\)/);
    return (parenMatch ? parenMatch[1] : pickedLabel).split(",")[0].trim();
  };

  const loadFormMasters = async () => {
    try {
      const [optsRes, ownersRes] = await Promise.all([
        apiRequest("/api/contacts/filter-options/", {}, onLogout),
        apiRequest("/api/user/owners/", {}, onLogout),
      ]);
      const nextMasters = { ...masters };
      if (optsRes.ok) {
        const d = await optsRes.json();
        nextMasters.prefixes = (d.prefixes || []).map((x) => x.name);
        nextMasters.companies = (d.companies || []).map((x) => x.name);
        nextMasters.designations = (d.designations || []).map((x) => x.name);
        nextMasters.importances = (d.importances || []).map((x) => x.name);
        nextMasters.groups = (d.groups || []).map((x) => x.name);
        nextMasters.tags = (d.tags || []).map((x) => x.name);
        nextMasters.met_by = (d.met_by || []).map((x) => x.name);
        nextMasters.email_types = (d.email_types || []).map((x) => x.type_name);
        nextMasters.countries = (d.countries || []).map((x) => x.name);
        nextMasters.states = (d.states || []).map((x) => x.name);
        nextMasters.cities = (d.cities || []).map((x) => x.name);
      }
      if (ownersRes.ok) {
        const u = await ownersRes.json();
        nextMasters.owners = u.owners || [];
        if (!selectedOwnerId && nextMasters.owners.length > 0) {
          setSelectedOwnerId(String(nextMasters.owners[0].id));
        }
      }
      setMasters(nextMasters);
    } catch {
      // Non-blocking
    }
  };

  // Optional check: only runs when non-empty mobile numbers or emails are present
  const checkDuplicatesNow = async (mobList = mobileNumbers, emList = emails) => {
    const validMobiles = (Array.isArray(mobList) ? mobList : []).filter((m) =>
      String(typeof m === "string" ? m : m?.number || "").trim()
    );
    const validEmails = (Array.isArray(emList) ? emList : []).filter((e) =>
      String(typeof e === "string" ? e : e?.email || "").trim()
    );

    if (validMobiles.length === 0 && validEmails.length === 0) {
      setDuplicateNotice("");
      return { has_duplicates: false, summary: "" };
    }

    try {
      const res = await apiRequest(
        "/api/contacts/check-duplicate/",
        {
          method: "POST",
          body: JSON.stringify({
            contact_id: contactObj?.id || null,
            mobiles: validMobiles,
            emails: validEmails,
          }),
        },
        onLogout
      );
      if (!res.ok) return { has_duplicates: false, summary: "" };
      const data = await res.json();

      const msgs = [];
      for (const dp of data.duplicate_phones || []) {
        msgs.push(`Mobile ${dp.number} already exists in "${dp.contact_name}"`);
      }
      for (const de of data.duplicate_emails || []) {
        msgs.push(`Email ${de.email} already exists in "${de.contact_name}"`);
      }
      setDuplicateNotice(msgs.join("\n"));
      return { ...data, summary: msgs.join("\n") };
    } catch {
      return { has_duplicates: false, summary: "" };
    }
  };

  const openSearchableDropdown = ({
    title,
    options = [],
    selected = [],
    multiple = false,
    allowCustom = true,
    onApply,
  }) => {
    const cleanOpts = Array.from(new Set(options.filter(Boolean)));
    setDropdownModal({
      visible: true,
      title,
      options: cleanOpts,
      selected: Array.isArray(selected) ? selected : selected ? [selected] : [],
      multiple,
      allowCustom,
      query: "",
      onApply,
    });
  };

  const filteredDropdownOptions = useMemo(() => {
    const q = (dropdownModal.query || "").trim().toLowerCase();
    if (!q) return dropdownModal.options;
    return dropdownModal.options.filter((item) =>
      String(item).toLowerCase().includes(q)
    );
  }, [dropdownModal.options, dropdownModal.query]);

  const openDatePickerModal = (title, currentIsoDate, onConfirm) => {
    const parts = (currentIsoDate || "").split("-");
    setDateModal({
      visible: true,
      title,
      year: parts[0] && parts[0].length === 4 ? parts[0] : "1990",
      month: parts[1] && MONTHS.includes(parts[1]) ? parts[1] : "01",
      day: parts[2] && DAYS.includes(parts[2]) ? parts[2] : "01",
      onConfirm,
    });
  };

  const populateFromExtractedJson = async (jsonData, sourceLabel) => {
    if (!jsonData) return;

    const salVal =
      jsonData.salutation ||
      jsonData.prefix ||
      (jsonData.salutation_id ? String(jsonData.salutation_id) : "");
    if (salVal) setPrefix(String(salVal).trim());

    if (jsonData.first_name) setFirstName(String(jsonData.first_name).trim());
    if (jsonData.middle_name) setMiddleName(String(jsonData.middle_name).trim());
    if (jsonData.last_name) setLastName(String(jsonData.last_name).trim());
    if (jsonData.department) setDepartment(String(jsonData.department).trim());
    if (jsonData.website) setWebsite(String(jsonData.website).trim());

    const compVal = jsonData.company_name || jsonData.company || "";
    if (compVal) setCompany(String(compVal).trim());

    const desigVal = jsonData.designation_name || jsonData.designation || "";
    if (desigVal) setDesignation(String(desigVal).trim());

    const mapPhones = (rawList) => {
      if (!Array.isArray(rawList) || rawList.length === 0) return null;
      return rawList
        .map((item) => {
          if (typeof item === "string") return makePhoneEntry(defaultDialCode, item);
          return makePhoneEntry(
            item?.dialer_code || defaultDialCode,
            item?.number || ""
          );
        })
        .filter((p) => p.number);
    };

    const parsedMobiles = mapPhones(jsonData.mobile);
    if (parsedMobiles?.length) setMobileNumbers(parsedMobiles);

    const parsedDirect = mapPhones(jsonData.direct_number);
    if (parsedDirect?.length) setDirectNumbers(parsedDirect);

    const parsedCompPhone = mapPhones(jsonData.company_phone);
    if (parsedCompPhone?.length) setCompanyPhones(parsedCompPhone);

    const parsedCompFax = mapPhones(jsonData.company_fax);
    if (parsedCompFax?.length) setCompanyFaxes(parsedCompFax);

    const parsedHomePhone = mapPhones(jsonData.home_phone);
    if (parsedHomePhone?.length) setHomePhones(parsedHomePhone);

    const parsedHomeFax = mapPhones(jsonData.home_fax);
    if (parsedHomeFax?.length) setHomeFaxes(parsedHomeFax);

    let nextEmails = emails;
    if (Array.isArray(jsonData.email) && jsonData.email.length > 0) {
      nextEmails = jsonData.email
        .filter(Boolean)
        .map((em) => ({ email: String(em).trim(), type: "" }));
      setEmails(nextEmails);
    }

    if (
      jsonData.company_address_line1 ||
      jsonData.company_address_line2 ||
      jsonData.company_address_city ||
      jsonData.company_address_state ||
      jsonData.company_address_country ||
      jsonData.company_address_zipcode ||
      jsonData.company_address
    ) {
      setCompanyAddresses([
        {
          line1: jsonData.company_address_line1 || jsonData.company_address || "",
          line2: jsonData.company_address_line2 || "",
          country: jsonData.company_address_country || "",
          state: jsonData.company_address_state || "",
          city: jsonData.company_address_city || "",
          pincode: jsonData.company_address_zipcode || "",
        },
      ]);
    }

    await checkDuplicatesNow(parsedMobiles || mobileNumbers, nextEmails);

    await triggerSuccessHaptic();
    showSwalAlert(
      "Extraction Successful",
      `Contact details extracted from ${sourceLabel} and filled into the form.`
    );
  };

  const captureCardSide = async (side, useCamera) => {
    const perm = useCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!perm.granted) {
      await triggerErrorHaptic();
      showSwalAlert(
        "Permission Required",
        "Allow camera/gallery access to scan a business card."
      );
      return;
    }

    const result = useCamera
      ? await ImagePicker.launchCameraAsync({ base64: true, quality: 0.75 })
      : await ImagePicker.launchImageLibraryAsync({ base64: true, quality: 0.75 });

    if (!result.canceled && result.assets?.[0]?.base64) {
      const asset = result.assets[0];
      const mime = asset.mimeType || "image/jpeg";
      const dataUrl = `data:${mime};base64,${asset.base64}`;

      setCardImages((prev) => {
        const filtered = prev.filter((item) => item.side !== side);
        return [...filtered, { side, uri: asset.uri, dataUrl }];
      });
    }
  };

  const processCapturedCards = async () => {
    if (cardImages.length === 0 || scanning) return;
    setScanning(true);
    try {
      const payload = {
        images: cardImages.map((img) => ({ data: img.dataUrl, side: img.side })),
      };
      const res = await apiRequest(
        "/api/process-business-card/",
        { method: "POST", body: JSON.stringify(payload) },
        onLogout
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        await triggerErrorHaptic();
        showSwalAlert("Scan Failed", data.error || "Could not extract details from card.");
        return;
      }

      const jsonOutput = data.json_output || {};
      if (
        !jsonOutput.first_name &&
        !jsonOutput.last_name &&
        !jsonOutput.company_name &&
        !jsonOutput.company
      ) {
        await triggerErrorHaptic();
        showSwalAlert(
          "Unclear Card",
          "Could not detect contact name or company. Please retake a clearer photo."
        );
        return;
      }

      await populateFromExtractedJson(jsonOutput, "Business Card");
    } catch {
      await triggerErrorHaptic();
      showSwalAlert("Network Error", "Could not reach Django AI card processor.");
    } finally {
      setScanning(false);
    }
  };

  const scanQrCode = async (useCamera) => {
    const perm = useCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!perm.granted) {
      await triggerErrorHaptic();
      showSwalAlert(
        "Permission Required",
        "Allow camera/gallery access to scan a QR code."
      );
      return;
    }

    const result = useCamera
      ? await ImagePicker.launchCameraAsync({ base64: true, quality: 0.75 })
      : await ImagePicker.launchImageLibraryAsync({ base64: true, quality: 0.75 });

    if (result.canceled || !result.assets?.[0]?.base64) return;

    setScanning(true);
    try {
      const asset = result.assets[0];
      const mime = asset.mimeType || "image/jpeg";
      const dataUrl = `data:${mime};base64,${asset.base64}`;

      const decodeRes = await apiRequest(
        "/api/decode-qr/",
        { method: "POST", body: JSON.stringify({ image: dataUrl }) },
        onLogout
      );
      const decodeData = await decodeRes.json();

      if (!decodeData.decoded_text) {
        await triggerErrorHaptic();
        showSwalAlert("No QR Found", "Unable to detect a QR code in that image.");
        return;
      }

      const parseRes = await apiRequest(
        "/api/process-business-card/",
        { method: "POST", body: JSON.stringify({ text: decodeData.decoded_text }) },
        onLogout
      );
      const parseData = await parseRes.json();
      if (parseData.success && parseData.json_output) {
        await populateFromExtractedJson(parseData.json_output, "QR Code");
      } else {
        await triggerErrorHaptic();
        showSwalAlert(
          "QR Decoded",
          "QR text extracted, but structured fields could not be parsed."
        );
      }
    } catch {
      await triggerErrorHaptic();
      showSwalAlert("Error", "Failed to decode QR code.");
    } finally {
      setScanning(false);
    }
  };

  const submitSaveRequest = async () => {
    setSaving(true);
    try {
      const endpoint = isEdit
        ? `/api/contacts/${contactObj.id}/update/`
        : "/api/contacts/create/";
      const method = isEdit ? "PUT" : "POST";

      const cleanMobiles = (Array.isArray(mobileNumbers) ? mobileNumbers : []).filter(
        (m) => String(m?.number || "").trim()
      );
      const cleanEmails = (Array.isArray(emails) ? emails : []).filter((e) =>
        String(e?.email || "").trim()
      );

      const res = await apiRequest(
        endpoint,
        {
          method,
          body: JSON.stringify({
            owner_id: selectedOwnerId || null,
            prefix,
            first_name: firstName,
            middle_name: middleName,
            last_name: lastName,
            company,
            designation,
            department,
            importance,
            birthday: birthDate,
            website,
            notes,
            remarks,
            mobile_numbers: cleanMobiles,
            direct_numbers: directNumbers,
            company_phones: companyPhones,
            company_faxes: companyFaxes,
            home_phones: homePhones,
            home_faxes: homeFaxes,
            emails: cleanEmails,
            groups: selectedGroups,
            tags: selectedTags,
            company_addresses: companyAddresses,
            residence_addresses: residenceAddresses,
            spouse: {
              prefix: spousePrefix,
              name: spouseName,
              anniversary: anniversaryDate,
              child_name: childName,
              mobiles: spouseMobiles,
              emails: spouseEmails,
            },
            assistants,
            met_by: metByEntries,
            social_links: socialLinks,
          }),
        },
        onLogout
      );
      const data = await res.json();
      if (!res.ok) {
        await triggerErrorHaptic();
        showSwalAlert("Save Failed", data.error || "Could not save contact.");
      } else {
        await triggerSuccessHaptic();
        showSwalAlert("Success", data.message || "Contact saved successfully.");
        onSaved(data.id);
      }
    } catch (err) {
      await triggerErrorHaptic();
      showSwalAlert(
        "Save Error",
        err?.message || "Could not reach Django server."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (!firstName.trim() && !lastName.trim() && !company.trim()) {
      await triggerErrorHaptic();
      showSwalAlert("Missing Info", "Please enter at least a name or company.");
      return;
    }

    const dupResult = await checkDuplicatesNow(mobileNumbers, emails);
    if (dupResult?.has_duplicates) {
      await triggerErrorHaptic();
      showSwalAlert(
        "Duplicate Detected",
        `${dupResult.summary}\n\nDo you still want to save this contact?`,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Save Anyway", onPress: submitSaveRequest },
        ]
      );
      return;
    }

    await submitSaveRequest();
  };

  const renderDialerPhoneList = ({
    label,
    items,
    setItems,
    checkDupOnBlur = false,
  }) => (
    <View style={styles.blockGroup}>
      <View style={styles.rowBetween}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <TouchableOpacity
          onPress={() =>
            setItems((prev) => [...prev, makePhoneEntry(defaultDialCode, "")])
          }
        >
          <Text style={styles.addInlineLink}>+ Add</Text>
        </TouchableOpacity>
      </View>
      {(Array.isArray(items) ? items : []).map((item, idx) => (
        <View key={idx} style={styles.phoneRow}>
          <TouchableOpacity
            style={styles.dialBtn}
            onPress={() =>
              openSearchableDropdown({
                title: `${label} Dial Code`,
                options: dialCodeOptions.map((d) =>
                  typeof d === "string" ? d : d.label
                ),
                selected: [item?.dial_code || defaultDialCode],
                multiple: false,
                allowCustom: true,
                onApply: (picked) => {
                  const code = resolveDialCode(picked[0]);
                  setItems((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, dial_code: code } : r))
                  );
                },
              })
            }
          >
            <Text style={styles.dialBtnText}>
              ({item?.dial_code || defaultDialCode} ▾)
            </Text>
          </TouchableOpacity>

          <TextInput
            style={[styles.input, styles.phoneInput]}
            placeholder="Phone number (optional)"
            keyboardType="phone-pad"
            value={item?.number || ""}
            onChangeText={(txt) =>
              setItems((prev) =>
                prev.map((r, i) => (i === idx ? { ...r, number: txt } : r))
              )
            }
            onBlur={
              checkDupOnBlur ? () => checkDuplicatesNow(items, emails) : undefined
            }
          />

          {items.length > 1 ? (
            <TouchableOpacity
              style={styles.removeMiniBtn}
              onPress={() =>
                setItems((prev) => prev.filter((_, i) => i !== idx))
              }
            >
              <Text style={styles.removeMiniText}>✕</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ))}
    </View>
  );

  const renderAddressSection = ({ title, addresses, setAddresses }) => (
    <View style={{ marginTop: 8 }}>
      <View style={styles.rowBetween}>
        <Text style={styles.subSectionTitle}>{title}</Text>
        <TouchableOpacity
          onPress={() => setAddresses((prev) => [...prev, makeAddressEntry()])}
        >
          <Text style={styles.addInlineLink}>+ Add More Address</Text>
        </TouchableOpacity>
      </View>

      {(Array.isArray(addresses) ? addresses : []).map((addr, idx) => (
        <View key={idx} style={styles.subCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.subCardBadge}>Address #{idx + 1}</Text>
            {addresses.length > 1 ? (
              <TouchableOpacity
                onPress={() =>
                  setAddresses((prev) => prev.filter((_, i) => i !== idx))
                }
              >
                <Text style={styles.removeRowText}>Remove</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <TextInput
            style={styles.input}
            placeholder="Address Line 1"
            value={addr?.line1 || ""}
            onChangeText={(v) =>
              setAddresses((prev) =>
                prev.map((a, i) => (i === idx ? { ...a, line1: v } : a))
              )
            }
          />
          <TextInput
            style={styles.input}
            placeholder="Address Line 2"
            value={addr?.line2 || ""}
            onChangeText={(v) =>
              setAddresses((prev) =>
                prev.map((a, i) => (i === idx ? { ...a, line2: v } : a))
              )
            }
          />

          <View style={styles.rowGap}>
            <TouchableOpacity
              style={[styles.dropdownInput, { flex: 1 }]}
              onPress={() =>
                openSearchableDropdown({
                  title: "Country",
                  options: masters.countries,
                  selected: addr?.country ? [addr.country] : [],
                  multiple: false,
                  onApply: (picked) =>
                    setAddresses((prev) =>
                      prev.map((a, i) =>
                        i === idx ? { ...a, country: picked[0] || "" } : a
                      )
                    ),
                })
              }
            >
              <Text style={addr?.country ? styles.ddText : styles.ddPlaceholder} numberOfLines={1}>
                {addr?.country || "Country..."}
              </Text>
              <Text style={styles.chev}>▾</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.dropdownInput, { flex: 1 }]}
              onPress={() =>
                openSearchableDropdown({
                  title: "State",
                  options: masters.states,
                  selected: addr?.state ? [addr.state] : [],
                  multiple: false,
                  onApply: (picked) =>
                    setAddresses((prev) =>
                      prev.map((a, i) =>
                        i === idx ? { ...a, state: picked[0] || "" } : a
                      )
                    ),
                })
              }
            >
              <Text style={addr?.state ? styles.ddText : styles.ddPlaceholder} numberOfLines={1}>
                {addr?.state || "State..."}
              </Text>
              <Text style={styles.chev}>▾</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.rowGap, { marginTop: 8 }]}>
            <TouchableOpacity
              style={[styles.dropdownInput, { flex: 1 }]}
              onPress={() =>
                openSearchableDropdown({
                  title: "City",
                  options: masters.cities,
                  selected: addr?.city ? [addr.city] : [],
                  multiple: false,
                  onApply: (picked) =>
                    setAddresses((prev) =>
                      prev.map((a, i) =>
                        i === idx ? { ...a, city: picked[0] || "" } : a
                      )
                    ),
                })
              }
            >
              <Text style={addr?.city ? styles.ddText : styles.ddPlaceholder} numberOfLines={1}>
                {addr?.city || "City..."}
              </Text>
              <Text style={styles.chev}>▾</Text>
            </TouchableOpacity>

            <TextInput
              style={[styles.input, { flex: 0.7, marginBottom: 0 }]}
              placeholder="Pin Code"
              keyboardType="numeric"
              value={addr?.pincode || ""}
              onChangeText={(v) =>
                setAddresses((prev) =>
                  prev.map((a, i) => (i === idx ? { ...a, pincode: v } : a))
                )
              }
            />
          </View>
        </View>
      ))}
    </View>
  );

  const frontImg = cardImages.find((i) => i.side === "front");
  const backImg = cardImages.find((i) => i.side === "back");

  return (
    <SafeAreaView style={styles.container}>
    <StatusBar barStyle="dark-content" backgroundColor="#f5f7fa" translucent={false}/>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={onCancel}>
          <Text style={styles.link}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.title}>{isEdit ? "Edit Contact" : "Add Contact"}</Text>
        <View style={{ width: 50 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 36 }}>
        <View style={styles.scanBox}>
          <Text style={styles.scanLabel}>AI Business Card & QR Scanner</Text>
          <View style={styles.rowGap}>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => captureCardSide("front", true)}
              disabled={scanning}
            >
              <Text style={styles.secondaryBtnText}>
                {frontImg ? "📷 Retake Front" : "📷 Camera (Front)"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => captureCardSide("front", false)}
              disabled={scanning}
            >
              <Text style={styles.secondaryBtnText}>🖼️ Gallery</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.rowGap, { marginTop: 8 }]}>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => captureCardSide("back", true)}
              disabled={scanning}
            >
              <Text style={styles.secondaryBtnText}>
                {backImg ? "📷 Retake Back" : "➕ Back Side"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => scanQrCode(true)}
              disabled={scanning}
            >
              <Text style={styles.secondaryBtnText}>📷 QR Scan</Text>
            </TouchableOpacity>
          </View>

          {cardImages.length > 0 ? (
            <View style={styles.previewRow}>
              {cardImages.map((img) => (
                <View key={img.side} style={styles.thumbCard}>
                  <Image source={{ uri: img.uri }} style={styles.thumbImg} />
                  <View style={styles.thumbFooter}>
                    <Text style={styles.thumbSide}>{img.side.toUpperCase()}</Text>
                    <TouchableOpacity
                      onPress={() =>
                        setCardImages((prev) => prev.filter((x) => x.side !== img.side))
                      }
                    >
                      <Text style={styles.removeThumb}>Remove</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {cardImages.length > 0 ? (
            <TouchableOpacity
              style={styles.extractBtn}
              onPress={processCapturedCards}
              disabled={scanning}
            >
              {scanning ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.extractBtnText}>
                  ✨ Extract & Fill Form ({cardImages.length}{" "}
                  {cardImages.length === 1 ? "Side" : "Sides"})
                </Text>
              )}
            </TouchableOpacity>
          ) : null}

          {scanning && cardImages.length === 0 ? (
            <View style={{ marginTop: 10, alignItems: "center" }}>
              <ActivityIndicator color="#2563eb" />
              <Text style={styles.scanningHint}>Processing with Vision & Gemini AI...</Text>
            </View>
          ) : null}
        </View>

        {duplicateNotice ? (
          <View style={styles.dupBanner}>
            <Text style={styles.dupBannerTitle}>⚠️ Duplicate Warning</Text>
            <Text style={styles.dupBannerText}>{duplicateNotice}</Text>
          </View>
        ) : null}

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Personal Details</Text>

          <Text style={styles.fieldLabel}>Salutation</Text>
          <TouchableOpacity
            style={styles.dropdownInput}
            onPress={() =>
              openSearchableDropdown({
                title: "Select Salutation",
                options: masters.prefixes,
                selected: prefix ? [prefix] : [],
                multiple: false,
                onApply: (picked) => setPrefix(picked[0] || ""),
              })
            }
          >
            <Text style={prefix ? styles.ddText : styles.ddPlaceholder}>
              {prefix || "Select Salutation..."}
            </Text>
            <Text style={styles.chev}>▾</Text>
          </TouchableOpacity>

          <Text style={styles.fieldLabel}>First Name *</Text>
          <TextInput
            style={styles.input}
            placeholder="Enter first name"
            value={firstName}
            onChangeText={setFirstName}
          />

          <View style={styles.rowGap}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Middle Name</Text>
              <TextInput
                style={styles.input}
                placeholder="Middle name"
                value={middleName}
                onChangeText={setMiddleName}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Last Name</Text>
              <TextInput
                style={styles.input}
                placeholder="Last name"
                value={lastName}
                onChangeText={setLastName}
              />
            </View>
          </View>

          <Text style={styles.fieldLabel}>Designation</Text>
          <TouchableOpacity
            style={styles.dropdownInput}
            onPress={() =>
              openSearchableDropdown({
                title: "Select Designation",
                options: masters.designations,
                selected: designation ? [designation] : [],
                multiple: false,
                onApply: (picked) => setDesignation(picked[0] || ""),
              })
            }
          >
            <Text style={designation ? styles.ddText : styles.ddPlaceholder}>
              {designation || "Select Designation..."}
            </Text>
            <Text style={styles.chev}>▾</Text>
          </TouchableOpacity>

          <Text style={styles.fieldLabel}>Company Name</Text>
          <TouchableOpacity
            style={styles.dropdownInput}
            onPress={() =>
              openSearchableDropdown({
                title: "Select or Search Company",
                options: masters.companies,
                selected: company ? [company] : [],
                multiple: false,
                onApply: (picked) => setCompany(picked[0] || ""),
              })
            }
          >
            <Text style={company ? styles.ddText : styles.ddPlaceholder}>
              {company || "Select or add a company..."}
            </Text>
            <Text style={styles.chev}>▾</Text>
          </TouchableOpacity>

          {renderDialerPhoneList({
            label: "Mobile Numbers (Optional)",
            items: mobileNumbers,
            setItems: setMobileNumbers,
            checkDupOnBlur: true,
          })}

          {renderDialerPhoneList({
            label: "Direct Number",
            items: directNumbers,
            setItems: setDirectNumbers,
          })}

          <View style={styles.blockGroup}>
            <View style={styles.rowBetween}>
              <Text style={styles.fieldLabel}>Email Addresses (Optional)</Text>
              <TouchableOpacity
                onPress={() =>
                  setEmails((prev) => [...prev, { email: "", type: "" }])
                }
              >
                <Text style={styles.addInlineLink}>+ Add</Text>
              </TouchableOpacity>
            </View>
            {(Array.isArray(emails) ? emails : []).map((em, idx) => (
              <View key={idx} style={styles.phoneRow}>
                <TouchableOpacity
                  style={styles.dialBtn}
                  onPress={() =>
                    openSearchableDropdown({
                      title: "Email Type",
                      options: masters.email_types,
                      selected: em?.type ? [em.type] : [],
                      multiple: false,
                      onApply: (picked) =>
                        setEmails((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, type: picked[0] || "" } : r
                          )
                        ),
                    })
                  }
                >
                  <Text style={styles.dialBtnText}>{em?.type || "Type"} ▾</Text>
                </TouchableOpacity>
                <TextInput
                  style={[styles.input, styles.phoneInput]}
                  placeholder="Enter email address (optional)"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={em?.email || ""}
                  onChangeText={(txt) =>
                    setEmails((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, email: txt } : r))
                    )
                  }
                  onBlur={() => checkDuplicatesNow(mobileNumbers, emails)}
                />
                {emails.length > 1 ? (
                  <TouchableOpacity
                    style={styles.removeMiniBtn}
                    onPress={() =>
                      setEmails((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Text style={styles.removeMiniText}>✕</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}
          </View>

          <Text style={styles.fieldLabel}>Groups (Multi-select)</Text>
          <TouchableOpacity
            style={styles.dropdownInput}
            onPress={() =>
              openSearchableDropdown({
                title: "Select Groups",
                options: masters.groups,
                selected: selectedGroups,
                multiple: true,
                onApply: (picked) => setSelectedGroups(picked),
              })
            }
          >
            <Text
              style={selectedGroups.length ? styles.ddText : styles.ddPlaceholder}
              numberOfLines={2}
            >
              {selectedGroups.length ? selectedGroups.join(", ") : "Select Groups..."}
            </Text>
            <Text style={styles.chev}>▾</Text>
          </TouchableOpacity>

          <Text style={styles.fieldLabel}>Tags (Multi-select)</Text>
          <TouchableOpacity
            style={styles.dropdownInput}
            onPress={() =>
              openSearchableDropdown({
                title: "Select Tags",
                options: masters.tags,
                selected: selectedTags,
                multiple: true,
                onApply: (picked) => setSelectedTags(picked),
              })
            }
          >
            <Text
              style={selectedTags.length ? styles.ddText : styles.ddPlaceholder}
              numberOfLines={2}
            >
              {selectedTags.length ? selectedTags.join(", ") : "Select Tags..."}
            </Text>
            <Text style={styles.chev}>▾</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Company Details</Text>
          <Text style={styles.fieldLabel}>Department</Text>
          <TextInput
            style={styles.input}
            placeholder="Enter department"
            value={department}
            onChangeText={setDepartment}
          />
          {renderDialerPhoneList({
            label: "Direct Fax",
            items: directFaxes,
            setItems: setDirectFaxes,
          })}
          {renderDialerPhoneList({
            label: "Company Phone",
            items: companyPhones,
            setItems: setCompanyPhones,
          })}
          {renderDialerPhoneList({
            label: "Company Fax",
            items: companyFaxes,
            setItems: setCompanyFaxes,
          })}
          {renderAddressSection({
            title: "Company Address",
            addresses: companyAddresses,
            setAddresses: setCompanyAddresses,
          })}
        </View>

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Residence Details</Text>
          {renderDialerPhoneList({
            label: "Home Phone",
            items: homePhones,
            setItems: setHomePhones,
          })}
          {renderDialerPhoneList({
            label: "Home Fax",
            items: homeFaxes,
            setItems: setHomeFaxes,
          })}
          {renderAddressSection({
            title: "Residence Address",
            addresses: residenceAddresses,
            setAddresses: setResidenceAddresses,
          })}
        </View>

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Spouse Details</Text>
          <Text style={styles.fieldLabel}>Prefix</Text>
          <TouchableOpacity
            style={styles.dropdownInput}
            onPress={() =>
              openSearchableDropdown({
                title: "Spouse Prefix",
                options: masters.prefixes,
                selected: spousePrefix ? [spousePrefix] : [],
                multiple: false,
                onApply: (picked) => setSpousePrefix(picked[0] || ""),
              })
            }
          >
            <Text style={spousePrefix ? styles.ddText : styles.ddPlaceholder}>
              {spousePrefix || "Select Prefix..."}
            </Text>
            <Text style={styles.chev}>▾</Text>
          </TouchableOpacity>

          <Text style={styles.fieldLabel}>Spouse Name</Text>
          <TextInput
            style={styles.input}
            placeholder="Enter spouse's full name"
            value={spouseName}
            onChangeText={setSpouseName}
          />

          <Text style={styles.fieldLabel}>Anniversary Date</Text>
          <TouchableOpacity
            style={styles.dropdownInput}
            onPress={() =>
              openDatePickerModal("Anniversary Date", anniversaryDate, (d) =>
                setAnniversaryDate(d)
              )
            }
          >
            <Text style={anniversaryDate ? styles.ddText : styles.ddPlaceholder}>
              {anniversaryDate || "Select anniversary date (YYYY-MM-DD)..."}
            </Text>
            <Text style={styles.chev}>📅</Text>
          </TouchableOpacity>

          {renderDialerPhoneList({
            label: "Spouse Mobile",
            items: spouseMobiles,
            setItems: setSpouseMobiles,
          })}

          <View style={styles.blockGroup}>
            <View style={styles.rowBetween}>
              <Text style={styles.fieldLabel}>Spouse Email</Text>
              <TouchableOpacity onPress={() => setSpouseEmails((prev) => [...prev, ""])}>
                <Text style={styles.addInlineLink}>+ Add</Text>
              </TouchableOpacity>
            </View>
            {(Array.isArray(spouseEmails) ? spouseEmails : []).map((em, idx) => (
              <View key={idx} style={styles.phoneRow}>
                <TextInput
                  style={[styles.input, { flex: 1, marginBottom: 0 }]}
                  placeholder="Enter spouse email"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={em || ""}
                  onChangeText={(txt) =>
                    setSpouseEmails((prev) =>
                      prev.map((r, i) => (i === idx ? txt : r))
                    )
                  }
                />
                {spouseEmails.length > 1 ? (
                  <TouchableOpacity
                    style={styles.removeMiniBtn}
                    onPress={() =>
                      setSpouseEmails((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Text style={styles.removeMiniText}>✕</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}
          </View>

          <Text style={styles.fieldLabel}>Child Name</Text>
          <TextInput
            style={styles.input}
            placeholder="Enter child's name"
            value={childName}
            onChangeText={setChildName}
          />
        </View>

        <View style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>Assistant Details</Text>
            <TouchableOpacity
              onPress={() =>
                setAssistants((prev) => [
                  ...prev,
                  {
                    assistant_type: "Assistant",
                    first_name: "",
                    last_name: "",
                    email: "",
                    dial_code: defaultDialCode,
                    phone_number: "",
                  },
                ])
              }
            >
              <Text style={styles.addInlineLink}>+ Add Assistant</Text>
            </TouchableOpacity>
          </View>

          {(Array.isArray(assistants) ? assistants : []).map((asst, idx) => (
            <View key={idx} style={styles.subCard}>
              <View style={styles.rowBetween}>
                <TouchableOpacity
                  style={styles.dialBtn}
                  onPress={() =>
                    openSearchableDropdown({
                      title: "Assistant Type",
                      options: ASSISTANT_TYPES,
                      selected: [asst?.assistant_type || "Assistant"],
                      multiple: false,
                      onApply: (picked) =>
                        setAssistants((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? { ...r, assistant_type: picked[0] || "Assistant" }
                              : r
                          )
                        ),
                    })
                  }
                >
                  <Text style={styles.dialBtnText}>
                    {asst?.assistant_type || "Assistant"} ▾
                  </Text>
                </TouchableOpacity>

                {assistants.length > 1 ? (
                  <TouchableOpacity
                    onPress={() =>
                      setAssistants((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Text style={styles.removeRowText}>Remove</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <View style={[styles.rowGap, { marginTop: 8 }]}>
                <TextInput
                  style={[styles.input, { flex: 1, marginBottom: 0 }]}
                  placeholder="First name"
                  value={asst?.first_name || ""}
                  onChangeText={(v) =>
                    setAssistants((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, first_name: v } : r))
                    )
                  }
                />
                <TextInput
                  style={[styles.input, { flex: 1, marginBottom: 0 }]}
                  placeholder="Last name"
                  value={asst?.last_name || ""}
                  onChangeText={(v) =>
                    setAssistants((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, last_name: v } : r))
                    )
                  }
                />
              </View>

              <TextInput
                style={[styles.input, { marginTop: 8 }]}
                placeholder="Email"
                keyboardType="email-address"
                autoCapitalize="none"
                value={asst?.email || ""}
                onChangeText={(v) =>
                  setAssistants((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, email: v } : r))
                  )
                }
              />

              <View style={styles.phoneRow}>
                <TouchableOpacity
                  style={styles.dialBtn}
                  onPress={() =>
                    openSearchableDropdown({
                      title: "Assistant Dial Code",
                      options: dialCodeOptions.map((d) =>
                        typeof d === "string" ? d : d.label
                      ),
                      selected: [asst?.dial_code || defaultDialCode],
                      multiple: false,
                      allowCustom: true,
                      onApply: (picked) => {
                        const code = resolveDialCode(picked[0]);
                        setAssistants((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, dial_code: code } : r
                          )
                        );
                      },
                    })
                  }
                >
                  <Text style={styles.dialBtnText}>
                    ({asst?.dial_code || defaultDialCode} ▾)
                  </Text>
                </TouchableOpacity>
                <TextInput
                  style={[styles.input, styles.phoneInput]}
                  placeholder="Phone number"
                  keyboardType="phone-pad"
                  value={asst?.phone_number || ""}
                  onChangeText={(v) =>
                    setAssistants((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, phone_number: v } : r))
                    )
                  }
                />
              </View>
            </View>
          ))}
        </View>

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Additional Details</Text>
          <Text style={styles.fieldLabel}>Importance</Text>
          <TouchableOpacity
            style={styles.dropdownInput}
            onPress={() =>
              openSearchableDropdown({
                title: "Select Importance",
                options: masters.importances,
                selected: importance ? [importance] : [],
                multiple: false,
                onApply: (picked) => setImportance(picked[0] || ""),
              })
            }
          >
            <Text style={importance ? styles.ddText : styles.ddPlaceholder}>
              {importance || "Select Importance..."}
            </Text>
            <Text style={styles.chev}>▾</Text>
          </TouchableOpacity>

          <Text style={styles.fieldLabel}>Birth Date</Text>
          <TouchableOpacity
            style={styles.dropdownInput}
            onPress={() =>
              openDatePickerModal("Birth Date", birthDate, (d) => setBirthDate(d))
            }
          >
            <Text style={birthDate ? styles.ddText : styles.ddPlaceholder}>
              {birthDate || "Select birth date (YYYY-MM-DD)..."}
            </Text>
            <Text style={styles.chev}>📅</Text>
          </TouchableOpacity>

          <View style={styles.blockGroup}>
            <View style={styles.rowBetween}>
              <Text style={styles.fieldLabel}>Met By / Met On</Text>
              <TouchableOpacity
                onPress={() =>
                  setMetByEntries((prev) => [...prev, { met_by: "", met_on: "" }])
                }
              >
                <Text style={styles.addInlineLink}>+ Add</Text>
              </TouchableOpacity>
            </View>
            {(Array.isArray(metByEntries) ? metByEntries : []).map((mb, idx) => (
              <View key={idx} style={styles.subCard}>
                <View style={styles.rowGap}>
                  <TouchableOpacity
                    style={[styles.dropdownInput, { flex: 1, marginBottom: 0 }]}
                    onPress={() =>
                      openSearchableDropdown({
                        title: "Met By User",
                        options: masters.met_by,
                        selected: mb?.met_by ? [mb.met_by] : [],
                        multiple: false,
                        onApply: (picked) =>
                          setMetByEntries((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, met_by: picked[0] || "" } : r
                            )
                          ),
                      })
                    }
                  >
                    <Text style={mb?.met_by ? styles.ddText : styles.ddPlaceholder} numberOfLines={1}>
                      {mb?.met_by || "Select User..."}
                    </Text>
                    <Text style={styles.chev}>▾</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.dropdownInput, { flex: 1, marginBottom: 0 }]}
                    onPress={() =>
                      openDatePickerModal("Met On Date", mb?.met_on || "", (d) =>
                        setMetByEntries((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, met_on: d } : r))
                        )
                      )
                    }
                  >
                    <Text style={mb?.met_on ? styles.ddText : styles.ddPlaceholder} numberOfLines={1}>
                      {mb?.met_on || "Met On Date..."}
                    </Text>
                    <Text style={styles.chev}>📅</Text>
                  </TouchableOpacity>
                </View>
                {metByEntries.length > 1 ? (
                  <TouchableOpacity
                    style={{ alignSelf: "flex-end", marginTop: 6 }}
                    onPress={() =>
                      setMetByEntries((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Text style={styles.removeRowText}>Remove</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}
          </View>

          <Text style={styles.fieldLabel}>Website</Text>
          <TextInput
            style={styles.input}
            placeholder="Enter company website URL"
            autoCapitalize="none"
            value={website}
            onChangeText={setWebsite}
          />

          <View style={styles.blockGroup}>
            <View style={styles.rowBetween}>
              <Text style={styles.fieldLabel}>Social Links</Text>
              <TouchableOpacity
                onPress={() =>
                  setSocialLinks((prev) => [
                    ...prev,
                    { platform: "linkedin", link: "" },
                  ])
                }
              >
                <Text style={styles.addInlineLink}>+ Add</Text>
              </TouchableOpacity>
            </View>
            {(Array.isArray(socialLinks) ? socialLinks : []).map((sl, idx) => (
              <View key={idx} style={styles.phoneRow}>
                <TouchableOpacity
                  style={styles.dialBtn}
                  onPress={() =>
                    openSearchableDropdown({
                      title: "Social Platform",
                      options: SOCIAL_PLATFORMS,
                      selected: [sl?.platform || "linkedin"],
                      multiple: false,
                      onApply: (picked) =>
                        setSocialLinks((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? { ...r, platform: picked[0] || "linkedin" }
                              : r
                          )
                        ),
                    })
                  }
                >
                  <Text style={styles.dialBtnText}>{sl?.platform || "Select"} ▾</Text>
                </TouchableOpacity>
                <TextInput
                  style={[styles.input, styles.phoneInput]}
                  placeholder="Enter profile link"
                  autoCapitalize="none"
                  value={sl?.link || ""}
                  onChangeText={(v) =>
                    setSocialLinks((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, link: v } : r))
                    )
                  }
                />
                {socialLinks.length > 1 ? (
                  <TouchableOpacity
                    style={styles.removeMiniBtn}
                    onPress={() =>
                      setSocialLinks((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Text style={styles.removeMiniText}>✕</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}
          </View>
        </View>

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Notes & Remarks</Text>
          <Text style={styles.fieldLabel}>Notes</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="Add any additional notes here..."
            multiline
            value={notes}
            onChangeText={setNotes}
          />
          <Text style={styles.fieldLabel}>Remarks</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="Additional remarks..."
            multiline
            value={remarks}
            onChangeText={setRemarks}
          />
        </View>

        {masters.owners.length > 0 ? (
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Owner</Text>
            <View style={styles.ownerRowWrap}>
              {masters.owners.map((ow) => {
                const active = String(selectedOwnerId) === String(ow.id);
                return (
                  <TouchableOpacity
                    key={ow.id}
                    style={[styles.ownerChip, active && styles.ownerChipActive]}
                    onPress={() => setSelectedOwnerId(String(ow.id))}
                  >
                    <Text style={[styles.ownerChipText, active && styles.ownerChipTextActive]}>
                      {active ? "● " : "○ "}
                      {ow.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : null}

        <TouchableOpacity style={styles.primaryBtn} onPress={handleSave} disabled={saving}>
          <Text style={styles.primaryBtnText}>{saving ? "Saving..." : "Save Contact"}</Text>
        </TouchableOpacity>
      </ScrollView>

      <Modal
        visible={dropdownModal.visible}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setDropdownModal((p) => ({ ...p, visible: false }))}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.pickerCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{dropdownModal.title}</Text>
              <TouchableOpacity
                onPress={() => setDropdownModal((p) => ({ ...p, visible: false }))}
              >
                <Text style={styles.closeX}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={{ padding: 12, paddingBottom: 6 }}>
              <TextInput
                style={styles.input}
                placeholder="Type to search or enter..."
                value={dropdownModal.query}
                onChangeText={(q) => setDropdownModal((p) => ({ ...p, query: q }))}
                autoFocus
              />
              {dropdownModal.allowCustom && dropdownModal.query.trim().length > 0 ? (
                <TouchableOpacity
                  style={styles.useCustomBtn}
                  onPress={() => {
                    const customVal = dropdownModal.query.trim();
                    const next = dropdownModal.multiple
                      ? Array.from(new Set([...dropdownModal.selected, customVal]))
                      : [customVal];
                    if (dropdownModal.onApply) dropdownModal.onApply(next);
                    setDropdownModal((p) => ({ ...p, visible: false, query: "" }));
                  }}
                >
                  <Text style={styles.useCustomText}>
                    Use "{dropdownModal.query.trim()}"
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <FlatList
              data={filteredDropdownOptions}
              keyExtractor={(item, i) => `${i}_${String(item)}`}
              style={{ maxHeight: 300, paddingHorizontal: 12 }}
              renderItem={({ item }) => {
                const checked = dropdownModal.selected.includes(item);
                return (
                  <TouchableOpacity
                    style={[styles.optionRow, checked && styles.optionRowActive]}
                    onPress={() => {
                      if (dropdownModal.multiple) {
                        const next = checked
                          ? dropdownModal.selected.filter((x) => x !== item)
                          : [...dropdownModal.selected, item];
                        setDropdownModal((p) => ({ ...p, selected: next }));
                      } else {
                        if (dropdownModal.onApply) dropdownModal.onApply([item]);
                        setDropdownModal((p) => ({ ...p, visible: false, query: "" }));
                      }
                    }}
                  >
                    <Text style={[styles.optionText, checked && styles.optionTextActive]}>
                      {item}
                    </Text>
                    {dropdownModal.multiple ? (
                      <Text style={styles.checkMark}>{checked ? "✓" : ""}</Text>
                    ) : null}
                  </TouchableOpacity>
                );
              }}
              ListEmptyComponent={
                <Text style={styles.emptyText}>No matching options</Text>
              }
            />

            {dropdownModal.multiple ? (
              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.clearBtn}
                  onPress={() => setDropdownModal((p) => ({ ...p, selected: [] }))}
                >
                  <Text style={styles.clearBtnText}>Clear</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.doneBtn}
                  onPress={() => {
                    if (dropdownModal.onApply) dropdownModal.onApply(dropdownModal.selected);
                    setDropdownModal((p) => ({ ...p, visible: false, query: "" }));
                  }}
                >
                  <Text style={styles.doneBtnText}>
                    Done ({dropdownModal.selected.length})
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>

      <Modal
        visible={dateModal.visible}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setDateModal((p) => ({ ...p, visible: false }))}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.pickerCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{dateModal.title}</Text>
              <TouchableOpacity onPress={() => setDateModal((p) => ({ ...p, visible: false }))}>
                <Text style={styles.closeX}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={{ padding: 14 }}>
              <Text style={styles.fieldLabel}>Day</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                {DAYS.map((d) => (
                  <TouchableOpacity
                    key={d}
                    style={[styles.dateChip, dateModal.day === d && styles.dateChipActive]}
                    onPress={() => setDateModal((p) => ({ ...p, day: d }))}
                  >
                    <Text style={[styles.dateChipText, dateModal.day === d && styles.dateChipTextActive]}>
                      {d}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.fieldLabel}>Month</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                {MONTHS.map((m) => (
                  <TouchableOpacity
                    key={m}
                    style={[styles.dateChip, dateModal.month === m && styles.dateChipActive]}
                    onPress={() => setDateModal((p) => ({ ...p, month: m }))}
                  >
                    <Text style={[styles.dateChipText, dateModal.month === m && styles.dateChipTextActive]}>
                      {m}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.fieldLabel}>Year</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                {YEARS.map((y) => (
                  <TouchableOpacity
                    key={y}
                    style={[styles.dateChip, dateModal.year === y && styles.dateChipActive]}
                    onPress={() => setDateModal((p) => ({ ...p, year: y }))}
                  >
                    <Text style={[styles.dateChipText, dateModal.year === y && styles.dateChipTextActive]}>
                      {y}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <View style={styles.rowGap}>
                <TouchableOpacity
                  style={styles.clearBtn}
                  onPress={() => {
                    if (dateModal.onConfirm) dateModal.onConfirm("");
                    setDateModal((p) => ({ ...p, visible: false }));
                  }}
                >
                  <Text style={styles.clearBtnText}>Clear Date</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.doneBtn}
                  onPress={() => {
                    const iso = `${dateModal.year}-${dateModal.month}-${dateModal.day}`;
                    if (dateModal.onConfirm) dateModal.onConfirm(iso);
                    setDateModal((p) => ({ ...p, visible: false }));
                  }}
                >
                  <Text style={styles.doneBtnText}>
                    Set {dateModal.year}-{dateModal.month}-{dateModal.day}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f5f7fa", paddingHorizontal: 16 },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  title: { fontSize: 20, fontWeight: "700", color: "#111827" },
  link: { color: "#2563eb", fontSize: 15, fontWeight: "600" },
  dupBanner: {
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  dupBannerTitle: { fontSize: 13, fontWeight: "700", color: "#b91c1c", marginBottom: 4 },
  dupBannerText: { fontSize: 12, color: "#991b1b" },
  sectionCard: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0f172a",
    marginBottom: 8,
  },
  subSectionTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: "#475569",
    textTransform: "uppercase",
    marginBottom: 6,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: "#475569",
    textTransform: "uppercase",
    marginTop: 6,
    marginBottom: 4,
  },
  blockGroup: { marginTop: 6 },
  rowBetween: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  addInlineLink: { fontSize: 12, fontWeight: "700", color: "#2563eb" },
  removeRowText: { fontSize: 12, fontWeight: "700", color: "#dc2626" },
  subCard: {
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 8,
    padding: 10,
    marginTop: 6,
    marginBottom: 6,
  },
  subCardBadge: { fontSize: 11, fontWeight: "700", color: "#2563eb" },
  rowGap: { flexDirection: "row", gap: 8, alignItems: "center" },
  phoneRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  dialBtn: {
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 11,
  },
  dialBtnText: { fontSize: 12, fontWeight: "700", color: "#0f172a" },
  phoneInput: { flex: 1, marginBottom: 0 },
  removeMiniBtn: {
    paddingHorizontal: 8,
    paddingVertical: 10,
    backgroundColor: "#fef2f2",
    borderRadius: 8,
  },
  removeMiniText: { color: "#dc2626", fontWeight: "700", fontSize: 13 },
  dropdownInput: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 10,
  },
  ddText: { fontSize: 13, fontWeight: "600", color: "#0f172a", flex: 1 },
  ddPlaceholder: { fontSize: 13, color: "#64748b", flex: 1 },
  chev: { fontSize: 13, color: "#475569", marginLeft: 8 },
  input: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 8,
    padding: 11,
    marginBottom: 10,
    fontSize: 14,
    color: "#0f172a",
  },
  textArea: { height: 76, textAlignVertical: "top" },
  ownerRowWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  ownerChip: {
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  ownerChipActive: {
    backgroundColor: "#eff6ff",
    borderColor: "#2563eb",
  },
  ownerChipText: { fontSize: 13, fontWeight: "600", color: "#334155" },
  ownerChipTextActive: { color: "#1d4ed8", fontWeight: "700" },
  scanBox: {
    backgroundColor: "#eff6ff",
    borderColor: "#bfdbfe",
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  scanLabel: { fontSize: 13, fontWeight: "700", color: "#1e40af", marginBottom: 8 },
  secondaryBtn: {
    flex: 1,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#93c5fd",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  secondaryBtnText: { color: "#1d4ed8", fontWeight: "600", fontSize: 13 },
  previewRow: { flexDirection: "row", gap: 10, marginTop: 10 },
  thumbCard: {
    flex: 1,
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 6,
    borderWidth: 1,
    borderColor: "#cbd5e1",
  },
  thumbImg: { width: "100%", height: 90, borderRadius: 6, resizeMode: "cover" },
  thumbFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 4,
  },
  thumbSide: { fontSize: 11, fontWeight: "700", color: "#334155" },
  removeThumb: { fontSize: 11, fontWeight: "700", color: "#dc2626" },
  extractBtn: {
    backgroundColor: "#16a34a",
    paddingVertical: 11,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 10,
  },
  extractBtnText: { color: "#fff", fontWeight: "700", fontSize: 14 },
  scanningHint: { fontSize: 12, color: "#1e40af", marginTop: 6, fontWeight: "600" },
  primaryBtn: {
    backgroundColor: "#2563eb",
    padding: 14,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 4,
  },
  primaryBtnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    padding: 16,
  },
  pickerCard: {
    backgroundColor: "#fff",
    borderRadius: 14,
    maxHeight: "82%",
    overflow: "hidden",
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
  modalTitle: { fontSize: 16, fontWeight: "700", color: "#0f172a" },
  closeX: { fontSize: 18, fontWeight: "700", color: "#64748b" },
  useCustomBtn: {
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#93c5fd",
    borderRadius: 8,
    padding: 8,
    marginBottom: 4,
  },
  useCustomText: { fontSize: 12, fontWeight: "700", color: "#1d4ed8" },
  optionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  optionRowActive: { backgroundColor: "#eff6ff" },
  optionText: { fontSize: 13, color: "#1e293b", flex: 1 },
  optionTextActive: { fontWeight: "700", color: "#1d4ed8" },
  checkMark: { fontSize: 14, fontWeight: "700", color: "#2563eb" },
  emptyText: { textAlign: "center", paddingVertical: 18, color: "#64748b", fontSize: 13 },
  dateChip: {
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginRight: 6,
  },
  dateChipActive: { backgroundColor: "#2563eb", borderColor: "#2563eb" },
  dateChipText: { fontSize: 12, fontWeight: "600", color: "#334155" },
  dateChipTextActive: { color: "#fff" },
  modalFooter: {
    flexDirection: "row",
    gap: 10,
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
  },
  clearBtn: {
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#cbd5e1",
  },
  clearBtnText: { fontWeight: "700", color: "#334155", fontSize: 13 },
  doneBtn: {
    flex: 1,
    backgroundColor: "#2563eb",
    paddingVertical: 11,
    borderRadius: 8,
    alignItems: "center",
  },
  doneBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
});


