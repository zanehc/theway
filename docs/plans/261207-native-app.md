# 이음카페 iPhone · Android 앱 출시 계획

## 진행 상황 (2026-12-07)

P0 중 코드로 할 수 있는 부분은 끝났다. 에뮬레이터(Android API 36)와 시뮬레이터(iPhone 17 Pro)에서 디버그 빌드가 충돌 없이 실행되어 운영 사이트를 불러온다. 실기기 확인은 아직 하지 않았다.

P0에서 남은 것 — 모두 사람이 준비해야 하는 자료에 달려 있다.

- ~~Firebase 설정 파일 2개~~ — 완료. Firebase 프로젝트 `theway-ieum-cafe`(표시 이름 "Ieum Cafe")를 만들고 Android·iOS 앱을 `com.theway.cafe`로 등록했다. 설정 파일은 저장소가 공개라 git에서 제외했으며, 다시 받는 명령은 `CLAUDE.md`에 있다.
- APNs 인증 키(.p8)를 Apple Developer에서 발급해 Firebase 콘솔(프로젝트 설정 → 클라우드 메시징 → Apple 앱 구성)에 업로드. CLI로는 할 수 없다.
- ~~Android 업로드 키스토어~~ — 완료. `android/upload-keystore.jks`와 `android/keystore.properties`(둘 다 git 제외)를 만들었고 `bundleRelease`가 이 키로 서명된다. **이 두 파일은 이 Mac에만 있으므로 반드시 별도로 백업한다.** 잃어버리면 Play Console에서 업로드 키 재설정을 요청해야 한다.
- ~~Xcode 개발 팀 지정~~ — 완료. `DEVELOPMENT_TEAM = H5WZ94S364`(로컬 개발 인증서의 팀).
- ~~앱 아이콘~~ — 완료. 로고 가이드라인 PDF에서 갈색 심볼 마크를 벡터로 추출했다(`assets/logo-mark.svg`, 메인 컬러 RGB 159·84·35). 아이콘은 흰 배경에 마크만, 스플래시(2026-12-09 개선)는 마크 → “이음카페” → 문구 “줄은 짧게, 교제는 길게”·“미리 주문하고, 준비되면 알림으로” → 화면 아래 “길을여는교회” 순서다. 문구는 `scripts/make-app-assets.mjs`의 `TAGLINE`/`SUBLINE`. 다크 모드 스플래시는 서브 컬러(RGB 196·138·84)를 쓴다. 다시 만들 때는 `npm run cap:assets`(Chrome 필요).
  - Android 12 이상은 시스템 스플래시라 가운데에는 마크만(`res/drawable/splash_icon.xml`, 색은 `values/colors.xml`·`values-night/colors.xml`), 문구는 화면 아래 브랜딩 이미지로 나온다(`values-v31/styles.xml`, `drawable-*xxxhdpi/splash_branding.png`). 에뮬레이터(API 36)에서 라이트·다크 확인.
  - 새 스플래시는 네이티브 리소스라 스토어 빌드로만 반영된다: iOS 빌드 2, Android versionCode 2.
  - 알림 아이콘(`ic_stat_notify.xml`)도 같은 마크로 바꿨다.
  - iOS 스플래시는 시뮬레이터에서 화면이 바로 넘어가 눈으로 확인하지 못했다. 실기기에서 확인한다.

P1에서 먼저 처리한 것

- iOS 상단 겹침: `.app-container`에 `padding-top: env(safe-area-inset-top)`를, `GlobalToast`에 같은 여백을 넣었다(`app/tailwind.css`, `app/components/GlobalToast.tsx`). 시뮬레이터·에뮬레이터에서 확인했고 Android는 여백이 중복되지 않는다. 운영 반영은 배포 후.
- 로컬 개발 서버로 앱을 띄우는 방법: `CAP_SERVER_URL`(`capacitor.config.ts` 상단 주석).

P1~P3 코드 (커밋 `0d02a2f`, 웹 배포로 반영)

