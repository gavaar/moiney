import type { ReactNode } from "react";
import type { ColorValue, TextStyle } from "react-native";
import Svg, { G, Path, Rect } from "react-native-svg";
import { Boiler, BombPipe, FeedPipe, InstantPipe, OverflowPipe, PipeLifecycle, Settlement, Valve } from "./components";

type Artwork = {
  viewBox: string;
  render: (paint: ColorValue) => ReactNode;
};

const ARTWORK = {
  boiler: {
    viewBox: "349 147 556 998",
    render: Boiler,
  },
  "bomb-pipe": {
    viewBox: "314 187 684 918",
    render: BombPipe,
  },
  "feed-pipe": {
    viewBox: "244 432 746 475",
    render: FeedPipe,
  },
  "instant-pipe": {
    viewBox: "241 483 772 363",
    render: InstantPipe,
  },
  "overflow-pipe": {
    viewBox: "130 384 1040 558",
    render: OverflowPipe,
  },
  valve: {
    viewBox: "482 532 290 322",
    render: Valve,
  },
  "pipe-creation": {
    viewBox: "0 0 24 24",
    render: paint => PipeLifecycle(paint, "creation"),
  },
  "pipe-deletion": {
    viewBox: "0 0 24 24",
    render: paint => PipeLifecycle(paint, "deletion"),
  },
  "pipe-fork": {
    viewBox: "0 0 24 24",
    render: () => (
      <>
        <Path d="M9 4H15V7C15 10 21 11 21 16V21H16V16C16 14 13 13 12 11.5C11 13 8 14 8 16V21H3V16C3 11 9 10 9 7Z" />
        <Rect x={7.5} y={1} width={9} height={3.5} rx={1} />
        <Rect x={1.5} y={19.5} width={8} height={3.5} rx={1} />
        <Rect x={14.5} y={19.5} width={8} height={3.5} rx={1} />
      </>
    ),
  },
  settlement: {
    viewBox: "0 0 24 24",
    render: Settlement,
  },
} satisfies Record<string, Artwork>;

export type InternalIconName = keyof typeof ARTWORK;

type Props = {
  name: InternalIconName;
  size: number;
  color: ColorValue;
  style?: TextStyle;
  testID?: string;
};

export function InternalIcon({ name, size, color, style, testID }: Props) {
  const artwork = ARTWORK[name];

  return (
    <Svg width={size} height={size} viewBox={artwork.viewBox} preserveAspectRatio="xMidYMid meet" style={style} testID={testID}>
      <G fill={color}>{artwork.render(color)}</G>
    </Svg>
  );
}
