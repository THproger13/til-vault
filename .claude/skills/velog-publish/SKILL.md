---
name: velog-publish
description: "승인된 글 올려줘", "velog에 올려줘", "공개했어" 요청 시 status가 approved인 글만 발행 검사 후 velog에 비공개로 올리고 결과를 기록한다.
---
# velog 발행

velog MCP(`milcho0604/velog-mcp`)가 연결된 기기에서만 실행한다. `velog_whoami`가 실패하면 아무것도 바꾸지 않고 "velog 연결 안 됨"만 알린다. 토큰을 대화나 볼트 파일에 쓰지 않는다.

## 글 상태 (`20-posts/` 글 파일의 status)
`draft` → `approved`(사람만 바꾼다) → `uploaded`(velog에 비공개로 있음) → `published`(공개됨)

- Claude는 `approved`로 바꾸지 않는다. `approved`는 "이 글을 velog에 비공개로 올려도 된다"는 뜻이고, 공개 허락은 아니다.

## 1. 올리기 ("승인된 글 올려줘")
1. `20-posts/drafts/`에서 속성 `status: approved`인 글만 찾는다. 없으면 "승인된 글 없음"으로 끝낸다.
2. 글마다 `publish-guard`로 검사한다. 하나라도 실패하면 그 글은 올리지 않고, status도 그대로 둔 채 이유를 알린다.
3. 올릴 본문을 따로 만든다. 볼트 원본의 본문은 고치지 않는다.
   - 속성(YAML), `> 발행 전 확인:` 블록, 제목과 같은 첫 H1을 뺀다.
   - 글 맨 아래 `작성일: … · 버전: … · 수정 이력: …` 줄은 `작성일: YYYY-MM-DD`만 남긴다(볼트 파일 이름과 초안 이력이 드러나지 않게).
   - 위키링크 `[[이름]]`은 `이름`으로, `[[이름|표시]]`는 `표시`로 바꾼다. 코드블록 안은 건드리지 않는다.
   - velog는 Mermaid를 그려 주지 않는다. Mermaid 블록은 아래 "도표 변환"대로 PNG로 만들어 `velog_upload_image`로 올리고, 돌려받은 이미지 마크다운으로 바꾼다. 실패하면 올리지 않고 알린다.
4. 이미 올린 글인지 본다.
   - `velog_post_id`가 있으면 `velog_update_post`로 그 글을 고친다. 이미 공개된 글이면 바로 독자에게 보이므로, 바뀌는 점을 보여 주고 확인받은 뒤 고친다.
   - 없으면 `velog_publish_post`로 새 글을 **비공개**로 올린다.
5. `series`가 적혀 있으면 `series_name`으로 넘긴다. 같은 이름의 시리즈가 velog에 없으면 올리지 않고, velog 웹에서 먼저 만들어 달라고 한다(현재 v3 API에는 시리즈 생성 명령이 없다. 2026-12-28 확인).
6. `tags`를 배열로 넘긴다. 비어 있으면 글 내용에 맞는 태그를 제안하고 확인받는다.
7. 성공하면 글 속성에 `velog_post_id`, `velog_url`, `uploaded_at: 오늘`을 적고 `status: uploaded`로 바꾼다. 단, 이미 공개된 글을 고친 경우에는 `published`로 둔다.
8. 응답이 오류이거나 끊기면 바로 다시 올리지 않는다. velog에 같은 제목의 글이 생겼는지 먼저 확인한다(중복 방지).

## 도표 변환 (Mermaid → PNG)
`velog_render_diagram`은 Mermaid를 읽지 못하고 도표를 새로 그리므로 쓰지 않는다. 원본과 같은 모양이 나오도록 mermaid-cli를 쓴다. 볼트 밖 임시 폴더에서 한다.
1. 블록마다 `d1.mmd`, `d2.mmd`…로 저장하고, `chrome.json`에 `{"executablePath":"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}`을 쓴다(맥북 기준).
2. `PUPPETEER_SKIP_DOWNLOAD=1 npx -y @mermaid-js/mermaid-cli@12.2.0 -p chrome.json -i d1.mmd -o d1.png -s 2 -b white`
3. PNG를 열어 글자가 깨지거나 잘리지 않았는지 본 뒤 올린다.
- 올린 이미지는 글이 비공개여도 주소를 아는 사람은 볼 수 있고, API로 지울 수 없다. 금칙어 검사를 통과한 뒤에만 올린다.
- 다시 올릴 때 도표가 바뀌지 않았으면 velog 글에 있는 기존 이미지 주소를 그대로 쓴다.

## 2. 공개 뒤 정리 ("공개했어")
공개 전환은 사람이 velog 화면에서 한다. 사용자가 글을 짚어 공개했다고 하면:
1. 글을 `20-posts/published/`로 옮기고 `status: published`, `published_at: 오늘`로 바꾼다.
2. 원본 개념 노트(`source_notes`)의 `status: published`, `published_at`을 갱신할지 확인받는다. 아직 공개하지 않은 다른 글도 재료로 쓰는 노트는 따로 알린다.

## 3. 공개된 글 고치기
`20-posts/published/`의 글은 사용자가 파일을 짚어 "다시 올려줘"라고 할 때만 1번의 2~8을 따른다.
