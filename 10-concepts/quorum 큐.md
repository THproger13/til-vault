---
title: quorum 큐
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
draft_path: "20-posts/drafts/2026-12-28-rabbitmq-dlq-2-operations.md"
published_at:
generated_at: 2026-10-29
---

## 한 줄 설명
Raft 합의 알고리즘으로 여러 노드에 복제되는 내구성 큐다. 데이터 안전이 중요할 때 쓰는 RabbitMQ의 복제 큐이고, 재전달 횟수 한도(delivery-limit)가 있다.

## 원본 메모
(직접 한 질문 없음. DLQ 시리즈의 선행 개념이라 답 노트로 키웠다.)

## 답
### 왜 필요한가
큐가 서버 한 대에만 있으면 그 서버가 죽었을 때 메시지를 쓸 수 없다. quorum 큐는 여러 서버에 복제해 두어 일부 서버가 죽어도 계속 쓰게 한다. 서버가 한 대뿐이면 견딜 수 있는 장애가 0대라 이 이점이 없다. ([Quorum Queues](https://www.rabbitmq.com/docs/quorum-queues))

### 재전달 한도는 버전마다 다르게 센다
| 버전 | 기본 한도 | `basic.nack`로 되돌린 것 | `basic.reject`로 되돌린 것 |
| --- | --- | --- | --- |
| 3.13 | 없음 | - | - |
| 4.0~4.2 | 20 | 센다 | 센다 (추정: 문서에 전체 목록 없음) |
| 4.3 이상 | 20 | **세지 않는다** | 센다 |

4.3 이상에서 연결 끊김은 세고, consumer timeout은 세지 않는다. ([Quorum Queues](https://www.rabbitmq.com/docs/quorum-queues)) Spring AMQP 3.2.12의 기본 리스너는 예외 때 `basicNack`를 보내므로, 4.3으로 올리면 한도로 걸러지지 않을 수 있다. ([BlockingQueueConsumer](https://github.com/spring-projects/spring-amqp/blob/v3.2.12/spring-rabbit/src/main/java/org/springframework/amqp/rabbit/listener/BlockingQueueConsumer.java))

## 다음에 볼 개념
### 다음
- [[RabbitMQ ack 모드]] — 어떤 응답을 보내는지
- [[DLX]] — 한도를 넘은 메시지가 가는 곳

## 더 보기
- [RabbitMQ: Quorum Queues](https://www.rabbitmq.com/docs/quorum-queues)

## 복습 카드
- RabbitMQ 4.3부터 `basic.nack`로 되돌린 메시지는 quorum 큐의 재전달 한도에 ==세지 않는다|포함되지 않는다==.

## 복습 기록
