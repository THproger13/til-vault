# til-vault 자동 포착 (설치 가이드)

## 파일 위치
```
til-vault/
├─ scripts/til-auto/        til-lib / til-scan / til-capture / til-gate / til-bootstrap-taxonomy .mjs, til.config.json
├─ config/taxonomy.json     분류표 (bootstrap이 기존 part_of로 생성, 이후 사람이 고쳐도 됨)
├─ config/infra-profile.md  내 환경·제약 (직접 채우기)
└─ .til-auto/               후보·큐 (자동 생성, 숨김 폴더라 Obsidian에 안 보임)
```
Node 18 이상만 있으면 됩니다. 외부 패키지는 없습니다.

## 설치
1. `node scripts/til-auto/til-bootstrap-taxonomy.mjs` 로 분류표 초안을 만듭니다(한 번만).
2. `config/infra-profile.md` 의 `[내가 채움]` 을 채우고 틀린 줄을 고칩니다.
3. Claude Code 세션은 `til-scan.mjs`로 훑습니다(아래 "스캔"). PC마다 따로 실행합니다. 세션 종료 훅(`settings-hook-example.json`)은 세션을 열어 두면 동작하지 않으므로 쓰지 않습니다. 스캔과 훅을 함께 켜지 않습니다.
4. 채팅은 `scripts/til-auto/chat-instructions.md` 의 "지침 본문"을 프로젝트 지침에 붙여 넣습니다.
5. 저녁 답변(`evening-answer`)이 0단계로 `node scripts/til-auto/til-gate.mjs` 를 실행합니다(스킬에 반영됨).

## 매일 자동 실행 (2026-12-30~)
Obsidian 홈의 "자동 포착"에서 **PC마다 한 번 켠다**. 평일 17:20, 주말 13:20 이후 Obsidian이 켜져 있으면 하루 한 번 `til-scan.mjs`를 돌린다(꺼져 있었으면 다음에 켤 때).
- GitHub 저장소가 비공개로 확인될 때만 돈다. 공개이거나 확인하지 못하면 멈추고 홈에 이유를 보여 준다.
- 후보는 Obsidian Git이 올리고, 저녁 답변 작업(평일 18:07·주말 14:07)이 `til-gate.mjs`로 질문으로 바꾼 뒤 답한다.
- 실패하면 한 시간 간격으로 세 번까지 다시 한다. Node와 `claude` 명령이 필요하다.

## 스캔 (2026-12-27~)
뽑는 기준: **어떤 상황에서 어떤 개념을 헷갈렸거나(헷갈림) 아예 몰랐는지(모름)**. 애매하면 모름. 근거가 실제 내 말에 없으면 코드가 버립니다.

- `node scripts/til-auto/til-scan.mjs --list --days 30`: 대상 세션과 예상 호출 수만 보기 (토큰 안 씀)
- `node scripts/til-auto/til-scan.mjs --trial --days 30`: 시험. `.til-auto/_trial/`에 결과표만 만들고 inbox·노트는 그대로 (최근 세션 20개까지, `--limit`로 조정)
- `node scripts/til-auto/til-scan.mjs --trial --days 90 --export <conversations.json>`: claude.ai 데이터 내보내기로 채팅 시험
- `--exclude 이름1,이름2`: 폴더 이름(채팅은 제목)으로 빼기. 늘 뺄 프로젝트는 `til.config.json`의 `excludeProjects`에 적기
- `node scripts/til-auto/til-scan.mjs`: 실제 실행. 지난번 이후 새 대화만 읽음
- 시험용 DLQ 대화: `fixtures/README.md`

## 흐름
1. 스캔이 `claude -p --model haiku` 로 후보 추출 → `.til-auto/` 에 후보 md (채팅은 Claude가 같은 형식으로 직접 씀)
2. 저녁 답변 0단계에서 게이트가 후보를 검사
   - 이미 정리된 개념(draft 이상)은 본문을 두고 그 노트의 "## 보강 제안"에 추가(같은 기록이 있으면 건너뜀). 씨앗은 답 노트로 키우도록 메모를 만듦
   - 새 개념은 분류표에 등록하고 `00-inbox/YYYY-MM-DD-개념.md` 메모 생성(`질문`, `상황 한 줄`, `환경 한계 작성: 예`)
   - 허브(부모)가 새 것이거나 씨앗이면 부모 메모 생성, 대기 중인 부모 메모가 있으면 하위 개념 추가, 이미 정리된 부모는 건드리지 않음(답 작성 때 part_of로 연결)
   - 하루 상한(기본 5개) 초과분은 `.til-auto/` 에 남겨 다음 날로
3. 저녁 답변이 메모대로 답 노트를 쓰고, `환경 한계 작성: 예` 이면 `config/infra-profile.md` 를 근거로 "## 내 환경에서의 한계" 를 씀

## 조정 (`til.config.json`)
dailyCap 5 · parentMinChildren 1(기존 규칙대로 2로 올릴 수 있음) · maxPerSession 3 · model haiku

## 확인용
- `node scripts/til-auto/til-gate.mjs --dry` 무엇을 할지만 출력 (새 부모의 하위 개수는 dry에서 부정확)
- `.til-auto/_capture.log` 추출 실패 기록
- 잘못 분류된 부모는 `config/taxonomy.json` 에서 해당 개념의 `parent` 한 줄만 고치면 됩니다
