# 철따라 CHULTTARA

한국 시간 기준 계절, 월별 캘린더, 지역과 키워드로 국내 여행지를 찾습니다. 로그인 없이 이 브라우저에 여행지를 저장할 수 있습니다. 계정 목록은 브라우저 목록과 별도로 관리합니다.

## 로컬 실행

Node.js 24와 npm을 사용합니다.

```sh
npm ci
npm run build
npm test
npm run dev
```

로컬 기본 주소는 http://localhost:8787 입니다. 개발 서버는 로컬 Durable Object 저장소를 사용합니다. 배포는 따로 수행해야 합니다.

## Cloudflare 운영 배포

변경한 파일을 검토하고 커밋한 뒤 main 브랜치에서 아래 명령을 실행합니다.

```sh
npm run push
```

이 명령은 빌드와 테스트를 거친 커밋을 GitHub origin/main으로 푸시합니다. 미커밋 파일이 있으면 중단합니다. 빌드로 생성물이 변경되면 해당 파일도 검토하고 커밋하세요. 새 커밋이 올라가면 연결된 Cloudflare Workers Builds가 lucky-waterfall-7b8a를 chulttara.com에 배포합니다. 명령이 출력하는 GitHub 링크에서 빌드 성공 여부를 확인하세요. 이미 푸시된 커밋은 재배포되지 않습니다.

## 콘텐츠 수정

- scripts/template.html은 홈 원본이며 scripts/build.js가 public/index.html, guide/{id}/index.html, 404.html, sitemap.xml을 생성합니다. 수정 후 npm run build를 실행하고 생성물도 함께 관리합니다. 장소 삭제 시 기존 상세 폴더도 삭제합니다.
- public/data/items.json의 id는 저장 목록과 상품 연결에 쓰이므로 재사용하지 않습니다. 각 장소에 같은 번호의 WebP를 추가합니다. months는 추천 월, center는 지도 중심 경도와 위도입니다. 사진은 AI 생성 예시입니다. 장소별 한국관광공사 자료는 source에서 확인합니다. 추천 코스와 월은 편집 제안이며 실제 행사 일자와 달라질 수 있습니다.
- public/js/model.js가 검색, 추천, 상세 설명을 담당합니다. public/js/app.js는 홈, guide.js는 상세 페이지, shop.js는 산지 상품과 관리자 화면을 담당합니다. 지도는 장소 선택 후 OpenStreetMap을 불러옵니다.
- 관리자 설명은 서버에서 읽어 기본 설명을 덮어씁니다. 정적 페이지 원문까지 바꾸려면 JSON에도 반영합니다.

## 선택 기능 설정

Cloudflare Workers의 STORE는 SQLite 기반 Durable Object입니다. wrangler.jsonc의 기존 운영 도메인은 chulttara.com입니다. 별도 시험 배포 시 운영 경로를 제외하고 다른 Worker 이름과 별도 Access 앱, 테스트 결제 키를 사용합니다. www 도메인 연결과 대표 주소 리디렉션은 DNS 관리 화면에서 별도로 확인합니다.

홈 상단 로그인 → 회원가입에서 이메일, 비밀번호(12~128자), 비밀번호 확인, 닉네임(2~20자)을 입력하고 이용약관과 개인정보 수집·이용에 동의하면 즉시 가입됩니다. 이메일 소유 여부는 확인하지 않습니다. 가입 시 동의한 문안 버전과 시각을 기록합니다. 로그인 → 비밀번호 찾기에서 재설정 메일을 요청합니다. 재설정 링크는 15분 내 한 번만 사용 가능하며 비밀번호를 재설정하면 해당 회원의 모든 로그인 세션이 종료됩니다. 사이트 계정은 기존 Access 계정과 별개이며 저장 목록과 주문도 분리됩니다. 이 기능은 자체 회원 계정용입니다. 관리자 비밀번호는 ADMIN_PASSWORD를 교체하고 Access 계정은 인증 제공자에서 복구합니다. 로그인 세션은 7일이며 HTTPS 또는 localhost에서 이용합니다. 운영 전 Workers CPU 한도가 scrypt 처리에 충분한지 확인합니다.

Resend에서 발송 도메인을 인증하고 발송용 API 키를 생성합니다. MAIL_FROM은 인증된 발신 주소입니다. 예를 들어 noreply@chulttara.com을 사용합니다. 메일 설정 없이 회원가입과 로그인을 이용할 수 있습니다. 비밀번호 찾기에만 메일 발송 설정이 필요합니다. 메일 링크의 기본 주소는 https://chulttara.com 입니다. 별도 시험 환경에서는 SITE_ORIGIN을 끝에 슬래시가 없는 테스트 사이트 주소로 지정합니다.

