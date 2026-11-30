// Types for SquishSwitch.jsx (React Bits, JavaScript + CSS variant, kept as shipped).

import type { JSX } from "react";

export type SquishSwitchProps = {
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
  trackColor?: string;
  trackOnColor?: string;
  thumbColor?: string;
  thumbOnColor?: string;
  width?: number;
  height?: number;
  radius?: number;
  speed?: number;
  stretch?: number;
  hoverScale?: number;
  colorDuration?: number;
  ariaLabel?: string;
  className?: string;
  id?: string;
};

declare function SquishSwitch(props: SquishSwitchProps): JSX.Element;
export default SquishSwitch;
