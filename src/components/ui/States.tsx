import React from "react";
import { ActivityIndicator, DimensionValue, StyleProp, View, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import AppText from "./AppText";
import Button from "./Button";
import { Icon, type IconName } from "./Icon";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

const useStyles = makeStyles((t) => ({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: t.spacing.xxxl, gap: t.spacing.sm },
  inlineSpinner: { alignItems: "center", justifyContent: "center", paddingVertical: t.spacing.xxxl, gap: t.spacing.sm },
  overlay: {
    position: "absolute",
    inset: 0,
    backgroundColor: t.colors.overlayStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  overlayCard: {
    backgroundColor: t.colors.surface,
    borderRadius: t.radii.card,
    padding: t.spacing.xxxl,
    alignItems: "center",
    gap: t.spacing.sm,
    minWidth: 220,
  },
  // `.state`: icon well, one sentence, actions
  state: { alignItems: "center", gap: t.spacing.md, paddingTop: 22, paddingHorizontal: 18, paddingBottom: 20 },
  statePage: { flex: 1, justifyContent: "center", paddingTop: 72 },
  stateIcon: {
    width: 56,
    height: 56,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  stateText: { maxWidth: 300, gap: 4, alignItems: "center" },
  actsInline: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 10 },
  actsPage: { flexDirection: "row", gap: 10, alignSelf: "stretch", marginTop: t.spacing.md },
  actPage: { flex: 1, paddingHorizontal: t.spacing.md },
  // `.sk*`: plain sage blocks, no shimmer; one step darker inside cards so they show in dark
  sk: { backgroundColor: t.colors.surfaceAlt, borderRadius: t.radii.pill },
  skInCard: { backgroundColor: t.colors.surfaceAltStrong },
  skCard: { backgroundColor: t.colors.surface, borderRadius: t.radii.card, overflow: "hidden", ...t.shadows.card },
  skRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingVertical: 13,
    paddingHorizontal: 14,
    minHeight: 72,
  },
  skRowDivider: { borderTopWidth: 1, borderTopColor: t.colors.border },
  skStack: { gap: t.spacing.sm },
  skStackEnd: { gap: t.spacing.sm, alignItems: "flex-end" },
  skUsual: { padding: 14, paddingTop: t.spacing.lg, paddingBottom: 18 },
  skHead: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm, minHeight: 44 },
  skTubes: { flexDirection: "row", gap: 6 },
  skCol: { flex: 1, alignItems: "center" },
  skLines: { gap: 10 },
}));

export interface SpinnerProps {
  size?: "small" | "large";
  color?: string;
  style?: StyleProp<ViewStyle>;
}

/** The one spinner, for short waits inside a control. Screens loading content use a skeleton. */
export function Spinner({ size = "large", color, style }: SpinnerProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  return (
    <ActivityIndicator
      size={size}
      color={color ?? theme.colors.accentBright}
      style={style}
      accessibilityLabel={t("common.loading")}
    />
  );
}

export interface SkeletonProps {
  width?: DimensionValue;
  height?: number;
  /** Defaults to a pill; 10 for tags. */
  radius?: number;
  /** Inside a card: one step darker (sunk-2). */
  inCard?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** One skeleton block (`.sk`). Decorative: the container announces "Loading". */
export function Skeleton({ width = "100%", height = 14, radius, inCard, style }: SkeletonProps) {
  const styles = useStyles();
  return (
    <View
      style={[
        styles.sk,
        inCard && styles.skInCard,
        { width, height },
        radius !== undefined && { borderRadius: radius },
        style,
      ]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    />
  );
}

function SkeletonRows({ count }: { count: number }) {
  const styles = useStyles();
  const widths: [number, number][] = [
    [92, 140],
    [120, 170],
    [72, 130],
  ];
  return (
    <View style={styles.skCard}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.skRow, i > 0 && styles.skRowDivider]}>
          <View style={styles.skStack}>
            <Skeleton inCard width={widths[i % 3][0]} />
            <Skeleton inCard width={widths[i % 3][1]} />
          </View>
          <View style={styles.skStackEnd}>
            <Skeleton inCard width={84} height={30} radius={10} />
            <Skeleton inCard width={44} />
          </View>
        </View>
      ))}
    </View>
  );
}

function SkeletonGauges() {
  const styles = useStyles();
  return (
    <View style={[styles.skCard, styles.skUsual]}>
      <View style={styles.skHead}>
        <Skeleton inCard width={32} height={32} />
        <Skeleton inCard width={170} height={18} />
      </View>
      <Skeleton inCard width="84%" style={{ marginTop: 6, marginBottom: 18 }} />
      <View style={styles.skTubes}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={styles.skCol}>
            <Skeleton inCard width={64} style={{ marginBottom: 11 }} />
            <Skeleton inCard width={46} height={132} />
            <Skeleton inCard width={48} height={20} style={{ marginTop: 12 }} />
            <Skeleton inCard width={58} style={{ marginTop: 6 }} />
            <Skeleton inCard width={40} style={{ marginTop: 8 }} />
          </View>
        ))}
      </View>
    </View>
  );
}

