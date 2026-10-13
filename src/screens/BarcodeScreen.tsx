import { useEffect, useRef, useState } from "react";
import { AppState, Linking, StyleSheet, View, useWindowDimensions } from "react-native";
import { CameraView, useCameraPermissions, type BarcodeScanningResult, type BarcodeType } from "expo-camera";
import * as Haptics from "expo-haptics";
import { StatusBar } from "expo-status-bar";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ScreenProps } from "../types/navigation";
import barcodeService, { isBarcodeLookupError, type BarcodeProduct } from "../services/barcodeService";
import { useIsOnline } from "../network/NetworkProvider";
import { logger } from "../utils/logger";
import { atDisplayPrecision } from "../utils/dishAnalysis";
import {
  PHOSPHATE_CODE_PATTERN,
  PHOSPHATE_NAME_PATTERN,
  nutrientBand,
  phosphateAdditiveFlag,
  scaleNutrients,
} from "../utils/verdict";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import {
  AppText,
  BackButton,
  Button,
  EmptyState,
  ErrorState,
  FOOTER_SPACE,
  FooterBar,
  Icon,
  IconButton,
  Notice,
  NutrientCard,
  Screen,
  ScreenHeader,
  Skeleton,
  SourceLine,
  formatNumber,
} from "../components/ui";

/** Retail food barcodes (EAN / UPC) plus Code 128, which some shops print on their own packs. */
export const BARCODE_TYPES: BarcodeType[] = ["ean13", "ean8", "upc_a", "upc_e", "code128"];

/** Scan window (barcode.html `.scan-win`): 300 × 196, narrower on small phones. */
/** Ask on the first visit; afterwards only read the stored answer. Module-level so the hook stays stable. */
const PERMISSION_OPTIONS = { request: true };
const WINDOW_W = 300;
const WINDOW_H = 196;

type Phase =
  | { kind: "scanning" }
  | { kind: "looking"; code: string }
  | { kind: "found"; product: BarcodeProduct }
  | { kind: "not_found"; code: string }
  | { kind: "error"; code: string; reason: "network" | "invalid_response" };

const useStyles = makeStyles((t) => ({
  // The live feed is dark in both themes (barcode.html `.phone.scan`).
  root: { backgroundColor: t.colors.dock },
  top: {
    position: "absolute",
    left: t.spacing.lg,
    right: t.spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  torchOn: { backgroundColor: t.colors.onDock },
  center: { position: "absolute", left: 0, right: 0, alignItems: "center", gap: t.spacing.xxl },
  window: { borderRadius: t.radii.card },
  paused: { opacity: 0.4 },
  bracket: { position: "absolute", width: 40, height: 40, borderColor: t.colors.onDock },
  tl: { top: -6, left: -6, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 26 },
  tr: { top: -6, right: -6, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 26 },
  bl: { bottom: -6, left: -6, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 26 },
  br: { bottom: -6, right: -6, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 26 },
  hint: { paddingHorizontal: t.spacing.xxl, gap: 4 },
  hintSub: { opacity: 0.8 },
  foot: { position: "absolute", left: t.spacing.lg, right: t.spacing.lg, alignItems: "center" },
  footNotice: { alignSelf: "stretch" },
  // result / lookup
  busy: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm, marginTop: 2, marginBottom: 18 },
  skGap8: { marginTop: t.spacing.sm },
  skGap14: { marginTop: 14 },
  skGap20: { marginTop: 20 },
  skGap18: { marginTop: 18 },
  skHead: { marginTop: 28, marginBottom: t.spacing.md },
  grid: { gap: 10 },
  gridRow: { flexDirection: "row", gap: 10 },
  portionLine: { marginTop: 6 },
  sectionHead: { marginTop: 26, marginBottom: 10, marginHorizontal: 2 },
  notice: { marginTop: 14 },
  ingredients: { marginTop: t.spacing.sm, marginHorizontal: 2 },
  disclaimer: { marginTop: 20, marginHorizontal: t.spacing.sm },
  attribution: { marginTop: t.spacing.sm, marginHorizontal: t.spacing.sm },
  footerButton: { flex: 1, paddingHorizontal: t.spacing.md },
  fill: { flex: 1 },
}));

/** The phosphate additives named in a label's ingredient list ("sodium phosphate", "E450"), at most three. */
export function phosphateAdditiveNames(ingredients: string | null): string[] {
  if (!ingredients) return [];
  const names = ingredients
    .split(/[,;()[\]]/)
    .map((part) => (part.split(":").pop() ?? "").trim())
    .filter((part) => part !== "" && (PHOSPHATE_NAME_PATTERN.test(part) || PHOSPHATE_CODE_PATTERN.test(part)));
  return Array.from(new Set(names)).slice(0, 3);
}

