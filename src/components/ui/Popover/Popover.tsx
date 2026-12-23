import { useEffect, useMemo, useState } from "react";
import { type GestureResponderEvent, Modal as RNModal, Pressable, ScrollView, useWindowDimensions, View, type ViewInstance } from "react-native";
import { useModalBack } from "@ui/Modal";

type AnchorPosition =
  | "bottom-start" | "bottom-end" | "bottom"
  | "left-start" | "left-end"
  | "right-start" | "right-end";

type PopoverProps = {
  visible: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<ViewInstance | null>;
  children: React.ReactNode;
  anchorPosition?: AnchorPosition;
  /** Disable the outer scroll view when the content owns a virtualized list. */
  scrollable?: boolean;
};

const GAP = 4;
const VIEWPORT_PADDING = 16;

function calcTop(
  position: AnchorPosition,
  y: number,
  height: number,
  contentHeight: number,
  windowHeight: number,
): number {
  const raw = position.startsWith("left") || position.startsWith("right")
    ? position.endsWith("end") ? y + height - contentHeight : y
    : position.startsWith("bottom") ? y + height + GAP
    : y - contentHeight - GAP;

  return Math.max(VIEWPORT_PADDING, Math.min(raw, windowHeight - contentHeight - VIEWPORT_PADDING));
}

function calcLeft(
  position: AnchorPosition,
  x: number,
  width: number,
  contentWidth: number,
  windowWidth: number,
): number {
  const raw = position.startsWith("left") ? x - contentWidth - GAP
    : position.startsWith("right") ? x + width + GAP
    : position === "bottom-end" ? x + width - contentWidth
    : position === "bottom" ? x + width / 2 - contentWidth / 2
    : x;

  return Math.max(VIEWPORT_PADDING, Math.min(raw, windowWidth - contentWidth - VIEWPORT_PADDING));
}

export function Popover({
  visible,
  onClose,
  anchorRef,
  children,
  anchorPosition = "bottom-start",
  scrollable = true,
}: PopoverProps) {
  const [triggerRect, setTriggerRect] = useState({ x: 0, y: 0, width: 0, height: 0 });
  const [contentSize, setContentSize] = useState({ width: 0, height: 0 });
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const onBackShow = useModalBack(visible, onClose);

  useEffect(() => {
    if (!visible || !anchorRef.current) return;
    let active = true;
    anchorRef.current.measureInWindow((x, y, width, height) => {
      if (active) setTriggerRect({ x, y, width, height });
    });
    return () => { active = false; };
  }, [visible, anchorRef, windowWidth, windowHeight]);

  const top = useMemo(
    () => calcTop(anchorPosition, triggerRect.y, triggerRect.height, contentSize.height, windowHeight),
    [anchorPosition, triggerRect.y, triggerRect.height, contentSize.height, windowHeight],
  );

  const left = useMemo(
    () => calcLeft(anchorPosition, triggerRect.x, triggerRect.width, contentSize.width, windowWidth),
    [anchorPosition, triggerRect.x, triggerRect.width, contentSize.width, windowWidth],
  );

  const content = (
    <Pressable
      accessible={false}
      style={{ flexShrink: 1 }}
      onPress={(e: GestureResponderEvent) => e.stopPropagation()}
    >
      {children}
    </Pressable>
  );

  return (
    <RNModal transparent visible={visible} onRequestClose={onClose} onShow={onBackShow} animationType="fade">
      <Pressable testID="popover-backdrop" className="flex-1" onPress={onClose}>
        <View
          testID="popover-content"
          className="bg-surface border border-border rounded-xl p-2"
          style={{
            position: "absolute",
            top,
            left,
            maxWidth: Math.min(windowWidth * 0.85, Math.max(0, windowWidth - VIEWPORT_PADDING * 2)),
            maxHeight: Math.max(0, windowHeight - VIEWPORT_PADDING * 2),
            boxShadow: "0 4px 16px rgba(0, 0, 0, 0.2), 0 0 8px rgba(156, 163, 175, 0.5)",
          }}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            setContentSize({ width, height });
          }}
        >
          {scrollable ? <ScrollView style={{ flexShrink: 1 }}>{content}</ScrollView> : content}
        </View>
      </Pressable>
    </RNModal>
  );
}
