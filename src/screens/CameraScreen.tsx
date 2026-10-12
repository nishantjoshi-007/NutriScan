import React, { useState, useRef, useEffect } from "react";
import { Alert, Animated, Dimensions, Easing, Image, Linking, Pressable, StatusBar, View } from "react-native";
import type { ImageStyle } from "react-native";
import { CameraView, CameraType, useCameraPermissions, FlashMode } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { useTranslation } from "react-i18next";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ScreenProps } from "../types/navigation";
import { logger } from "../utils/logger";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import {
  AppText,
  Button,
  EmptyState,
  FooterBar,
  IconButton,
  LoadingState,
  Screen,
  ScreenHeader,
} from "../components/ui";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const FRAME_SIZE = Math.min(SCREEN_WIDTH * 0.75, 280);
const CORNER = 28;
const CAPTURE_SIZE = 76;

const useStyles = makeStyles((t) => ({
  fill: { flex: 1 },
  absoluteFill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  topGradient: { position: "absolute", top: 0, left: 0, right: 0, height: 160 },
  bottomGradient: { position: "absolute", bottom: 0, left: 0, right: 0, height: 240 },
  topControls: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: t.spacing.lg,
  },
  centerContent: { flex: 1, alignItems: "center", justifyContent: "center" },
  scanFrame: { width: FRAME_SIZE, height: FRAME_SIZE, overflow: "hidden" },
  corner: { position: "absolute", width: CORNER, height: CORNER, borderColor: t.colors.accent },
  cornerTopLeft: { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: t.radii.sm },
  cornerTopRight: { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: t.radii.sm },
  cornerBottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
    borderBottomLeftRadius: t.radii.sm,
  },
  cornerBottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 3,
    borderRightWidth: 3,
    borderBottomRightRadius: t.radii.sm,
  },
  scanLine: { position: "absolute", left: 0, right: 0, height: 2, backgroundColor: t.colors.accent, opacity: 0.9 },
  bottomControls: { paddingHorizontal: t.spacing.xxl, gap: t.spacing.xl, alignItems: "center" },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    alignSelf: "stretch",
  },
  sideControl: { width: 56, height: 56 },
  captureOuter: {
    width: CAPTURE_SIZE,
    height: CAPTURE_SIZE,
    borderRadius: CAPTURE_SIZE / 2,
    borderWidth: 4,
    borderColor: t.colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  captureInner: {
    width: CAPTURE_SIZE - 16,
    height: CAPTURE_SIZE - 16,
    borderRadius: (CAPTURE_SIZE - 16) / 2,
    backgroundColor: t.colors.accent,
  },
  capturePressed: { opacity: 0.8 },
  previewImage: { width: "100%", height: "100%" },
  previewClose: { position: "absolute", left: t.spacing.lg },
  previewActions: { flexDirection: "row", gap: t.spacing.md },
}));

