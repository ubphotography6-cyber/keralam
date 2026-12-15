# Bahrain Malayali — Setup & Deployment Guide

## 1. Folder Structure
```text
bahrain-malayali/
├── firebase-applet-config.json   # Provisioned Firebase Web App config
├── firebase-blueprint.json       # Firestore data model blueprint
├── firestore.rules               # Hardened Firestore security rules
├── firestore.rules.test.ts       # Dirty Dozen security verification assertions
├── index.html                    # Malayalam/English fonts & PWA meta tags
├── vite.config.ts                # Vite + VitePWA configuration
├── .env.example                  # Client & Cloud Functions environment template
├── public/
│   ├── icon.svg                  # Brand SVG icon
│   ├── pwa-192x192.png           # PWA icon (192x192)
│   ├── pwa-512x512.png           # PWA icon (512x512)
│   ├── pwa-maskable-512x512.png  # Maskable PWA icon with safe-zone margin
│   └── apple-touch-icon.png      # iOS Safari Home Screen icon (180x180)
├── functions/
│   ├── package.json              # Firebase Cloud Functions v2 + Cloudinary Admin SDK
│   ├── tsconfig.json
│   └── src/index.ts              # Moderation triggers, 30d post cleanup, 7d chat clear, admin claims
└── src/
    ├── constants/keralaDistricts.ts
    ├── context/AuthContext.tsx
    ├── i18n/
    │   ├── index.ts
    │   ├── ml.json               # Default Malayalam UI translations
    │   └── en.json               # English translations
    ├── utils/
    │   ├── cloudinary.ts         # Unsigned Cloudinary upload
    │   ├── firestoreErrors.ts    # Structured Firestore error reporting
    │   ├── idGenerator.ts        # Atomic 5-digit User ID & 6-digit Post ID transactions
    │   ├── imageCompression.ts   # Binary-search <= 90 KB WebP/JPEG compressor
    │   └── moderation.ts         # Client-side ML/Manglish/EN safety filter & XP calculator
    ├── components/
    │   ├── ErrorBoundary.tsx
    │   ├── Layout.tsx
    │   ├── PostCard.tsx
    │   ├── PWAInstallButton.tsx
    │   └── ReportModal.tsx
    └── pages/
        ├── AdminPage.tsx
        ├── AuthPage.tsx
        ├── ChatListPage.tsx
        ├── CreatePostPage.tsx
        ├── EditProfilePage.tsx
        ├── GroupChatPage.tsx
        ├── HomeFeedPage.tsx
        ├── PostDetailPage.tsx
        ├── PrivacyPolicyPage.tsx
        ├── PrivateChatRoomPage.tsx
        ├── ProfilePage.tsx
        ├── SavedPostsPage.tsx
        └── SettingsPage.tsx
```

---

## 2. Enable Firebase Email/Password Authentication
1. Open the [Firebase Console](https://console.firebase.google.com/) and select your project (`project-3640d33d-73d2-46ec-831`).
2. Go to **Authentication -> Sign-in method**.
3. Enable **Email/Password** and save.
4. (Optional) Customize the email verification and password reset templates in Malayalam/English under **Authentication -> Templates**.

---

## 3. Configure Cloudinary (<= 90 KB Image Uploads & Auto-Delete)
1. Create a free [Cloudinary](https://cloudinary.com/) account.
2. Go to **Settings -> Upload -> Upload presets -> Add upload preset**:
   - **Preset name**: `bahrain_malayali_unsigned`
   - **Signing Mode**: **Unsigned**
   - **Folder**: `bahrain_malayali`
3. Copy your `Cloud Name` and preset name into `.env` (or AI Studio Secrets/Env Vars):
   ```env
   VITE_CLOUDINARY_CLOUD_NAME="your_cloud_name"
   VITE_CLOUDINARY_UPLOAD_PRESET="bahrain_malayali_unsigned"
   ```

---

## 4. Upgrade to Firebase Blaze Plan & Deploy Cloud Functions
Cloud Scheduler (`dailyCleanupOldPosts` and `weeklyCleanupChats`) and external network requests (Cloudinary Admin API) require the **Firebase Blaze (Pay-as-you-go)** plan.
1. In Firebase Console, click **Spark -> Upgrade to Blaze** (includes generous free tier).
2. Install Firebase CLI globally if needed:
   ```bash
   npm install -g firebase-tools
   firebase login
   ```
3. Initialize or target your project and install Cloud Functions dependencies:
   ```bash
   cd functions
   npm install
   npm run build
   ```
4. Set server-side Cloudinary secrets (never exposed to the browser):
   ```bash
   firebase functions:secrets:set CLOUDINARY_CLOUD_NAME
   firebase functions:secrets:set CLOUDINARY_API_KEY
   firebase functions:secrets:set CLOUDINARY_API_SECRET
   ```
5. Deploy Firestore rules and Cloud Functions:
   ```bash
   firebase deploy --only firestore:rules,functions
   ```

---

## 5. Create Your First Admin User
1. Sign up in the app using your email (`ubphotography6@gmail.com` is pre-bootstrapped in `firestore.rules` once email-verified) or any account you want to make Admin.
2. Verify your email address via the verification link.
3. To grant admin privileges to any additional user UID:
   - Either add a document at `admins/{uid}` in Firestore Console, OR
   - From the Admin Panel (`/admin` -> **Users**), click **Make Admin**, OR
   - Call the `setAdminClaim` Cloud Function to assign the `{ admin: true }` Firebase Auth custom claim.
4. Once logged in as Admin, open `/admin` -> **Moderation & Keywords** and click **Seed Default Safety Keywords** to populate the Malayalam, Manglish, and English safety dictionary in Firestore.
