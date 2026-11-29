# 서영석 · Backend Developer Portfolio

첫 화면은 Developer 갤러리입니다. 프로젝트 카드나 Index에서 아홉 프로젝트의 시연, 기술 스택, 구현 사례를 열 수 있습니다. 홈은 `public/index.html`, 갤러리 자산은 `public/gallery/`, 독립 상세 문서는 `public/work/<slug>/index.html`에 있습니다.

- Next.js 16 App Router
- React 19 · TypeScript
- Tailwind CSS v4
- 운영 배포는 GitHub Actions에서 정적 파일을 빌드해 S3에 올리고 CloudFront 캐시를 갱신합니다.

## 프로젝트

| # | 프로젝트 | 내용 |
|---|---|---|
| 01 | 새로이 | 블록체인 기반 업사이클링 플랫폼 · 삼성청년 SW/AI 특화프로젝트 우수상 |
| 02 | PotneR | MQTT 센서 수집과 자동 케어를 연결한 IoT 식물 관리 서비스 · 삼성청년 SW/AI 공통프로젝트 우수상 |
| 03 | Neoulteo | 공공 관광 데이터·배치·AI 여행 도우미를 결합한 여행 플랫폼 |
| 04 | SayBridge | WebRTC 화상 수업과 실시간 채팅을 구현한 1인 개발 교육 플랫폼 |
| 05 | Glople | 사용자 특성·키워드 기반 여행 추천 커뮤니티 |
| 06 | BlueMemories | AI 감정 분석과 공유 일기장을 제공하는 멘탈케어 서비스 |
| 07 | MOFY | 색상 팔레트 추출과 사용자 메시지를 제공하는 패션 커뮤니티 |
| 08 | AWS Deploy | S3·CloudFront 및 Docker·EC2 배포 자동화 파이프라인 |

프로젝트 상세 페이지는 소개와 역할, 문제·해결·결과 요약, 실제 서비스 화면, 개요(대상·배경·목표), 본인 기여, 문제 해결(흐름도·핵심 코드·관련 테스트), 성능 검증, 기술 선택 이유, 시스템 구성, 배운 점으로 이어집니다. 데스크톱에서는 고정 목차가 현재 읽는 항목을 표시합니다. 팀 전체 기능과 본인 담당, 당시 구현과 사후 개선을 구분합니다. 정량적 성능 수치는 로컬 JMeter에서 동일 시나리오로 측정한 Before/After 값과 테스트 조건을 함께 표기하며, 변경 코드는 각 프로젝트 Git 이력에서 확인할 수 있습니다. 프로젝트 종료 후 진행한 개선은 당시 구현과 구분해 사후 리팩터링으로 명시합니다.

메인은 소개(하는 개발 소개, 학력·수상·자격, 주로 하는 개발 4가지) → SSAFY 대표 프로젝트(문제·해결·결과)·그 밖의 프로젝트 → 측정한 성능 개선 → 일하는 방식(원칙·기술 스택·AI 활용) 순서로 구성합니다. 시연 클립이 있는 상세 페이지는 정지 화면 대신 클립을 보여 줍니다. 새로이 상세 개요는 블록체인의 역할과 지갑 서명·온체인 결과·서버 상태 반영 흐름을 먼저 설명하고, 팀 전체 구조와 본인의 연동 기여를 구분합니다.

## 로컬 실행

```bash
npm install
npm run dev
```

프로덕션 빌드는 다음 명령으로 확인합니다.

```bash
npm run build
```

## 운영 배포

`main`에 푸시하면 [Portfolio AWS](.github/workflows/portfolio-aws.yml)가 `AWS_STATIC_EXPORT=1`로 `out/`을 빌드하고 S3에 동기화합니다. CloudFront 캐시 갱신 후 운영 홈과 아홉 상세 주소를 확인합니다.

## 콘텐츠 구조

```text
src/
├─ app/
│  ├─ page.tsx
│  ├─ projects/[slug]/page.tsx
│  ├─ layout.tsx
│  └─ globals.css
├─ content/
│  ├─ profile.ts
│  ├─ types.ts
│  └─ projects/
└─ components/
   ├─ site/
   └─ ui/
```

- 프로필, 기술 활용 경험, AI 개발 과정: `src/content/profile.ts`
- 대표 프로젝트의 문제·해결·결과와 첫 화면 상태 흐름: `src/content/showcase.ts`
- 상세 페이지의 흐름도·코드 발췌·테스트 목록: `src/content/evidence.ts` (`python3 scripts/generate-evidence.py`로 각 저장소에서 줄 범위를 그대로 복사해 생성)
- 프로젝트 배경·목표·기술 선택·배운 점: `src/content/project-stories.ts`
- 프로젝트 글과 수치: `src/content/projects/<slug>.ts`
- 색상과 타이포그래피: `src/app/globals.css`

실제 서비스 화면은 `public/projects/<slug>`에 저장하고, 각 프로젝트 카드의 대표 이미지와 상세 페이지 갤러리에서 사용합니다. 캡처 스크립트는 실제 프론트엔드 빌드 또는 개발 서버를 실행하고 API 계약에 맞춘 로컬 fixture만 주입해 재현합니다.

- `scripts/capture-real-services.mjs`: SayBridge, Glople, BlueMemories
- `scripts/capture-mofy-neoulteo.mjs`: MOFY, Neoulteo

새로이와 PotneR 상세 페이지의 3~5초 시연 클립(`public/clips/<slug>`)은 `scripts/record-clips.mjs`로 녹화합니다. 각 프로젝트의 실제 프론트엔드 빌드를 띄우고, 백엔드·지갑 서명·결제·LLM 대신 `scripts/clips/<slug>.mjs`의 시연용 목 데이터로 응답합니다. 화면에도 목 데이터로 재현한 시연임을 표시합니다. 녹화에는 ffmpeg가 필요합니다.

```bash
# 새로이: frontend/develop 빌드를 4310 포트로 서빙한 뒤
node scripts/record-clips.mjs saeroi
# PotneR: App-develop을 --dart-define=API_BASE_URL=http://127.0.0.1:3115/api/v1 로 웹 빌드한 뒤
node scripts/record-clips.mjs potner
```

빌드 위치는 기본값이 `../.capture/saeroi-frontend`, `../.capture/potner-app`이며 `SAEROI_FRONTEND_DIR`, `POTNER_APP_DIR`로 바꿀 수 있습니다. 클립 목록과 설명은 `src/content/clips.ts`에서 관리합니다.

## 데이터 안내

프로젝트 설명은 현재 공개 코드와 Git 이력을 기준으로 작성했습니다. 외부 인프라 설정처럼 저장소만으로 재현할 수 없는 내용은 콘솔 구성 또는 당시 경험임을 별도로 표시합니다.
