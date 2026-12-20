# til-vault 자동 포착 (설치 가이드)

## 파일 위치
```
til-vault/
├─ scripts/til-auto/        til-lib / til-capture / til-gate / til-bootstrap-taxonomy .mjs, til.config.json
├─ config/taxonomy.json     분류표 (bootstrap이 기존 part_of로 생성, 이후 사람이 고쳐도 됨)
├─ config/infra-profile.md  내 환경·제약 (직접 채우기)
└─ .til-auto/               후보·큐 (자동 생성, 숨김 폴더라 Obsidian에 안 보임)
```
Node 18 이상만 있으면 됩니다. 외부 패키지는 없습니다.

## 설치
1. `node scripts/til-auto/til-bootstrap-taxonomy.mjs` 로 분류표 초안을 만듭니다(한 번만).
2. `config/infra-profile.md` 의 `[내가 채움]` 을 채우고 틀린 줄을 고칩니다.
3. 업무용 PC·맥북의 `~/.claude/settings.json` hooks 에 `scripts/til-auto/settings-hook-example.json` 을 병합합니다. 경로는 PC마다 볼트 위치로 바꿉니다.
4. 채팅은 `scripts/til-auto/chat-instructions.md` 의 "지침 본문"을 프로젝트 지침에 붙여 넣습니다.
5. 저녁 답변(`evening-answer`)이 0단계로 `node scripts/til-auto/til-gate.mjs` 를 실행합니다(스킬에 반영됨).

## 흐름
1. 세션 종료 → 훅이 큐에 넣고 백그라운드에서 `claude -p --model haiku` 로 개념 후보 추출 → `.til-auto/` 에 후보 md (채팅은 Claude가 같은 형식으로 직접 씀)
2. 저녁 답변 0단계에서 게이트가 후보를 검사
   - 이미 정리된 개념(draft 이상)은 건너뜀. 씨앗은 답 노트로 키우도록 메모를 만듦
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
