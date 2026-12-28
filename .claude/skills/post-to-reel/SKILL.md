---
name: post-to-reel
description: "릴스 만들어줘", "이 글로 영상 만들어줘" 요청 시 공개된 블로그 글(20-posts/published)을 짧은 명세로 옮겨 인스타 릴스용 mp4 를 만든다.
---
# 블로그 글 → 릴스

그림은 `.tools/til-anim` 엔진이 그린다. **쓰는 것은 명세 파일 하나뿐이다.** 엔진·패턴 코드를 고치거나 새로 짜지 않는다.

## 순서
1. 대상: 사용자가 짚은 글. 없으면 `20-posts/published/`에서 가장 최근 글. `status: published`가 아니면 만들지 않고 알린다(시험용이라고 하면 `--draft`).
2. 처음 한 번만: `.tools/til-anim/node_modules`가 없으면 `cd .tools/til-anim && npm install`.
3. `node .tools/til-anim/til-anim.mjs catalog`로 쓸 수 있는 설명 방식을 본다. 엔진 소스는 열지 않는다.
4. 글 하나만 읽고 `20-posts/reels/<글 파일 이름>.anim.yaml`을 쓴다. 본보기: `20-posts/reels/rabbitmq-dlq-1-concept.anim.yaml`.
5. `validate`로 검사한다. 오류가 나오면 그 줄만 고친다(최대 2번). 그래도 실패하면 멈추고 오류를 알린다.
6. `render`로 만들고 영상과 커버 위치를 알린다. 인스타에는 올리지 않는다(사람이 앱에서 올린다).

그림을 열어 확인하지 않는다(토큰 절약). 사용자가 이상하다고 할 때만 `stills`로 뽑아 해당 장면만 본다.

## 명세 쓰는 법
- **오해 하나만** 다룬다. 글 전체를 요약하지 않는다. 장면 2~4개, 25~35초.
- 첫 자막은 글 제목의 질문을 짧게. 마지막 장면은 `summary`.
- 자막은 한 문장, 강조는 `*별표*` 한 곳. 소리 없이 읽어도 이해되게 쓴다.
- 글의 이름을 그대로 쓴다(`order.queue` 등). 글에 없는 사실·숫자·경로를 넣지 않는다.
- 조건이 있는 동작이면 `note`에 기준을 적는다(예: 버전, 수동 ack 기준).
- 글의 Mermaid 도표가 flowchart 면 `flow`, 순서도면 `timeline`이나 `flow`, 두 방식 비교면 `compare`부터 본다.
- 위치·색·시간은 쓸 수 없다. 엔진이 정한다.

## 맞는 설명 방식이 없을 때
억지로 끼우지 않는다. 필요한 동작을 한 줄로 알리고 멈춘다. 새 패턴은 사용자가 따로 요청할 때만 `patterns/`에 파일 하나로 더한다.
