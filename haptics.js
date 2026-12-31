import { Platform, Vibration } from "react-native";
import * as Haptics from "expo-haptics";

export async function triggerSelectionHaptic() {
  try {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  } catch {
    // Ignore if unavailable
  }
  // Android fallback when system "Touch Feedback" is disabled
  if (Platform.OS === "android") {
    Vibration.vibrate(35);
  }
}

export async function triggerLightHaptic() {
  try {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch {
    // Ignore if unavailable
  }
  if (Platform.OS === "android") {
    Vibration.vibrate(20);
  }
}

export async function triggerSuccessHaptic() {
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Ignore if unavailable
  }
  if (Platform.OS === "android") {
    Vibration.vibrate(30);
  }
}

export async function triggerErrorHaptic() {
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  } catch {
    // Ignore if unavailable
  }
  if (Platform.OS === "android") {
    Vibration.vibrate([0, 40, 60, 40]);
  }
}
