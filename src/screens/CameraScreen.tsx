import React, { useState, useRef, useEffect } from "react";
import {
  View,
  StyleSheet,
  Alert,
  Image,
  TouchableOpacity,
  Animated,
  Easing,
  Dimensions,
  StatusBar,
} from "react-native";
import { CameraView, CameraType, useCameraPermissions, FlashMode } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { Layout, Text, Spinner } from "@ui-kitten/components";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { CameraScreenProps } from "../types/navigation";
import { logger } from "../utils/logger";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const FRAME_SIZE = Math.min(SCREEN_WIDTH * 0.75, 280);

export default function CameraScreen({ navigation }: CameraScreenProps) {
  const { t } = useTranslation();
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

  if (!permission) {
    return (
      <Layout style={styles.container}>
        <View style={styles.loadingContainer}>
          <Spinner size="giant" status="success" />
          <Text style={styles.loadingText}>{t("common.loading")}</Text>
        </View>
      </Layout>
    );
  }

  if (!permission.granted) {
    return (
      <Layout style={styles.container}>
        <View style={styles.permissionContainer}>
          <View style={styles.permissionIconContainer}>
            <Ionicons name="camera-outline" size={64} color="#9CA3AF" />
          </View>
          <Text style={styles.permissionTitle}>{t("camera.cameraAccessRequired")}</Text>
          <Text style={styles.permissionText}>{t("camera.cameraPermissionMessage")}</Text>
          <TouchableOpacity style={styles.permissionButton} onPress={requestPermission}>
            <Text style={styles.permissionButtonText}>{t("camera.cameraPermission")}</Text>
          </TouchableOpacity>
        </View>
      </Layout>
    );
  }

  const takePicture = async () => {
    if (cameraRef.current) {
      try {
        // No base64: Results re-reads the file from disk, so keep the payload off the JS heap.
        const photo = await cameraRef.current.takePictureAsync({ quality: 0.8 });

        if (photo) {
          setCapturedImage(photo.uri);
        }
      } catch (error) {
        logger.error("Error taking picture:", error);
        Alert.alert(t("common.error"), t("camera.failedToTakePhoto"));
      }
    }
  };

  const pickImageFromGallery = async () => {
    try {
      // Request media library permissions
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (status !== "granted") {
        Alert.alert(t("camera.permissionRequired"), t("camera.galleryPermissionMessage"), [{ text: t("common.ok") }]);
        return;
      }

      // Launch image picker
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

  const retakePicture = () => {
    setCapturedImage(null);
  };

  const proceedToWeightInput = () => {
    if (capturedImage) {
      navigation.navigate("WeightInput", { imageUri: capturedImage });
    }
  };

  const toggleCameraFacing = () => {
    setFacing((current) => (current === "back" ? "front" : "back"));
  };

  const toggleFlash = () => {
    setFlashMode((current) => (current === "off" ? "on" : "off"));
  };

  const handleClose = () => {
    navigation.goBack();
  };

  if (capturedImage) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" />
        <View style={styles.previewContainer}>
          <Image source={{ uri: capturedImage }} style={styles.previewImage} />

          {/* Gradient Overlay */}
          <LinearGradient
            colors={["rgba(0,0,0,0.6)", "transparent", "rgba(0,0,0,0.7)"]}
            style={styles.previewGradient}
          />

          {/* Close Button */}
          <TouchableOpacity style={[styles.topLeftButton, { top: insets.top + 12 }]} onPress={retakePicture}>
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </TouchableOpacity>

          {/* Preview Actions */}
          <View style={[styles.previewActionsContainer, { paddingBottom: insets.bottom + 24 }]}>
            <Text style={styles.previewTitle}>{t("camera.useThisPhoto")}</Text>
            <View style={styles.previewButtonRow}>
              <TouchableOpacity style={styles.retakeButton} onPress={retakePicture}>
                <Ionicons name="refresh" size={22} color="#FFFFFF" />
                <Text style={styles.retakeButtonText}>{t("camera.retake")}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.useButton} onPress={proceedToWeightInput}>
                <Ionicons name="checkmark" size={22} color="#0e1b0e" />
                <Text style={styles.useButtonText}>{t("camera.usePhoto")}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <CameraView
        style={styles.camera}
        facing={facing}
        flash={flashMode}
        ref={cameraRef}
        enableTorch={flashMode === "on"}
      >
        {/* Gradient Overlays */}
        <LinearGradient colors={["rgba(0,0,0,0.5)", "transparent"]} style={styles.topGradient} />
        <LinearGradient colors={["transparent", "rgba(0,0,0,0.6)"]} style={styles.bottomGradient} />

        {/* Top Controls */}
        <View style={[styles.topControls, { paddingTop: insets.top + 12 }]}>
          {/* Close Button */}
          <TouchableOpacity style={styles.topButton} onPress={handleClose}>
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </TouchableOpacity>

          {/* AI Scanner Label */}
          <View style={styles.scannerLabel}>
            <Text style={styles.scannerLabelText}>{t("camera.aiScanner")}</Text>
          </View>

          {/* Flash Toggle */}
          <TouchableOpacity
            style={[styles.topButton, flashMode === "on" && styles.flashOnButton]}
            onPress={toggleFlash}
          >
            <Ionicons name={flashMode === "on" ? "flash" : "flash-off"} size={24} color="#FFFFFF" />
          </TouchableOpacity>
        </View>

        {/* Center Frame */}
        <View style={styles.centerContent}>
          <View style={styles.scanFrame}>
            {/* Corner Brackets */}
            <View style={[styles.corner, styles.cornerTopLeft]} />
            <View style={[styles.corner, styles.cornerTopRight]} />
            <View style={[styles.corner, styles.cornerBottomLeft]} />
            <View style={[styles.corner, styles.cornerBottomRight]} />

            {/* Scanning Line */}
            <Animated.View
              style={[
                styles.scanLine,
                {
                  transform: [{ translateY: scanLineTranslate }],
                },
              ]}
            />
          </View>

          {/* Detection Label */}
          <View style={styles.detectingLabel}>
            <Text style={styles.detectingText}>{t("camera.detectingFood")}</Text>
          </View>
        </View>

        {/* Bottom Controls */}
        <View style={[styles.bottomControls, { paddingBottom: insets.bottom + 24 }]}>
          <Text style={styles.helperText}>{t("camera.alignFood")}</Text>

          <View style={styles.controlsRow}>
            {/* Gallery Button */}
            <TouchableOpacity style={styles.galleryButton} onPress={pickImageFromGallery}>
              <Ionicons name="images-outline" size={24} color="#FFFFFF" />
            </TouchableOpacity>

            {/* Capture Button */}
            <TouchableOpacity style={styles.captureButton} onPress={takePicture}>
              <View style={styles.captureButtonOuter}>
                <View style={styles.captureButtonInner} />
              </View>
            </TouchableOpacity>

            {/* Flip Camera */}
            <TouchableOpacity style={styles.flipButton} onPress={toggleCameraFacing}>
              <Ionicons name="camera-reverse-outline" size={28} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </View>
      </CameraView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#000",
  },
  camera: {
    flex: 1,
  },

  // Loading & Permission States
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#000",
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: "#FFFFFF",
  },
  permissionContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F6F7F6",
    padding: 40,
  },
  permissionIconContainer: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: "#F3F4F6",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 24,
  },
  permissionTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 8,
  },
  permissionText: {
    fontSize: 14,
    color: "#6B7280",
    textAlign: "center",
    marginBottom: 24,
    lineHeight: 22,
  },
  permissionButton: {
    backgroundColor: "#4CAF50",
    paddingHorizontal: 32,
    paddingVertical: 14,
    borderRadius: 12,
  },
  permissionButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "bold",
  },

  // Gradients
  topGradient: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 150,
    zIndex: 1,
  },
  bottomGradient: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: 200,
    zIndex: 1,
  },

  // Top Controls
  topControls: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 12,
    zIndex: 10,
  },
  topButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.2)",
    justifyContent: "center",
    alignItems: "center",
  },
  flashOnButton: {
    backgroundColor: "rgba(76, 175, 80, 0.6)",
  },
  topLeftButton: {
    position: "absolute",
    top: 12,
    left: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.2)",
    justifyContent: "center",
    alignItems: "center",
    zIndex: 10,
  },
  scannerLabel: {
    backgroundColor: "rgba(0,0,0,0.4)",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  scannerLabelText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "bold",
    letterSpacing: 1.5,
  },

  // Center Content
  centerContent: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 5,
  },
  scanFrame: {
    width: FRAME_SIZE,
    height: FRAME_SIZE,
    position: "relative",
  },
  corner: {
    position: "absolute",
    width: 32,
    height: 32,
    borderColor: "#4CAF50",
  },
  cornerTopLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 12,
  },
  cornerTopRight: {
    top: 0,
    right: 0,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 12,
  },
  cornerBottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 12,
  },
  cornerBottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 12,
  },
  scanLine: {
    position: "absolute",
    left: 8,
    right: 8,
    height: 2,
    backgroundColor: "rgba(76, 175, 80, 0.8)",
    borderRadius: 1,
    shadowColor: "#4CAF50",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 8,
  },
  detectingLabel: {
    marginTop: 24,
    backgroundColor: "rgba(76, 175, 80, 0.9)",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  detectingText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },

  // Bottom Controls
  bottomControls: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingBottom: 24,
    paddingTop: 20,
    alignItems: "center",
    zIndex: 10,
  },
  helperText: {
    color: "rgba(255,255,255,0.9)",
    fontSize: 16,
    fontWeight: "500",
    marginBottom: 24,
    textShadowColor: "rgba(0,0,0,0.5)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    paddingHorizontal: 40,
  },
  galleryButton: {
    width: 50,
    height: 50,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.15)",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.3)",
  },
  captureButton: {
    marginHorizontal: 40,
  },
  captureButtonOuter: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 5,
    borderColor: "#FFFFFF",
    backgroundColor: "rgba(255,255,255,0.1)",
    justifyContent: "center",
    alignItems: "center",
  },
  captureButtonInner: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#4CAF50",
  },
  flipButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: "rgba(255,255,255,0.15)",
    justifyContent: "center",
    alignItems: "center",
  },

  // Preview
  previewContainer: {
    flex: 1,
    position: "relative",
  },
  previewImage: {
    flex: 1,
    width: "100%",
    height: "100%",
  },
  previewGradient: {
    ...StyleSheet.absoluteFill,
  },
  previewActionsContainer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  previewTitle: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "bold",
    textAlign: "center",
    marginBottom: 20,
    textShadowColor: "rgba(0,0,0,0.5)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  previewButtonRow: {
    flexDirection: "row",
    gap: 12,
  },
  retakeButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "rgba(255,255,255,0.2)",
    paddingVertical: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
  },
  retakeButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "bold",
  },
  useButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#4CAF50",
    paddingVertical: 16,
    borderRadius: 16,
  },
  useButtonText: {
    color: "#0e1b0e",
    fontSize: 16,
    fontWeight: "bold",
  },
});