- 로그인: `app/lib/oauth.ts`가 6곳의 OAuth 호출을 대신한다. 앱에서는 시스템 브라우저로 열고 `com.theway.cafe://auth/callback`으로 돌아와 `NativeBridge`가 `/auth/callback`을 연다. iOS 앱에서만 Apple 로그인 버튼(`AppleSignInButton`).
- 뒤로가기·상태바: `NativeBridge`(모달 닫기 → 뒤로 → 홈에서 종료), 테마 변경 시 `syncStatusBar`.
- 푸시: `device_tokens` 테이블(운영 DB에 적용 완료), `/api/device-token`, `useNativePush`. 발송은 `app/lib/push.ts`의 `sendPush` 하나로 모았다(웹 푸시 + FCM). 새 주문·고객 취소는 봉사자에게 `new_order` 채널(알림음, iOS Time Sensitive). 로그아웃 시 토큰 해제, 앱 안에서는 웹 푸시를 등록하지 않는다.
- 탈퇴: 마이페이지 맨 아래 "회원 탈퇴" → `/api/account-delete`. 주문은 '탈퇴회원'으로 익명화, 나머지는 외래키 CASCADE로 삭제. 마지막 관리자는 막는다.
- 공개 페이지: `/privacy`, `/terms`, `/account-deletion`(문구는 `app/lib/legal.ts`). 쓰지 않는 위치정보 동의는 회원가입에서 뺐다.
- 홈 탭: 캘린더 .ics는 앱에서 공유 시트로, 계좌 복사는 Clipboard 플러그인으로.
- 비밀번호 재설정: `token_hash`, PKCE `code`, 예전 토큰을 모두 받는다.

출시 전에 사람이 해야 하는 것 (콘솔 작업, 남은 순서대로)

1. Supabase 대시보드 → Authentication → URL Configuration → Redirect URLs에 `com.theway.cafe://auth/callback` 추가. 없으면 앱에서 구글·카카오 로그인이 웹사이트로 돌아간다.
2. Supabase → Authentication → Providers → Apple 켜기, Client IDs에 `com.theway.cafe`. 없으면 iOS Apple 로그인이 실패한다.
3. (권장) Supabase → Email Templates → Reset Password 링크를 `{{ .SiteURL }}/auth/reset-password?token_hash={{ .TokenHash }}&type=recovery`로. 앱에서 요청한 재설정 메일을 외부 브라우저에서 열어도 동작한다.
4. Firebase 서비스 계정 키(JSON)를 만들어 Vercel 환경변수 `FIREBASE_SERVICE_ACCOUNT`에 넣고 재배포. 없으면 앱 푸시가 발송되지 않는다(웹 푸시는 그대로).
5. APNs 인증 키(.p8) → Firebase 업로드(위 P0 항목). 없으면 iPhone 앱 푸시가 오지 않는다.
6. `app/lib/legal.ts`의 `PRIVACY_OFFICER` 연락처를 실제 연락 가능한 값으로.

콘솔 작업 진행 (2026-12-07)

