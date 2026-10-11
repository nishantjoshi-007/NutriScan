import React, { useState, useEffect } from "react";
import {
  View,
  StyleSheet,
  Text,
  Image,
  ScrollView,
  TouchableOpacity,
  Alert,
  Dimensions,
  StatusBar,
  ActivityIndicator,
} from "react-native";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Circle } from "react-native-svg";
import { NutritionData } from "../types/nutrition";
import { ResultsScreenProps } from "../types/navigation";
import GeminiService from "../services/geminiService";
import searchHistoryService from "../services/searchHistoryService";
import foodLogService from "../services/foodLogService";
import imageGenerationService from "../services/imageGenerationService";
import * as FileSystem from "expo-file-system/legacy";
import { logger } from "../utils/logger";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

// Daily limits for CKD patients
const DAILY_LIMITS = {
  potassium: 2000,
  phosphorus: 800,
  sodium: 1500,
};

// Circular Progress Component with SVG
const CircularProgress: React.FC<{
  percentage: number;
  value: number;
  label: string;
  color: string;
}> = ({ percentage, value, label, color }) => {
  const size = 64;
  const strokeWidth = 6;
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const strokeDashoffset = circumference - (percentage / 100) * circumference;

  return (
    <View style={styles.circularContainer}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size}>
          {/* Background circle */}
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke="#F3F4F6"
            strokeWidth={strokeWidth}
            fill="transparent"
          />
          {/* Progress circle */}
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={color}
            strokeWidth={strokeWidth}
            fill="transparent"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </Svg>
        <View style={styles.circularInner}>
          <Text style={styles.circularPercentage}>{Math.round(percentage)}%</Text>
        </View>
      </View>
      <View style={styles.circularLabels}>
        <Text style={styles.circularLabelText}>{label.toUpperCase()}</Text>
        <Text style={[styles.circularValue, { color }]}>{value}mg</Text>
      </View>
    </View>
  );
};