회원은 /member/ 에서 저장한 여행지와 내 여행기를 확인합니다. 관리자 이메일은 가입 전에 예약하세요. 운영에서는 아래 명령으로 비밀값을 각각 입력하고 로컬에서는 .dev.vars에 설정합니다. 일반 회원가입으로 관리자 권한을 부여하지 않습니다.

```sh
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put MAIL_FROM
npx wrangler secret put ADMIN_EMAIL
npx wrangler secret put ADMIN_PASSWORD
```

회원과 관리자 모두 로그인하면 메인 페이지로 이동합니다. 오른쪽 상단에서 마이페이지 또는 관리자 페이지를 열 수 있습니다. ADMIN_PASSWORD 미설정 시 기존 Access 관리자 인증만 사용할 수 있습니다.

기존 인증을 병행하는 경우 Cloudflare Access에서 /login/* 경로에 인증 앱을 연결하고 로그인 쿠키를 /api/에서도 사용할 수 있게 구성합니다. 허용한 인증 제공자의 계정으로 로그인합니다. 운영 비밀값은 Worker secrets, 로컬 값은 Git에서 제외한 .dev.vars에 설정합니다.

| 변수 | 용도 |
|---|---|
| ACCESS_ISSUER | Access 발급자 URL, 예시 https://team.cloudflareaccess.com |
| ACCESS_AUD | Access 앱의 audience |
| ADMIN_EMAIL | 관리자 전용 이메일 (소문자) |
| ADMIN_PASSWORD | 관리자 전용 임의 비밀번호 (12~128자) |
| STRIPE_SECRET | Stripe 비밀 키, 테스트 모드부터 확인 |
| PRODUCTS | 상품 JSON 배열 문자열 |

관리자는 로그인 후 /?admin=1 에서 상세 설명을 수정하고 주문 조회에서 송장을 등록합니다. 실제 배송 주소는 Stripe Checkout에서 확인하고 주문 번호 끝 8자와 client_reference_id를 대조합니다. 주문 목록은 최근 100개이며 조회할 때 대기 주문 최대 10개의 결제 상태를 갱신합니다. 송장 표시는 수동이며 택배사 실시간 연동은 없습니다.

상품 형식 예시입니다. id는 먹거리 장소 번호(2, 6, 9, 12) 중 하나이며 상품마다 달라야 합니다. amount는 Stripe의 원화 단가와 같아야 합니다. 결제 요청은 서버에서 가격 ID와 수량을 검증합니다.

```json
[{"id":2,"name":"테스트 상품","story":"산지 소개","producer":"시험 농장","amount":10000,"price":"price_example"}]
```

인증, 상품과 키가 준비되기 전에는 기획용 장바구니만 표시됩니다. 실판매 전 생산자 및 가격 확정, 실제 계정 로그인 및 권한 분리, 결제 성공·취소·환불, 배송, 재고, 개인정보 처리 및 판매 안내를 검토하세요. 재고 차감, 환불 동기화, 결제 웹훅은 구현되어 있지 않습니다.

## 계절 사진과 여행기

관리자 로그인 후 우측 상단 관리자 → 메인 배너 사진·문구 관리(/#covers)에서 계절을 선택합니다. 가로 사진과 상단 문구, 제목, 소개, 사진 설명, 검색창 안내를 미리 보고 ‘저장하고 공개’를 누릅니다. 문구만 수정하면 기존 사진을 유지합니다. ‘기본 사진 사용’은 사진만, ‘기본 사진·문구 불러오기’는 모두 기본값으로 바꾸며 저장 전에는 ‘변경 취소’로 되돌릴 수 있습니다. 한국 시간으로 3~5월은 봄, 6~8월은 여름, 9~11월은 가을, 12~2월은 겨울입니다. 업로드 전에는 기존 여행지 예시 사진을 사용합니다.

홈의 여행기 메뉴에서 로그인한 사용자가 지역, 제목, 본문과 본문에 붙여넣거나 선택한 사진 최대 5장을 공개 게시합니다. 작성자와 관리자는 글과 사진을 함께 삭제할 수 있습니다. 사진은 JPG, PNG, WebP 파일을 최대 20MB까지 선택하며 브라우저가 1MB 이하 JPEG로 변환합니다. 게시물과 사진은 기존 STORE의 journal 테이블에 저장합니다. 운영 시 저장 용량을 확인하세요.
