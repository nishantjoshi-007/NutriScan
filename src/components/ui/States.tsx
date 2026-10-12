import React from "react";
import { ActivityIndicator, StyleProp, View, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import AppText from "./AppText";
import Button from "./Button";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

const useStyles = makeStyles((t) => ({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: t.spacing.xxxl, gap: t.spacing.sm },
  inline: { alignItems: "center", justifyContent: "center", paddingVertical: t.spacing.xxxl, gap: t.spacing.sm },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: t.colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: t.spacing.sm,
  },
  actions: { marginTop: t.spacing.lg, gap: t.spacing.sm, alignSelf: "stretch" },
  overlay: {
    position: "absolute",
    inset: 0,
    backgroundColor: t.colors.overlayStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  overlayCard: {
    backgroundColor: t.colors.surface,
    borderRadius: t.radii.lg,
    padding: t.spacing.xxxl,
    alignItems: "center",
    gap: t.spacing.sm,
    minWidth: 220,
  },
}));

export interface SpinnerProps {
  size?: "small" | "large";
  color?: string;
  style?: StyleProp<ViewStyle>;
}

/** The one spinner (replaces UI Kitten Spinner and ad-hoc ActivityIndicators). */
export function Spinner({ size = "large", color, style }: SpinnerProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  return (
    <ActivityIndicator
      size={size}
      color={color ?? theme.colors.accent}
      style={style}
      accessibilityLabel={t("common.loading")}
    />
  );
}

export interface LoadingStateProps {
  title?: string;
  subtitle?: string;
  /** fill the screen (default) or sit inline inside a list. */
  inline?: boolean;
  /** Modal-style overlay over the current content. */
  overlay?: boolean;
  testID?: string;
}

export function LoadingState({ title, subtitle, inline, overlay, testID }: LoadingStateProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const body = (
    <>
      <Spinner />
      <AppText variant="bodyStrong" center>
        {title ?? t("common.loading")}
      </AppText>
      {subtitle ? (
        <AppText variant="caption" color="inkSecondary" center>
          {subtitle}
        </AppText>
      ) : null}
    </>
  );
  if (overlay) {
    return (
      <View style={styles.overlay} testID={testID} accessibilityViewIsModal>
        <View style={styles.overlayCard}>{body}</View>
      </View>
    );
  }
  return (
    <View style={inline ? styles.inline : styles.center} testID={testID} accessibilityLiveRegion="polite">
      {body}
    </View>
  );
}

export interface EmptyStateProps {
  icon?: IoniconName;
  title: string;
  subtitle?: string;
  action?: { label: string; onPress: () => void; icon?: IoniconName };
  secondaryAction?: { label: string; onPress: () => void };
  /** Compact variant for lists. */
  inline?: boolean;
  tone?: "neutral" | "danger";
  testID?: string;
}

/** Empty and error states share one layout; `tone="danger"` is the error look. */
export function EmptyState({
  icon = "search-outline",
  title,
  subtitle,
  action,
  secondaryAction,
  inline,
  tone = "neutral",
  testID,
}: EmptyStateProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const iconColor = tone === "danger" ? theme.colors.danger : theme.colors.inkMuted;
  return (
    <View style={inline ? styles.inline : styles.center} testID={testID}>
      <View style={styles.iconCircle}>
        <Ionicons name={icon} size={40} color={iconColor} />
      </View>
      <AppText variant="subheading" center>
        {title}
      </AppText>
      {subtitle ? (
        <AppText variant="body" color="inkSecondary" center>
          {subtitle}
        </AppText>
      ) : null}
      {action || secondaryAction ? (
        <View style={styles.actions}>
          {action ? <Button label={action.label} onPress={action.onPress} icon={action.icon} /> : null}
          {secondaryAction ? (
            <Button label={secondaryAction.label} onPress={secondaryAction.onPress} variant="secondary" />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export interface ErrorStateProps {
  message: string;
  /** Defaults to the generic "Error" heading. */
  title?: string;
  onRetry?: () => void;
  onBack?: () => void;
  /** Compact variant for a section of a screen (the rest stays usable). */
  inline?: boolean;
  testID?: string;
}

/** Failure with a way out: retry, back, or both. Every loading path that can fail ends here. */
export function ErrorState({ message, title, onRetry, onBack, inline, testID }: ErrorStateProps) {
  const { t } = useTranslation();
  // Live region only: an `accessible` wrapper would swallow the retry / back buttons on iOS.
  return (
    <View accessibilityLiveRegion="polite">
      <EmptyState
        icon="alert-circle-outline"
        tone="danger"
        title={title ?? t("common.error")}
        subtitle={message}
        action={onRetry ? { label: t("common.retry"), onPress: onRetry, icon: "refresh" } : undefined}
        secondaryAction={onBack ? { label: t("common.back"), onPress: onBack } : undefined}
        inline={inline}
        testID={testID}
      />
    </View>
  );
}
