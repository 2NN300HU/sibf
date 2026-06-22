# SIBF Booth Multi Map

서울국제도서전 부스 배치도를 기반으로 참가사나 부스번호를 검색하고, 여러 위치를 한 지도에 동시에 표시하는 GitHub Pages용 정적 페이지입니다.

## 사용

1. `tools/update-sibf-assets.ps1`을 실행해 공식 페이지의 SVG 지도와 참가사 데이터를 생성합니다.
2. `index.html`, `styles.css`, `app.js`, `assets/`, `data/`를 GitHub 저장소에 올립니다.
3. GitHub 저장소의 `Settings > Pages`에서 `Deploy from a branch`를 선택하고, 배포 브랜치의 root를 지정합니다.

```powershell
powershell -ExecutionPolicy Bypass -File tools/update-sibf-assets.ps1
```

## 데이터 출처

- 지도: https://sibf.kr/page/22
- 참가사 배열: https://sibf.kr/theme/sibf/js/22_work.js

공식 페이지의 데이터가 바뀌면 갱신 스크립트를 다시 실행한 뒤 변경된 파일을 배포하면 됩니다.