- Vercel `FIREBASE_SERVICE_ACCOUNT`(Production) 등록 후 재배포 완료. 서비스 계정 `firebase-adminsdk-fbsvc@theway-ieum-cafe`, 키는 Vercel에만 저장.
- APNs 키 생성: Key ID `N2J7NTD43B`("Ieum Cafe APNs", Sandbox & Production, 팀 `H5WZ94S364`). .p8 파일은 다시 받을 수 없으므로 안전한 곳에 백업. Firebase 업로드는 프로젝트 소유 Google 계정으로 해야 한다.
- App Store Connect 앱 생성: "이음카페", Apple ID `6843975332`, SKU `theway-ieum-cafe`. 빌드 1.0(1) 업로드 완료.
- Supabase: 리다이렉트 URL, Apple 제공자(`com.theway.cafe`), 한국어 재설정 메일 템플릿(`token_hash`) 적용 완료.
- Play Console 앱 생성: "이음카페", 앱 ID `4973402161136290323`, 개인 계정(개발자 `7571646459899644754`).
  - 완료: 개인정보처리방침 URL, 광고 없음, 정부 앱 아님, 금융·건강 기능 없음, 광고 ID 미사용, 카테고리 식음료, 기본 스토어 등록정보(설명·아이콘·그래픽·스크린샷 4장), 내부 테스트 1(1.0) 게시.
  - 데이터 보안은 임시 저장: 이름·이메일·사용자 ID·기타 정보(목장)·구매 내역 = 수집/필수/앱 기능(+계정 관리), 주문 요청사항 = 선택, 기기 ID(푸시 토큰) = 선택/앱 기능+개발자 커뮤니케이션, 공유 없음, 전송 암호화, 계정 삭제 URL `/account-deletion`. 타겟층 선언 뒤 제출한다.
  - 앱 수준 판매자 상태: 계정 설정(판매자) 그대로, 서비스 약관 URL `/terms`.
  - 로그인 세부정보(운영자 입력), 타겟층(만 18세 이상), 데이터 보안 저장 완료(2026-12-08).
  - 콘텐츠 등급(운영자 제출), 스토어 연락처(이메일·전화·웹사이트) 완료(2026-12-08).
  - 비공개 테스트 - Alpha: 이메일 목록 "이음카페 회원"(가입 회원 중 Gmail 13명, 구글 계정이 아닌 1개 제외), 국가 전체, 버전 1(1.0). 2026-12-08 변경사항 16개를 Google 검토에 전송.
  - 2026-12-08 Google 검토 통과, 비공개 테스트 게시됨.
  - 2026-12-09 버전 2(1.0, 새 스플래시)를 비공개 테스트에 올려 Google 검토에 전송, 같은 날 오후 1:52 검토 통과·게시.
  - 남음: 테스터에게 참여 링크(`https://play.google.com/apps/testing/com.theway.cafe`) 공유, 12명 이상이 참여·설치한 상태로 14일 유지 → 프로덕션 액세스 신청.
- App Store Connect: 1.0(빌드 3) 심사 통과, App Store 출시(2026-12-16 확인, 상태 "배포 준비됨"). 링크 `https://apps.apple.com/kr/app/id6843975332`, QR은 `assets/store/qr/appstore-ios.png`·`.svg`.
  - 스크린샷 4장(`assets/store/ios-6.3/`), 설명·프로모션 텍스트·키워드·지원 URL·저작권, 심사 메모·연락처·심사용 계정, 빌드 1.0(1) 연결.
  - 가격 무료, 판매 지역 174곳(중국 본토 제외: 보안 평가·AIGC 신고가 필요해서).
  - Firebase에 APNs 키 `N2J7NTD43B`를 프로덕션 칸에 업로드 완료(2026-12-08). Xcode에서 직접 실행하는 디버그 빌드까지 푸시를 받으려면 같은 파일을 개발 칸에도 올린다.
  - 2026-12-08 Guideline 2.1 정보 요청: 답변을 메모에 저장(`docs/store/app-review-notes.md`). 실기기 화면 녹화(가입·로그인·탈퇴 포함)를 붙여 해결 센터에 답장해야 한다.
  - 2026-12-09 빌드 2(새 스플래시)를 `xcodebuild archive` + `-exportArchive`(destination upload, `-allowProvisioningUpdates`)로 업로드하고 1.0 버전의 빌드를 2로 교체(재제출은 화면 녹화 답장과 함께). Xcode에 로그인된 계정을 쓰므로 API 키가 필요 없다.
  - 2026-12-09 오후 6:02 실기기 화면 녹화(57초, 실행→스플래시→로그인→홈→최근주문→주문→기타→마이페이지→회원 탈퇴)와 답변을 해결 센터에 회신하고 1.0(빌드 2)을 재제출. 상태 "심사 대기 중".
  - 2026-12-14 시작 로딩 화면(스플래시와 같은 그림 + 진행 막대, `app/components/BootSplash.tsx`)에 맞춰 네이티브 스플래시가 웹이 닫을 때까지 최대 5초 기다리도록 바꾼 빌드: Android versionCode 3(1.0)을 비공개 테스트(Alpha)에 올려 Google 검토에 전송, iOS 빌드 3(1.0)을 App Store Connect에 업로드(App Store Connect 웹 로그아웃 상태라 심사 제출은 소유자 몫).
  - 2026-12-16 7일째 "심사 대기 중"이라 신속 심사를 요청(developer.apple.com/contact/app-store/?topic=expedite, 앱 목록에서 이음카페·iOS 선택). 양식에 사유 입력란은 없고, 접수 확인 문구는 "We'll expedite review for 이음카페." 반려 후 재제출해도 신속 대기열로 자동 복귀한다.
  - 2026-12-16 신속 심사 요청 뒤 같은 날 승인·출시 확인: iTunes lookup(`itunes.apple.com/lookup?id=6843975332&country=kr`)에 이음카페 1.0이 조회되고 스토어 페이지가 200으로 응답.
  - TestFlight 내부 그룹 "운영팀" 생성, 계정 소유자 초대(실기기 녹화용). 심사용 계정은 admin 역할.
  - 2026-12-21 iPad 지원 빌드 1.1(4)를 같은 방식(`xcodebuild archive` + `-exportArchive`)으로 App Store Connect에 업로드. 같은 날 App Store Connect에서 1.1 버전 생성, 13인치 iPad 스크린샷 3장(`assets/store/ipad-13/`) 등록, 빌드 4 연결, 심사 메모 갱신(`docs/store/app-review-notes.md`) 후 심사 제출. 상태 "심사 대기 중", 승인되면 자동 출시. Android는 회전 잠금이 없어 태블릿 가로 화면이 기존 빌드(versionCode 3)에서 그대로 동작한다(Pixel Tablet 에뮬레이터에서 확인).

