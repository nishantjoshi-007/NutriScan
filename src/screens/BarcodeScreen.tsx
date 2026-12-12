import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { AppState, Linking, StyleSheet, View, useWindowDimensions } from "react-native";
import { CameraView, useCameraPermissions, type BarcodeScanningResult, type BarcodeType } from "expo-camera";
import * as Haptics from "expo-haptics";
import { StatusBar } from "expo-status-bar";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ScreenProps } from "../types/navigation";
import barcodeService, {
  additiveCheckText,
  isBarcodeLookupError,
  type BarcodeProduct,
} from "../services/barcodeService";
import WebSources from "../components/WebSources";
import labelEstimateService, { needsAiEstimate, type LabelEstimateInput } from "../services/labelEstimateService";
import { useIsOnline } from "../network/NetworkProvider";
import { useCameraZoom } from "../hooks/useCameraZoom";
import { logger } from "../utils/logger";
import { atDisplayPrecision } from "../utils/dishAnalysis";
import {
  PHOSPHATE_CODE_PATTERN,
  PHOSPHATE_NAME_PATTERN,
  nutrientBand,
  phosphateAdditiveFlag,
  scaleNutrients,
} from "../utils/verdict";
import {
  amountsOf,
  estimatedKeys,
  isEstimatedSource,
  sourceTagKeyOf,
  sourcesOf,
  type Per100gKey,
  type SourcedPer100g,
} from "../utils/nutrientSources";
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
  Spinner,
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
  | { kind: "error"; code: string; symbology: string; reason: "network" | "invalid_response" };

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
  estimating: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm, marginBottom: 10, marginHorizontal: 2 },
  cardSlot: { flex: 1 },
  skGap8: { marginTop: t.spacing.sm },
  skGap14: { marginTop: 14 },
  skGap20: { marginTop: 20 },
  skGap18: { marginTop: 18 },
  skHead: { marginTop: 28, marginBottom: t.spacing.md },
  grid: { gap: 10 },
  gridRow: { flexDirection: "row", gap: 10 },
  portionLine: { marginTop: 6 },
  detailsLine: { marginTop: 4 },
  web: { marginTop: 10 },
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
 * code up once (Open Food Facts, then USDA FoodData Central for what it lacks), and shows K / P / Na per serving with the phosphate-additive flag:
 * exact where the label has a value, estimated (≈, with its source) where it does not (D-060). A value
 * no layer can give is "Not available", never a default.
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
  // Two fingers anywhere on the viewfinder pinch to zoom (D-060); the zoom resets when the screen opens.
  const { zoom, touchHandlers, reset: resetZoom, unlessPinching } = useCameraZoom();
  useFocusEffect(
    useCallback(() => {
      resetZoom();
    }, [resetZoom])
  );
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

  const lookup = async (code: string, symbology: string) => {
    setPhase({ kind: "looking", code });
    try {
      // The barcode type goes along: an 8-digit UPC-E is a compressed UPC-A, not an EAN-8.
      const product = await barcodeService.lookup(code, { symbology });
      setPhase({ kind: "found", product });
    } catch (error) {
      if (isBarcodeLookupError(error) && error.kind === "not_found") {
        setPhase({ kind: "not_found", code });
      } else {
        logger.warn("Barcode lookup failed", isBarcodeLookupError(error) ? error.kind : "unknown");
        const reason =
          isBarcodeLookupError(error) && error.kind === "invalid_response" ? "invalid_response" : "network";
        setPhase({ kind: "error", code, symbology, reason });
      }
    }
  };

  const onScanned = ({ data, type }: BarcodeScanningResult) => {
    const code = data.trim();
    if (handled.current !== null || code === "") return;
    handled.current = code;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    void lookup(code, type);
  };

  const scanAgain = () => {
    handled.current = null;
    setPhase({ kind: "scanning" });
  };

  const useProduct = (product: BarcodeProduct, per100g: SourcedPer100g, web: WebAnswer | null) => {
    const dishName = product.name ?? t("barcode.unnamed");
    navigation.navigate("Portion", {
      foodId: null,
      dishName,
      // Only a real label serving is prefilled; a per-100 g label never claims a 100 g serving.
      ...(product.servingGrams !== null ? { suggestedGrams: product.servingGrams } : {}),
      modelEstimate: {
        dishName,
        per100g: amountsOf(per100g),
        // Per-value sources (D-060): Portion and Results show "≈" and the tag for estimated values.
        per100gSources: sourcesOf(per100g),
        // The ingredient list, then the additive codes OFF parsed: what the phosphate-additive check reads.
        ingredients: additiveCheckText(product),
        portionGrams: product.servingGrams,
      },
      source: "barcode",
      barcode: product.code,
      // The estimate's web search (D-062): Portion and Results show its sources and Google's chip; never stored.
      ...(web ? { webSources: web.sources, searchSuggestionHtml: web.searchSuggestionHtml } : {}),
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
    const { code, symbology } = phase;
    return (
      <Screen scroll={false} testID="barcode-error">
        <ScreenHeader onBack={goBack} />
        <ErrorState
          message={phase.reason === "invalid_response" ? t("barcode.errorInvalid") : t("barcode.errorNetwork")}
          onRetry={() => void lookup(code, symbology)}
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
      <View style={StyleSheet.absoluteFill} pointerEvents="auto" {...touchHandlers} testID="barcode-viewfinder">
        {permission?.granted ? (
          <CameraView
            key={attempt}
            style={StyleSheet.absoluteFill}
            facing="back"
            zoom={zoom}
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
          <BackButton onPress={unlessPinching(goBack)} onDark />
          <IconButton
            symbol="torch"
            variant="overlay"
            color={torch ? theme.colors.dock : theme.colors.onDock}
            accessibilityLabel={t("barcode.torch")}
            checked={torch}
            disabled={starting}
            onPress={unlessPinching(() => setTorch((on) => !on))}
            style={torch ? styles.torchOn : undefined}
            testID="barcode-torch"
          />
        </View>

        <View style={[styles.foot, { bottom: insets.bottom + 30 }]}>
          {online ? (
            <Button
              label={t("barcode.typeInstead")}
              symbol="type"
              variant="secondary"
              size="sm"
              onPress={unlessPinching(typeName)}
              testID="barcode-type"
            />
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
      </View>
    </Screen>
  );
}

/** What the estimate's web search drew on: site names and Google's search chip. */
/** What the AI estimate is given about a product: one mapping for the gate and for the call. */
function estimateInputOf(product: BarcodeProduct): LabelEstimateInput {
  return {
    productName: product.name,
    brand: product.brand,
    ingredientsText: product.ingredientsText,
    code: product.code,
    category: product.category,
    quantityText: product.quantityText,
    additiveCodes: product.additiveCodes,
    per100g: product.per100g,
  };
}

interface WebAnswer {
  sources: string[];
  searchSuggestionHtml: string | null;
}

interface FoundViewProps {
  product: BarcodeProduct;
  onBack: () => void;
  onScanAgain: () => void;
  /** With the values as shown: label, OFF estimate, AI estimate or unknown (D-060). */
  onUse: (product: BarcodeProduct, per100g: SourcedPer100g, web: WebAnswer | null) => void;
}

type CardSpec = {
  key: Per100gKey;
  nutrient: "potassium" | "phosphorus" | "sodium" | "protein";
  unit: "mg" | "g";
  testID: string;
};
const CARD_ROWS: CardSpec[][] = [
  [
    { key: "potassium_mg", nutrient: "potassium", unit: "mg", testID: "barcode-potassium" },
    { key: "phosphorus_mg", nutrient: "phosphorus", unit: "mg", testID: "barcode-phosphorus" },
  ],
  [
    { key: "sodium_mg", nutrient: "sodium", unit: "mg", testID: "barcode-sodium" },
    { key: "protein_g", nutrient: "protein", unit: "g", testID: "barcode-protein" },
  ],
];

/**
 * Packaged-food result: name, brand, source, K / P / Na / protein per serving, additive flag.
 * Values are exact where the label has them and estimated where it does not (D-060): OFF's
 * ingredient-based estimate from the lookup, then, online, one AI estimate for what is still missing,
 * shown as a skeleton on those cards while it runs. Estimated cards read "≈" with their source; a
 * value no layer can give stays "Not available". A failed or offline estimate is never an error.
 * When the estimate searched the web for the product (D-062), the sites it drew on and Google's
 * search chip sit under the source line and travel on to Portion and Results.
 */
function FoundView({ product, onBack, onScanAgain, onUse }: FoundViewProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const online = useIsOnline();
  /** The AI estimate's answer (unchanged values when it failed), for the product it was asked for. */
  const [estimated, setEstimated] = useState<{ code: string; per100g: SourcedPer100g; web: WebAnswer | null } | null>(
    null
  );
  /**
   * The product an estimate was started for. Set the first time the product is shown online and never
   * cleared, so an offline → online flap neither starts a second call nor drops the running one.
   * Adjusted during render (React's "storing information from previous renders"), not in an effect.
   */
  const [estimateFor, setEstimateFor] = useState<string | null>(null);
  if (online && estimateFor !== product.code && needsAiEstimate(estimateInputOf(product))) setEstimateFor(product.code);
  /** Ref guard: one call per product even if the effect runs again (dev double effects, re-renders). */
  const startedFor = useRef<string | null>(null);
  /** False once the view is gone (Scan again, Back): a late answer is dropped. */
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (estimateFor !== product.code || startedFor.current === product.code) return;
    startedFor.current = product.code;
    const code = product.code;
    const run = async () => {
      const result = await labelEstimateService.fillGaps(estimateInputOf(product));
      const web =
        result.sources.length > 0 || result.searchSuggestionHtml
          ? { sources: result.sources, searchSuggestionHtml: result.searchSuggestionHtml }
          : null;
      if (mounted.current) setEstimated({ code, per100g: result.per100g, web });
    };
    void run();
  }, [estimateFor, product]);

  const answer = estimated?.code === product.code ? estimated.per100g : null;
  // fillGaps never throws, so a started estimate always ends with an answer (estimated or unchanged).
  const estimating = estimateFor === product.code && answer === null;
  const per100g = answer ?? product.per100g;
  const web = estimated?.code === product.code ? estimated.web : null;
  const values = amountsOf(per100g);
  const grams = product.servingGrams ?? 100;
  const amounts = scaleNutrients(
    {
      potassium: values.potassium_mg,
      phosphorus: values.phosphorus_mg,
      sodium: values.sodium_mg,
      protein: values.protein_g,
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
  const flag = phosphateAdditiveFlag(additiveCheckText(product));
  const additives = phosphateAdditiveNames(product.ingredientsText);
  // What kind of product this is and its package size, as the product database has them (not translated, like the name).
  const details = [product.category, product.quantityText].filter(Boolean).join(" · ");
  const portion = [
    product.brand,
    product.servingGrams !== null ? t("barcode.servingLine", { grams: formatNumber(product.servingGrams) }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const notOnLabel = t("barcode.notOnLabel");
  const estimatedCount = estimatedKeys(sourcesOf(per100g)).length;
  const phosphorusEstimated = isEstimatedSource(per100g.phosphorus_mg.source);

  const card = (spec: CardSpec) => {
    const { key, nutrient, unit, testID } = spec;
    const source = per100g[key].source;
    if (estimating && source === "unknown") {
      return (
        <View key={key} style={styles.cardSlot} testID={`${testID}-estimating`}>
          <Skeleton height={124} radius={theme.radii.card} />
        </View>
      );
    }
    const tagKey = sourceTagKeyOf(source);
    const value = shownAmounts[nutrient];
    return (
      <NutrientCard
        key={key}
        label={t(`barcode.nutrient.${nutrient}`)}
        value={value}
        unit={unit}
        band={nutrient === "protein" ? undefined : nutrientBand(nutrient, value)}
        estimate={isEstimatedSource(source)}
        sourceTag={tagKey ? t(tagKey) : undefined}
        unavailableReason={nutrient === "phosphorus" ? t("barcode.whyPhosphorus") : notOnLabel}
        testID={testID}
      />
    );
  };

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
        {details ? (
          <AppText variant="bodySmall" color="inkMuted" style={styles.detailsLine} testID="barcode-details">
            {details}
          </AppText>
        ) : null}
        <SourceLine
          kind="label"
          text={estimatedCount > 0 ? t("kit.source.labelMixed", { count: estimatedCount }) : t("barcode.sourceLabel")}
          testID="barcode-source"
        />
        <WebSources
          sources={web?.sources}
          searchSuggestionHtml={web?.searchSuggestionHtml}
          testIDPrefix="barcode"
          style={styles.web}
        />

        <AppText variant="section" accessibilityRole="header" style={styles.sectionHead}>
          {product.servingGrams !== null
            ? t("barcode.inServing", { grams: formatNumber(grams) })
            : t("barcode.inHundred")}
        </AppText>
        {estimating ? (
          <View
            style={styles.estimating}
            accessible
            accessibilityRole="progressbar"
            accessibilityState={{ busy: true }}
            accessibilityLiveRegion="polite"
            testID="barcode-estimating"
          >
            <Spinner size="small" />
            <AppText variant="bodySmall" color="inkMuted">
              {t("barcode.estimating")}
            </AppText>
          </View>
        ) : null}
        <View style={styles.grid}>
          {CARD_ROWS.map((row, i) => (
            <View key={i} style={styles.gridRow}>
              {row.map(card)}
            </View>
          ))}
        </View>

        {flag === "present" && phosphorusEstimated ? (
          <Notice
            tone="warning"
            message={t("barcode.phosphorusHigher")}
            style={styles.notice}
            testID="barcode-phosphorus-higher"
          />
        ) : null}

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
        {product.dataSources.includes("openfoodfacts") ? (
          <AppText
            variant="caption"
            color="inkMuted"
            center
            style={styles.attribution}
            testID="barcode-attribution-off"
          >
            {t("barcode.attribution")}
          </AppText>
        ) : null}
        {product.dataSources.includes("usda") ? (
          <AppText
            variant="caption"
            color="inkMuted"
            center
            style={styles.attribution}
            testID="barcode-attribution-usda"
          >
            {t("barcode.attributionUsda")}
          </AppText>
        ) : null}
      </Screen>

      <FooterBar variant="attached" row>
        <Button label={t("barcode.scanAgain")} variant="secondary" onPress={onScanAgain} style={styles.footerButton} />
        {/* Waits for the estimate (at most its search and estimate timeouts, 40 s), so Portion and Results get the filled values. */}
        <Button
          label={t("barcode.useThis")}
          accessibilityLabel={estimating ? `${t("barcode.useThis")}, ${t("barcode.estimating")}` : undefined}
          symbol="next"
          loading={estimating}
          disabled={estimating}
          onPress={() => onUse(product, per100g, web)}
          style={styles.footerButton}
          testID="barcode-use"
        />
      </FooterBar>
    </View>
  );
}