export default function CameraScreen({ navigation }: ScreenProps<"Camera">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [facing, setFacing] = useState<CameraType>("back");
  const [flashMode, setFlashMode] = useState<FlashMode>("off");
  const [permission, requestPermission] = useCameraPermissions();
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const cameraRef = useRef<CameraView>(null);

  // Scanning animation. Held in state (not read from a ref during render) so the React Compiler
  // can treat it as a stable value; the loop is stopped on unmount.
  const [scanLineAnim] = useState(() => new Animated.Value(0));
  const [scanLineTranslate] = useState(() =>
    scanLineAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [0, FRAME_SIZE - 4],
    })
  );

  useEffect(() => {
    scanLineAnim.setValue(0);
    const loop = Animated.loop(
      Animated.timing(scanLineAnim, {
        toValue: 1,
        duration: 2500,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [scanLineAnim]);

  // Both pre-camera states keep a header with a back chevron so there is always a way out.
  if (!permission) {
    return (
      <Screen scroll={false}>
        <ScreenHeader title={t("camera.title")} onBack={() => navigation.goBack()} />
        <LoadingState />
      </Screen>
    );
  }

  if (!permission.granted) {
    return (
      <Screen scroll={false}>
        <ScreenHeader title={t("camera.title")} onBack={() => navigation.goBack()} />
        <EmptyState
          icon="camera-outline"
          title={t("camera.cameraAccessRequired")}
          subtitle={t("camera.cameraPermissionMessage")}
          action={{ label: t("camera.cameraPermission"), onPress: () => void requestPermission() }}
          secondaryAction={{ label: t("common.openSettings"), onPress: () => void Linking.openSettings() }}
        />
      </Screen>
    );
  }

  const takePicture = async () => {
    if (!cameraRef.current) return;
    try {
      // No base64: Results re-reads the file from disk, so keep the payload off the JS heap.
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.8 });
      if (photo) setCapturedImage(photo.uri);
    } catch (error) {
      logger.error("Error taking picture:", error);
      Alert.alert(t("common.error"), t("camera.failedToTakePhoto"));
    }
  };

  const pickImageFromGallery = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== "granted") {
        Alert.alert(t("camera.permissionRequired"), t("camera.galleryPermissionMessage"), [
          { text: t("common.ok") },
          { text: t("common.openSettings"), onPress: () => void Linking.openSettings() },
        ]);
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        setCapturedImage(result.assets[0].uri);
      }
    } catch (error) {
      logger.error("Error picking image:", error);
      Alert.alert(t("common.error"), t("camera.failedToPickImage"));
    }
  };

  const retakePicture = () => setCapturedImage(null);

  const proceedToWeightInput = () => {
    if (capturedImage) navigation.navigate("WeightInput", { imageUri: capturedImage });
  };

  const toggleCameraFacing = () => setFacing((current) => (current === "back" ? "front" : "back"));
  const toggleFlash = () => setFlashMode((current) => (current === "off" ? "on" : "off"));

  if (capturedImage) {
    return (
      <Screen scroll={false} safeTop={false} background="dark" offlineBanner="none">
        <StatusBar barStyle="light-content" />
        <Image
          source={{ uri: capturedImage }}
          style={styles.previewImage as ImageStyle}
          resizeMode="cover"
          accessibilityLabel={t("camera.previewLabel")}
        />
        <LinearGradient
          colors={[theme.colors.overlayStrong, "transparent", theme.colors.overlayStrong]}
          style={styles.absoluteFill}
          pointerEvents="none"
        />
        <IconButton
          icon="close"
          variant="overlay"
          accessibilityLabel={t("common.close")}
          onPress={retakePicture}
          style={[styles.previewClose, { top: insets.top + theme.spacing.md }]}
        />
        <FooterBar>
          <AppText variant="subheading" color="inkInverse" center>
            {t("camera.useThisPhoto")}
          </AppText>
          <View style={styles.previewActions}>
            <Button
              variant="secondary"
              icon="refresh"
              label={t("camera.retake")}
              onPress={retakePicture}
              style={styles.fill}
            />
            <Button icon="checkmark" label={t("camera.usePhoto")} onPress={proceedToWeightInput} style={styles.fill} />
          </View>
        </FooterBar>
      </Screen>
    );
  }

  return (
    <Screen scroll={false} safeTop={false} background="dark" offlineBanner="none">
      <StatusBar barStyle="light-content" />
      <CameraView
        style={styles.fill}
        facing={facing}
        flash={flashMode}
        ref={cameraRef}
        enableTorch={flashMode === "on"}
      >
        <LinearGradient
          colors={[theme.colors.overlayStrong, "transparent"]}
          style={styles.topGradient}
          pointerEvents="none"
        />
        <LinearGradient
          colors={["transparent", theme.colors.overlayStrong]}
          style={styles.bottomGradient}
          pointerEvents="none"
        />

        <View style={[styles.topControls, { paddingTop: insets.top + theme.spacing.md }]}>
          <IconButton
            icon="close"
            variant="overlay"
            accessibilityLabel={t("common.close")}
            onPress={() => navigation.goBack()}
          />
          <IconButton
            icon={flashMode === "on" ? "flash" : "flash-off"}
            variant="overlay"
            color={flashMode === "on" ? theme.colors.accent : undefined}
            accessibilityLabel={flashMode === "on" ? t("camera.flashOff") : t("camera.flashOn")}
            onPress={toggleFlash}
          />
        </View>

        <View style={styles.centerContent}>
          <View style={styles.scanFrame}>
            <View style={[styles.corner, styles.cornerTopLeft]} />
            <View style={[styles.corner, styles.cornerTopRight]} />
            <View style={[styles.corner, styles.cornerBottomLeft]} />
            <View style={[styles.corner, styles.cornerBottomRight]} />
            <Animated.View style={[styles.scanLine, { transform: [{ translateY: scanLineTranslate }] }]} />
          </View>
        </View>

        <View style={[styles.bottomControls, { paddingBottom: insets.bottom + theme.spacing.xxl }]}>
          <AppText variant="label" color="inkInverse" center>
            {t("camera.alignFood")}
          </AppText>
          <View style={styles.controlsRow}>
            <IconButton
              icon="images-outline"
              variant="overlay"
              size={26}
              accessibilityLabel={t("camera.openGallery")}
              onPress={pickImageFromGallery}
              style={styles.sideControl}
            />
            <Pressable
              onPress={takePicture}
              accessibilityRole="button"
              accessibilityLabel={t("camera.takePhoto")}
              style={({ pressed }) => [styles.captureOuter, pressed && styles.capturePressed]}
            >
              <View style={styles.captureInner} />
            </Pressable>
            <IconButton
              icon="camera-reverse-outline"
              variant="overlay"
              size={28}
              accessibilityLabel={t("camera.flipCamera")}
              onPress={toggleCameraFacing}
              style={styles.sideControl}
            />
          </View>
        </View>
      </CameraView>
    </Screen>
  );
}
