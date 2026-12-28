---
title: "[테스트] velog 업로드 점검"
status: uploaded
source_notes: []
post_format: short
created_at: 2026-12-28
published_at:
version_info: RabbitMQ 4.1, Spring AMQP 3.2, Spring Boot 3.5
tags:
  - 테스트
series:
velog_post_id: 47d5bd31-dd38-4575-84d8-b7b09f0b0dc0
velog_url: https://velog.io/@crata/테스트-velog-업로드-점검
uploaded_at: 2026-12-28
---

> 발행 전 확인: 이 블록이 velog에 보이면 실패다. 시험용 글이므로 공개하지 않는다.

# [테스트] velog 업로드 점검

## 요약
- 볼트에서 velog로 비공개 업로드가 되는지 점검하는 글이다.
- 확인이 끝나면 velog에서 지운다.

## 문제 상황
글을 손으로 옮기면 도표와 링크가 깨지기 쉽다. 그래서 자동 업로드가 원본을 제대로 옮기는지 확인한다.

## 원리
velog는 Mermaid를 그려 주지 않는다. 그래서 업로드 전에 도표를 이미지로 바꿔야 한다. 다음 문장의 링크는 대괄호 없이 보여야 한다: [[DLQ]], [[DLX|죽은 메시지 교환기]].

```mermaid
flowchart LR
  Q["order.queue"] -->|전달| C["소비자"]
  C -->|"requeue=false로 거절"| DLX["order.dlx"] --> DLQ[("order.dlq")]
```

DLX(Dead Letter Exchange)는 처리하지 못한 메시지를 받는 교환기이고, DLQ(Dead Letter Queue)는 그 메시지를 모아 두는 큐다.

> 예제 기준: RabbitMQ 4.1, Spring AMQP 3.2, Spring Boot 3.5

```java
@Bean
Queue orderQueue() {
    return QueueBuilder.durable("order.queue")
            .deadLetterExchange("order.dlx")   // ← DLX 지정. 이 줄의 [[대괄호]]는 그대로 남아야 한다
            .build();
}

@Bean
Queue orderDlq() { return QueueBuilder.durable("order.dlq").build(); }   // ← DLQ
```

| 확인할 것 | 기대 결과 |
|---|---|
| 도표 | 이미지로 보인다 |
| 제목 | 한 번만 보인다 |
| 공개 범위 | 비공개 |

## 직접 해본 결과
velog 플러그인을 연결하고 계정 확인까지 마쳤다. 이 글이 비공개로 올라오면 업로드도 되는 것이다.

## 참고 자료
- [RabbitMQ 4.1: Dead Letter Exchanges](https://www.rabbitmq.com/docs/4.1/dlx)

---
작성일: 2026-12-28 · 버전: 테스트 · 수정 이력: 이 문구가 velog에 보이면 실패
