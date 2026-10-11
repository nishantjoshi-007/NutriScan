# NutriScan - AI-Powered Kidney Health Nutrition App

## App Overview

NutriScan is a mobile health and nutrition tracking application specifically designed for people with Chronic Kidney Disease (CKD). It uses AI to analyze food and provide kidney-specific nutritional guidance.

## Target Users

- People with Chronic Kidney Disease (all stages)
- Dialysis patients
- People monitoring kidney health
- Caregivers of CKD patients

---

## Color Palette

### Primary Colors

- **Primary Green:** #4CAF50
- **Primary Light:** #81C784
- **Primary Dark:** #388E3C
- **Primary Darkest:** #1B5E20
- **Primary Lightest:** #E8F5E8

### Secondary/Accent Colors

- **Info Blue:** #2196F3
- **Warning Orange:** #FFC107
- **Danger Red:** #F44336
- **Success Green:** #4CAF50

### Nutrient Indicator Colors

- **Potassium:** #FF6B6B (red-coral)
- **Phosphorus:** #4ECDC4 (teal)
- **Sodium:** #FFA726 (orange)
- **Calcium:** #FF6B6B (red-coral)
- **Carbs:** #4ECDC4 (teal)
- **Fat:** #45B7D1 (sky blue)
- **Fiber:** #96CEB4 (sage green)
- **Sugar:** #FFEAA7 (soft yellow)

### Neutral Colors

- **Text Primary:** #2E3A59
- **Text Secondary:** #8F9BB3
- **Background:** #F7F9FC
- **White:** #FFFFFF
- **Dark:** #192038

---

## Core Features & Functions

### 1. Home Dashboard

**Purpose:** Central hub for all app activities

**Elements needed:**

- Welcome message with user greeting
- Activity statistics display showing:
  - Total food scans (all time)
  - Scans this week
  - Scans this month
- Quick action buttons for:
  - Camera scan
  - Text search
  - Recipe search
  - Food log
  - Reminders
- Recent scans section showing latest food analyses
- Access to full search history
- Language toggle (English/Gujarati)

---

### 2. Camera Food Scanning

**Purpose:** Capture and analyze food photos using AI

**Elements needed:**

- Full camera viewfinder
- Capture button
- Camera flip toggle (front/back)
- Photo preview after capture
- Retake option
- Use photo option
- Permission request handling for camera access

---

### 3. Weight Input

**Purpose:** Enter or auto-estimate food weight before analysis

**Elements needed:**

- Auto-estimate toggle switch
- AI weight estimation display with:
  - Estimated weight value
  - Confidence indicator
  - AI reasoning explanation
- Manual weight input field (numeric, grams)
- Quick weight selection buttons: 50g, 100g, 150g, 200g, 250g, 300g
- Proceed to analysis button

---

### 4. Nutrition Results Display

**Purpose:** Show comprehensive nutritional analysis with kidney-specific guidance

**Elements needed:**

- Food image or text query display
- Food name and weight
- Calorie highlight (prominent display)
- Macronutrient breakdown:
  - Protein (g)
  - Carbohydrates (g)
  - Fat (g)
  - Fiber (g)
  - Sugar (g)
- Complete vitamins section:
  - Vitamins A, C, D, E, K
  - B vitamins (B1, B2, B3, B5, B6, B7, B9/Folate, B12)
- Complete minerals section:
  - Calcium, Iron, Magnesium
  - Phosphorus, Potassium, Sodium (these three are critical - need emphasis)
  - Zinc, Selenium
- Renal Diet Safety Assessment:
  - Overall safety rating (safe/caution/avoid)
  - Individual ratings for: Potassium, Phosphorus, Sodium, Protein
  - Color coding: green=low/safe, yellow=moderate/caution, red=high/avoid
- Kidney-Specific Information:
  - Dialysis friendliness indicator
  - Dietary acid load
  - Fluid content percentage
  - CKD stage-specific recommendations
- Antioxidants & kidney benefits list
- Primary concerns list (warnings)
- Dietary recommendations
- Suggested modifications
- Additional minerals: Oxalates, Purines, Chloride, Sulfur
- Personalized portion recommendation (optional)
- Action buttons: Scan another, Back to home

---

### 5. Text-Based Food Search

**Purpose:** Analyze food by typing description instead of photo

**Elements needed:**

- Multiline text input for food description
- Quick food suggestion buttons: Apple, Banana, Rice, Broccoli, Chicken, Dal, Roti, Paneer
- Weight input field (defaults to 100g)
- Quick weight selection buttons
- Tips section for better accuracy
- Analyze button

---

### 6. Recipe Search

**Purpose:** Find kidney-friendly recipes

**Elements needed:**

