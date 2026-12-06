import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { useKeyboardHeight } from "@/lib/hooks";

export function useExpenseKeyboard(formVisible: boolean) {
  const nativeKeyboardHeight = useKeyboardHeight();
  const [webKeyboardVisible, setWebKeyboardVisible] = useState(false);

  useEffect(() => {
    if (!formVisible || Platform.OS !== "web") return;
    const viewport = window.visualViewport;
    if (!viewport) return;

    const update = () => {
      const layoutHeight = document.documentElement.clientHeight || window.innerHeight;
      // Ignore pinch zoom and small changes from browser chrome.
      setWebKeyboardVisible(viewport.scale === 1 && layoutHeight - viewport.height > 100);
    };
    update();
    viewport.addEventListener("resize", update);
    window.addEventListener("resize", update);
    return () => {
      viewport.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
    };
  }, [formVisible]);

  return formVisible && (nativeKeyboardHeight > 0 || webKeyboardVisible);
}
