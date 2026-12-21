# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

### Primary Development Workflow
- `npm run dev` - Start development server on http://localhost:5173
- `npm run build` - Build production bundle
- `npm run start` - Start production server
- `npm run typecheck` - Run TypeScript type checking
- `npm run lint` - Run ESLint checks

### Database & Admin Tools
- `npm run create-admin` - Create admin user account (script at scripts/create-admin.js)
- Check scripts/ directory for additional database utilities:
  - `check-user-role.mjs` - Verify user roles
  - `create-test-order.mjs` - Generate test orders
  - `delete-orders.mjs` - Clean up test data

### Mobile App (Capacitor)
- `npm run cap:sync` - Sync web build to native projects
- `npm run cap:open:android` - Open Android Studio
- `npm run cap:open:ios` - Open Xcode

The native apps are a shell that loads the live site (`server.url` in `capacitor.config.ts`), so screens ship with every Vercel deploy but native code (plugins, permissions, URL scheme, sounds) ships only with a store update. Consequences:
- Run `npm run cap:sync` after changing plugins or `capacitor.config.ts`; it regenerates ignored files the native builds need.
- Web code must guard every native call (`Capacitor.isNativePlatform()` / `isPluginAvailable()`), because the same bundle runs in browsers and in older installed app builds.
- Stay on Capacitor 8 (`@^8` for all plugins); Capacitor 9 needs Node 24.
- iOS runs on iPhone (portrait only) and iPad (every orientation, so Split View works too): `TARGETED_DEVICE_FAMILY` and `UISupportedInterfaceOrientations~ipad` in `Info.plist`. Android has no orientation lock. The screens are the same responsive web pages, so check tablet widths (744-1366px) in both orientations when changing a layout. Apple does not allow removing iPad support once a version with it is released.
- Android command-line builds need JDK 21 (Gradle 8.14 cannot run on Android Studio's bundled JDK 25): `cd android && JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home ANDROID_HOME=~/Library/Android/sdk sh ./gradlew assembleDebug`
- App icon and splash come from `assets/` (`logo-mark.svg` is the vector source). `npm run cap:assets` re-renders them (needs Google Chrome) and regenerates every iOS/Android size; text and colors live in `scripts/make-app-assets.mjs`. Android 12+ uses `res/drawable/splash_icon.xml` and the `splash_*` colors instead of the splash image, with the tagline as a branding image (`values-v31/styles.xml`).
- Release signing reads `android/keystore.properties` (not in git; see `android/keystore.properties.example`).
- Push uses Firebase project `theway-ieum-cafe`. Its app config files are ignored by git (public repo) and the iOS build fails without them, so on a fresh clone download both:
  - `npx firebase-tools apps:sdkconfig ANDROID 1:743385946948:android:0737fb9f94aa55ac815511 --project theway-ieum-cafe -o android/app/google-services.json`
  - `npx firebase-tools apps:sdkconfig IOS 1:743385946948:ios:278fe615fd6484eb815511 --project theway-ieum-cafe -o ios/App/App/GoogleService-Info.plist`
- Rollout plan and remaining phases: `docs/plans/261207-native-app.md`

## Architecture Overview

### Tech Stack
- **Framework**: Remix with Vite and SSR
- **Database**: Supabase (PostgreSQL with Row Level Security)
- **Styling**: Tailwind CSS. Colors are CSS variables in `app/tailwind.css` (VS Code Light Modern on `:root`, Dark Modern on `[data-theme="dark"]`) exposed as Tailwind tokens in `tailwind.config.js` — use tokens (`bg-canvas`, `text-ink`, `bg-primary`, `bg-danger`, …), never `bg-white`/`text-black`/hex. Theme choice: `app/lib/theme.ts` + `ThemeToggle` (기타 tab)
- **Font**: Paperlogy, self-hosted in `public/fonts`
- **Authentication**: Supabase Auth with Google/Kakao OAuth (PKCE flow)
- **Notifications**: Custom notification system with database storage
- **Mobile**: Capacitor for Android/iOS apps

### Deployment
- **Production URL**: https://theway2.vercel.app
- **Supabase Region**: ap-south-1 (Mumbai) - note potential latency for Korean users
- **Hosting**: Vercel with automatic deployments from main branch

### Core Application Structure

This is a Korean church cafe ordering and management system (길을여는교회 이음카페). The application follows a clean separation between customer-facing features and admin management.

**Key Domains:**
- **Orders**: Complete order lifecycle from creation to completion/pickup
- **Menus**: Product catalog with categories and pricing
- **Users**: Customer, staff, and admin role management with church group assignments
- **Notifications**: Real-time order status updates
- **Reports**: Sales analytics and business intelligence

### Routing Patterns
- `/` - Dashboard with order statistics and quick actions
- `/orders/new` - Customer order placement interface
- `/orders` - Order status board (filtered views by status)
- `/menus` - Menu management (admin)
- `/reports` - Sales reports and analytics
- `/auth/*` - Authentication flows including profile setup
- `/auth/callback` - OAuth callback handler (code exchange)
- `/admin.news` - Church news management
- `/recent` - Recent orders for logged-in users
- `/api/ai-order` - AI 주문 chat (draft) and confirm (places the order)

### Database Schema

**Core Tables:**
- `users` - User profiles with roles (customer/staff/admin) and church groups
- `menus` - Product catalog with categories, pricing, and availability
- `orders` - Order records with customer info, payment status, and order status
- `order_items` - Line items linking orders to menus with quantities
- `notifications` - User notifications for order updates

**Key Relationships:**
- Orders have many order_items, each referencing a menu
- Users can have many orders
- Notifications are tied to users and orders

### State Management Patterns

**Authentication State:**
- Global auth state managed in root.tsx with Supabase listener
- Supabase client uses PKCE flow with localStorage persistence
- Storage key: `theway-cafe-auth-token`
- Role-based access control enforced at route level

**Data Fetching:**
- Remix loaders for SSR data fetching
- Supabase client for real-time subscriptions
- Database utilities in `app/lib/database.ts` handle all queries

**Order Status Flow:**
`pending` → `preparing` → `ready` → `completed` (or `cancelled`)
Payment status: `pending` → `confirmed`

### Component Architecture

**Layout System:**
- `root.tsx` - Global layout with auth provider and bottom navigation
- `BottomNavigation` - Main navigation for mobile-first design
- `GlobalToast` - System-wide notification display

**Key Components:**
- `NotificationProvider` - Context for notification state
- `MyPageModal` - User profile management
- `LoginForm` - OAuth login (Google/Kakao)
- `Header` - Page headers with role-appropriate actions

## Development Guidelines

### Code Style
- TypeScript with strict type checking
- Tailwind CSS for styling with theme tokens (must read well in both light and dark)
- Korean language UI with English code/comments
- Responsive mobile-first design

### Environment Setup
Required environment variables:
- `SUPABASE_URL` - Supabase project URL
- `SUPABASE_ANON_KEY` - Public API key (check for typos - project ref must match URL)
- `SUPABASE_SERVICE_ROLE_KEY` - Server-side API key
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` - Web push notifications (optional)
- `CLAUDE321` / `CLAUDE123` - Anthropic API keys for 더웨이AI and AI 주문 (server-side only). `CLAUDE321` is used first; when it hits a limit the server switches to `CLAUDE123` (`ANTHROPIC_API_KEY` is a last resort). One key alone also works. Both must be set in Vercel (Production) for the switch to work there.

### Important Development Notes

**Supabase Client Initialization:**
- Client uses Proxy pattern for lazy initialization (`app/lib/supabase.ts`)
- Environment variables loaded from `window.__ENV` on client, `process.env` on server
- PKCE flow with `detectSessionInUrl: false`; `/auth/callback` exchanges the code itself

**OAuth Callback Flow:**
1. User clicks login → Supabase redirects to Google/Kakao
2. Provider redirects to Supabase callback URL
3. Supabase redirects to `/auth/callback` with code
4. `auth.callback.tsx` exchanges code for session via `exchangeCodeForSession()`
5. Profile lookup in users table (with 15s timeout for region latency)
6. New users redirected to `/auth/profile-setup`

**Common OAuth Issues:**
- "Invalid API key" → Check SUPABASE_ANON_KEY matches project URL ref
- 400 errors → Clear browser cache and try fresh login
- Timeout errors → Supabase region (ap-south-1) may cause latency

**Server-side auth (required for every action / API route):**
- `app/lib/auth.server.ts`: `requireUser(request)` verifies the Supabase token, `requireRole(request, ['admin'])` also checks `users.role`. Never trust ids, emails or roles sent by the client, and never decode a JWT without verifying it.
- fetch APIs send `Authorization: Bearer <token>` (`getAccessToken()` in `app/lib/authClient.ts`); Remix form actions use `onSubmit={submitWithAccessToken(fetcher)}` and read `formData.get('accessToken')`.
- Loaders cannot see the token (session lives in localStorage), so admin-only data is fetched client-side from an authenticated API (e.g. `/api/admin-reports`), not returned from a loader.
- Modals use `useDialog` (`app/hooks/useDialog.ts`); feedback uses `addToast`, not `alert()`.

**더웨이AI (admin-only assistant):**
- UI: `app/components/TheWayAiChat.tsx`, opened from the admin section of 기타 (`other.tsx`). API: `app/routes/api.admin-ai.tsx`. Logic: `app/lib/aiAssistant.server.ts`.
- Model is fixed to `claude-sonnet-5-5` (`AI_MODEL` in `app/lib/aiClient.server.ts`); no fallback to other models. Only the API *key* rotates: every call goes through `createAiMessage()`, which tries the keys in order and rests a key that hit its rate limit, spend cap or credit balance. Do not call `new Anthropic()` elsewhere.
- The AI can only read menus / church news and create *proposals*; nothing is saved until the admin presses 적용 (`intent: "apply"`, re-validated server-side). Keep it that way.
- Scope is deliberately limited to menu and church-news data. Do not add tools that change UI, navigation, users, orders or coupons.

**AI 주문 (chat ordering for signed-in customers):**
- UI: `app/components/AiOrderChat.tsx`, the round button at the bottom right of every tab (mounted in `root.tsx`; it lifts itself above the mobile order panel on `/orders/new`). API: `app/routes/api.ai-order.tsx` (`requireUser`). Logic: `app/lib/aiOrder.server.ts`.
- Separate from 더웨이AI. The model has one tool, `propose_order`, which only builds an order card (a draft). Nothing is ordered until the customer presses 주문하기 (`intent: "confirm"`), where the server rebuilds the draft from the current menu, rejects it if the price changed, and creates the order. Keep it that way: no tool that places, changes or cancels orders, and no access to other users' data.
- Scope is cafe orders and church matters only. The prompt carries the menu and the published 교회소식 (read-only, the same text the 홈 tab shows) so church questions are answered from data, and everything else is declined in one sentence. Keep the scope rules in `buildSystemPrompt()` when editing it.
- New orders from both the order screen and AI 주문 go through `placeOrder()` (`app/lib/orderPlacement.server.ts`): server-side pricing, coupon check, per-cup rows. Per-cup option ↔ `order_items.notes` rules live in `app/lib/orderOptions.ts`.
- Creating an order notifies staff and the customer's 목장 by push, so do not place test orders against production while the cafe is open.
- Each person gets `DAILY_CHAT_LIMIT` (10) chats a day, counted per Korean date in the `ai_order_usage` table through the `use_ai_order_chat` SQL function (`takeAiOrderChat()` in `aiOrder.server.ts`). 주문하기 is not counted and a chat that got no answer is given back. The in-memory count is only a fallback for when the table cannot be reached; the real cost ceiling is the spend limit set on the keys in the Anthropic console.

**Notifications (one alert per event on each device):**
- Three channels carry the same event: the `notifications` row (realtime → in-app toast, `app/contexts/NotificationContext.tsx`), web push (`push_subscriptions`, `public/sw.js`) and app push (`device_tokens`, FCM). All sending goes through `sendPush()` in `app/lib/push.ts`.
- A screen that already reports its own action must not get a second toast for it: `order_confirmation` shows no toast, and admin screens call `markOwnOrderAction(orderId)` before changing a status.
- A browser subscription belongs to the account signed in on it now, and a phone's browser subscription is dropped when the same person has the app on that platform (`api.push-subscribe.tsx`, `api.device-token.tsx`; `push_subscriptions.platform`).
- Every push carries a `tag`; on iOS it is also sent as `apns-collapse-id`, because a reinstalled app leaves old tokens that still deliver to the same phone.
- Order messages name each menu once with its total ("아메리카노 x3"); orders are stored one row per cup.

**Database Access Patterns:**
- All queries go through `app/lib/database.ts` functions
- Row Level Security policies enforce access control
- Admin users can access all data, customers see only their own orders

### Repository Layout Notes
- `supabase/migrations/` - real migrations; `supabase/sql/` - one-off SQL that was run by hand in the SQL editor (not applied automatically; `disable_rls.sql` must never be run on production)
- `docs/` - setup guides; `docs/plans/` - past feature plans

### Testing Data
Use scripts in the `scripts/` directory to:
- Create admin accounts for testing
- Generate test orders
- Verify user roles and permissions
- Clean up test data
