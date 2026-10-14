import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, StyleSheet, View, useWindowDimensions } from "react-native";
import { CameraView, useCameraPermissions, type CameraType } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { StatusBar } from "expo-status-bar";
import { useTranslation } from "react-i18next";
import { useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ScreenProps } from "../types/navigation";
import { config } from "../config";
import { logger } from "../utils/logger";
import { useIsOnline } from "../network/NetworkProvider";
import { useCameraZoom } from "../hooks/useCameraZoom";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import {
  AppText,
  BackButton,
  Dock,
  EmptyState,
  ErrorState,
  IconButton,
  Notice,
  Screen,
  ScreenHeader,
} from "../components/ui";

/** Dock geometry (kit `Dock`): 14 above the safe bottom, 84 tall, the shutter ring 20 above it. */
/** Ask on the first visit; afterwards only read the stored answer. Module-level so the hook stays stable. */
const PERMISSION_OPTIONS = { request: true };
const DOCK_BOTTOM_GAP = 14;
const DOCK_HEIGHT = 84;
const SHUTTER_RISE = 20;
/** Framing guide (camera.html `.cam-guide`): 296 square, never wider than the screen allows. */
const GUIDE_MAX = 296;
const BRACKET = 46;
/** The zoom readout stays this long after the last pinch change (D-060). */
const ZOOM_READOUT_MS = 800;
/** Latin tabular figures for the zoom readout, so the number does not jitter while it changes. */
const TABULAR = { fontVariant: ["tabular-nums" as const] };

const useStyles = makeStyles((t) => ({
  // The viewfinder stays dark in both themes, like every camera (camera.html `--cam-bg`).
  root: { backgroundColor: t.colors.dock },
  top: {
    position: "absolute",
    left: t.spacing.lg,
    right: t.spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  topRight: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm },
  torchOn: { backgroundColor: t.colors.onDock },
  stage: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 22,
  },
  guide: { position: "relative" },
  bracket: { position: "absolute", width: BRACKET, height: BRACKET, borderColor: t.colors.onDock },
  tl: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: t.radii.card },
  tr: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: t.radii.card },
  bl: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: t.radii.card },
  br: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: t.radii.card },
  plate: {
    position: "absolute",
    top: 28,
    left: 28,
    right: 28,
    bottom: 28,
    borderRadius: t.radii.pill,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: t.colors.dockRing,
  },
  plateInner: {
    position: "absolute",
    top: 30,
    left: 30,
    right: 30,
    bottom: 30,
    borderRadius: t.radii.pill,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: t.colors.dockRing,
    opacity: 0.55,
  },
  hint: { paddingHorizontal: t.spacing.xxl },
  over: { position: "absolute", left: t.spacing.lg, right: t.spacing.lg, gap: t.spacing.sm },
  zoomRow: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  zoomPill: {
    paddingHorizontal: t.spacing.md,
    paddingVertical: t.spacing.xs,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.dock,
  },
}));

type Problem = "capture" | "gallery" | null;

/**
 * Camera (camera.html, D-046): full-bleed viewfinder, back / torch / flip on top, the dark dock
 * with gallery, the raised shutter and barcode. A photo goes straight to dish confirmation.
 * Photo analysis needs the network (D-036): offline, the shutter and gallery are off with a notice.
 * Two fingers anywhere on the viewfinder pinch to zoom (D-060, `useCameraZoom`); the zoom goes back
 * to none each time the screen gains focus and on flip, and a short readout shows the level while it
 * changes. A press on a control while a pinch is in progress (or just after) is ignored, so a pinch
 * that starts or ends on Back or the shutter does not leave the screen or take a photo.
 */
