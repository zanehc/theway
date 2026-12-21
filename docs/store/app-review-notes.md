# App Review 답변 (Guideline 2.1 Information Needed, 2026-12-08)

Apple이 1.0 첫 심사에서 정보 요청을 보냈다. 아래 "Notes" 블록을 App Store Connect의 앱 심사 정보 > 메모에 넣고(다음 제출에도 쓰인다), 같은 내용을 해결 센터 답장에 붙이고 화면 녹화를 첨부한다.
심사용 계정의 아이디·비밀번호는 로그인 정보 칸에만 넣는다(저장소에 적지 않는다).

## 화면 녹화 순서 (실제 iPhone, 최신 iOS)

TestFlight로 1.0(1)을 설치한 뒤 제어 센터 > 화면 기록으로 녹화한다. 2~3분이면 충분하다.

1. 홈 화면에서 앱 아이콘을 눌러 실행 (녹화는 반드시 여기서 시작)
2. 홈 탭: 카페 안내, 교회 소식, 계좌 복사 버튼
3. 기타 탭 > 회원가입: 새 이메일로 가입 → 프로필(이름, 목장) 입력 → 알림 허용
4. 새 주문 탭: 음료 선택, 옵션, 요청사항 → 주문하기 → 최근주문 탭에서 상태 확인
5. (가능하면) 관리자 계정으로 다른 기기에서 상태를 "준비 완료"로 바꿔 푸시 알림이 오는 장면
6. 기타 > 로그아웃 → 기타 > 로그인(심사용 계정)으로 로그인
7. 3번에서 만든 계정으로 다시 로그인 → 기타 > 마이페이지 > 맨 아래 회원 탈퇴 → "탈퇴" 입력 → 확인 → 로그아웃된 홈 화면

## Notes (영문, App Store Connect에 그대로 붙여 넣기)

2026-12-21 1.1(4) 제출 때 맨 앞에 0번(1.1에서 바뀐 것)을 넣고, 4번의 Anthropic 줄을 AI 주문(고객용)까지 포함하도록 고쳤다. 아래가 제출한 그대로다.

```
0. What is new in 1.1
This version adds iPad support. On iPad the app runs full screen in every orientation (portrait and landscape); on iPhone it stays portrait. No other native change.

1. Purpose and audience
Ieum Cafe (이음카페) is the ordering app for the cafe run by Gil-eul Yeoneun Church (길을여는교회) in South Korea. Church members and visitors order drinks before or after services instead of waiting in line, and are notified when the drink is ready. Volunteer baristas use the same app to receive new orders instantly (dedicated sound, Time Sensitive notification) and update order status. Anyone can sign up; no membership verification is required. The interface is in Korean.

2. How to use the main features
- Sign in: tap 기타 (More, right-most tab) > 로그인 and enter the demo account from the Sign-In Information section (email/password). Sign in with Apple, Google and Kakao are also offered.
- Sign up: 기타 > 회원가입 (email), or any of the sign-in providers, then enter a name and small group (목장, free text).
- Order: 새 주문 tab > choose drinks, options and quantity, optionally add a request note > 주문하기.
- Order status: 최근주문 tab. Status changes (접수 > 준비 중 > 준비 완료) are delivered as push notifications.
- Home (홈) tab: cafe notices, church event schedule (add to calendar via the share sheet), copy the cafe/offering bank account numbers.
- Account deletion: 기타 > 마이페이지 > 회원 탈퇴 (bottom of the page) > type "탈퇴" to confirm. The account and personal data are deleted immediately; past orders are kept only as anonymous sales records.
- Administrator screens (order board, menu, news, coupons, sales reports) appear under 기타 only for administrator accounts, which are given to cafe volunteers.

3. User-generated content
There is no public or user-to-user content. The only free text is the optional request note on an order, which only cafe staff can see. Members of the same small group receive a notification with the orderer's name and drink names.

4. External services
- Supabase: database and authentication
- Vercel: hosting of the app's web content
- Firebase Cloud Messaging (Google): push notifications
- Sign in with Apple, Google, Kakao: optional sign-in
- Anthropic Claude API: (a) AI 주문 (AI order), the round button at the bottom right of every tab: a signed-in customer types what they want, the assistant drafts an order card, and nothing is ordered until the customer taps 주문하기 on that card. The customer's chat messages and their recent drink orders are sent together with the cafe menu and the church news to generate the reply; no name, email or account identifier is sent. (b) an assistant available only to cafe administrators for drafting menu and church news text
No payment processor or advertising/analytics SDK is used.

5. Regional differences
None. The app works the same in all regions. The content is in Korean and is aimed at people who visit the church cafe.

6. Regulated industry / third-party material
Not applicable. The app is operated by the church itself and shows only the church's own menu, news and photos.

7. In-App Purchase
None. Nothing is sold in the app. Drinks are paid for by bank transfer at the cafe, outside the app.
```
