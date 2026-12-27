---
title: "RabbitMQ DLQ는 소비자가 죽었을 때 메시지를 지켜 줄까?"
status: draft
source_notes: ["[[DLQ]]", "[[DLX]]", "[[RabbitMQ ack 모드]]"]
post_format: short
post_type: 개념 탐구형
created_at: 2026-12-28
published_at:
version_info: RabbitMQ 4.1, Spring AMQP 3.2, Spring Boot 3.5
---

> 발행 전 확인: ① "직접 해본 결과"가 비어 있음(`[직접 작성]`). ② "문제 상황"은 10월 23일 말로 복습 때 내 대답으로 썼으니 실제 생각과 맞는지 본다. ③ 버전별 재전달 표는 문서와 소스를 따라간 결과이고 브로커에서 재현하지는 않았다.

# RabbitMQ DLQ는 소비자가 죽었을 때 메시지를 지켜 줄까?

## 요약
- DLQ(Dead Letter Queue)는 소비자가 죽었을 때 메시지를 지키는 장치가 아니다. 그 일은 ack(처리 완료 응답)가 한다.
- DLQ는 처리할 수 없다고 판정된 메시지를 버리지 않고 모아 두는 일반 큐다.
- Spring은 예외가 난 메시지를 기본으로 큐에 다시 넣는다. DLQ를 만들어도 `requeue=false`로 거절하지 않으면 메시지가 DLQ로 가지 않을 수 있다.

## 문제 상황: DLQ가 있으면 안전하다고 생각했다
DLQ를 처음 접했을 때는 "처리가 안 된 메시지가 모이는 큐"라고만 알았다. 그래서 소비자(메시지를 받아 처리하는 애플리케이션)가 처리 도중 죽어도 DLQ가 메시지를 지켜 줄 것이라고 생각했다.

하지만 공식 문서에서 메시지가 DLQ로 가는 경우를 찾아보니, "소비자가 죽었을 때"는 목록에 없었다. 그렇다면 DLQ는 언제 쓰이고, 소비자가 죽었을 때는 무엇이 메시지를 지킬까? 이 글에서는 주문 메시지가 쌓이는 `order.queue`를 예로 들어 살펴보자.

## 1. DLQ는 왜 필요할까?
RabbitMQ 같은 메시지 브로커는 생산자가 보낸 메시지를 큐에 보관했다가 소비자에게 전달한다. 대부분은 한 번 처리하면 끝난다. 문제는 데이터 형식이 잘못된 주문처럼 몇 번을 받아도 실패하는 메시지다.

