# MakanSini — The Hunger Protocol 🍜 ✨

[![Node.js](https://img.shields.io/badge/Node.js-22.x-green.svg)](https://nodejs.org)
[![React](https://img.shields.io/badge/React-19-cyan.svg)](https://react.dev)
[![Vite](https://img.shields.io/badge/Vite-8-purple.svg)](https://vite.dev)
[![Capacitor](https://img.shields.io/badge/Capacitor-Android_Native-green.svg)](https://capacitorjs.com)
[![AI Engine](https://img.shields.io/badge/LLM-Gemini_Flash-purple.svg)](https://deepmind.google/technologies/gemini/)
[![Google Cloud Run](https://img.shields.io/badge/Deployed-Cloud_Run-blue.svg)](https://cloud.google.com/run)
[![License](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**MakanSini** is an ultra-fast, cross-platform food discovery app that solves the universal *"What should I eat today?"* dilemma in under 60 seconds. Combining Gemini AI semantic reasoning with deterministic geospatial coordinates and a Tinder-style swipe interface, MakanSini delivers high-precision culinary matching in a sleek glassmorphic UI.

---

## 📱 Android APK & GitHub Release Model

MakanSini provides an automated **GitHub Release pipeline** for compiling and publishing the Android APK:

### 1. Automated GitHub Actions Release Workflow
The workflow at `.github/workflows/release-apk.yml` triggers on:
* Any git tag push matching `v*` (e.g., `git tag v1.0.0 && git push origin v1.0.0`)
* **Manual trigger** (`workflow_dispatch`) directly in the GitHub Actions dashboard with customizable release title and tag.

The workflow automatically:
1. Sets up Node.js 20, Temurin JDK 17, and the Android SDK.
2. Installs dependencies and builds the production web distribution (`npm run build`).
3. Syncs web assets into the Capacitor native Android project (`npx cap sync android`).
4. Compiles the APK via Gradle:
   * **Debug APK (`MakanSini-vX.X.X-debug.apk`)**: Ready to install directly on any physical device or emulator without custom keystore signing.
   * **Release APK (`MakanSini-vX.X.X-release-unsigned.apk`)**: Ready for signing and Play Store or enterprise distribution.
5. Publishes a new GitHub Release with the APK binaries attached as downloadable assets.

### 2. Local Android APK Build
To build the APK locally on a machine with Android Studio / JDK 17 installed:

```bash
# Build web assets and compile Android debug APK
npm run build:apk

# Output APK path:
# android/app/build/outputs/apk/debug/app-debug.apk
```

---

## ☁️ Google Cloud Run Backend Integration

The application features a unified full-stack architecture where the Express API and Vite frontend run seamlessly together in a single container on **Google Cloud Run**:

* **Web Mode:** When accessed from the browser or Cloud Run URL, the app serves the responsive web interface and executes `/api/*` requests locally.
* **Native Android Mode:** When running inside the compiled Android APK, `src/config/api.js` automatically routes API calls to the hosted production Cloud Run service:
  ```
  https://ais-pre-3ojkvj6aqduamg2fq6gzzw-45966220463.asia-southeast1.run.app
  ```
* **CORS & Permissions:** The Cloud Run backend permits cross-origin requests from the Android webview (`capacitor://localhost`, `http://localhost`) with strict JSON schema validation.

---

## 🔒 Security Architecture & Cloud Run Deployment

### 1. Prerequisites & GCP APIs
Enable the necessary Google Cloud services:

```bash
gcloud services enable run.googleapis.com \
  secretmanager.googleapis.com \
  firestore.googleapis.com \
  cloudbuild.googleapis.com
```

### 2. Secret Management Setup
Store sensitive API keys in Google Cloud Secret Manager instead of hardcoding:

```bash
# Create and populate secrets
gcloud secrets create GEMINI_API_KEY --replication-policy="automatic"
echo -n "YOUR_GEMINI_API_KEY" | gcloud secrets versions add GEMINI_API_KEY --data-file=-

gcloud secrets create PLACES_API_KEY --replication-policy="automatic"
echo -n "YOUR_PLACES_API_KEY" | gcloud secrets versions add PLACES_API_KEY --data-file=-

# Grant Cloud Run runtime service account access to read secrets
PROJECT_NUMBER=$(gcloud projects describe $(gcloud config get-value project) --format="value(projectNumber)")

gcloud secrets add-iam-policy-binding GEMINI_API_KEY \
  --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"

gcloud secrets add-iam-policy-binding PLACES_API_KEY \
  --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"
```

### 3. Deploy to Cloud Run
Deploy the application with dynamic secret binding and port 3000:

```bash
gcloud run deploy makansini \
  --source . \
  --platform managed \
  --region asia-southeast1 \
  --allow-unauthenticated \
  --port 3000 \
  --set-secrets="GEMINI_API_KEY=GEMINI_API_KEY:latest,PLACES_API_KEY=PLACES_API_KEY:latest"
```

### 4. Verification Binding (Campaign Requirement)
Apply the mandatory resource label to register the service for automated challenge verification:

```bash
gcloud run services update makansini \
  --update-labels=dev-tutorial=cloud-run-ai-challenge \
  --region=asia-southeast1
```

### 5. Secure Firestore Rules
For persistent interactions, use owner-bound user isolation rules (`firestore.rules`):

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/interactions/{interactionId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    match /users/{userId}/swipes/{swipeId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    match /community_posts/{postId} {
      allow read: if true;
      allow create: if request.auth != null;
      allow update, delete: if request.auth != null && request.auth.uid == resource.data.userId;
    }
  }
}
```

---

## 🧪 Comprehensive Walkthrough & Test Suite

### Automated Tests
Run unit tests to verify mathematical geographic calculations:
```bash
npm run test     # Tests Haversine distance, bounds, thresholds
npm run lint     # Validates ESLint rules (0 warnings, 0 errors)
npm run build    # Validates production Vite build
```

---

## 📜 License
Distributed under the **MIT License**.
