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

## 콘텐츠 수정

- scripts/template.html은 홈 원본이며 scripts/build.js가 public/index.html, guide/{id}/index.html, 404.html, sitemap.xml을 생성합니다. 수정 후 npm run build를 실행하고 생성물도 함께 관리합니다. 장소 삭제 시 기존 상세 폴더도 삭제합니다.
- public/data/items.json의 id는 저장 목록과 상품 연결에 쓰이므로 재사용하지 않습니다. 각 장소에 같은 번호의 WebP를 추가합니다. months는 추천 월, center는 지도 중심 경도와 위도입니다. 사진은 AI 생성 예시입니다. 장소별 한국관광공사 자료는 source에서 확인합니다. 추천 코스와 월은 편집 제안이며 실제 행사 일자와 달라질 수 있습니다.
- public/js/model.js가 검색, 추천, 상세 설명을 담당합니다. public/js/app.js는 홈, guide.js는 상세 페이지, shop.js는 산지 상품과 관리자 화면을 담당합니다. 지도는 장소 선택 후 OpenStreetMap을 불러옵니다.
- 관리자 설명은 서버에서 읽어 기본 설명을 덮어씁니다. 정적 페이지 원문까지 바꾸려면 JSON에도 반영합니다.

## 선택 기능 설정

Cloudflare Workers의 STORE는 SQLite 기반 Durable Object입니다. wrangler.jsonc의 기존 운영 도메인은 chulttara.com입니다. 별도 시험 배포 시 운영 경로를 제외하고 다른 Worker 이름과 별도 Access 앱, 테스트 결제 키를 사용합니다. www 도메인 연결과 대표 주소 리디렉션은 DNS 관리 화면에서 별도로 확인합니다.

Cloudflare Access에서 /login/* 경로에 인증 앱을 연결하고 로그인 쿠키를 /api/에서도 사용할 수 있게 구성합니다. 허용한 인증 제공자의 계정으로 로그인합니다. 자체 비밀번호 가입 폼은 없습니다. 운영 비밀값은 Worker secrets, 로컬 값은 Git에서 제외한 .dev.vars에 설정합니다.

| 변수 | 용도 |
|---|---|
| ACCESS_ISSUER | Access 발급자 URL, 예시 https://team.cloudflareaccess.com |
| ACCESS_AUD | Access 앱의 audience |
| ADMIN_EMAIL | 인증된 관리자 이메일 |
| STRIPE_SECRET | Stripe 비밀 키, 테스트 모드부터 확인 |
| PRODUCTS | 상품 JSON 배열 문자열 |

관리자는 로그인 후 /?admin=1 에서 상세 설명을 수정하고 주문 조회에서 송장을 등록합니다. 실제 배송 주소는 Stripe Checkout에서 확인하고 주문 번호 끝 8자와 client_reference_id를 대조합니다. 주문 목록은 최근 100개이며 조회할 때 대기 주문 최대 10개의 결제 상태를 갱신합니다. 송장 표시는 수동이며 택배사 실시간 연동은 없습니다.

상품 형식 예시입니다. id는 먹거리 장소 번호(2, 6, 9, 12) 중 하나이며 상품마다 달라야 합니다. amount는 Stripe의 원화 단가와 같아야 합니다. 결제 요청은 서버에서 가격 ID와 수량을 검증합니다.

```json
[{"id":2,"name":"테스트 상품","story":"산지 소개","producer":"시험 농장","amount":10000,"price":"price_example"}]
```

인증, 상품과 키가 준비되기 전에는 기획용 장바구니만 표시됩니다. 실판매 전 생산자 및 가격 확정, 실제 계정 로그인 및 권한 분리, 결제 성공·취소·환불, 배송, 재고, 개인정보 처리 및 판매 안내를 검토하세요. 재고 차감, 환불 동기화, 결제 웹훅은 구현되어 있지 않습니다.

## 계절 사진과 여행기

관리자 로그인 후 /?admin=1#covers 에서 계절별 대표 사진을 저장하거나 기본 사진으로 복원합니다. 한국 시간으로 3~5월은 봄, 6~8월은 여름, 9~11월은 가을, 12~2월은 겨울입니다. 업로드 전에는 기존 여행지 예시 사진을 사용합니다.

홈의 여행기 메뉴에서 로그인한 사용자가 지역, 제목, 본문과 선택 사진 한 장을 공개 게시합니다. 작성자와 관리자는 글과 사진을 함께 삭제할 수 있습니다. 사진은 JPG, PNG, WebP 파일을 최대 20MB까지 선택하며 브라우저가 1MB 이하 JPEG로 변환합니다. 게시물과 사진은 기존 STORE의 journal 테이블에 저장합니다. 운영 시 저장 용량을 확인하세요.