export default function CameraScreen({ navigation }: ScreenProps<"Camera">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const online = useIsOnline();
  const [permission, requestPermission, getPermission] = useCameraPermissions(PERMISSION_OPTIONS);
  const cameraRef = useRef<CameraView>(null);
  const [facing, setFacing] = useState<CameraType>("back");
  const [torch, setTorch] = useState(false);
  const [ready, setReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [mountFailed, setMountFailed] = useState(false);
  /** Bumped by "Try again" after a mount error to remount the camera. */
  const [attempt, setAttempt] = useState(0);
  const [problem, setProblem] = useState<Problem>(null);
  const [zoomShown, setZoomShown] = useState(false);
  const zoomTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Show the readout on every pinch change; it hides ZOOM_READOUT_MS after the last one.
  const showZoom = () => {
    setZoomShown(true);
    if (zoomTimer.current !== null) clearTimeout(zoomTimer.current);
    zoomTimer.current = setTimeout(() => {
      zoomTimer.current = null;
      setZoomShown(false);
    }, ZOOM_READOUT_MS);
  };
  const { zoom, touchHandlers, reset: resetZoom, isPinching, unlessPinching } = useCameraZoom({ onChange: showZoom });

  useEffect(
    () => () => {
      if (zoomTimer.current !== null) clearTimeout(zoomTimer.current);
    },
    []
  );

  // Every visit starts unzoomed.
  useFocusEffect(
    useCallback(() => {
      resetZoom();
    }, [resetZoom])
  );

  // Re-read the permission when the user comes back from the phone's settings.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void getPermission();
    });
    return () => subscription.remove();
  }, [getPermission]);

  const goBack = () => navigation.goBack();
  const typeDish = () => navigation.navigate("Confirm", { query: "" });

  const takePhoto = async () => {
    const camera = cameraRef.current;
    if (!camera || capturing) return;
    setProblem(null);
    setCapturing(true);
    try {
      // No base64: the next screen reads the file from disk. Shutter sound stays at the default (on).
      const photo = await camera.takePictureAsync({ quality: config.app.imageQuality });
      setCapturing(false);
      if (photo?.uri) {
        navigation.navigate("Confirm", { photoUri: photo.uri });
      } else {
        setProblem("capture");
      }
    } catch (error) {
      logger.warn("Camera capture failed", error instanceof Error ? error.message : "unknown");
      setCapturing(false);
      setProblem("capture");
    }
  };

  const pickFromGallery = async () => {
    setProblem(null);
    try {
      // Images only, no cropping; the library picker needs no permission prompt for images.
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        quality: config.app.imageQuality,
      });
      const uri = !result.canceled ? result.assets?.[0]?.uri : undefined;
      if (uri) navigation.navigate("Confirm", { photoUri: uri });
    } catch (error) {
      logger.warn("Gallery pick failed", error instanceof Error ? error.message : "unknown");
      setProblem("gallery");
    }
  };

  const retryMount = () => {
    setMountFailed(false);
    setReady(false);
    setAttempt((n) => n + 1);
  };

  // ---- Page states (canvas): no permission, camera failed to start ----
  if (permission && !permission.granted) {
    const canAsk = permission.canAskAgain;
    return (
      <Screen scroll={false} testID="camera-permission">
        <ScreenHeader onBack={goBack} />
        <EmptyState
          symbol="camera-off"
          title={t("camera.permissionTitle")}
          subtitle={t("camera.permissionText")}
          action={
            canAsk
              ? { label: t("camera.allowCamera"), onPress: () => void requestPermission() }
              : { label: t("common.openSettings"), onPress: () => void Linking.openSettings() }
          }
          secondaryAction={{ label: t("camera.typeDish"), onPress: typeDish }}
        />
      </Screen>
    );
  }

  if (mountFailed) {
    return (
      <Screen scroll={false} testID="camera-error">
        <ScreenHeader onBack={goBack} />
        <ErrorState message={t("camera.mountError")} onRetry={retryMount} onBack={goBack} />
      </Screen>
    );
  }

  // ---- Viewfinder (dark): starting, ready, offline ----
  const starting = !permission || !ready;
  const guide = Math.min(GUIDE_MAX, width - 64);
  const dockTop = insets.bottom + DOCK_BOTTOM_GAP + DOCK_HEIGHT + SHUTTER_RISE;
  const shutterOff = !online || starting || capturing;

  return (
    <Screen scroll={false} safeTop={false} offlineBanner="none" style={styles.root} testID="camera-screen">
      <StatusBar style="light" />
      {/* The pinch layer: touch events bubble up to it from the viewfinder and from the controls on
          top, and pointerEvents "auto" keeps the buttons inside it pressable (D-060). */}
      <View style={StyleSheet.absoluteFill} pointerEvents="auto" {...touchHandlers} testID="camera-viewfinder">
        {permission?.granted ? (
          <CameraView
            key={attempt}
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing={facing}
            enableTorch={torch}
            zoom={zoom}
            onCameraReady={() => setReady(true)}
            onMountError={(event) => {
              logger.warn("Camera did not start", event.message);
              setMountFailed(true);
            }}
          />
        ) : null}

        <View
          style={[styles.stage, { top: insets.top + 60, bottom: dockTop + 16 }]}
          pointerEvents="none"
          aria-busy={starting}
        >
          <View style={[styles.guide, { width: guide, height: guide }]} importantForAccessibility="no-hide-descendants">
            <View style={[styles.bracket, styles.tl]} />
            <View style={[styles.bracket, styles.tr]} />
            <View style={[styles.bracket, styles.bl]} />
            <View style={[styles.bracket, styles.br]} />
            {!starting ? (
              <View style={styles.plate}>
                <View style={styles.plateInner} />
              </View>
            ) : null}
          </View>
          <AppText
            variant="tileTitle"
            colorValue={theme.colors.onDock}
            center
            style={styles.hint}
            accessibilityLiveRegion="polite"
            accessibilityHint={starting ? undefined : t("camera.pinchHint")}
          >
            {starting ? t("camera.starting") : t("camera.hint")}
          </AppText>
        </View>

        <View style={[styles.top, { top: insets.top + 8 }]}>
          <BackButton onPress={unlessPinching(goBack)} onDark />
          <View style={styles.topRight}>
            <IconButton
              symbol="torch"
              variant="overlay"
              color={torch ? theme.colors.dock : theme.colors.onDock}
              accessibilityLabel={t("camera.torch")}
              checked={torch}
              disabled={starting}
              onPress={unlessPinching(() => setTorch((on) => !on))}
              style={torch ? styles.torchOn : undefined}
              testID="camera-torch"
            />
            <IconButton
              symbol="flip"
              variant="overlay"
              color={theme.colors.onDock}
              accessibilityLabel={t("camera.flip")}
              disabled={starting}
              onPress={unlessPinching(() => {
                setTorch(false);
                // The other camera has its own zoom range; start it unzoomed.
                resetZoom();
                setFacing((current) => (current === "back" ? "front" : "back"));
              })}
              testID="camera-flip"
            />
          </View>
        </View>

        {zoomShown ? (
          <View style={[styles.zoomRow, { top: insets.top + 64 }]} pointerEvents="none" testID="camera-zoom">
            <View style={styles.zoomPill}>
              <AppText variant="captionStrong" colorValue={theme.colors.onDock} style={TABULAR}>
                {t("camera.zoomLevel", { value: Math.round(zoom * 100) })}
              </AppText>
            </View>
          </View>
        ) : null}

        {!online || problem ? (
          <View style={[styles.over, { bottom: dockTop + 12 }]}>
            {!online ? (
              <Notice
                tone="warning"
                symbol="offline"
                title={t("common.offline")}
                message={t("common.offlineAction")}
                testID="camera-offline"
              />
            ) : null}
            {problem ? (
              <Notice
                tone="danger"
                message={problem === "capture" ? t("camera.captureFailed") : t("camera.galleryFailed")}
                testID="camera-problem"
              />
            ) : null}
          </View>
        ) : null}
      </View>

      <Dock
        accessibilityLabel={t("camera.toolbar")}
        shutterLabel={t("camera.takePhoto")}
        shutterDisabled={shutterOff}
        onShutter={() => {
          if (!isPinching()) void takePhoto();
        }}
        left={{
          label: t("camera.gallery"),
          symbol: "gallery",
          onPress: unlessPinching(() => void pickFromGallery()),
          disabled: !online,
          testID: "camera-gallery",
        }}
        right={{
          label: t("camera.barcode"),
          symbol: "barcode",
          onPress: unlessPinching(() => navigation.navigate("Barcode")),
          testID: "camera-barcode",
        }}
        testID="camera-dock"
      />
    </Screen>
  );
}
