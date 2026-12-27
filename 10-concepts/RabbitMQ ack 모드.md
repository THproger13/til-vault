---
title: RabbitMQ ack 모드
tags: [messaging, rabbitmq, check]
status: drafted
sensitivity: public
post_format: none
cards: true
prerequisite: []
part_of: ["[[메시지 큐]]"]
compared_with: []
situation:
review_load: 6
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
ack(acknowledgement)는 소비자가 메시지를 처리했다고 브로커에 알리는 응답이고, ack 모드는 그 방식이다. 자동 ack는 보내는 순간 성공으로 처리해서 소비자가 죽으면 메시지가 사라지고, 수동 ack는 ack 전에 연결이 끊긴 메시지를 큐로 다시 돌려보낸다.

Spring AMQP의 `AUTO`는 RabbitMQ 자동 ack가 아니라 컨테이너가 리스너 결과를 보고 ack/nack하는 방식이고, RabbitMQ 자동 ack는 Spring에서 `NONE`이다.

## 원본 메모
(자동 포착 시험에서 뽑힌 헷갈림, 2026-10-23 [[DLQ]] 복습 기록)
- 처음 생각: 소비자가 처리 중 죽으면 DLQ가 메시지를 지켜 준다
- 헷갈린 상대: [[DLQ]]

## 답
### 왜 필요한가
브로커는 소비자가 메시지를 정말 처리했는지 알 수 없다. 보내자마자 지우면 소비자가 죽었을 때 메시지를 잃으므로, 소비자가 처리를 끝냈다고 알려 주는 응답이 필요하다. ([Confirms](https://www.rabbitmq.com/docs/confirms))

### RabbitMQ의 방식과 Spring의 방식은 이름이 다르다
| Spring 설정 | RabbitMQ가 보는 방식 | 누가 응답하나 | 소비자가 죽으면 |
| --- | --- | --- | --- |
| `NONE` | 자동 ack | 아무도 안 함. 보내는 순간 성공 처리 | 사라진다 |
| `AUTO` (기본값) | 수동 ack | Spring. 정상 종료면 ack, 예외면 거절 | 큐로 돌아간다 |
| `MANUAL` | 수동 ack | 리스너 코드 | 큐로 돌아간다 |

([Container Attributes](https://docs.spring.io/spring-amqp/reference/3.2/amqp/containerAttributes.html), [Confirms](https://www.rabbitmq.com/docs/confirms)) 소비자 장애에 대비하려고 `MANUAL`로 바꿀 필요는 없다. `AUTO`도 RabbitMQ에는 수동 ack다.

### 예외가 났을 때
- `AUTO`: `defaultRequeueRejected` 기본값이 `true`라 큐에 다시 넣는다. ([Container Attributes](https://docs.spring.io/spring-amqp/reference/3.2/amqp/containerAttributes.html)) Spring AMQP 3.2.12의 기본 리스너는 이때 `basicNack`를 보낸다. ([BlockingQueueConsumer](https://github.com/spring-projects/spring-amqp/blob/v3.2.12/spring-rabbit/src/main/java/org/springframework/amqp/rabbit/listener/BlockingQueueConsumer.java))
- `MANUAL`: 일반 예외에는 아무 응답도 보내지 않는다. (같은 소스) 응답을 빠뜨리면 메시지가 붙잡히고, RabbitMQ 4.1은 기본 30분 뒤에 되돌린다. ([Consumers 4.1](https://www.rabbitmq.com/docs/4.1/consumers))

## 다음에 볼 개념
### 다음
- [[DLQ]] — 처리할 수 없는 메시지를 모아 두는 큐
- [[quorum 큐]] — 되돌아온 횟수에 한도가 있는 큐

## 더 보기
- [Spring AMQP: AcknowledgeMode](https://docs.spring.io/spring-amqp/api/org/springframework/amqp/core/AcknowledgeMode.html)
- [RabbitMQ: Consumer Acknowledgements](https://www.rabbitmq.com/docs/confirms)

## 복습 카드
- Spring의 `AUTO`는 RabbitMQ가 보기에는 ==수동 ack|manual ack==이고, RabbitMQ의 자동 ack에 해당하는 것은 Spring의 ==NONE==이다.
- 수동 ack에서 소비자가 응답 전에 죽으면 메시지는 DLQ가 아니라 ==원래 큐|큐==로 돌아간다.

## 복습 기록
