# 원래 색상 정보 (VSCode Dark Modern 계열)

이북리더기용 회색조 테마(#124)로 바꾸기 전의 색상입니다. 코드에서 읽어 들이지 않는 기록용 문서이며, 정확한 이전 상태는 git 태그 `theme-color-original`에 있습니다.

## 되돌리는 방법

```
git checkout theme-color-original -- frontend/src/style.css frontend/src/shadcn.css frontend/index.html frontend/public/manifest.webmanifest
```

달 위상 이모지의 `moon-emoji` 클래스(`LiveBoard.tsx`)는 남겨 두어도 무방하지만, 원래대로 하려면 `style.css`의 `.moon-emoji` 규칙을 지우면 됩니다.

## 원래 `:root` 변수 (`style.css`)

| 변수 | 원래 값 | 새 값 |
|---|---|---|
| `--vsc-bg` | `#1f1f1f` | `#000000` |
| `--vsc-bar` | `#181818` | `#000000` |
| `--vsc-border` | `#2b2b2b` | `#5c5c5c` |
| `--vsc-widget` | `#313131` | `#1c1c1c` |
| `--vsc-hover` | `#2a2d2e` | `#1c1c1c` |
| `--vsc-selection` | `#37373d` | `#303030` |
| `--vsc-fg` | `#cccccc` | `#ececec` |
| `--vsc-fg-strong` | `#ffffff` | 유지 |
| `--vsc-muted` | `#9d9d9d` | `#a8a8a8` |
| `--vsc-accent` | `#0078d4` | 유지(파랑) |
| `--vsc-link` | `#4daafc` | 유지(파랑) |
| `--vsc-status` | `#007acc` | 유지(파랑) |
| `--vsc-error` | `#f48771` | `#ffffff` |

## 원래 `shadcn.css` 변수

background `#1f1f1f`, foreground `#cccccc`, card `#181818`, popover `#222222`, secondary `#313131`, muted `#2b2b2b`, muted-foreground `#9d9d9d`, accent `#2a2d2e`, destructive `#f48771`, success `#89d185`, border `#2b2b2b`, input `#3c3c3c`.
primary·ring `#0078d4`는 유지했습니다.

## 의미가 있던 색과 바꾼 방식

| 원래 색 | 쓰이던 곳 | 회색조에서의 구분 |
|---|---|---|
| 빨강 `#f48771` `#f0616d` `#f14c4c` | 상승, 일요일·공휴일, 우선순위 4, 오류, 지진 규모 강조, 서울 표시, 위험 막대, 폭풍 지수 | 글자·표시는 흰색, 배경은 `#6b6b6b`(위험 막대·폭풍 지수는 흰색). 일요일과 주말 요일은 굵게, 공휴일은 굵게+밑줄 |
| 노랑 `#cca700` | 경고, 우선순위 3, 지자기 활동 | `#bdbdbd` |
| 초록 `#89d185` `#3fb950` `#6a9955` | 연결됨, 완료, 마감, 병합 | `#c8c8c8` |
| 초록 배경 `#16825d` `#1c9b72` | 상태 표시줄의 원격 연결 | `#444444`(마우스를 올리면 `#5c5c5c`) |
| 파랑 `#4daafc` `#0078d4` `#007acc` `#026ec1` `#04395e` | 링크, 하락, 토요일, 강조, 선택 | **그대로 유지** |

## 투명 흰색 정리

`#ffffff08`~`#ffffff14`(배경 3~8%)는 투명으로, `#ffffff1a`·`#ffffff1f`는 `#1c1c1c`로, `#ffffff4d`는 `#4d4d4d`(배경)·`#5c5c5c`(테두리)로 바꿨습니다. 이북리더기에서 옅은 명암 차이가 점무늬로 보이는 것을 줄이기 위해서입니다.

## 기타

- 달 위상 이모지(🌑 등)는 글꼴 색이 아니라 CSS 색이 적용되지 않아 `filter: grayscale(1)`로 회색조로 만들었습니다.
- `theme-color`(브라우저 상단 색)와 매니페스트 배경은 `#181818`·`#1f1f1f`에서 `#000000`으로 바꿨습니다.
- GitHub 프로필 사진과 사용 설명서의 화면 이미지(운영 구조도 등)는 `filter: grayscale(1)`로 회색조로 만들었습니다. 이 이미지들은 원본의 파란색도 함께 회색이 됩니다(되돌리려면 해당 규칙의 `filter`를 지웁니다).
- 로고와 파비콘(청록 계열)은 바꾸지 않았습니다. 포트폴리오 문서 화면은 백엔드의 `portfolio-theme.css`를 쓰므로 이번 범위에 들어가지 않았습니다.