- Search input field
- Quick recipe suggestion buttons: "Gujarati kidney friendly", "Low sodium Indian", "Low potassium snacks", "Dialysis friendly meals"
- Search results list with recipe cards showing:
  - Recipe name
  - Brief description
  - Cooking time
  - Number of servings
  - Cuisine type
  - Renal friendliness rating (excellent/good/fair) with color coding
  - Key nutrient preview: Potassium, Phosphorus, Sodium values
  - Key benefits list
- Tap to view full recipe details

---

### 7. Recipe Details

**Purpose:** Show complete recipe with kidney-safe guidance

**Elements needed:**

- Recipe name and description
- Meta information: servings, cooking time, difficulty level
- Renal safety status indicator
- Ingredients list with:
  - Ingredient name
  - Amount/quantity
  - Optional notes
- Step-by-step cooking instructions (numbered)
- Renal diet modifications suggestions
- Cooking tips
- Storage instructions
- Nutrition overview per serving
- Button to view detailed nutrition analysis

---

### 8. Food Log / Daily Tracking

**Purpose:** Track daily food intake with kidney nutrient totals

**Elements needed:**

- Date selector/navigator
- Daily totals summary showing:
  - Total calories
  - Total potassium (mg)
  - Total phosphorus (mg)
  - Total sodium (mg)
- Food entries list for selected date, each showing:
  - Food name
  - Weight consumed
  - Calories
  - Key nutrients (K, P, Na)
  - Time logged
  - Delete option
- Add food entry options:
  - From search history
  - Manual entry
- Empty state when no entries for the day
- Pull to refresh functionality

---

### 9. Add Food to Log

**Purpose:** Log food consumption

**Elements needed:**

- Date picker (default today, can select past dates)
- Food selection:
  - Option 1: Choose from search history list
  - Option 2: Manual food name entry
- Weight input field
- Save button
- Cancel option

---

### 10. Health Reminders

**Purpose:** Set medication, appointment, and health reminders

**Elements needed:**

- Reminders list grouped by date sections:
  - Today
  - Upcoming
  - Past
- Each reminder card showing:
  - Category icon with color indicator
  - Reminder title
  - Scheduled time
  - Repeat frequency badge (if recurring)
  - Optional notes preview
  - Enable/disable toggle switch
  - Delete button
- Floating action button to add new reminder
- Clear all option in header
- Empty state when no reminders

**Reminder Categories (each with unique icon and color):**

- Medicine (pill icon, blue)
- Doctor Visit (stethoscope icon, purple)
- Lab Test (test tube icon, orange)
- Exercise (running icon, green)
- Hydration (water drop icon, cyan)
- Checkup (clipboard icon, teal)
- Other (bell icon, gray)

---

### 11. Add/Edit Reminder Modal

**Purpose:** Create or modify reminders

**Elements needed:**

- Title input field
- Category picker showing all 7 categories with icons and colors
- Date picker (native platform UI)
- Time picker (native platform UI)
- Repeat frequency selector:
  - None (one-time)
  - Daily
  - Every other day
  - Twice weekly
  - Weekly
  - Biweekly
  - Monthly
- Notes field (optional, multiline)
- Save button
- Cancel button

---

### 12. Search History

**Purpose:** Access and manage previous food analyses

**Elements needed:**

- Searchable/filterable list
- History items showing:
  - Food name
  - Weight analyzed
  - Calories
  - Date/time of analysis
  - Thumbnail (if image-based)
- Tap to view full nutrition details
- Delete individual items
- Clear all history option
- Statistics: total searches, this week, this month

---

## Language Support

The app supports two languages:

- English (default)
- Gujarati (Indian regional language)

All text content, labels, and messages should be translatable.

---

## Key User Flows

1. **Scan Food Flow:** Home → Camera → Capture → Weight Input → Results
2. **Text Search Flow:** Home → Text Search → Enter Description → Results
3. **Recipe Flow:** Home → Recipe Search → Search → Recipe Card → Recipe Details → Detailed Nutrition
4. **Food Log Flow:** Home → Food Log → Add Entry → Select Food → Enter Weight → Save
5. **Reminder Flow:** Home → Reminders → Add Button → Fill Form → Save

---

## Important UX Considerations

- Primary focus is on kidney-critical nutrients: Potassium, Phosphorus, Sodium
- Color coding for safety levels is essential (green=safe, yellow=caution, red=avoid)
- The app should feel health-focused but not clinical or scary
- Information density is high - needs clear visual hierarchy
- Quick actions should be easily accessible
- Support for both photo-based and text-based food analysis
- Offline capability for viewing history and logs (AI features need internet)

---

## Design Request

Please design a complete, cohesive mobile app UI for NutriScan using the provided color palette and feature specifications. The app should feel modern, accessible, and appropriate for health-conscious users managing chronic kidney disease. Create all screens and components needed for the features described above.
