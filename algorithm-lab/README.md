# Algorithm Lab

CLRS 《Introduction to Algorithms》 4판의 목차에 맞춘 **23주 한국어 알고리즘 강의 실습실**이다. 주차 페이지에서 교재 범위와 개념을 확인하고, 내장 JupyterLite에서 단계별로 Python을 실행한다. 각 주차는 코드 실험, 핵심 정리, 제출 실습, 답을 펼쳐 보는 확인 문제를 제공한다.

## 수업 자료 열기

배포된 사이트는 https://himmelsscheibevonnebra.github.io/algorithm/ 에서 연다. `main` 브랜치에 푸시하면 GitHub Actions가 `prototype/`을 GitHub Pages에 다시 배포한다.

로컬에서 열려면 이 폴더에서 서버를 실행하고 브라우저로 http://127.0.0.1:8136/ 에 접속한다.

```sh
python3 prototype/scripts/serve.py 8136
```

한 주차는 개요(`chNN.html`), 단계마다 한 쪽(`chNN-K.html`), 정리(`chNN-review.html`)로 나뉜다. 학생은 목차에서 주차를 선택하고 1단계부터 차례로 넘기며 **▶ 이 단계 실행**을 누른다. 단계 쪽에는 그 단계의 셀만 보인다. 노트북은 주차마다 하나이므로 앞 단계에서 고친 코드는 뒤 단계에 그대로 쓰이고, ▶의 첫 실행은 앞 단계의 셀을 보이지 않게 먼저 실행한다. 핵심 정리, 제출 실습, 확인 문제는 정리 쪽에 있다. 입력을 수정한 뒤에는 해당 셀과 아래의 의존 셀을 다시 실행한다. 브라우저 실행에는 Pyodide와 패키지를 받기 위한 인터넷 연결이 필요하다. 브라우저에서 고친 노트북은 해당 브라우저에 저장된다.

로컬 JupyterLab을 쓰는 경우 페이지의 **.ipynb 받기**로 원본을 내려받거나, 다음 명령으로 전체 폴더를 연다. 환경 설치는 처음 한 번만 한다.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install jupyterlab numpy matplotlib networkx
.venv/bin/jupyter lab --notebook-dir=jupyter-lite/files
```

## 강의 계획

Python 함수와 리스트, 기초 자료구조, 이산수학을 선수 지식으로 가정한다. 수업 100분을 기준으로 교재 핵심 개념과 손 추적 40분, 안내 실습 40분, 입력을 바꾸는 과제와 확인 문제 20분을 배정할 수 있다. 과제에는 변경한 코드, 재현 입력과 결과, 복잡도 또는 정확성에 관한 설명을 포함한다.

| 주차 | 교재 장 | 수업 주제 |
| --- | --- | --- |
| 1 | 1–3 | 삽입·병합 정렬과 점근 분석 |
| 2 | 4 | 분할 정복, 점화식, Strassen |
| 3 | 5 | 확률적 분석과 무작위 알고리즘 |
| 4 | 6–7 | 힙 정렬과 퀵 정렬 |
| 5 | 8–9 | 선형 시간 정렬과 선택 |
| 6 | 10 | 스택, 큐와 트리 순회 |
| 7 | 11–13 | 해시 테이블과 탐색 트리 |
| 8 | 14 | 동적 프로그래밍 |
| 9 | 15 | 탐욕 알고리즘 |
| 10 | 16 | 분할 상환 분석 |
| 11 | 17–18 | 자료구조 보강과 B-트리 |
| 12 | 19 | 서로소 집합 |
| 13 | 20 | 그래프 순회 |
| 14 | 21 | 최소 신장 트리 |
| 15 | 22–23 | 단일 출발점과 모든 쌍의 최단 경로 |
| 16 | 25 | 이분 그래프 최대 매칭 |
| 17 | 26–27 | 병렬 계산과 온라인 알고리즘 |
| 18 | 28–29 | 행렬 연산과 선형 계획법 |
| 19 | 30–31 | FFT와 정수 알고리즘 |
| 20 | 32 | 문자열 매칭과 접미사 배열 |
| 21 | 33 | 클러스터링과 경사하강법 |
| 22 | 34 | NP-완전성과 다항 시간 환원 |
| 23 | 24, 32, 35 | 최대 유량, KMP, 정점 커버 근사 종합 실습 |

수학 복습에는 교재 부록 A(합), B(집합·그래프), C(확률), D(행렬)를 활용한다. 교재의 각 장에서 실습에 적합한 개념을 선택했으며, 25장 매칭은 증가 경로로 먼저 실습하고 마지막 주에 24장 최대 유량과 연결한다.

## 교안 수정 및 빌드

- `jupyter-lite/files/`에 있는 원본 노트북을 수정한다.
- `data/chapters/`의 주차 설명, 실행 단계, 과제, 확인 문제를 함께 수정한다. 단계의 `run`은 0부터 시작하는 코드 셀 번호다. 단계들은 코드 셀을 순서대로 빠짐없이 나눠 가져야 한다. 코드 셀 앞의 마크다운 셀은 그 코드 셀의 단계 쪽에 함께 보인다. 마지막 셀은 마크다운으로 둔다. 학생이 셀을 추가하거나 지워 셀 개수가 원본과 달라지면 단계 쪽은 노트북 전체를 보여 준다.
- 수업 순서는 `scripts/gen-site.mjs`의 `courseOrder`에서 관리한다. `chNN.html` 주소는 자료의 고정 ID이며 화면에는 수업 순서에 따른 주차가 표시된다.

```sh
.venv/bin/python scripts/check-notebooks.py
node scripts/gen-site.mjs
bash scripts/build.sh
```

`build.sh`의 기본 JupyterLite 환경은 `~/.cache/lab-kit-scratch/jupyterlite-env`다. 별도 환경으로 빌드하려면 위 가상 환경에 `"jupyterlite[lab]" jupyterlite-pyodide-kernel`을 설치한 뒤 `JUPYTERLITE_ENV="$PWD/.venv" bash scripts/build.sh`를 실행한다. 생성된 정적 사이트의 루트는 `prototype/`이다. 웹 페이지와 JupyterLite는 같은 출처에서 제공한다. 브라우저가 이미 저장한 노트북을 새 배포본으로 실습하려면 기존 사본을 다운로드해 보관한 뒤 JupyterLab의 파일 목록에서 해당 사본을 삭제하고 페이지를 다시 연다.

교재는 Thomas H. Cormen, Charles E. Leiserson, Ronald L. Rivest, Clifford Stein, *Introduction to Algorithms*, 4th ed., MIT Press, 2022 (ISBN 9780262046305)다. 상단 목차, 실행 예제 미리보기, 주차 카드와 단계 실행 패널은 [Python Lab](https://himmelsscheibevonnebra.github.io/python-lab/)의 화면 구성을 참고했다. JupyterLite는 BSD-3-Clause, Pyodide는 MPL-2.0 라이선스를 따른다.