확인하며 알게 된 것

- iOS에서 화면 상단이 상태바·다이내믹 아일랜드와 겹친다(P1의 안전 영역 작업 대상). Android는 Capacitor가 여백을 처리해 겹치지 않는다.
- Android 로그에 `Error injecting safe area CSS` 오류가 한 번 찍힌다. 화면에는 영향이 없어 보이나 P1에서 원인을 확인한다.
- 새 주문 알림음(`new_order.wav`)은 웹의 차임(`playOrderChime`)을 그대로 렌더링해 두 번 반복한 것이다. 다른 소리를 원하면 같은 이름으로 교체한다.
- `PrivacyInfo.xcprivacy`의 수집 항목(이름·이메일·사용자 ID·기기 ID·주문 내역)은 초안이다. P5에서 App Store Connect의 개인정보 답변과 맞춘다.
- Android Studio 내장 JDK 25로는 이 프로젝트의 Gradle 8.14가 실행되지 않는다. Android Studio의 Gradle JDK를 21로 지정한다.

## Context

이음카페는 지금 웹(https://theway2.vercel.app)으로만 쓰이고 있다. 앱으로 내려는 이유는 세 가지다.

1. 주문 알림이 휴대폰에 확실히 도착해야 한다.
2. 교인들이 App Store / Play 스토어에서 검색해 설치할 수 있어야 한다.
3. 카페 봉사자가 새 주문을 놓치지 않도록 도구를 강화한다.

저장소에는 2026년 1월에 만든 Capacitor 8 기본 틀(`android/`, `ios/`, 커밋 `e3fa3fc`)만 있고 이후 손대지 않았다. 앱은 운영 사이트를 그대로 띄우는 껍데기이며, 이 상태로는 다음이 안 된다.

- 구글 로그인: 앱 내 웹뷰에서 구글이 차단한다. 카카오도 앱으로 돌아오는 경로가 없다.
- 푸시: 현재의 웹 푸시(`app/hooks/usePushSubscription.ts`)는 웹뷰에 `serviceWorker`가 없어 조용히 아무 일도 하지 않는다.
- 스토어 심사: Apple 로그인, 앱 내 회원 탈퇴, 개인정보처리방침 페이지, 서명, 아이콘이 모두 없다.

**확정된 방향** (사용자 결정)
- 양쪽 스토어 정식 출시. Android 먼저, iOS가 바로 뒤따른다.
- 운영 사이트를 띄우는 현 구조(`server.url`)를 유지하고 네이티브 기능을 얹는다.
- 개발자 계정은 양쪽 모두 보유.

## 접근 방식

검토한 세 가지 중 1번을 택했다.

| 방식 | 장점 | 단점 |
|---|---|---|
| **1. 현 구조 + 네이티브 기능 (채택)** | 웹 배포가 앱에 즉시 반영, 작업량 최소 | 오프라인 불가, 애플 심사 4.2(웹 포장 앱) 대비 필요 |
| 2. 앱 내장형(SPA) 전환 | 심사에 가장 안전 | 서버 렌더링 화면과 API 13개 전면 개편 |
| 3. PWA만 | 가장 저렴 | 스토어 설치 불가, iOS 푸시 불안정 — 목적 1·2에 어긋남 |

이 구조의 핵심 제약: **화면 코드는 Vercel 배포로 즉시 바뀌지만, 네이티브 코드는 스토어 업데이트로만 바뀐다.** 그래서 단계를 기능이 아니라 "앱 바이너리"와 "웹 배포"로 나눈다. 플러그인·URL 스킴·권한·알림음은 첫 바이너리에 전부 넣고, 이후 기능은 웹 배포로 켠다.

**제 판단으로 정한 것** (승인 시 고쳐 주세요)
- Capacitor는 8 계열 유지. 현재 `latest`는 9.1.0이고 CLI 9는 Node 24 이상을 요구한다(로컬은 22.22.3). 코어는 8 계열 최신(설치 시점 8.6.3)으로 올리고 모든 플러그인은 `@^8`로 고정한다.
- 푸시는 양쪽 모두 FCM 토큰으로 통일(`@capacitor-firebase/messaging`). 서버 발송 경로가 하나로 준다.
- OAuth는 시스템 브라우저 + 커스텀 스킴(`com.theway.cafe://auth/callback`). 구글·카카오 콘솔은 건드리지 않고 Supabase 허용 목록만 추가한다.
- Apple 로그인은 iOS 앱에서만 네이티브 방식으로 제공(`@capgo/capacitor-social-login@^8`).
- 회원 탈퇴는 "계정 삭제 + 주문 익명화". 매출 리포트를 위해 주문 행은 남기고 `user_id = null`, `customer_name = '탈퇴회원'`으로 바꾼다.
- iOS는 1.1(빌드 4)부터 iPad도 지원한다(2026-12-21). iPhone은 세로 고정, iPad는 네 방향 모두. 심사에는 13인치 iPad 스크린샷(`assets/store/ipad-13/`)이 필요하고, iPad 지원은 한 번 출시하면 뺄 수 없다. (1.0은 iPhone 전용·세로 고정이었다.)

## 단계별 계획

### P0. 네이티브 셸 완성 (바이너리)

- `package.json`: 코어 4종을 8 계열 최신으로, 플러그인 추가(모두 `@^8`) — `@capacitor/app`, `browser`, `status-bar`, `splash-screen`, `keyboard`, `share`, `filesystem`, `clipboard`, `@capacitor-firebase/messaging`, `@capgo/capacitor-social-login`, `@capacitor-community/keep-awake`, 개발용 `@capacitor/assets`. `@capacitor/cli`는 devDependencies로 이동.
- `capacitor.config.ts`: `cleartext`, `allowMixedContent` 제거. `server.errorPath`(오프라인 안내 페이지), `appendUserAgent` 추가. 스플래시 색을 현 테마에 맞춤.
- `dist/`: 자리표시용 `index.html`을 현 브랜드로 정리하고 `offline.html` 추가.
- Android
  - `AndroidManifest.xml`: 커스텀 스킴 intent-filter, `POST_NOTIFICATIONS` 권한.
  - `android/app/build.gradle`: 릴리스 `signingConfig`(`keystore.properties` 참조, 키스토어는 git 제외), 버전 정책.
  - `res/raw/`에 새 주문 알림음, 알림 채널 2개(기본 / 새 주문).
  - `google-services.json` 배치.
- iOS
  - `Info.plist`: `CFBundleURLTypes`, `armv7` 제거, 세로 고정, 사진·카메라 사용 문구(관리자 메뉴 이미지 업로드용).
  - `App.entitlements` 신설: Push, Sign in with Apple, Time Sensitive 알림.
  - `project.pbxproj`: 팀 지정, `TARGETED_DEVICE_FAMILY = 1`.
  - `GoogleService-Info.plist`, 알림음 파일, 개인정보 매니페스트.
- 아이콘·스플래시: 1024px 원본을 받아 `@capacitor/assets`로 생성. 현재 `public/`의 로고는 해상도가 부족하다.
- **첫날 확인**: iOS 프로젝트가 SPM 전용이라, 커뮤니티 플러그인 3종이 `cap sync ios`에서 붙는지부터 본다. 안 붙으면 대체 플러그인을 고른다.
- 검증: 양쪽 실기기에서 빌드·실행되어 사이트가 뜬다.

### P1. 브리지 · 로그인 · 웹뷰 다듬기 (웹 배포)

- `app/lib/native.ts` 신설: `isNativePlatform`, `getPlatform`, `isPluginAvailable` 래퍼. 플러그인은 동적 import. 모든 네이티브 호출은 여기를 거쳐, 구버전 앱이나 일반 브라우저에서 웹이 깨지지 않게 한다.
- `app/lib/oauth.ts` 신설: 6곳에 중복된 `signInWithOAuth` 호출을 하나로 모은다(`LoginForm.tsx:54,77`, `SignupForm.tsx:190,213`, `other.tsx:147,171`).
  - 네이티브에서는 `skipBrowserRedirect: true`로 URL만 받아 `Browser.open`으로 연다. PKCE 검증값은 웹뷰 localStorage에 남는다.
  - `browserFinished` 시 로딩 상태를 되돌린다(사용자가 창을 닫은 경우).
- `app/root.tsx`: `appUrlOpen`과 `App.getLaunchUrl()`(앱이 꺼진 상태에서 복귀) 처리 → 브라우저 닫기 → `/auth/callback?code=…`로 이동. `auth.callback.tsx`는 수정 불필요(`detectSessionInUrl: false`라 충돌 없음).
- 비밀번호 재설정 수정: `auth.reset-password.tsx:15-39`는 `access_token`을 기대하지만 클라이언트는 PKCE라 `?code=`가 온다. 웹에서도 지금 깨져 있을 가능성이 높으니 먼저 재현해 본 뒤, 메일 템플릿을 `token_hash` 방식으로 바꾸고 `verifyOtp`로 처리한다. `forgot-password.tsx:25`의 하드코딩 URL도 정리.
- 화면
  - 상단 안전 영역: `app/tailwind.css:199-203`, `GlobalToast.tsx:46`. Android도 targetSdk 36이라 상태바 밑으로 화면이 들어간다.
  - `100vh` → `dvh`.
  - Android 뒤로가기: 모달 닫기 → 이전 화면 → 홈에서 종료.
  - 외부 링크(유튜브·인스타·구글 캘린더)는 `Browser.open`, `.ics`는 공유 시트, 계좌 복사는 Clipboard 플러그인(`_index.tsx`).
  - `orders.new.tsx:743`의 `beforeunload`를 앱 일시정지 이벤트로 보완(주문 수정 잠금 해제).
  - 앱 복귀 시 Realtime 재연결과 토큰 갱신, 상태바 색을 `app/lib/theme.ts`와 동기화.
- 사람 작업: Supabase 리다이렉트 허용 목록에 `com.theway.cafe://auth/callback` 추가, 복구 메일 템플릿 변경.
- 검증: 구글·카카오·이메일 로그인. 로그인 도중 앱을 강제 종료한 뒤에도 복귀되는지. **이 시점에 Play 비공개 테스트를 시작한다.**

### P2. 심사 필수 항목 (웹 배포)

- `app/routes/privacy.tsx`, `terms.tsx`, `account-deletion.tsx`(공개 페이지, Play가 URL을 요구). 문구는 `app/lib/legal.ts`로 모은다.
  - `SignupForm.tsx:4-9`의 동의문은 재사용하되 운영자·연락처, 처리 위탁(Supabase, Vercel, Firebase, 구글·카카오·애플), 푸시 토큰, 삭제 절차를 보강한다.
  - 위치정보 동의 문구는 실제 사용처가 없으므로 삭제(스토어 개인정보 신고와 어긋난다).
- `app/routes/api.account-delete.tsx`: `requireUser`(`app/lib/auth.server.ts`) 재사용. 주문 익명화 → 토큰·구독·알림 삭제 → `users` 행 삭제 → `auth.admin.deleteUser`. 마지막 관리자는 삭제 차단.
- `mypage.tsx`에 탈퇴 UI(확인 단계 포함).
- **코딩 전 확인**: `orders.user_id` 등의 외래키 정의가 저장소에 없다. 아래 쿼리로 삭제 동작을 먼저 확인한다.
  `select conrelid::regclass, conname, confdeltype from pg_constraint where confrelid in ('public.users'::regclass,'auth.users'::regclass)`
- 검증: 주문이 있는 테스트 계정을 탈퇴시킨 뒤 리포트 합계가 그대로인지 확인.

### P3. 네이티브 푸시 · 봉사자 기능 (웹 배포 + 마이그레이션)

현재 알림 현황 — 봉사자는 이미 새 주문 푸시를 받는다. 빠진 것은 앱 전송 경로, 알림음, 취소 알림이다.

| 이벤트 | 받는 사람 | 현재 푸시 |
|---|---|---|
| 새 주문 | 관리자·봉사자 전원, 같은 목장 구성원 | 있음 |
| 상태 변경 | 주문자와 목장 | 있음 |
| 공지 / 쿠폰 | 전체 / 대상자 | 있음 |
| 고객 취소 | 봉사자 | **없음** (앱 내 알림만) |

- `supabase/migrations/`: `device_tokens`(token PK, user_id, platform, updated_at), RLS 켜고 서비스 롤만 접근.
- `app/lib/push.server.ts` 신설: 4곳에 중복된 발송 코드를 통합한다(`database.ts:35-77`, `api.admin-orders.tsx`, `api.admin-announcements.tsx`, `api.coupons.tsx`). 웹 푸시와 FCM(`firebase-admin`)으로 함께 보낸다.
  - 함께 고칠 기존 버그: 만료된 구독 삭제가 `await` 없이 호출되어 실제로는 실행되지 않는다(`database.ts:66` 외 3곳).
- `app/routes/api.device-token.tsx`(등록·해제), `app/hooks/useNativePush.ts`(`usePushSubscription` 옆에서 호출, `root.tsx:59`).
- 로그아웃 시 토큰 해제: `app/lib/authClient.ts`의 `signOutAndClearSession`. 빠뜨리면 로그아웃한 봉사자 폰에 주문 알림이 계속 온다.
- 알림 탭 시 이동: `public/sw.js`와 같은 `data.url` 규칙. 앱이 화면에 떠 있을 때는 푸시 표시를 막아 Realtime 토스트와 중복되지 않게 한다.
- 봉사자 기능
  - 새 주문은 전용 채널·알림음, iOS는 Time Sensitive 등급.
  - 고객 취소 푸시 추가(`api.cancel-order.tsx:66-85`).
  - 주문 관리 화면에서 화면 꺼짐 방지.
  - 음성 안내(`NotificationContext.tsx`의 `speechSynthesis`)가 Android 웹뷰에서 나는지 실기기 확인. 안 나면 `@capacitor-community/text-to-speech`를 P0 바이너리에 포함한다(그래서 P0 전에 먼저 확인).
- 사람 작업: Vercel에 `FIREBASE_SERVICE_ACCOUNT` 환경변수.
- 검증: 앱을 완전히 종료한 상태에서 새 주문 → 봉사자 폰에 알림음과 함께 도착 → 탭하면 주문 화면.

### P4. Android 정식 출시

- 스토어 등록정보, 스크린샷, 데이터 보안 양식, 심사용 계정(이메일 로그인: 고객용·봉사자용).
- Play 앱 서명 등록, 비공개 테스트 → 프로덕션.

### P5. iOS 출시

- Apple 로그인 버튼(iOS 앱에서만 표시) → `signInWithIdToken`.
  - 탈퇴 시 Apple 토큰 폐기가 필요하다. 탈퇴 과정에서 Apple 인증을 다시 받아 서버가 폐기 요청을 보낸다(.p8 키 필요).
  - "이메일 가리기"를 쓰면 `api.profile-save.tsx:96-160`의 이메일 병합이 안 되어 같은 사람의 계정이 하나 더 생길 수 있다. 프로필 설정에서 안내 문구로 대응.
- TestFlight → 심사 제출. 심사 메모에 네이티브 기능(푸시, Apple 로그인, 오프라인 안내, 뒤로가기)과 심사용 계정을 적는다.

## 사람이 직접 해야 하는 작업

| 시점 | 작업 |
|---|---|
| P0 | Firebase 프로젝트 생성, Android/iOS 앱 등록, 설정 파일 2개 내려받기 |
| P0 | APNs 인증 키(.p8) 발급 후 Firebase에 업로드 |
| P0 | Android 업로드 키스토어 생성·안전 보관 (분실 시 복구가 번거롭다) |
| P0 | 1024px 앱 아이콘 원본 제공 |
| P1 | Supabase 리다이렉트 URL 추가, 복구 메일 템플릿 변경 |
| P1 | Play Console 계정 유형 확인 — 개인 계정이면 비공개 테스트(테스터 모집 + 14일)가 프로덕션 전 필수 |
| P3 | Vercel 환경변수 추가 |
| P5 | Supabase Apple 제공자 설정(클라이언트 ID `com.theway.cafe`), App Store Connect 앱 등록 |

## 주요 위험과 대응

- **애플 4.2 반려(웹 포장 앱)**: 푸시·Apple 로그인·오프라인 안내·뒤로가기를 1.0에 모두 넣고 심사 메모에 명시한다. 반려되면 앱 내장형 전환을 다시 검토해야 하므로, iOS 제출 전 TestFlight로 완성도를 먼저 확인한다.
- **웹과 구버전 앱의 불일치**: 모든 네이티브 호출을 `isPluginAvailable`로 감싸고, 구버전 앱이 쓰는 웹 경로는 지우지 않는다.
- **Play 비공개 테스트 기간**: 해당되면 일정이 2주 이상 늘어난다. P1에서 바로 시작하고 교인 테스터를 모집한다.
- **커스텀 스킴 복귀 실패(Chrome Custom Tabs)**: 발생하면 "앱으로 돌아가기" 버튼이 있는 https 중계 페이지를 둔다.
- **탈퇴 시 외래키 오류**: P2에서 제약 조건을 먼저 조회한다.
- **iOS 무음·집중 모드**: Time Sensitive 등급까지가 한계다. 그 이상(긴급 알림)은 애플 승인이 필요해 대상이 아니다.

## 검증

- 각 단계 끝에 `npm run typecheck`, `npm run lint`, `npm run build`.
- 웹 회귀: 일반 브라우저에서 로그인·주문·웹 푸시가 그대로 동작하는지.
- 실기기 점검표(Android 1대, iPhone 1대): 세 가지 로그인, 주문 생성, 종료 상태 푸시 수신과 탭 이동, 뒤로가기, 외부 링크, 비행기 모드에서 오프라인 안내, 다크 모드, 탈퇴.
- 테스트 데이터는 `scripts/create-test-order.mjs`, `scripts/check-user-role.mjs` 활용.
