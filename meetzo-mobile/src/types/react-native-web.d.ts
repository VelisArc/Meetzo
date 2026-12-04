declare module "react-native-web" {
  import type { ComponentPropsWithoutRef, ComponentType, CSSProperties } from "react";

  type ViewProps = ComponentPropsWithoutRef<"div"> & { className?: string };
  type ScrollViewProps = ViewProps & {
    horizontal?: boolean;
    showsHorizontalScrollIndicator?: boolean;
    contentContainerStyle?: CSSProperties;
  };
  type PressableProps = ComponentPropsWithoutRef<"button"> & {
    className?: string;
    onPress?: () => void;
  };
  type TextInputProps = ComponentPropsWithoutRef<"input"> & {
    className?: string;
    onChangeText?: (value: string) => void;
  };
  type ActivityIndicatorProps = {
    className?: string;
    size?: "small" | "large";
    color?: string;
  };

  export const ActivityIndicator: ComponentType<ActivityIndicatorProps>;
  export const Pressable: ComponentType<PressableProps>;
  export const ScrollView: ComponentType<ScrollViewProps>;
  export const Text: ComponentType<ComponentPropsWithoutRef<"span"> & { className?: string }>;
  export const TextInput: ComponentType<TextInputProps>;
  export const View: ComponentType<ViewProps>;
}