이때 큐에 다시 넣으면 큐와 소비자 사이를 계속 오가며 네트워크와 CPU만 쓴다 ([RabbitMQ: Confirms](https://www.rabbitmq.com/docs/confirms)). 그렇다고 버리면 무엇이 왜 실패했는지 확인할 수 없다. 따라서 원래 큐에서는 빼내되 따로 모아 두는 곳이 필요하고, 그곳이 DLQ다.

## 2. DLQ는 어떻게 만들까?
DLQ는 특별한 종류의 큐가 아니다. 큐에는 처리할 수 없게 된 메시지를 어디로 보낼지 지정할 수 있는데, 이 목적지를 DLX(Dead Letter Exchange)라고 한다. 교환기(exchange)는 받은 메시지를 연결된 큐로 넘겨 주는 분배기이고, DLX에 연결해 둔 큐가 DLQ가 된다 ([RabbitMQ: DLX](https://www.rabbitmq.com/docs/4.1/dlx)).

다음은 `order.queue`에 DLX와 DLQ를 이어 주는 Spring 설정이다.

> 예제 기준: RabbitMQ 4.1, Spring AMQP 3.2, Spring Boot 3.5

```java
@Bean
Queue orderQueue() {
    return QueueBuilder.durable("order.queue")
            .deadLetterExchange("order.dlx")   // ← DLX 지정: 처리 못 할 메시지를 보낼 곳
            .build();
}
@Bean
FanoutExchange orderDlx() { return new FanoutExchange("order.dlx"); }  // ← DLX
@Bean
Queue orderDlq() { return QueueBuilder.durable("order.dlq").build(); }  // ← DLQ
@Bean
Binding dlqBinding() {
    return BindingBuilder.bind(orderDlq()).to(orderDlx());               // ← 둘을 연결
}
```

DLQ와 관련된 설정은 `deadLetterExchange("order.dlx")` 한 줄이고, 나머지는 평범한 교환기와 큐를 만들어 연결한 것이다. `FanoutExchange`는 받은 메시지를 연결된 모든 큐로 넘기는 교환기라서, `order.dlx`에 온 메시지는 모두 `order.dlq`에 쌓인다.

## 3. 메시지는 언제 DLQ로 갈까?
RabbitMQ 문서에 나온 경우는 네 가지다 ([RabbitMQ: DLX](https://www.rabbitmq.com/docs/4.1/dlx)).

1. 소비자가 "다시 넣지 말라"는 뜻의 `requeue=false`로 거절했을 때
2. 메시지가 큐에 머물 수 있는 시간이 지났을 때
3. 큐에 정해 둔 최대 길이를 넘었을 때
4. quorum 큐(여러 서버에 복제하는 큐)에서 정해진 횟수보다 많이 되돌아왔을 때

네 가지 모두 "이 메시지는 더 이상 정상적으로 처리할 수 없다"고 판정된 경우다. 소비자가 갑자기 죽은 것은 메시지의 문제가 아니므로 여기에 없다.

## 4. 그럼 소비자가 죽으면 메시지는 어떻게 될까?
이때 메시지를 지키는 것이 ack다. ack는 소비자가 브로커에게 "처리를 끝냈다"고 알리는 응답이고, 언제 보내느냐에 따라 결과가 달라진다.

RabbitMQ의 자동 ack는 메시지를 보내자마자 처리된 것으로 본다. 소비자가 받은 직후에 죽으면 메시지는 사라지고 DLQ로도 가지 않는다. 반대로 수동 ack는 소비자가 응답할 때까지 기다린다. 응답 전에 연결이 끊기면 브로커가 메시지를 큐로 되돌려 다시 전달한다 ([RabbitMQ: Confirms](https://www.rabbitmq.com/docs/confirms)).

다음은 두 경로를 함께 그린 것이다. 소비자가 죽었을 때는 DLQ가 아니라 원래 큐로 돌아간다.

```mermaid
flowchart LR
  Q["order.queue"] -->|전달| C["소비자"]
  C -->|"requeue=false로 거절"| DLX["order.dlx"] --> DLQ[("order.dlq")]
  C -.->|"응답 전에 죽음<br/>(RabbitMQ 수동 ack)"| Q
```

여기서 이름 때문에 헷갈리기 쉽다. **Spring의 `AUTO`는 RabbitMQ의 자동 ack가 아니다.** Spring의 `AUTO`는 메서드가 정상으로 끝나면 ack를, 예외가 나면 거절을 Spring이 대신 보내 주는 방식이다. RabbitMQ가 보기에는 응답을 기다리는 수동 ack이므로, 기본값인 `AUTO`를 그대로 써도 소비자가 죽으면 메시지가 큐로 돌아간다. RabbitMQ의 자동 ack에 해당하는 것은 Spring의 `NONE`이다 ([Spring AMQP: Container Attributes](https://docs.spring.io/spring-amqp/reference/3.2/amqp/containerAttributes.html)).

다만 DLQ와 전혀 무관하다고 할 수는 없다. quorum 큐는 연결이 끊겨 되돌아온 횟수도 세기 때문에, 같은 메시지가 소비자를 계속 죽인다면 한도를 넘어 결국 DLQ로 간다. RabbitMQ 4.3 이상의 문서에는 연결 끊김도 센다고 적혀 있고, 4.1 문서에는 어떤 경우를 세는지 자세한 목록이 없다 ([Quorum Queues](https://www.rabbitmq.com/docs/quorum-queues)).

## 5. 예외가 나면 DLQ로 갈까?
소비자가 죽지 않고 예외만 던졌다면 어떻게 될까? DLQ를 만들어 두었으니 그리로 갈 것 같지만, Spring의 기본 동작은 **큐에 다시 넣기**다. 예외가 난 메시지를 다시 넣을지 정하는 `defaultRequeueRejected`의 기본값이 `true`이기 때문이다 ([Container Attributes](https://docs.spring.io/spring-amqp/reference/3.2/amqp/containerAttributes.html)).

그 뒤의 결과는 큐 종류와 RabbitMQ 버전에 따라 다르다. Spring AMQP 3.2.12의 기본 리스너는 예외가 나면 `basic.nack`라는 거절 응답을 보내는데 ([소스](https://github.com/spring-projects/spring-amqp/blob/v3.2.12/spring-rabbit/src/main/java/org/springframework/amqp/rabbit/listener/BlockingQueueConsumer.java)), RabbitMQ 4.3부터는 이 응답으로 되돌아온 횟수를 한도에 세지 않는다 ([Quorum Queues](https://www.rabbitmq.com/docs/quorum-queues)).

| 큐 종류와 버전 | 항상 실패하는 메시지의 결과 |
|---|---|
| classic 큐 (기본 종류) | 끝없이 다시 전달된다 |
| quorum 큐, RabbitMQ 4.0~4.2 | 기본 한도 20회를 넘으면 DLQ로 간다. DLX가 없으면 버려진다 |
| quorum 큐, RabbitMQ 4.3 이상 | 한도에 세지 않으므로 다시 끝없이 전달될 수 있다 |

따라서 버전에 기대지 말고, 다시 받을 필요가 없는 메시지는 코드에서 분명하게 거절하는 편이 안전하다.

> 예제 기준: RabbitMQ 4.1, Spring AMQP 3.2, Spring Boot 3.5

```java
@RabbitListener(queues = "order.queue")
public void handle(OrderMessage msg) {
    if (!msg.isValid()) {
        // ← requeue=false로 거절 → order.dlx → order.dlq
        throw new AmqpRejectAndDontRequeueException("검증 실패: " + msg.id());
    }
    orderService.process(msg);   // ← 여기서 난 일반 예외는 기본값대로 큐에 다시 들어감
}
```

형식이 잘못된 주문은 `AmqpRejectAndDontRequeueException` 때문에 바로 `order.dlq`로 간다. 모든 예외를 이렇게 처리하려면 `spring.rabbitmq.listener.simple.default-requeue-rejected`를 `false`로 바꾸면 된다 ([Spring AMQP: Exception Handling](https://docs.spring.io/spring-amqp/reference/3.2/amqp/exception-handling.html)).

## 6. 트레이드오프: 모두 DLQ로 보내면 될까?
설정 하나로 모든 예외를 DLQ로 보내면 끝없는 재전달은 막을 수 있다. 하지만 DB가 잠깐 끊긴 것처럼 곧 풀릴 문제까지 DLQ로 가서, 나중에 직접 다시 처리해야 한다.

| 방법 | 얻는 것 | 잃는 것 |
|---|---|---|
| 기본값 그대로 (다시 넣기) | 잠깐의 장애는 저절로 풀린다 | 항상 실패하는 메시지가 계속 돈다 |
| 모든 예외를 DLQ로 | 끝없는 재전달이 없다 | 잠깐의 장애에도 DLQ에 쌓인다 |
| 예외 종류로 나누기 | 두 문제를 모두 줄인다 | 어떤 예외가 회복되지 않는지 직접 정해야 한다 |

위 예제는 세 번째 방법이다. 다만 분류하지 못한 예외는 여전히 다시 들어가므로, 재전달 횟수의 한도도 함께 정해 두어야 한다.

## 직접 해본 결과
[직접 작성] 로컬 RabbitMQ에서 아래 두 가지를 해 보고 결과를 적는다.
- `order.dlx`의 이름을 일부러 틀리게 적고 메시지를 거절했을 때 어디로 갔는지. 문서에는 DLX가 없으면 오류 없이 버려진다고 나온다 ([DLX](https://www.rabbitmq.com/docs/4.1/dlx))
- 이름을 바로잡고 다시 거절했을 때 `order.dlq`에 쌓이는지

## 다음 단계
지금까지 DLQ가 맡는 일과 ack가 맡는 일이 어떻게 다른지 알아보았다. 소비자가 죽는 것은 ack가, 처리할 수 없는 메시지는 DLQ가 맡는다. 다음 글에서는 재전달 한도, 보관 기간, 경보처럼 DLQ를 운영할 때 정해야 하는 값을 살펴보자.

## 참고 자료
- [RabbitMQ 4.1: Dead Letter Exchanges](https://www.rabbitmq.com/docs/4.1/dlx)
- [RabbitMQ: Consumer Acknowledgements and Publisher Confirms](https://www.rabbitmq.com/docs/confirms)
- [RabbitMQ: Quorum Queues](https://www.rabbitmq.com/docs/quorum-queues)
- [Spring AMQP 3.2: Container Attributes](https://docs.spring.io/spring-amqp/reference/3.2/amqp/containerAttributes.html) · [Exception Handling](https://docs.spring.io/spring-amqp/reference/3.2/amqp/exception-handling.html)
- [Spring AMQP 3.2.12 소스: BlockingQueueConsumer](https://github.com/spring-projects/spring-amqp/blob/v3.2.12/spring-rabbit/src/main/java/org/springframework/amqp/rabbit/listener/BlockingQueueConsumer.java)

---
작성일: 2026-12-28 · 버전: 초안(v1) · 수정 이력: `2026-11-16-rabbitmq-dlq-operations-v3.md`를 세 편으로 나누고 사실관계를 고쳐 다시 씀
