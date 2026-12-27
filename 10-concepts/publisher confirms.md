---
title: publisher confirms
tags: [messaging, rabbitmq, check]
status: drafted
sensitivity: public
post_format: none
cards: true
prerequisite: []
part_of: ["[[메시지 큐]]"]
compared_with: []
situation:
review_load: 4
review_count: 0
next_review: 2026-12-28
captured_at: 2026-12-28
answered_at: 2026-12-28
reviewed_at:
drafted_at: 2026-12-28
draft_path: "20-posts/drafts/2026-12-28-rabbitmq-dlq-3-publisher.md"
published_at:
generated_at: 2026-10-29
---

## 한 줄 설명
생산자가 보낸 메시지를 브로커가 안전하게 받았는지 생산자에게 알려 주는 확인 응답이다. 소비자 쪽 ack의 생산자 버전이라고 보면 된다.

## 원본 메모
(직접 한 질문 없음. DLQ 시리즈의 선행 개념이라 답 노트로 키웠다.)

## 답
### 왜 필요한가
생산자는 메시지를 보낸 뒤 브로커가 받았는지 알 수 없다. 받아 줄 큐가 없는 메시지도 기본으로 오류 없이 버려진다. ([Publishers](https://www.rabbitmq.com/docs/publishers)) 그래서 브로커가 생산자에게 보내는 확인 응답이 필요하다.

### confirms만으로는 부족하다
받아 줄 큐가 없는 메시지에도 ack가 온다. 어느 큐로도 갈 수 없다는 것을 확인했다는 뜻이다. mandatory를 켜면 메시지를 돌려주는 응답(`basic.return`)이 ack보다 먼저 온다. ([Confirms](https://www.rabbitmq.com/docs/confirms)) 그래서 ack와 돌려받은 메시지를 모두 검사한다.

### 언제 확인되나
디스크에 저장할 메시지는 저장된 뒤, quorum 큐는 과반의 복제본이 받은 뒤 확인된다. 부하가 높으면 수백 밀리초가 걸릴 수 있다. ([Confirms](https://www.rabbitmq.com/docs/confirms))

## 다음에 볼 개념
### 다음
- [[DLQ]] — 큐에 들어온 뒤 처리하지 못한 메시지를 모으는 큐

## 더 보기
- [RabbitMQ: Consumer Acknowledgements and Publisher Confirms](https://www.rabbitmq.com/docs/confirms)

## 복습 카드
- 받아 줄 큐가 없는 메시지에도 confirm은 ==ack==로 온다. 이를 알아채려면 ==mandatory==를 켜야 한다.

## 복습 기록