export default function ResultsScreen({ navigation, route }: ResultsScreenProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const {
    imageUri,
    weight,
    calories,
    confidence,
    summary,
    nutritionData: savedNutritionData,
    searchText,
    generatedImageUrl: passedGeneratedImageUrl,
  } = route.params;
  const [nutritionData, setNutritionData] = useState<NutritionData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addingToLog, setAddingToLog] = useState(false);
  const [generatedImage, setGeneratedImage] = useState<string | null>(passedGeneratedImageUrl || null);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [currentHistoryId, setCurrentHistoryId] = useState<string | null>(null);

  // Generate image for food (especially for text searches)
  useEffect(() => {
    const generateOrLoadImage = async () => {
      // Skip if we already have a camera image (not a text search)
      if (imageUri && !searchText) {
        return;
      }

      // Use passed image if available
      if (passedGeneratedImageUrl) {
        setGeneratedImage(passedGeneratedImageUrl);
        return;
      }

      // Only proceed if we have nutrition data
      if (!nutritionData?.food) {
        return;
      }

      setIsGeneratingImage(true);
      try {
        // Check cache first - use "hero" style for results screen
        const cachedImage = await imageGenerationService.getCachedImage(nutritionData.food, "hero");
        if (cachedImage) {
          setGeneratedImage(cachedImage);
          // Update history if we have an ID
          if (currentHistoryId) {
            await searchHistoryService.updateGeneratedImageUrl(currentHistoryId, cachedImage);
          }
          // Also update other history items with the same food name
          await searchHistoryService.updateImageForSameFood(nutritionData.food, cachedImage);
        } else {
          // Generate new image
          const imageUrl = await imageGenerationService.generateFoodImage(nutritionData.food, "hero");
          if (imageUrl) {
            setGeneratedImage(imageUrl);
            // Update history if we have an ID
            if (currentHistoryId) {
              await searchHistoryService.updateGeneratedImageUrl(currentHistoryId, imageUrl);
            }
            // Also update other history items with the same food name
            await searchHistoryService.updateImageForSameFood(nutritionData.food, imageUrl);
          }
        }
      } catch (error) {
        logger.debug("Failed to generate image");
      } finally {
        setIsGeneratingImage(false);
      }
    };
    generateOrLoadImage();
  }, [nutritionData?.food, imageUri, searchText, passedGeneratedImageUrl, currentHistoryId]);

  useEffect(() => {
    if (savedNutritionData) {
      // Use the food name from searchText or extract from saved data
      const foodName = searchText || savedNutritionData.food || t("results.previousAnalysis");
      const historyData: NutritionData = {
        food: foodName,
        calories,
        confidence,
        macros: savedNutritionData.macros,
        vitamins: savedNutritionData.vitamins,
        minerals: savedNutritionData.minerals,
        renalDiet: {
          ...savedNutritionData.renalDiet,
          overallSafetyFlag:
            (savedNutritionData.renalDiet as any).overallSafetyFlag ||
            (savedNutritionData.renalDiet.suitableForKidneyDisease ? "safe" : "caution"),
          primaryConcerns: (savedNutritionData.renalDiet as any).primaryConcerns || [],
        },
      };
      setNutritionData(historyData);
      setIsLoading(false);
    } else if (calories > 0 && confidence > 0 && summary && summary.macros.protein > 0) {
      const foodName = searchText || t("results.previousAnalysis");
      const historyData: NutritionData = {
        food: foodName,
        calories,
        confidence,
        macros: summary.macros,
        vitamins: {
          vitaminA: 0,
          vitaminC: 0,
          vitaminD: 0,
          vitaminE: 0,
          vitaminK: 0,
          vitaminB1: 0,
          vitaminB2: 0,
          vitaminB3: 0,
          vitaminB6: 0,
          vitaminB12: 0,
          folate: 0,
        },
        minerals: {
          calcium: 0,
          iron: 0,
          magnesium: 0,
          phosphorus: 0,
          potassium: 0,
          sodium: 0,
          zinc: 0,
          selenium: 0,
        },
        renalDiet: {
          suitableForKidneyDisease: true,
          overallSafetyFlag: "safe",
          primaryConcerns: [],
          potassiumLevel: "low",
          phosphorusLevel: "low",
          sodiumLevel: "low",
          proteinLevel: "moderate",
          recommendation: "Previous analysis data - detailed information may be limited",
          warnings: summary.warnings || [],
          modifications: summary.tips?.join(". ") || "",
        },
      };
      setNutritionData(historyData);
      setIsLoading(false);
    } else {
      analyzeFood();
    }
  }, []);

  const saveToHistory = async (data: NutritionData): Promise<string | null> => {
    try {
      const vitaminsArray = [
        { name: "Vitamin A", amount: `${data.vitamins.vitaminA}`, dailyValue: "IU" },
        { name: "Vitamin C", amount: `${data.vitamins.vitaminC}`, dailyValue: "mg" },
        { name: "Vitamin D", amount: `${data.vitamins.vitaminD}`, dailyValue: "IU" },
        { name: "Vitamin E", amount: `${data.vitamins.vitaminE}`, dailyValue: "mg" },
        { name: "Vitamin K", amount: `${data.vitamins.vitaminK}`, dailyValue: "mcg" },
        { name: "B1 (Thiamine)", amount: `${data.vitamins.vitaminB1}`, dailyValue: "mg" },
        { name: "B2 (Riboflavin)", amount: `${data.vitamins.vitaminB2}`, dailyValue: "mg" },
        { name: "B3 (Niacin)", amount: `${data.vitamins.vitaminB3}`, dailyValue: "mg" },
        { name: "B6", amount: `${data.vitamins.vitaminB6}`, dailyValue: "mg" },
        { name: "B12", amount: `${data.vitamins.vitaminB12}`, dailyValue: "mcg" },
        { name: "Folate", amount: `${data.vitamins.folate}`, dailyValue: "mcg" },
      ];

      const mineralsArray = [
        { name: "Calcium", amount: `${data.minerals.calcium}`, dailyValue: "mg" },
        { name: "Iron", amount: `${data.minerals.iron}`, dailyValue: "mg" },
        { name: "Magnesium", amount: `${data.minerals.magnesium}`, dailyValue: "mg" },
        { name: "Phosphorus", amount: `${data.minerals.phosphorus}`, dailyValue: "mg" },
        { name: "Potassium", amount: `${data.minerals.potassium}`, dailyValue: "mg" },
        { name: "Sodium", amount: `${data.minerals.sodium}`, dailyValue: "mg" },
        { name: "Zinc", amount: `${data.minerals.zinc}`, dailyValue: "mg" },
        { name: "Selenium", amount: `${data.minerals.selenium}`, dailyValue: "mcg" },
      ];

      // Include the generated image if we already have one
      const savedId = await searchHistoryService.saveSearch({
        imageUri: imageUri || data.imageUrl || "",
        generatedImageUrl: passedGeneratedImageUrl || generatedImage || undefined,
        weight,
        foodName: data.food,
        calories: data.calories,
        confidence: data.confidence,
        searchText: searchText || undefined,
        nutritionData: {
          macros: data.macros,
          vitamins: data.vitamins,
          minerals: data.minerals,
          renalDiet: data.renalDiet,
        },
        summary: {
          macros: data.macros,
          vitamins: vitaminsArray,
          minerals: mineralsArray,
          warnings: data.renalDiet.warnings,
          tips: data.renalDiet.modifications ? [data.renalDiet.modifications] : [],
        },
      });
      return savedId;
    } catch (error) {
      logger.error("Failed to save search to history:", error);
      return null;
    }
  };

  const analyzeFood = async () => {
    try {
      setIsLoading(true);
      setError(null);

      let result: NutritionData;

      if (searchText) {
        result = await GeminiService.analyzeFoodFromText(searchText, weight, "g");
      } else {
        const base64Image = await convertImageToBase64(imageUri);
        result = await GeminiService.analyzeFood(base64Image, weight);
      }

      setNutritionData(result);
      const savedId = await saveToHistory(result);
      if (savedId) {
        setCurrentHistoryId(savedId);
      }
    } catch (error) {
      logger.error("Error analyzing food:", error);
      Alert.alert(
        t("results.analysisFailed"),
        typeof error === "object" && error !== null && "message" in error
          ? (error as any).message
          : t("results.analysisFailed"),
        [{ text: t("common.ok") }]
      );
      setError(t("results.analysisFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  const convertImageToBase64 = async (uri: string): Promise<string> => {
    try {
      if (!uri) {
        throw new Error("No image URI provided");
      }

      const fileInfo = await FileSystem.getInfoAsync(uri);

      if (fileInfo.exists && "size" in fileInfo && fileInfo.size > 4 * 1024 * 1024) {
        Alert.alert(t("results.largeImageWarning"), t("results.largeImageMessage", { size: fileInfo.size }), [
          { text: t("common.ok") },
        ]);
      }

      const base64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });

      return base64;
    } catch (error) {
      logger.error("Error converting image to base64:", error);
      Alert.alert(t("results.imageProcessingError"), t("results.imageProcessingErrorMessage"), [
        { text: t("common.ok") },
      ]);
      throw new Error(t("results.failedToProcessImage"));
    }
  };

  const handleAddToLog = async () => {
    if (!nutritionData) return;

    try {
      setAddingToLog(true);
      const today = new Date().toISOString().split("T")[0];

      await foodLogService.addFoodEntry({
        date: today,
        foodName: nutritionData.food,
        weight,
        calories: nutritionData.calories,
        potassium: nutritionData.minerals.potassium,
        phosphorus: nutritionData.minerals.phosphorus,
        sodium: nutritionData.minerals.sodium,
      });

      Alert.alert(t("common.success"), t("foodLog.addedSuccess", { food: nutritionData.food }), [
        { text: t("common.ok") },
      ]);
    } catch (error) {
      logger.error("Failed to add to log:", error);
      Alert.alert(t("common.error"), t("foodLog.failedToAddEntry"));
    } finally {
      setAddingToLog(false);
    }
  };

  const scanAnother = () => {
    navigation.reset({
      index: 0,
      routes: [{ name: "Home" }],
    });
  };

  const goBack = () => {
    navigation.goBack();
  };

  const retryAnalysis = () => {
    analyzeFood();
  };

  const getSafetyStatus = () => {
    if (!nutritionData) return { status: "safe", label: t("results.safe"), color: "#22C55E", bgColor: "#DCFCE7" };

    const safety = String(
      nutritionData.renalDiet.overallSafetyFlag ||
        (nutritionData.renalDiet.suitableForKidneyDisease ? "safe" : "caution")
    );

    if (safety === "avoid" || safety === "high") {
      return { status: "avoid", label: t("results.avoid"), color: "#EF4444", bgColor: "#FEE2E2" };
    }
    if (safety === "caution" || safety === "moderate") {
      return { status: "caution", label: t("results.useCaution"), color: "#F59E0B", bgColor: "#FEF3C7" };
    }
    return { status: "safe", label: t("results.safe"), color: "#22C55E", bgColor: "#DCFCE7" };
  };

  const getLevelText = (level: string) => {
    if (level === "high") return { text: t("results.high"), color: "#EF4444" };
    if (level === "moderate") return { text: t("results.moderate"), color: "#F59E0B" };
    return { text: t("results.low"), color: "#22C55E" };
  };

  const getPercentage = (value: number, limit: number) => Math.min((value / limit) * 100, 100);

  if (isLoading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.loadingContainer}>
          <Text style={styles.loadingEmoji}>🔍</Text>
          <Text style={styles.loadingTitle}>{t("results.analyzingFood")}</Text>
          <Text style={styles.loadingSubtitle}>{t("results.analyzingSubtitle")}</Text>
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.errorContainer}>
          <Text style={styles.errorEmoji}>❌</Text>
          <Text style={styles.errorTitle}>{t("results.analysisFailed")}</Text>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={retryAnalysis}>
            <Text style={styles.retryButtonText}>{t("results.tryAgain")}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondaryButton} onPress={scanAnother}>
            <Text style={styles.secondaryButtonText}>{t("results.scanAnother")}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if (!nutritionData) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>{t("results.noNutritionData")}</Text>
        </View>
      </View>
    );
  }

  const safetyStatus = getSafetyStatus();
  const potassiumPercentage = getPercentage(nutritionData.minerals.potassium, DAILY_LIMITS.potassium);
  const phosphorusPercentage = getPercentage(nutritionData.minerals.phosphorus, DAILY_LIMITS.phosphorus);
  const sodiumPercentage = getPercentage(nutritionData.minerals.sodium, DAILY_LIMITS.sodium);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content" />

      {/* Sticky Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.headerButton} onPress={goBack}>
          <Ionicons name="arrow-back" size={24} color="#111811" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t("results.title")}</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView style={styles.scrollView} showsVerticalScrollIndicator={false}>
        {/* Hero Image Section */}
        <View style={styles.heroSection}>
          {searchText && !imageUri ? (
            // Text search - show generated image if available, otherwise show placeholder
            generatedImage ? (
              <View style={styles.heroImageContainer}>
                <Image source={{ uri: generatedImage }} style={styles.heroImage} />
                <View style={styles.heroOverlay} />
                <View style={styles.aiBadge}>
                  <Ionicons name="sparkles" size={12} color="#4CAF50" />
                  <Text style={styles.aiBadgeText}>{t("camera.aiScanner")}</Text>
                </View>
                <View style={styles.heroContent}>
                  <Text style={styles.heroFoodName}>{nutritionData.food}</Text>
                  <Text style={styles.heroWeight}>{weight}g</Text>
                </View>
              </View>
            ) : (
              <View style={styles.heroTextSearch}>
                <View style={styles.aiBadge}>
                  <Ionicons name="sparkles" size={12} color="#4CAF50" />
                  <Text style={styles.aiBadgeText}>{t("camera.aiScanner")}</Text>
                </View>
                {isGeneratingImage ? (
                  <ActivityIndicator size="large" color="#4CAF50" style={{ marginVertical: 20 }} />
                ) : (
                  <Ionicons name="restaurant" size={48} color="#9CA3AF" style={{ marginVertical: 10 }} />
                )}
                <Text style={[styles.heroFoodName, { color: "#111811" }]}>{nutritionData.food}</Text>
                <Text style={[styles.heroWeight, { color: "#608562" }]}>{weight}g</Text>
              </View>
            )
          ) : // Camera image or fallback
          imageUri || generatedImage ? (
            <View style={styles.heroImageContainer}>
              <Image source={{ uri: imageUri || generatedImage! }} style={styles.heroImage} />
              <View style={styles.heroOverlay} />
              <View style={styles.aiBadge}>
                <Ionicons name="camera" size={12} color="#4CAF50" />
                <Text style={styles.aiBadgeText}>{t("camera.aiScanner")}</Text>
              </View>
              <View style={styles.heroContent}>
                <Text style={styles.heroFoodName}>{nutritionData.food}</Text>
                <Text style={styles.heroWeight}>{weight}g</Text>
              </View>
            </View>
          ) : (
            <View style={styles.heroTextSearch}>
              <View style={styles.aiBadge}>
                <Ionicons name="camera" size={12} color="#4CAF50" />
                <Text style={styles.aiBadgeText}>{t("camera.aiScanner")}</Text>
              </View>
              {isGeneratingImage ? (
                <ActivityIndicator size="large" color="#4CAF50" style={{ marginVertical: 20 }} />
              ) : (
                <Ionicons name="restaurant" size={48} color="#9CA3AF" style={{ marginVertical: 10 }} />
              )}
              <Text style={[styles.heroFoodName, { color: "#111811" }]}>{nutritionData.food}</Text>
              <Text style={[styles.heroWeight, { color: "#608562" }]}>{weight}g</Text>
            </View>
          )}
        </View>

        {/* Confidence Badge */}
        {nutritionData.confidence !== undefined && nutritionData.confidence > 0 && (
          <View style={styles.confidenceSection}>
            <View style={styles.confidenceBadge}>
              <Text style={styles.confidenceText}>
                {Math.round((nutritionData.confidence || 0) * 100)}% {t("results.confident")}
              </Text>
            </View>
          </View>
        )}

        {/* Renal Diet Assessment Card */}
        <View style={styles.section}>
          <View style={[styles.renalCard, { backgroundColor: safetyStatus.bgColor }]}>
            <View style={[styles.cautionBadge, { backgroundColor: `${safetyStatus.color}20` }]}>
              <Ionicons
                name={safetyStatus.status === "safe" ? "checkmark-circle" : "warning"}
                size={16}
                color={safetyStatus.color}
              />
              <Text style={[styles.cautionBadgeText, { color: safetyStatus.color }]}>{safetyStatus.label}</Text>
            </View>

            <Text style={styles.renalLabel}>{t("results.renalDiet").toUpperCase()}</Text>
            <Text style={styles.renalTitle}>
              {nutritionData.renalDiet.primaryConcerns && nutritionData.renalDiet.primaryConcerns.length > 0
                ? nutritionData.renalDiet.primaryConcerns[0]
                : safetyStatus.status === "safe"
                  ? "Safe for Kidney Diet"
                  : nutritionData.renalDiet.recommendation?.split(".")[0]}
            </Text>
            <Text style={styles.renalDescription}>{nutritionData.renalDiet.recommendation}</Text>

            {/* Nutrient Levels */}
            <View style={styles.levelTagsContainer}>
              <View style={styles.levelTag}>
                <Text style={styles.levelTagLabel}>{t("results.potassium")}: </Text>
                <Text
                  style={[styles.levelTagValue, { color: getLevelText(nutritionData.renalDiet.potassiumLevel).color }]}
                >
                  {getLevelText(nutritionData.renalDiet.potassiumLevel).text}
                </Text>
              </View>
              <View style={styles.levelTag}>
                <Text style={styles.levelTagLabel}>{t("results.phosphorus")}: </Text>
                <Text
                  style={[styles.levelTagValue, { color: getLevelText(nutritionData.renalDiet.phosphorusLevel).color }]}
                >
                  {getLevelText(nutritionData.renalDiet.phosphorusLevel).text}
                </Text>
              </View>
              <View style={styles.levelTag}>
                <Text style={styles.levelTagLabel}>{t("results.sodium")}: </Text>
                <Text
                  style={[styles.levelTagValue, { color: getLevelText(nutritionData.renalDiet.sodiumLevel).color }]}
                >
                  {getLevelText(nutritionData.renalDiet.sodiumLevel).text}
                </Text>
              </View>
              <View style={styles.levelTag}>
                <Text style={styles.levelTagLabel}>{t("results.protein")}: </Text>
                <Text
                  style={[styles.levelTagValue, { color: getLevelText(nutritionData.renalDiet.proteinLevel).color }]}
                >
                  {getLevelText(nutritionData.renalDiet.proteinLevel).text}
                </Text>
              </View>
            </View>

            {/* Warnings */}
            {nutritionData.renalDiet.warnings && nutritionData.renalDiet.warnings.length > 0 && (
              <View style={styles.warningsContainer}>
                <Text style={styles.warningsTitle}>{t("results.warnings")}</Text>
                {nutritionData.renalDiet.warnings.map((warning, index) => (
                  <View key={index} style={styles.warningItem}>
                    <Text style={styles.warningBullet}>•</Text>
                    <Text style={styles.warningText}>{warning}</Text>
                  </View>
                ))}
              </View>
            )}

            {/* Modifications */}
            {nutritionData.renalDiet.modifications && (
              <View style={styles.modificationsContainer}>
                <Text style={styles.modificationsTitle}>{t("results.modifications")}</Text>
                <Text style={styles.modificationsText}>{nutritionData.renalDiet.modifications}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Recommended Portion */}
        {nutritionData.renalDiet.recommendedPortionGrams && (
          <View style={styles.section}>
            <View style={styles.portionCard}>
              <View style={styles.portionIcon}>
                <Text style={{ fontSize: 24 }}>⚖️</Text>
              </View>
              <View style={styles.portionContent}>
                <Text style={styles.portionLabel}>{t("results.recommendedPortion")}</Text>
                <Text style={styles.portionValue}>{nutritionData.renalDiet.recommendedPortionGrams}g</Text>
                <Text style={styles.portionNote}>{t("results.maxDailyAmount")}</Text>
              </View>
            </View>
          </View>
        )}

        {/* Daily Limits Section */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="pie-chart" size={20} color="#4CAF50" />
            <Text style={styles.sectionTitle}>{t("results.dailyLimits")}</Text>
          </View>
          <View style={styles.limitsGrid}>
            <CircularProgress
              percentage={potassiumPercentage}
              value={nutritionData.minerals.potassium}
              label={t("results.potassium")}
              color={potassiumPercentage > 60 ? "#F59E0B" : "#4CAF50"}
            />
            <CircularProgress
              percentage={phosphorusPercentage}
              value={nutritionData.minerals.phosphorus}
              label={t("results.phosphorus")}
              color={phosphorusPercentage > 60 ? "#F59E0B" : "#4CAF50"}
            />
            <CircularProgress
              percentage={sodiumPercentage}
              value={nutritionData.minerals.sodium}
              label={t("results.sodium")}
              color={sodiumPercentage > 60 ? "#EAB308" : "#4CAF50"}
            />
          </View>
        </View>

        {/* Macronutrients Card */}
        <View style={styles.section}>
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="analytics" size={20} color="#3B82F6" />
              <Text style={styles.cardTitle}>{t("results.macronutrients")}</Text>
            </View>
            <View style={styles.cardContent}>
              <View style={styles.nutrientRow}>
                <Text style={styles.nutrientLabel}>{t("results.calories")}</Text>
                <Text style={styles.nutrientValue}>{nutritionData.calories} kcal</Text>
              </View>
              <View style={styles.nutrientRow}>
                <Text style={styles.nutrientLabel}>{t("results.carbs")}</Text>
                <Text style={styles.nutrientValue}>{nutritionData.macros.carbs}g</Text>
              </View>
              <View style={styles.nutrientRow}>
                <View style={styles.nutrientLabelRow}>
                  <Text style={styles.nutrientLabel}>{t("results.fiber")}</Text>
                  {nutritionData.macros.fiber > 3 && (
                    <View style={styles.goodBadge}>
                      <Text style={styles.goodBadgeText}>Good</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.nutrientValue}>{nutritionData.macros.fiber}g</Text>
              </View>
              <View style={styles.nutrientRow}>
                <Text style={styles.nutrientLabel}>{t("results.sugar")}</Text>
                <Text style={styles.nutrientValue}>{nutritionData.macros.sugar}g</Text>
              </View>
              <View style={styles.nutrientRow}>
                <Text style={styles.nutrientLabel}>{t("results.protein")}</Text>
                <Text style={styles.nutrientValue}>{nutritionData.macros.protein}g</Text>
              </View>
              <View style={[styles.nutrientRow, { borderBottomWidth: 0 }]}>
                <Text style={styles.nutrientLabel}>{t("results.fat")}</Text>
                <Text style={styles.nutrientValue}>{nutritionData.macros.fat}g</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Kidney Specific Info Card */}
        {nutritionData.renalDiet.kidneySpecificInfo && (
          <View style={styles.section}>
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Ionicons name="fitness" size={20} color="#9333EA" />
                <Text style={styles.cardTitle}>{t("results.kidneySpecificInfo")}</Text>
              </View>
              <View style={styles.kidneyInfoGrid}>
                <View style={[styles.kidneyInfoCard, styles.kidneyInfoBlue]}>
                  <Text style={styles.kidneyInfoLabel}>{t("results.acidLoad").toUpperCase()}</Text>
                  <View style={styles.kidneyInfoValueRow}>
                    <Text style={styles.kidneyInfoValue}>
                      {nutritionData.renalDiet.kidneySpecificInfo.acidLoad || "Low"}
                    </Text>
                    <View
                      style={[
                        styles.alkalineBadge,
                        {
                          backgroundColor:
                            nutritionData.renalDiet.kidneySpecificInfo.acidLoad === "low" ? "#DBEAFE" : "#FEE2E2",
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.alkalineBadgeText,
                          {
                            color:
                              nutritionData.renalDiet.kidneySpecificInfo.acidLoad === "low" ? "#1D4ED8" : "#DC2626",
                          },
                        ]}
                      >
                        {nutritionData.renalDiet.kidneySpecificInfo.acidLoad === "low" ? "Alkaline" : "Acidic"}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.kidneyInfoSubtext}>PRAL Score</Text>
                </View>
                <View style={[styles.kidneyInfoCard, styles.kidneyInfoGreen]}>
                  <Text style={styles.kidneyInfoLabel}>{t("results.dialysisFriendly").toUpperCase()}</Text>
                  <View style={styles.kidneyInfoValueRow}>
                    <Text style={styles.kidneyInfoValue}>
                      {nutritionData.renalDiet.kidneySpecificInfo.isDialysisFriendly ? t("common.yes") : t("common.no")}
                    </Text>
                    {nutritionData.renalDiet.kidneySpecificInfo.isDialysisFriendly && (
                      <Ionicons name="checkmark-circle" size={16} color="#22C55E" />
                    )}
                  </View>
                  <Text style={styles.kidneyInfoSubtext}>With binders</Text>
                </View>
                <View style={[styles.kidneyInfoCardFull, styles.kidneyInfoGray]}>
                  <View style={styles.fluidContentRow}>
                    <View>
                      <Text style={styles.kidneyInfoLabel}>{t("results.fluidContent").toUpperCase()}</Text>
                      <Text style={styles.kidneyInfoValueLarge}>
                        ~{nutritionData.renalDiet.kidneySpecificInfo.fluidContent || 0}%
                      </Text>
                    </View>
                    <Ionicons name="water" size={32} color="#93C5FD" />
                  </View>
                </View>
              </View>

              {/* CKD Stage Recommendations */}
              {nutritionData.renalDiet.kidneySpecificInfo.ckdStageRecommendations && (
                <View style={styles.ckdRecommendationsContainer}>
                  <Text style={styles.ckdRecommendationsTitle}>{t("results.ckdRecommendations")}</Text>
                  <Text style={styles.ckdRecommendationsText}>
                    {nutritionData.renalDiet.kidneySpecificInfo.ckdStageRecommendations}
                  </Text>
                </View>
              )}
            </View>
          </View>
        )}

        {/* Antioxidants Card */}
        {nutritionData.renalDiet.antioxidants?.hasAntioxidants && (
          <View style={styles.section}>
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Ionicons name="shield-checkmark" size={20} color="#10B981" />
                <Text style={styles.cardTitle}>{t("results.antioxidants")}</Text>
              </View>
              <View style={styles.cardContentPadded}>
                {nutritionData.renalDiet.antioxidants.types &&
                  nutritionData.renalDiet.antioxidants.types.length > 0 && (
                    <View style={styles.antioxidantTypesContainer}>
                      <Text style={styles.antioxidantTypesLabel}>{t("results.typesPresent")}:</Text>
                      <View style={styles.antioxidantTags}>
                        {nutritionData.renalDiet.antioxidants.types.map((type, index) => (
                          <View key={index} style={styles.antioxidantTag}>
                            <Text style={styles.antioxidantTagText}>{type}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  )}
                {nutritionData.renalDiet.antioxidants.kidneyBenefits &&
                  nutritionData.renalDiet.antioxidants.kidneyBenefits.length > 0 && (
                    <View style={styles.kidneyBenefitsContainer}>
                      <Text style={styles.kidneyBenefitsLabel}>{t("results.kidneyBenefits")}:</Text>
                      {nutritionData.renalDiet.antioxidants.kidneyBenefits.map((benefit, index) => (
                        <View key={index} style={styles.benefitItem}>
                          <Text style={styles.benefitBullet}>•</Text>
                          <Text style={styles.benefitText}>{benefit}</Text>
                        </View>
                      ))}
                    </View>
                  )}
              </View>
            </View>
          </View>
        )}

        {/* Minerals & Trace Elements Card */}
        <View style={styles.section}>
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="diamond" size={20} color="#F97316" />
              <Text style={styles.cardTitle}>{t("results.minerals")}</Text>
            </View>
            <View style={styles.cardContent}>
              {/* Additional Minerals (Oxalates, Purines, etc.) */}
              {nutritionData.renalDiet.additionalMinerals && (
                <>
                  <View style={[styles.nutrientRow, styles.warningRow]}>
                    <View style={styles.nutrientLabelRow}>
                      <Text style={[styles.nutrientLabel, { color: "#92400E" }]}>{t("results.oxalates")}</Text>
                      {nutritionData.renalDiet.additionalMinerals.oxalates > 50 && (
                        <Ionicons name="warning" size={14} color="#F59E0B" />
                      )}
                    </View>
                    <Text
                      style={[
                        styles.nutrientValue,
                        { color: nutritionData.renalDiet.additionalMinerals.oxalates > 50 ? "#B45309" : "#22C55E" },
                      ]}
                    >
                      {nutritionData.renalDiet.additionalMinerals.oxalates > 50 ? "High" : "Low"} (
                      {nutritionData.renalDiet.additionalMinerals.oxalates}mg)
                    </Text>
                  </View>
                  <View style={styles.nutrientRow}>
                    <Text style={styles.nutrientLabel}>{t("results.purines")}</Text>
                    <Text
                      style={[
                        styles.nutrientValue,
                        { color: nutritionData.renalDiet.additionalMinerals.purines > 100 ? "#EF4444" : "#22C55E" },
                      ]}
                    >
                      {nutritionData.renalDiet.additionalMinerals.purines > 100 ? "High" : "Low"} (
                      {nutritionData.renalDiet.additionalMinerals.purines}mg)
                    </Text>
                  </View>
                  <View style={styles.nutrientRow}>
                    <Text style={styles.nutrientLabel}>{t("results.chloride")}</Text>
                    <Text style={styles.nutrientValue}>{nutritionData.renalDiet.additionalMinerals.chloride}mg</Text>
                  </View>
                  <View style={styles.nutrientRow}>
                    <Text style={styles.nutrientLabel}>{t("results.sulfur")}</Text>
                    <Text style={styles.nutrientValue}>{nutritionData.renalDiet.additionalMinerals.sulfur}mg</Text>
                  </View>
                </>
              )}
              <View style={styles.nutrientRow}>
                <Text style={styles.nutrientLabel}>{t("results.calcium")}</Text>
                <Text style={styles.nutrientValue}>{nutritionData.minerals.calcium}mg</Text>
              </View>
              <View style={styles.nutrientRow}>
                <Text style={styles.nutrientLabel}>{t("results.iron")}</Text>
                <Text style={styles.nutrientValue}>{nutritionData.minerals.iron}mg</Text>
              </View>
              <View style={styles.nutrientRow}>
                <Text style={styles.nutrientLabel}>{t("results.magnesium")}</Text>
                <Text style={styles.nutrientValue}>{nutritionData.minerals.magnesium}mg</Text>
              </View>
              <View style={styles.nutrientRow}>
                <Text style={styles.nutrientLabel}>{t("results.zinc")}</Text>
                <Text style={styles.nutrientValue}>{nutritionData.minerals.zinc}mg</Text>
              </View>
              <View style={[styles.nutrientRow, { borderBottomWidth: 0 }]}>
                <Text style={styles.nutrientLabel}>{t("results.selenium")}</Text>
                <Text style={styles.nutrientValue}>{nutritionData.minerals.selenium}mcg</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Vitamins Card - Full List */}
        <View style={styles.section}>
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="medical" size={20} color="#22C55E" />
              <Text style={styles.cardTitle}>{t("results.vitamins")}</Text>
            </View>
            <View style={styles.vitaminsGrid}>
              <View style={styles.vitaminCell}>
                <Text style={styles.vitaminLabel}>{t("results.vitaminA")}</Text>
                <Text style={styles.vitaminValue}>{nutritionData.vitamins.vitaminA} IU</Text>
              </View>
              <View style={[styles.vitaminCell, styles.vitaminCellRight]}>
                <Text style={styles.vitaminLabel}>{t("results.vitaminC")}</Text>
                <Text style={styles.vitaminValue}>{nutritionData.vitamins.vitaminC} mg</Text>
              </View>
              <View style={styles.vitaminCell}>
                <Text style={styles.vitaminLabel}>{t("results.vitaminD")}</Text>
                <Text style={styles.vitaminValue}>{nutritionData.vitamins.vitaminD} IU</Text>
              </View>
              <View style={[styles.vitaminCell, styles.vitaminCellRight]}>
                <Text style={styles.vitaminLabel}>{t("results.vitaminE")}</Text>
                <Text style={styles.vitaminValue}>{nutritionData.vitamins.vitaminE} mg</Text>
              </View>
              <View style={styles.vitaminCell}>
                <Text style={styles.vitaminLabel}>{t("results.vitaminK")}</Text>
                <Text style={styles.vitaminValue}>{nutritionData.vitamins.vitaminK} mcg</Text>
              </View>
              <View style={[styles.vitaminCell, styles.vitaminCellRight]}>
                <Text style={styles.vitaminLabel}>{t("results.folate")}</Text>
                <Text style={styles.vitaminValue}>{nutritionData.vitamins.folate} mcg</Text>
              </View>
              <View style={styles.vitaminCell}>
                <Text style={styles.vitaminLabel}>{t("results.vitaminB1")}</Text>
                <Text style={styles.vitaminValue}>{nutritionData.vitamins.vitaminB1} mg</Text>
              </View>
              <View style={[styles.vitaminCell, styles.vitaminCellRight]}>
                <Text style={styles.vitaminLabel}>{t("results.vitaminB2")}</Text>
                <Text style={styles.vitaminValue}>{nutritionData.vitamins.vitaminB2} mg</Text>
              </View>
              <View style={styles.vitaminCell}>
                <Text style={styles.vitaminLabel}>{t("results.vitaminB3")}</Text>
                <Text style={styles.vitaminValue}>{nutritionData.vitamins.vitaminB3} mg</Text>
              </View>
              <View style={[styles.vitaminCell, styles.vitaminCellRight]}>
                <Text style={styles.vitaminLabel}>{t("results.vitaminB6")}</Text>
                <Text style={styles.vitaminValue}>{nutritionData.vitamins.vitaminB6} mg</Text>
              </View>
              <View style={[styles.vitaminCell, styles.vitaminCellBottom]}>
                <Text style={styles.vitaminLabel}>{t("results.vitaminB12")}</Text>
                <Text style={styles.vitaminValue}>{nutritionData.vitamins.vitaminB12} mcg</Text>
              </View>
              <View style={[styles.vitaminCell, styles.vitaminCellRight, styles.vitaminCellBottom]}>
                <Text style={styles.vitaminLabel}></Text>
                <Text style={styles.vitaminValue}></Text>
              </View>
            </View>
          </View>
        </View>

        {/* Disclaimer */}
        <View style={styles.disclaimerSection}>
          <Text style={styles.disclaimerText}>{t("results.disclaimer")}</Text>
        </View>

        <View style={{ height: 120 }} />
      </ScrollView>

      {/* Fixed Bottom Buttons */}
      <View style={[styles.bottomButtons, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <TouchableOpacity style={styles.scanAnotherButton} onPress={scanAnother}>
          <Ionicons name="scan" size={20} color="#4CAF50" />
          <Text style={styles.scanAnotherText}>{t("results.scanAnother")}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.addToLogButton, addingToLog && styles.buttonDisabled]}
          onPress={handleAddToLog}
          disabled={addingToLog}
        >
          <Ionicons name="add-circle" size={20} color="#FFFFFF" />
          <Text style={styles.addToLogText}>{t("recipeDetails.addToLog")}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F6F7F6",
  },
  scrollView: {
    flex: 1,
  },
  // Loading & Error States
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  loadingEmoji: {
    fontSize: 60,
    marginBottom: 20,
  },
  loadingTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 8,
  },
  loadingSubtitle: {
    fontSize: 16,
    color: "#608562",
  },
  errorContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  errorEmoji: {
    fontSize: 60,
    marginBottom: 20,
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 8,
  },
  errorText: {
    fontSize: 16,
    color: "#608562",
    textAlign: "center",
    marginBottom: 24,
  },
  retryButton: {
    backgroundColor: "#4CAF50",
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 32,
    marginBottom: 12,
  },
  retryButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "bold",
  },
  secondaryButton: {
    borderWidth: 2,
    borderColor: "#4CAF50",
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 32,
  },
  secondaryButtonText: {
    color: "#4CAF50",
    fontSize: 16,
    fontWeight: "bold",
  },

  // Header
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: "#F6F7F6",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(0,0,0,0.05)",
  },
  headerButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: "center",
    alignItems: "center",
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
  },
  headerSpacer: {
    width: 48,
  },

  // Hero Section
  heroSection: {
    marginBottom: 8,
  },
  heroImageContainer: {
    height: 220,
    position: "relative",
  },
  heroImage: {
    width: "100%",
    height: "100%",
  },
  heroOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.3)",
  },
  heroTextSearch: {
    height: 180,
    backgroundColor: "#E8F5E9",
    justifyContent: "center",
    alignItems: "center",
    position: "relative",
  },
  textSearchIcon: {
    fontSize: 48,
    marginBottom: 12,
  },
  aiBadge: {
    position: "absolute",
    top: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(255,255,255,0.9)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
  },
  aiBadgeText: {
    fontSize: 11,
    fontWeight: "bold",
    color: "#111811",
  },
  heroContent: {
    position: "absolute",
    bottom: 20,
    left: 20,
  },
  heroFoodName: {
    fontSize: 28,
    fontWeight: "bold",
    color: "#FFFFFF",
    textShadowColor: "rgba(0,0,0,0.5)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  heroWeight: {
    fontSize: 14,
    color: "rgba(255,255,255,0.9)",
    marginTop: 4,
  },

  // Confidence
  confidenceSection: {
    paddingHorizontal: 16,
    marginBottom: 8,
    alignItems: "flex-start",
  },
  confidenceBadge: {
    backgroundColor: "rgba(76,175,80,0.1)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  confidenceText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#4CAF50",
  },

  // Sections
  section: {
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
  },

  // Renal Card
  renalCard: {
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.05)",
    position: "relative",
  },
  cautionBadge: {
    position: "absolute",
    top: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  cautionBadgeText: {
    fontSize: 11,
    fontWeight: "bold",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  renalLabel: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#92400E",
    letterSpacing: 1,
    marginBottom: 8,
  },
  renalTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 8,
    paddingRight: 80,
  },
  renalDescription: {
    fontSize: 14,
    color: "#374151",
    lineHeight: 20,
    marginBottom: 12,
  },
  levelTagsContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
    marginBottom: 12,
  },
  levelTag: {
    flexDirection: "row",
    backgroundColor: "rgba(255,255,255,0.6)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  levelTagLabel: {
    fontSize: 12,
    color: "#374151",
  },
  levelTagValue: {
    fontSize: 12,
    fontWeight: "bold",
  },
  warningsContainer: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "rgba(0,0,0,0.1)",
  },
  warningsTitle: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#B45309",
    marginBottom: 8,
  },
  warningItem: {
    flexDirection: "row",
    marginBottom: 4,
  },
  warningBullet: {
    fontSize: 14,
    color: "#B45309",
    marginRight: 8,
  },
  warningText: {
    fontSize: 13,
    color: "#92400E",
    flex: 1,
    lineHeight: 18,
  },
  modificationsContainer: {
    marginTop: 12,
    backgroundColor: "rgba(255,255,255,0.5)",
    padding: 12,
    borderRadius: 8,
  },
  modificationsTitle: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#374151",
    marginBottom: 4,
  },
  modificationsText: {
    fontSize: 13,
    color: "#4B5563",
    lineHeight: 18,
  },

  // Portion Card
  portionCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFF7ED",
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: "#FDBA74",
  },
  portionIcon: {
    marginRight: 12,
  },
  portionContent: {
    flex: 1,
  },
  portionLabel: {
    fontSize: 12,
    color: "#9A3412",
    fontWeight: "600",
  },
  portionValue: {
    fontSize: 24,
    fontWeight: "bold",
    color: "#C2410C",
  },
  portionNote: {
    fontSize: 11,
    color: "#9A3412",
  },

  // Daily Limits
  limitsGrid: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  circularContainer: {
    flex: 1,
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: "#F3F4F6",
  },
  circularInner: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: "center",
    alignItems: "center",
  },
  circularPercentage: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#111811",
  },
  circularLabels: {
    alignItems: "center",
    marginTop: 8,
  },
  circularLabelText: {
    fontSize: 9,
    fontWeight: "bold",
    color: "#9CA3AF",
    letterSpacing: 0.5,
  },
  circularValue: {
    fontSize: 14,
    fontWeight: "bold",
    marginTop: 2,
  },

  // Cards
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#F3F4F6",
    overflow: "hidden",
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FAFAFA",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#111811",
  },
  cardContent: {
    padding: 0,
  },
  cardContentPadded: {
    padding: 16,
  },
  nutrientRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  nutrientLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  nutrientLabel: {
    fontSize: 14,
    color: "#608562",
  },
  nutrientValue: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#111811",
  },
  goodBadge: {
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
  },
  goodBadgeText: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#15803D",
  },
  warningRow: {
    backgroundColor: "rgba(254,243,199,0.5)",
  },

  // Kidney Info Grid
  kidneyInfoGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    padding: 12,
    gap: 12,
  },
  kidneyInfoCard: {
    width: (SCREEN_WIDTH - 64 - 12) / 2,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  kidneyInfoCardFull: {
    width: "100%",
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  kidneyInfoBlue: {
    backgroundColor: "rgba(219,234,254,0.5)",
    borderColor: "rgba(147,197,253,0.3)",
  },
  kidneyInfoGreen: {
    backgroundColor: "rgba(220,252,231,0.5)",
    borderColor: "rgba(134,239,172,0.3)",
  },
  kidneyInfoGray: {
    backgroundColor: "#FAFAFA",
    borderColor: "rgba(0,0,0,0.05)",
  },
  kidneyInfoLabel: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#608562",
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  kidneyInfoValueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  kidneyInfoValue: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
  },
  kidneyInfoValueLarge: {
    fontSize: 22,
    fontWeight: "bold",
    color: "#111811",
  },
  kidneyInfoSubtext: {
    fontSize: 10,
    color: "#9CA3AF",
    marginTop: 2,
  },
  alkalineBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 20,
  },
  alkalineBadgeText: {
    fontSize: 10,
    fontWeight: "bold",
  },
  fluidContentRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  ckdRecommendationsContainer: {
    marginHorizontal: 12,
    marginBottom: 12,
    padding: 12,
    backgroundColor: "#F0FDF4",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  ckdRecommendationsTitle: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#166534",
    marginBottom: 4,
  },
  ckdRecommendationsText: {
    fontSize: 12,
    color: "#15803D",
    lineHeight: 18,
  },

  // Antioxidants
  antioxidantTypesContainer: {
    marginBottom: 12,
  },
  antioxidantTypesLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: "#374151",
    marginBottom: 8,
  },
  antioxidantTags: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  antioxidantTag: {
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  antioxidantTagText: {
    fontSize: 12,
    fontWeight: "500",
    color: "#166534",
  },
  kidneyBenefitsContainer: {
    marginTop: 8,
  },
  kidneyBenefitsLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: "#374151",
    marginBottom: 8,
  },
  benefitItem: {
    flexDirection: "row",
    marginBottom: 4,
  },
  benefitBullet: {
    fontSize: 14,
    color: "#22C55E",
    marginRight: 8,
  },
  benefitText: {
    fontSize: 13,
    color: "#374151",
    flex: 1,
    lineHeight: 18,
  },

  // Vitamins Grid
  vitaminsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  vitaminCell: {
    width: "50%",
    padding: 12,
    paddingLeft: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  vitaminCellRight: {
    borderLeftWidth: 1,
    borderLeftColor: "#F3F4F6",
  },
  vitaminCellBottom: {
    borderBottomWidth: 0,
  },
  vitaminLabel: {
    fontSize: 12,
    color: "#608562",
    marginBottom: 4,
  },
  vitaminValue: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#111811",
  },

  // Disclaimer
  disclaimerSection: {
    paddingHorizontal: 24,
    paddingVertical: 16,
  },
  disclaimerText: {
    fontSize: 12,
    color: "#9CA3AF",
    textAlign: "center",
    lineHeight: 18,
  },

  // Bottom Buttons
  bottomButtons: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 16,
    backgroundColor: "rgba(255,255,255,0.95)",
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
  },
  scanAnotherButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: "rgba(76,175,80,0.2)",
    backgroundColor: "#FFFFFF",
  },
  scanAnotherText: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#4CAF50",
  },
  addToLogButton: {
    flex: 1.5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: "#4CAF50",
    shadowColor: "#4CAF50",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  addToLogText: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#FFFFFF",
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});