function SkeletonLines() {
  const styles = useStyles();
  return (
    <View style={styles.skLines}>
      <Skeleton width="62%" height={22} />
      <Skeleton width="92%" />
      <Skeleton width="78%" />
      <Skeleton height={44} radius={10} style={{ marginTop: 4 }} />
    </View>
  );
}

export interface LoadingStateProps {
  title?: string;
  subtitle?: string;
  /**
   * Skeleton shape (DESIGN.md "Loading (skeleton in sunk)"): rows = a list card, gauges = the
   * usual-day card, lines = a heading and text. Omit for the spinner (a short wait with a message).
   */
  skeleton?: "rows" | "gauges" | "lines";
  /** Rows in the `rows` skeleton. */
  rows?: number;
  /** fill the screen (default) or sit inline inside a list. */
  inline?: boolean;
  /** Modal-style overlay over the current content. */
  overlay?: boolean;
  testID?: string;
}

export function LoadingState({ title, subtitle, skeleton, rows = 3, inline, overlay, testID }: LoadingStateProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const label = title ?? t("common.loading");

  if (skeleton) {
    return (
      <View
        testID={testID}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        accessibilityState={{ busy: true }}
      >
        {skeleton === "rows" ? <SkeletonRows count={rows} /> : null}
        {skeleton === "gauges" ? <SkeletonGauges /> : null}
        {skeleton === "lines" ? <SkeletonLines /> : null}
      </View>
    );
  }

  const body = (
    <>
      <Spinner />
      <AppText variant="bodyStrong" center>
        {label}
      </AppText>
      {subtitle ? (
        <AppText variant="bodySmall" color="inkMuted" center>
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
    <View style={inline ? styles.inlineSpinner : styles.center} testID={testID} accessibilityLiveRegion="polite">
      {body}
    </View>
  );
}

interface StateAction {
  label: string;
  onPress: () => void;
  symbol?: IconName;
  /** @deprecated Ionicons name. */
  icon?: IoniconName;
}

export interface EmptyStateProps {
  /** Kit icon in the sage well. */
  symbol?: IconName;
  /** @deprecated Ionicons name. */
  icon?: IoniconName;
  /** The one sentence (`.state-t`). */
  title: string;
  subtitle?: string;
  action?: StateAction;
  secondaryAction?: { label: string; onPress: () => void };
  /** Compact variant inside a section (small buttons in a row). */
  inline?: boolean;
  /** danger = error copy (alert icon, announced). The well stays neutral: the words carry it. */
  tone?: "neutral" | "danger";
  testID?: string;
}

/** Empty and error states share one layout (`.state`): icon well, one sentence, actions. */
export function EmptyState({
  symbol,
  icon,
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
  const fallback: IconName = tone === "danger" ? "alert" : "bowl";
  const iconColor = theme.colors.inkSecondary;
  const hasActions = !!(action || secondaryAction);
  return (
    <View style={[styles.state, !inline && styles.statePage]} testID={testID}>
      <View style={styles.stateIcon}>
        {icon && !symbol ? (
          <Ionicons name={icon} size={28} color={iconColor} />
        ) : (
          <Icon name={symbol ?? fallback} size={28} color={iconColor} />
        )}
      </View>
      <View style={styles.stateText} accessible accessibilityRole={tone === "danger" ? "alert" : "text"}>
        <AppText variant="bodyLarge" center>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="bodySmall" color="inkMuted" center>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {hasActions && inline ? (
        <View style={styles.actsInline}>
          {secondaryAction ? (
            <Button label={secondaryAction.label} onPress={secondaryAction.onPress} variant="secondary" size="sm" />
          ) : null}
          {action ? (
            <Button
              label={action.label}
              onPress={action.onPress}
              symbol={action.symbol}
              icon={action.icon}
              variant="secondary"
              size="sm"
            />
          ) : null}
        </View>
      ) : null}
      {hasActions && !inline ? (
        <View style={styles.actsPage}>
          {secondaryAction ? (
            <Button
              label={secondaryAction.label}
              onPress={secondaryAction.onPress}
              variant="secondary"
              style={styles.actPage}
            />
          ) : null}
          {action ? (
            <Button
              label={action.label}
              onPress={action.onPress}
              symbol={action.symbol}
              icon={action.icon}
              style={styles.actPage}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export interface ErrorStateProps {
  message: string;
  /** Optional heading above the sentence; the prototype shows the sentence alone. */
  title?: string;
  onRetry?: () => void;
  onBack?: () => void;
  /** Compact variant for a section of a screen (the rest stays usable). */
  inline?: boolean;
  testID?: string;
}

/** Failure with a way out: Try again, Back, or both. Every loading path that can fail ends here. */
export function ErrorState({ message, title, onRetry, onBack, inline, testID }: ErrorStateProps) {
  const { t } = useTranslation();
  // Live region only: an `accessible` wrapper would swallow the retry / back buttons on iOS.
  return (
    <View accessibilityLiveRegion="polite" style={inline ? undefined : { flex: 1 }}>
      <EmptyState
        symbol="alert"
        tone="danger"
        title={title ?? message}
        subtitle={title ? message : undefined}
        action={onRetry ? { label: t("common.retry"), onPress: onRetry } : undefined}
        secondaryAction={onBack ? { label: t("common.back"), onPress: onBack } : undefined}
        inline={inline}
        testID={testID}
      />
    </View>
  );
}
