---
title: DLX
tags: [messaging, rabbitmq, check]
status: drafted
sensitivity: public
post_format: none
cards: true
prerequisite: []
part_of: ["[[메시지 큐]]"]
compared_with: []
situation:
review_load: 5
review_count: 0
next_review: 2026-12-28
captured_at: 2026-12-28
answered_at: 2026-12-28
reviewed_at:
drafted_at: 2026-12-28
draft_path: "20-posts/drafts/2026-12-28-rabbitmq-dlq-1-concept.md"
published_at:
generated_at: 2026-10-29
---

## 한 줄 설명
Dead Letter Exchange. 거절·TTL 만료·길이 초과·재전달 한도 초과로 처리되지 못한 메시지를 다시 받아 주는 교환기다. 이 교환기에 바인딩된 큐가 DLQ 역할을 한다.

## 원본 메모
(직접 한 질문 없음. DLQ 시리즈의 선행 개념이라 답 노트로 키웠다.)

## 답
### 왜 필요한가
큐에서 처리할 수 없게 된 메시지를 버리지 않으려면 보낼 곳이 있어야 한다. 큐는 이 메시지를 다른 큐로 직접 보내지 않고 교환기에 다시 발행하는데, 그 교환기가 DLX다. ([DLX](https://www.rabbitmq.com/docs/4.1/dlx))

### 알아둘 것
- DLX는 평범한 교환기다. 큐에 `dead-letter-exchange`로 지정했을 때 그렇게 부를 뿐이다.
- 지정한 교환기가 없으면 메시지는 오류 없이 버려진다. 큐를 선언할 때는 없어도 된다. ([DLX](https://www.rabbitmq.com/docs/4.1/dlx))
- dead-letter 라우팅 키가 없으면 메시지의 원래 키를 쓴다. direct 교환기라면 DLQ를 연결한 키와 맞춰야 한다.
- 큐 인자보다 정책으로 지정하기를 권한다. 둘 다 있으면 큐 인자가 우선한다.
- 정책 예: `rabbitmqctl set_policy DLX ".*" '{"dead-letter-exchange":"my-dlx"}' --apply-to queues --priority 7` ([DLX](https://www.rabbitmq.com/docs/4.1/dlx))

## 다음에 볼 개념
### 다음
- [[DLQ]] — DLX에 연결해 둔 큐
- [[재시도 큐 패턴]] — DLX와 TTL로 시간을 두고 다시 시도하는 구성

## 더 보기
- [RabbitMQ: Dead Letter Exchanges](https://www.rabbitmq.com/docs/dlx)

## 복습 카드
- DLX로 지정한 교환기가 없으면 메시지는 ==오류 없이 버려진다|조용히 버려진다|버려진다==.
- DLX를 큐 인자와 정책에 모두 지정하면 ==큐 인자==가 우선한다.

## 복습 기록