/**
 * Barcode scan + packaged-food result (barcode.html, D-046). Scans EAN / UPC / Code 128, looks the
 * code up once in Open Food Facts, and shows the label's K / P / Na per serving with the
 * phosphate-additive flag. A missing label value is "Not available", never a default.
 * Lookups need the network (D-036): offline, scanning pauses with a notice.
 */
export default function BarcodeScreen({ navigation }: ScreenProps<"Barcode">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const online = useIsOnline();
  const [permission, requestPermission, getPermission] = useCameraPermissions(PERMISSION_OPTIONS);
  const [phase, setPhase] = useState<Phase>({ kind: "scanning" });
  const [torch, setTorch] = useState(false);
  const [ready, setReady] = useState(false);
  const [mountFailed, setMountFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** The code being handled; the scanner fires many times per second for the same code. */
  const handled = useRef<string | null>(null);

  // Re-read the permission when the user comes back from the phone's settings.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void getPermission();
    });
    return () => subscription.remove();
  }, [getPermission]);

  const goBack = () => navigation.goBack();
  const typeName = () => navigation.navigate("Confirm", { query: "" });

  const lookup = async (code: string) => {
    setPhase({ kind: "looking", code });
    try {
      const product = await barcodeService.lookup(code);
      setPhase({ kind: "found", product });
    } catch (error) {
      if (isBarcodeLookupError(error) && error.kind === "not_found") {
        setPhase({ kind: "not_found", code });
      } else {
        logger.warn("Barcode lookup failed", isBarcodeLookupError(error) ? error.kind : "unknown");
        const reason =
          isBarcodeLookupError(error) && error.kind === "invalid_response" ? "invalid_response" : "network";
        setPhase({ kind: "error", code, reason });
      }
    }
  };

  const onScanned = ({ data }: BarcodeScanningResult) => {
    const code = data.trim();
    if (handled.current !== null || code === "") return;
    handled.current = code;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    void lookup(code);
  };

  const scanAgain = () => {
    handled.current = null;
    setPhase({ kind: "scanning" });
  };

  const useProduct = (product: BarcodeProduct) => {
    const dishName = product.name ?? t("barcode.unnamed");
    navigation.navigate("Portion", {
      foodId: null,
      dishName,
      // Only a real label serving is prefilled; a per-100 g label never claims a 100 g serving.
      ...(product.servingGrams !== null ? { suggestedGrams: product.servingGrams } : {}),
      modelEstimate: {
        dishName,
        per100g: product.per100g,
        ingredients: product.ingredientsText ? [product.ingredientsText] : [],
        portionGrams: product.servingGrams,
      },
      source: "barcode",
      barcode: product.code,
    });
  };

  // ---- Page states ----
  if (phase.kind === "looking") {
    return (
      <Screen header={<ScreenHeader onBack={goBack} />} testID="barcode-looking">
        <View style={styles.busy} accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }}>
          <Icon name="barcode" size={20} color={theme.colors.inkMuted} />
          <AppText variant="bodySmall" color="inkMuted">
            {t("barcode.lookingUp", { code: phase.code })}
          </AppText>
        </View>
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Skeleton width="78%" height={52} radius={10} />
          <Skeleton width="46%" height={52} radius={10} style={styles.skGap8} />
          <Skeleton width="52%" height={20} radius={10} style={styles.skGap14} />
          <Skeleton width="74%" height={20} radius={10} style={styles.skGap14} />
          <Skeleton height={132} radius={theme.radii.card} style={styles.skGap20} />
          <Skeleton height={52} style={styles.skGap18} />
          <Skeleton width="58%" height={24} radius={10} style={styles.skHead} />
          <View style={styles.grid}>
            <View style={styles.gridRow}>
              <Skeleton width="48.5%" height={124} radius={theme.radii.card} />
              <Skeleton width="48.5%" height={124} radius={theme.radii.card} />
            </View>
            <View style={styles.gridRow}>
              <Skeleton width="48.5%" height={124} radius={theme.radii.card} />
              <Skeleton width="48.5%" height={124} radius={theme.radii.card} />
            </View>
          </View>
        </View>
      </Screen>
    );
  }

  if (phase.kind === "found") {
    return <FoundView product={phase.product} onBack={goBack} onScanAgain={scanAgain} onUse={useProduct} />;
  }

  if (phase.kind === "not_found") {
    return (
      <Screen scroll={false} testID="barcode-not-found">
        <ScreenHeader onBack={goBack} />
        <EmptyState
          symbol="barcode"
          title={t("barcode.notFound")}
          subtitle={t("barcode.codeLine", { code: phase.code })}
          action={{ label: t("barcode.typeInstead"), symbol: "type", onPress: typeName }}
          secondaryAction={{ label: t("barcode.scanAgain"), onPress: scanAgain }}
        />
      </Screen>
    );
  }

  if (phase.kind === "error") {
    const code = phase.code;
    return (
      <Screen scroll={false} testID="barcode-error">
        <ScreenHeader onBack={goBack} />
        <ErrorState
          message={phase.reason === "invalid_response" ? t("barcode.errorInvalid") : t("barcode.errorNetwork")}
          onRetry={() => void lookup(code)}
          onBack={goBack}
        />
      </Screen>
    );
  }

  if (permission && !permission.granted) {
    return (
      <Screen scroll={false} testID="barcode-permission">
        <ScreenHeader onBack={goBack} />
        <EmptyState
          symbol="camera-off"
          title={t("barcode.permissionTitle")}
          subtitle={t("barcode.permissionText")}
          action={
            permission.canAskAgain
              ? { label: t("barcode.allowCamera"), onPress: () => void requestPermission() }
              : { label: t("common.openSettings"), onPress: () => void Linking.openSettings() }
          }
          secondaryAction={{ label: t("barcode.typeInstead"), onPress: typeName }}
        />
      </Screen>
    );
  }

  if (mountFailed) {
    return (
      <Screen scroll={false} testID="barcode-camera-error">
        <ScreenHeader onBack={goBack} />
        <ErrorState
          message={t("barcode.mountError")}
          onRetry={() => {
            setMountFailed(false);
            setReady(false);
            setAttempt((n) => n + 1);
          }}
          onBack={goBack}
        />
      </Screen>
    );
  }

  // ---- Scanner (dark): starting, scanning, offline ----
  const starting = !permission || !ready;
  const windowW = Math.min(WINDOW_W, width - 48);
  const windowTop = insets.top + 150;

  return (
    <Screen scroll={false} safeTop={false} offlineBanner="none" style={styles.root} testID="barcode-scanner">
      <StatusBar style="light" />
      {permission?.granted ? (
        <CameraView
          key={attempt}
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
          // Unset while offline or busy: the native scanner stops calling back (expo-camera docs).
          onBarcodeScanned={online ? onScanned : undefined}
          onCameraReady={() => setReady(true)}
          onMountError={(event) => {
            logger.warn("Camera did not start", event.message);
            setMountFailed(true);
          }}
        />
      ) : null}

      <View style={[styles.center, { top: windowTop }]} pointerEvents="none">
        <View
          style={[styles.window, { width: windowW, height: WINDOW_H }, !online && styles.paused]}
          accessible
          accessibilityRole="image"
          accessibilityLabel={t("barcode.scanWindow")}
        >
          <View style={[styles.bracket, styles.tl]} />
          <View style={[styles.bracket, styles.tr]} />
          <View style={[styles.bracket, styles.bl]} />
          <View style={[styles.bracket, styles.br]} />
        </View>
        {online ? (
          <View style={styles.hint} accessibilityLiveRegion="polite">
            <AppText variant="personName" colorValue={theme.colors.onDock} center>
              {starting ? t("barcode.starting") : t("barcode.hint")}
            </AppText>
            {!starting ? (
              <AppText variant="bodySmall" colorValue={theme.colors.onDock} center style={styles.hintSub}>
                {t("barcode.hintSub")}
              </AppText>
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={[styles.top, { top: insets.top + 6 }]}>
        <BackButton onPress={goBack} onDark />
        <IconButton
          symbol="torch"
          variant="overlay"
          color={torch ? theme.colors.dock : theme.colors.onDock}
          accessibilityLabel={t("barcode.torch")}
          checked={torch}
          disabled={starting}
          onPress={() => setTorch((on) => !on)}
          style={torch ? styles.torchOn : undefined}
          testID="barcode-torch"
        />
      </View>

      <View style={[styles.foot, { bottom: insets.bottom + 30 }]}>
        {online ? (
          <Button label={t("barcode.typeInstead")} symbol="type" variant="secondary" size="sm" onPress={typeName} />
        ) : (
          <Notice
            tone="warning"
            symbol="offline"
            title={t("barcode.pausedTitle")}
            message={t("barcode.pausedText")}
            style={styles.footNotice}
            testID="barcode-offline"
          />
        )}
      </View>
    </Screen>
  );
}

interface FoundViewProps {
  product: BarcodeProduct;
  onBack: () => void;
  onScanAgain: () => void;
  onUse: (product: BarcodeProduct) => void;
}

/** Packaged-food result: name, brand, label source, K / P / Na / protein per serving, additive flag. */
function FoundView({ product, onBack, onScanAgain, onUse }: FoundViewProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const grams = product.servingGrams ?? 100;
  const amounts = scaleNutrients(
    {
      potassium: product.per100g.potassium_mg,
      phosphorus: product.per100g.phosphorus_mg,
      sodium: product.per100g.sodium_mg,
      protein: product.per100g.protein_g,
    },
    grams
  );
  // At the precision the cards show (whole mg, one decimal for g), like Portion and Results.
  const shownAmounts = {
    potassium: atDisplayPrecision(amounts.potassium, "mg"),
    phosphorus: atDisplayPrecision(amounts.phosphorus, "mg"),
    sodium: atDisplayPrecision(amounts.sodium, "mg"),
    protein: atDisplayPrecision(amounts.protein, "g"),
  };
  const flag = phosphateAdditiveFlag(product.ingredientsText);
  const additives = phosphateAdditiveNames(product.ingredientsText);
  const portion = [
    product.brand,
    product.servingGrams !== null ? t("barcode.servingLine", { grams: formatNumber(product.servingGrams) }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const notOnLabel = t("barcode.notOnLabel");

  return (
    <View style={styles.fill}>
      <Screen header={<ScreenHeader onBack={onBack} />} bottomSpace={FOOTER_SPACE} testID="barcode-found">
        <AppText variant="dishName" accessibilityRole="header">
          {product.name ?? t("barcode.unnamed")}
        </AppText>
        {portion ? (
          <AppText variant="tileTitle" color="inkSecondary" style={styles.portionLine}>
            {portion}
          </AppText>
        ) : null}
        <SourceLine kind="label" text={t("barcode.sourceLabel")} />

        <AppText variant="section" accessibilityRole="header" style={styles.sectionHead}>
          {product.servingGrams !== null
            ? t("barcode.inServing", { grams: formatNumber(grams) })
            : t("barcode.inHundred")}
        </AppText>
        <View style={styles.grid}>
          <View style={styles.gridRow}>
            <NutrientCard
              label={t("barcode.nutrient.potassium")}
              value={shownAmounts.potassium}
              unit="mg"
              band={nutrientBand("potassium", shownAmounts.potassium)}
              unavailableReason={notOnLabel}
              testID="barcode-potassium"
            />
            <NutrientCard
              label={t("barcode.nutrient.phosphorus")}
              value={shownAmounts.phosphorus}
              unit="mg"
              band={nutrientBand("phosphorus", shownAmounts.phosphorus)}
              unavailableReason={t("barcode.whyPhosphorus")}
              testID="barcode-phosphorus"
            />
          </View>
          <View style={styles.gridRow}>
            <NutrientCard
              label={t("barcode.nutrient.sodium")}
              value={shownAmounts.sodium}
              unit="mg"
              band={nutrientBand("sodium", shownAmounts.sodium)}
              unavailableReason={notOnLabel}
              testID="barcode-sodium"
            />
            <NutrientCard
              label={t("barcode.nutrient.protein")}
              value={shownAmounts.protein}
              unit="g"
              unavailableReason={notOnLabel}
              testID="barcode-protein"
            />
          </View>
        </View>

        {flag === "present" ? (
          <Notice
            tone="warning"
            title={
              additives.length > 0
                ? t("barcode.additivePresentNamed", { names: additives.join(", ") })
                : t("verdict.additive.present")
            }
            message={t("barcode.additiveWhy")}
            style={styles.notice}
            testID="barcode-additive-present"
          />
        ) : flag === "absent" ? (
          <Notice
            tone="neutral"
            symbol="unknown"
            message={t("verdict.additive.absent")}
            style={styles.notice}
            testID="barcode-additive-absent"
          />
        ) : (
          <Notice
            tone="neutral"
            title={t("verdict.additive.unknown")}
            message={t("barcode.additiveUnknown")}
            style={styles.notice}
            testID="barcode-additive-unknown"
          />
        )}

        {product.ingredientsText ? (
          <>
            <AppText variant="section" accessibilityRole="header" style={styles.sectionHead}>
              {t("barcode.ingredients")}
            </AppText>
            <AppText variant="body" color="inkSecondary" style={styles.ingredients}>
              {product.ingredientsText}
            </AppText>
          </>
        ) : null}

        <AppText variant="caption" color="inkMuted" center style={styles.disclaimer}>
          {t("barcode.disclaimer")}
        </AppText>
        <AppText variant="caption" color="inkMuted" center style={styles.attribution}>
          {t("barcode.attribution")}
        </AppText>
      </Screen>

      <FooterBar variant="attached" row>
        <Button label={t("barcode.scanAgain")} variant="secondary" onPress={onScanAgain} style={styles.footerButton} />
        <Button
          label={t("barcode.useThis")}
          symbol="next"
          onPress={() => onUse(product)}
          style={styles.footerButton}
          testID="barcode-use"
        />
      </FooterBar>
    </View>
  );
}
