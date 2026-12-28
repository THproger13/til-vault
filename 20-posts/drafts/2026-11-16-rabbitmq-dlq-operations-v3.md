						---
title: RabbitMQ DLQ: DLQ가 있어도 메시지가 조용히 사라지는 경우와 막는 법 (Spring AMQP 무한 재전달·수동 ack 함정)
status: draft
superseded_by: "[[2026-12-28-rabbitmq-dlq-1-concept]]"
source_notes: ["[[메시지 큐]]", "[[DLQ]]"]
post_format: long
created_at: 2026-11-16
published_at:
version_info: RabbitMQ 4.1.8, Spring Boot 3.5.16 (Spring AMQP 3.2.12) — 실제 운영 환경 기준. 버전마다 다른 동작은 본문에 4.0·4.1 문서 기준을 따로 밝힘
---

> v3: `2026-11-16-rabbitmq-dlq-operations-rewrite.md`의 사실·코드·출처는 그대로 두고, 소제목과 문단 구성을 "메시지가 조용히 사라진다"는 한 줄기로 다시 정리했다. 중복 설명과 곁가지는 줄였다. 마음에 드는 쪽 하나만 남긴다.
> 발행 전 확인: "직접 해본 결과"가 비어 있음(`[직접 작성]`). `rabbitmqctl set_policy` 명령은 문서를 직접 열어 확인하지 못했으니 [DLX 문서](https://rabbitmq.com/docs/dlx)의 예시와 맞는지 본다. "문제 상황"의 첫 문단은 10월 23일 말로 복습 때 내 대답을 바탕으로 썼으니 실제 생각과 맞는지 본다.
> 보강 내용(실제 운영 구성 기준): quorum 재전달 한도 4, direct DLX와 dead-letter 라우팅 키, DLQ 보관 15일과 큐 인자 변경 불가, 수동 ack(`MANUAL`) 멈춤, publisher confirms와 mandatory, DLQ 경보. 수동 ack 멈춤은 Spring AMQP 3.2.12 소스와 RabbitMQ 4.1 문서를 따라간 결과이고 실제 브로커에서 재현하지는 않았다. 경보의 지표 이름 `rabbitmq_queue_messages_ready`는 실제 `/metrics/per-object` 출력에서 확인한다. 이 보강 내용은 아직 답 노트([[DLQ]] 등)에는 없다.

# RabbitMQ DLQ: DLQ가 있어도 메시지가 조용히 사라지는 경우와 막는 법

## 요약
- DLQ(Dead Letter Queue)는 별도 종류의 큐가 아니라, 처리되지 못한 메시지가 DLX(Dead Letter Exchange)를 거쳐 모이는 일반 큐다.
- DLX가 없거나 이름이 틀리면 메시지는 오류 없이 사라진다. DLX와 DLQ를 이을 라우팅 키가 안 맞아도 마찬가지다.
- 소비자가 죽었을 때 메시지를 지키는 것은 DLQ가 아니라 수동 ack다.
- Spring AMQP의 `@RabbitListener`는 기본 설정이면 예외 난 메시지를 무한히 재전달한다. 수동 ack로 바꾸면 이번에는 예외 경로에서 응답을 빠뜨린 소비자가 최대 30분 멈출 수 있다.
- 생산자 쪽에서도 받아 줄 큐가 없는 메시지는 조용히 버려진다. publisher confirm만으로는 알 수 없고 mandatory까지 켜야 한다.

## 문제 상황: DLQ가 있어도 소비자가 죽으면 메시지는 못 지킨다
DLQ를 처음 접했을 때는 "처리가 안 된 메시지가 모이는 큐" 정도로만 알았다. 그래서 소비자(메시지를 받아 처리하는 애플리케이션)가 처리 도중 죽어도 DLQ가 메시지를 지켜 줄 것이라고 생각했다. 공식 문서를 따라가 보니 틀린 생각이었다. 소비자가 죽었을 때 메시지를 지키는 것은 ack(소비자가 "처리를 끝냈다"고 알리는 확인 응답)이고, DLQ는 전혀 다른 경우에 쓰이는 장치였다.

그렇다면 메시지는 정확히 언제 DLQ로 가고, 설정을 잘못하면 운영에서 어떤 일이 생길까? 이 글은 이 두 가지를 RabbitMQ 기준으로 알아본다. 예시는 주문 메시지 하나로 통일한다. 주문이 쌓이는 큐는 `order.queue`, 처리하지 못한 메시지를 받는 교환기는 `order.dlx`, 최종적으로 모이는 큐는 `order.dlq`다.

## 원리

### 1. 계속 돌리자니 낭비, 버리자니 유실
먼저 등장인물을 짚자. 메시지를 보내는 쪽이 생산자(Producer), 받아서 처리하는 쪽이 소비자(Consumer), 그 사이에서 메시지를 보관하고 전달하는 서버가 브로커(Broker)다. 이 글에서는 RabbitMQ가 브로커다. 생산자는 큐에 직접 넣지 않고 교환기(Exchange)에 보낸다. 교환기는 메시지의 라우팅 키(routing key)와 바인딩(binding, 교환기와 큐의 연결)을 보고 어느 큐로 보낼지 정하는 분배기다. 큐(Queue)는 메시지를 먼저 들어온 순서대로 소비자에게 전달하는 저장소다 ([RabbitMQ: Queues](https://www.rabbitmq.com/docs/queues)). 우리 예시에서는 주문 서비스가 생산자이고, `order.queue`에서 주문을 꺼내 처리하는 리스너가 소비자다.

대부분의 메시지는 처리되면 끝나지만, 소비자가 몇 번을 받아도 실패하는 메시지(예: 데이터 형식이 잘못된 주문)가 섞이면 문제가 된다. 큐가 할 수 있는 일은 원래 두 가지뿐이다.

- **다시 넣기:** 어차피 또 실패하므로 큐와 소비자 사이를 오가며 네트워크와 CPU만 쓴다.
- **버리기:** 무엇이 왜 실패했는지 확인할 방법이 사라진다 ([RabbitMQ: Consumer Acknowledgements](https://www.rabbitmq.com/docs/confirms)).

그래서 원래 큐에서는 빼내되 버리지는 않고 따로 모아 두는 세 번째 선택지가 필요해졌고, 그 역할을 하는 것이 DLQ다.

### 2. DLQ는 DLX에 묶어 둔 일반 큐다
DLQ는 다른 큐와 똑같은 일반 큐이고, 달라지는 것은 메시지가 들어오는 경로뿐이다. 큐에는 DLX라는 교환기를 지정해 둘 수 있다. 그러면 그 큐에서 더 이상 정상 처리될 수 없게 된 메시지(dead letter)가 버려지는 대신 DLX로 보내지고, DLX에 묶인 큐가 받는다 ([RabbitMQ: Dead Letter Exchanges](https://rabbitmq.com/docs/dlx)). 그 마지막 큐가 DLQ다. 죽은 메시지에는 `x-death` 헤더가 붙어서 어느 큐에서 왜 죽었는지가 남으므로, DLQ에 쌓인 메시지는 이 헤더부터 본다.

다음은 주문 예시의 큐 두 개와 교환기 하나를 선언한 Spring 설정이다.

> 예제 기준: Spring AMQP 3.2(`QueueBuilder`), RabbitMQ 4.1, Spring Boot 3.5

```java
@Bean
Queue orderQueue() {                          // 원래 큐
    return QueueBuilder.durable("order.queue")  // durable: 브로커가 재시작해도 큐가 남는다
            .deadLetterExchange("order.dlx")  // ← 이 큐에서 죽은 메시지를 보낼 곳(DLX)을 지정
            .build();
}
@Bean
FanoutExchange orderDlx() {                   // ← DLX: 이름만 그렇게 부를 뿐 평범한 교환기
    return new FanoutExchange("order.dlx");
}
@Bean
Queue orderDlq() {                            // ← DLQ: 역시 평범한 큐
    return QueueBuilder.durable("order.dlq").build();
}
@Bean
Binding dlqBinding() {                        // ← DLX에 DLQ를 묶어야 메시지가 실제로 쌓인다
    return BindingBuilder.bind(orderDlq()).to(orderDlx());
}
```

DLQ와 관련된 설정은 `deadLetterExchange("order.dlx")` 한 줄뿐이다. 이 줄이 `order.queue`에게 "죽은 메시지는 `order.dlx`로 보내라"고 알려 주고, 나머지는 평범한 교환기와 큐를 만들어 묶은 것이다 ([Spring AMQP: QueueBuilder](https://docs.spring.io/spring-amqp/api/org/springframework/amqp/core/QueueBuilder.html)). 교환기를 `FanoutExchange`로 한 것은 받은 메시지를 묶인 모든 큐로 넘겨서 라우팅 키와 상관없이 `order.dlq`에 쌓이게 하려는 것이다. 마지막 바인딩을 빼먹으면 메시지가 `order.dlx`까지 와도 받아 줄 큐가 없어 사라진다.

### 3. 죽은 메시지가 되는 4가지 경우
RabbitMQ 문서 기준으로 메시지가 죽은 메시지가 되는 경우는 네 가지다.

| # | 경우 | 설명 |
|---|---|---|
| 1 | 소비자가 `requeue=false`로 거절 | nack·reject 응답에 "다시 넣지 말라"고 함께 알렸을 때 |
| 2 | 메시지 TTL 만료 | 메시지가 큐에 머물 수 있는 시간(Time-To-Live)이 지났을 때 |
| 3 | 큐 길이 한도 초과 | 큐에 정해 둔 최대 길이를 넘었을 때 |
| 4 | quorum 큐의 재전달 한도(delivery-limit) 초과 | 같은 메시지를 소비자에게 다시 전달한 횟수가 한도를 넘었을 때 |

1번의 응답은 세 가지다. 처리를 끝냈다는 ack, 처리하지 못했다는 nack(negative acknowledgement), nack와 뜻은 같지만 메시지 하나만 거절하는 reject다. nack와 reject에는 그 메시지를 큐에 다시 넣을지를 `requeue` 값으로 함께 알리는데, `false`일 때만 죽은 메시지가 된다 ([RabbitMQ: Consumer Acknowledgements](https://www.rabbitmq.com/docs/confirms)).

4번의 quorum 큐는 서버 한 대가 죽어도 메시지를 잃지 않도록 여러 서버에 복제해 두는 큐 종류다. 기본 종류인 classic 큐에는 재전달 한도가 없다. RabbitMQ 4.0부터는 quorum 큐의 재전달 한도 기본값이 20이라, 따로 설정하지 않아도 20번 넘게 재전달된 메시지는 죽은 메시지가 된다 ([RabbitMQ: Quorum Queues](https://www.rabbitmq.com/docs/4.0/quorum-queues)).

다음은 주문 예시의 흐름이다. 점선은 메시지가 DLQ로 가지 않는 두 경로다.

```mermaid
flowchart LR
  P["Producer<br/>주문 서비스"] --> X[Exchange] --> Q["Queue<br/>order.queue"]
  Q -->|전달| C["Consumer<br/>주문 리스너"]
  C -->|"nack/reject<br/>requeue=false"| DLX["Dead Letter Exchange<br/>order.dlx"]
  Q -->|"TTL 만료<br/>길이 한도 초과<br/>delivery-limit 초과"| DLX
  DLX --> DLQ[("DLQ<br/>order.dlq")]
  DLX -.->|DLX가 없으면| DROP[조용히 버려짐]
  C -.->|"ack 전에 연결 끊김<br/>(수동 ack)"| Q
```

### 4. 소비자 장애는 DLQ가 아니라 ack가 맡는다
위 네 가지 경우에 "소비자가 처리 도중 죽었을 때"는 없다. 이 경우를 책임지는 것은 ack를 언제 보내느냐, 즉 ack 방식이다. 자동 ack는 브로커가 메시지를 보내자마자 성공으로 처리하므로, 소비자가 받은 직후에 죽으면 메시지가 사라지고 DLQ로도 가지 않는다. 수동 ack에서는 소비자가 ack를 보내기 전에 연결이 끊기면 브로커가 메시지를 큐로 되돌려 다시 전달한다 ([RabbitMQ: Consumer Acknowledgements](https://www.rabbitmq.com/docs/confirms)). 소비자 장애에 대비하려면 DLQ가 아니라 수동 ack를 써야 한다. 위 그림에서 Consumer에서 Queue로 돌아가는 점선이 이 경로다.

## 설정 실수 하나로 메시지가 오류 없이 사라진다
DLQ를 잘못 쓰면 대부분 오류 없이 조용히 문제가 생긴다. 공식 문서도 DLX가 없을 때를 분명히 적어 두었다.
> "If it is missing then, the messages are silently dropped." ([RabbitMQ: Dead Letter Exchanges](https://rabbitmq.com/docs/dlx))

| 상황 | 무슨 일이 생기나 | 출처 |
|---|---|---|
| DLX 이름 오타, DLX 삭제 | 죽은 메시지가 오류 없이 사라진다 | [DLX](https://rabbitmq.com/docs/dlx) |
| DLX 없이 `requeue=false`로 거절 | 메시지가 그대로 버려진다 | [Confirms](https://www.rabbitmq.com/docs/confirms) |
| 처리 못 하는 메시지를 `requeue=true`로 계속 돌려보냄 | 큐와 소비자 사이를 무한히 오가며 네트워크와 CPU를 쓴다 | [Confirms](https://www.rabbitmq.com/docs/confirms) |
| RabbitMQ 4.0으로 올렸는데 quorum 큐에 DLX가 없음 | 재전달 20회를 넘은 메시지가 삭제된다. 버전만 올려도 생기므로 모든 quorum 큐에 dead-letter 설정을 해 두기를 권장한다 | [Quorum Queues](https://www.rabbitmq.com/docs/4.0/quorum-queues) |
| 클러스터(서버 여러 대)에서 기본 방식으로 DLX에 보냄 | DLQ에 잘 도착했는지 확인하는 절차가 없어 유실될 수 있다. quorum 큐의 at-least-once dead-lettering(DLQ 도착이 확인될 때까지 원래 큐에서 지우지 않는 기능)을 살펴본다 | [DLX](https://rabbitmq.com/docs/dlx) |
| DLX가 다시 원래 큐로 돌아오는 순환 구성 | 순환 중 거절이 한 번도 없으면 RabbitMQ가 순환을 감지하고 메시지를 버린다 | [DLX](https://rabbitmq.com/docs/dlx) |

## 함정 ① Spring 기본값은 무한 재전달이다
위 표의 세 번째 시나리오는 남의 이야기가 아니다. `@RabbitListener`를 아무 설정 없이 쓰면 이것이 기본 동작이다.

> 예제 기준: Spring AMQP 3.2(`@RabbitListener`), RabbitMQ 4.1, Spring Boot 3.5

```java
// application.yml — 예외 난 메시지를 큐로 되돌리지 않음 (DLX가 있으면 DLQ로, 없으면 버려짐)
// spring.rabbitmq.listener.simple.default-requeue-rejected: false

@RabbitListener(queues = "order.queue")  // ← ack 모드 기본값 AUTO: 정상 종료면 ack, 예외면 nack
public void handle(OrderMessage msg) {
    if (!msg.isValid()) {
        // ← 이 메시지만 requeue 없이 거절 → DLX가 있으면 DLQ, 없으면 버려짐
        throw new AmqpRejectAndDontRequeueException("검증 실패: " + msg.id());
    }
    orderService.process(msg);  // ← 일반 예외가 나면 기본값(requeue=true)이라 큐로 돌아가 다시 전달
}
```

검증에 실패한 주문은 `AmqpRejectAndDontRequeueException` 때문에 requeue 없이 거절되고, `order.queue`에 `order.dlx`가 지정되어 있으므로 `order.dlq`에 쌓인다. 나중에 `order.dlq`를 열면 어떤 주문이 왜 실패했는지 확인할 수 있다.

헷갈리기 쉬운 것이 `AUTO`라는 이름이다. Spring의 `AUTO`는 RabbitMQ의 자동 ack가 아니다. 리스너 컨테이너가 메서드 정상 종료면 ack를, 예외면 nack를 대신 보내 주는 방식이고, RabbitMQ의 자동 ack에 해당하는 것은 Spring의 `NONE`이다.
> "Do not confuse with RabbitMQ autoAck which is represented by NONE here." ([Spring AMQP: AcknowledgeMode](https://docs.spring.io/spring-amqp/api/org/springframework/amqp/core/AcknowledgeMode.html))

문제는 예외가 났을 때 다시 넣을지 정하는 `defaultRequeueRejected`의 기본값이 `true`라는 점이다 ([Spring AMQP 3.2: Container Attributes](https://docs.spring.io/spring-amqp/reference/3.2/amqp/containerAttributes.html)). 데이터가 잘못돼 몇 번을 받아도 실패하는 메시지는 큐와 리스너 사이를 끝없이 오간다.

막는 방법은 두 가지다. 설정에서 `default-requeue-rejected`를 `false`로 바꾸거나, 위 코드처럼 다시 받을 필요가 없는 메시지에만 `AmqpRejectAndDontRequeueException`을 던진다 ([Spring Boot: AMQP](https://docs.spring.io/spring-boot/reference/messaging/amqp.html)). 어느 쪽이든 `requeue=false`로 거절되므로 DLX가 있으면 DLQ로 가고 없으면 버려진다 ([Spring AMQP 3.2: Exception Handling](https://docs.spring.io/spring-amqp/reference/3.2/amqp/exception-handling.html)). 이 설정은 DLX 설정과 짝으로 해야 의미가 있다.

## 운영 선언: quorum 큐, 재전달 4회, direct DLX, 보관 15일
지금까지는 classic 큐와 fanout 교환기로 설명했다. 실제 운영하는 서비스(RabbitMQ 4.1.8, Spring Boot 3.5.16)는 세 가지가 다르다. 원래 큐를 quorum 큐로 만들고 재전달 한도를 기본값 20 대신 4로 잡았고, DLX를 direct 교환기로 만들면서 죽은 메시지의 라우팅 키를 따로 정했고, DLQ에 보관 기간을 걸었다.

> 예제 기준: Spring AMQP 3.2(`QueueBuilder`), RabbitMQ 4.1, Spring Boot 3.5

```java
@Bean
Queue orderQueue() {
    return QueueBuilder.durable("order.queue")
            .quorum()                              // ← quorum 큐로 선언
            .withArgument("x-delivery-limit", 4)   // ← 재전달 한도(delivery-limit): 기본 20 대신 4
            .deadLetterExchange("order.dlx")       // ← DLX
            .deadLetterRoutingKey("order.dead")    // ← dead-letter 라우팅 키: 죽은 메시지에 새로 붙일 키
            .build();
}
@Bean
DirectExchange orderDlx() { return new DirectExchange("order.dlx"); } // ← 키가 정확히 같은 큐에만 넘기는 교환기
@Bean
Queue orderDlq() {
    return QueueBuilder.durable("order.dlq").quorum()
            .ttl(15 * 24 * 60 * 60 * 1000)       // ← DLQ 보관 기간 15일(밀리초). 지나면 버려진다
            .build();
}
@Bean
Binding dlqBinding() {
    return BindingBuilder.bind(orderDlq()).to(orderDlx()).with("order.dead"); // ← 같은 키로 묶는다
}
```

**재전달 한도.** `withArgument("x-delivery-limit", 4)`는 quorum 큐에만 적용되므로 `quorum()`과 짝으로 쓴다 ([Spring AMQP: QueueBuilder](https://docs.spring.io/spring-amqp/api/org/springframework/amqp/core/QueueBuilder.html)). 한도를 작게 잡으면 처리하지 못하는 주문이 그만큼 덜 오가고 더 빨리 `order.dlq`로 넘어간다 ([RabbitMQ: Quorum Queues](https://www.rabbitmq.com/docs/4.0/quorum-queues)). `QueueBuilder`의 `deliveryLimit(4)`도 안에서 같은 인자를 넣을 뿐이다 ([Spring AMQP 3.2.12 소스: QueueBuilder](https://github.com/spring-projects/spring-amqp/blob/v3.2.12/spring-amqp/src/main/java/org/springframework/amqp/core/QueueBuilder.java)).

**dead-letter 라우팅 키.** direct 교환기는 라우팅 키와 바인딩 키가 정확히 같은 큐에만 메시지를 넘긴다. RabbitMQ는 큐에 dead-letter 라우팅 키(`x-dead-letter-routing-key`)가 있으면 그 키를 쓰고, 없으면 메시지가 처음 발행될 때의 키를 그대로 쓴다 ([RabbitMQ: Dead Letter Exchanges](https://rabbitmq.com/docs/dlx)). 주문 서비스가 `order.created`로 보낸 메시지가 죽었는데 `deadLetterRoutingKey`를 빼먹었다면, 메시지는 `order.created`를 단 채 `order.dlx`에 도착한다. `order.dlq`는 `order.dead`로 묶여 있으니 받아 줄 큐가 없고, 바인딩 누락과 똑같이 오류 없이 사라진다. `deadLetterRoutingKey`와 바인딩의 `with(...)`에 같은 키를 넣었는지 꼭 맞춰 본다.

**DLQ 보관 기간.** DLQ는 보통 꺼내 가는 소비자가 없어 계속 쌓인다. 디스크 남은 공간이 한도(`disk_free_limit`, 기본 50MB) 아래로 떨어지면 RabbitMQ가 모든 생산자를 막으므로 ([RabbitMQ: Disk Alarms](https://www.rabbitmq.com/docs/disk-alarms)), 원인을 확인할 15일만 남기고 지워지게 했다. `order.dlq`에는 DLX가 없으므로 만료된 메시지는 그냥 버려진다 ([RabbitMQ: TTL](https://www.rabbitmq.com/docs/ttl)).

**큐 인자 대신 정책으로.** 이 선언의 약점은 값을 큐 인자로 건 것이다. 이미 있는 큐를 다른 인자로 다시 선언하면 브로커가 `PRECONDITION_FAILED`(406) 오류를 낸다 ([RabbitMQ: Queues](https://www.rabbitmq.com/docs/queues)). 운영 중에 DLQ 보관 기간을 15일에서 30일로 바꾸고 코드만 배포하면, 애플리케이션이 `order.dlq`를 다시 선언하는 순간 이 오류가 난다. 문서도 큐 인자보다 정책(policy, 큐 이름 패턴에 맞는 큐들에 브로커가 설정을 일괄 적용하는 기능) 지정을 권장한다. 둘 다 있으면 큐 인자가 우선한다. 나중에 바꿀 가능성이 있는 값(재전달 한도, TTL, DLX)은 처음부터 정책으로 거는 편이 낫다. 다음은 DLX를 정책으로 지정하는 명령이다.

> 예제 기준: RabbitMQ 4.1의 `rabbitmqctl`

```bash
# 이름이 order.queue인 큐에 "죽은 메시지는 order.dlx로" 정책을 건다
rabbitmqctl set_policy order-dlx "^order\.queue$" '{"dead-letter-exchange":"order.dlx"}' --apply-to queues
```

`order-dlx`는 정책 이름, 그 뒤의 정규식은 적용할 큐 이름, 중괄호 안이 실제 설정이다. 정책으로 걸면 코드에서 `deadLetterExchange` 줄을 뺀다.

## 함정 ② 수동 ack는 예외 경로에서 소비자를 멈춘다
운영에서는 `AUTO` 대신 수동 ack(Spring의 `MANUAL`)를 쓴다. 리스너 코드가 직접 `basicAck`(처리 완료)나 `basicReject`(거절)를 불러야 하는 방식이다 ([Spring AMQP 3.2: Container Attributes](https://docs.spring.io/spring-amqp/reference/3.2/amqp/containerAttributes.html)). 처리 결과를 다음 단계로 넘긴 것이 확실해진 뒤에 ack하는 것처럼, 응답 시점을 코드가 정할 수 있기 때문이다. 리스너는 메시지를 받은 `Channel`과, `@Header`로 꺼낸 delivery tag(채널 안에서 메시지를 가리키는 번호)를 인자로 받을 수 있다 ([Spring AMQP 3.2: Annotated Endpoint Method Signature](https://docs.spring.io/spring-amqp/reference/3.2/amqp/receiving-messages/async-annotation-driven/enable-signature.html)).

> 예제 기준: Spring AMQP 3.2(`@RabbitListener`, `Channel`), RabbitMQ 4.1, Spring Boot 3.5

```java
// application.yml
// spring.rabbitmq.listener.simple.acknowledge-mode: manual  ← 수동 ack
// spring.rabbitmq.listener.simple.prefetch: 1               ← ack 안 된 메시지는 소비자당 1개까지만

@RabbitListener(queues = "order.queue")
public void handle(OrderMessage msg, Channel channel,
                   @Header(AmqpHeaders.DELIVERY_TAG) long tag) throws IOException {
    try {
        orderService.process(msg);
        channel.basicAck(tag, false);     // ← 처리 끝: ack
    } catch (Exception e) {
        channel.basicReject(tag, false);  // ← requeue=false로 거절 → order.dlx → order.dlq
    }                                     //   이 catch가 없으면 예외 때 아무 응답도 가지 않는다
}
```

정상 처리된 주문은 `basicAck`로 끝나고, 예외가 난 주문은 `basicReject(tag, false)`로 거절되어 `order.dlq`에 쌓인다. 문제는 이 `catch`를 빠뜨렸을 때다.

1. **응답이 아무도 가지 않는다.** `AUTO`에서는 예외 시 컨테이너가 대신 거절을 보냈지만, `MANUAL`에서는 특정 거절 예외가 아니면 nack나 reject를 보내지 않는다. Spring AMQP 3.2.12 소스의 `BlockingQueueConsumer.rollbackOnExceptionIfNecessary`에 그 조건이 있다 ([Spring AMQP 3.2.12 소스](https://github.com/spring-projects/spring-amqp/blob/v3.2.12/spring-rabbit/src/main/java/org/springframework/amqp/rabbit/listener/BlockingQueueConsumer.java)). 메시지는 ack도 거절도 안 된 상태(unacked)로 소비자에게 붙잡힌다.
2. **prefetch 때문에 소비자가 멈춘다.** prefetch는 ack 없이 소비자에게 보내 둘 수 있는 메시지 수의 상한이고, 닿으면 RabbitMQ는 하나라도 ack될 때까지 메시지를 더 보내지 않는다 ([RabbitMQ: Consumer Acknowledgements](https://www.rabbitmq.com/docs/confirms)). Spring 기본값은 250인데 ([Container Attributes](https://docs.spring.io/spring-amqp/reference/3.2/amqp/containerAttributes.html)), 위 설정처럼 1이면 응답 못 받은 메시지 하나가 소비자를 통째로 세운다.
3. **30분 뒤에야 풀린다.** consumer timeout(ack 없이 메시지를 붙잡을 수 있는 최대 시간)의 4.1 기본값은 30분이고, 지나면 브로커가 채널을 `PRECONDITION_FAILED`로 닫으면서 붙잡힌 메시지를 큐로 되돌린다 ([RabbitMQ 4.1: Consumers](https://www.rabbitmq.com/docs/4.1/consumers)). 예외 한 번에 그 소비자가 최대 30분 일을 못 하고, 같은 예외가 소비자 수만큼 겹치면 큐 전체가 멈춘다.

되돌아간 메시지가 quorum 큐의 재전달 횟수에 들어가는지는 버전마다 다르다. 최신(4.3) 문서는 `basic.reject`와 연결 끊김은 세고 `basic.nack`와 consumer timeout은 세지 않는다고 적었고 ([RabbitMQ: Quorum Queues](https://www.rabbitmq.com/docs/quorum-queues)), 4.1 문서에는 이 구분이 없다 ([4.1](https://www.rabbitmq.com/docs/4.1/quorum-queues)). 세지 않는 버전이면 멈췄다 풀리기를 반복하면서도 DLQ로 가지 않을 수 있다.

따라서 수동 ack에서는 예외 경로까지 모든 길에서 `basicAck`나 `basicReject` 중 하나가 반드시 불리게 한다.

## 함정 ③ 생산자 쪽에서도 메시지는 조용히 사라진다
메시지는 큐에 들어가기도 전에 사라질 수 있다. 교환기가 넘겨줄 큐를 하나도 찾지 못하면(unroutable 메시지) RabbitMQ는 기본적으로 그 메시지를 버린다 ([RabbitMQ: Publishers](https://www.rabbitmq.com/docs/publishers)). 바인딩 키를 잘못 적었거나 큐가 아직 없을 때, 생산자는 이 사실을 모른 채 지나간다.

알아내려면 두 장치를 함께 켜야 한다.

- **publisher confirms:** 브로커가 메시지를 안전하게 받았는지를 생산자에게 ack나 nack로 알려 주는 확인 응답.
- **mandatory 플래그:** 켜 두면 받아 줄 큐가 없는 메시지를 버리지 않고 생산자에게 돌려준다(return).

둘 중 하나로는 부족하다. RabbitMQ가 unroutable 메시지에도 "어느 큐로도 갈 수 없다는 것을 확인했다"는 뜻으로 confirm ack를 보내기 때문이다. mandatory를 켜면 돌려주는 응답이 이 ack보다 먼저 도착한다 ([RabbitMQ: Consumer Acknowledgements and Publisher Confirms](https://www.rabbitmq.com/docs/confirms)). ack만 보고 성공 처리하면 버려진 메시지도 성공으로 보인다.

> 예제 기준: Spring AMQP 3.2(`RabbitTemplate`, `CorrelationData`), RabbitMQ 4.1, Spring Boot 3.5

```java
// application.yml
// spring.rabbitmq.publisher-confirm-type: correlated  ← publisher confirms를 메시지별로 받기
// spring.rabbitmq.publisher-returns: true             ← 돌려받은 메시지를 받을 수 있게
// spring.rabbitmq.template.mandatory: true            ← mandatory 플래그 켜기

CorrelationData cd = new CorrelationData(msg.id());  // 이 메시지의 확인 응답을 받을 객체
rabbitTemplate.convertAndSend("order.exchange", "order.created", msg, cd);
CorrelationData.Confirm confirm = cd.getFuture().get(10, TimeUnit.SECONDS);
if (!confirm.isAck()) throw new IllegalStateException("브로커가 받지 못함");      // ← nack
if (cd.getReturned() != null) throw new IllegalStateException("받아 줄 큐 없음"); // ← ack가 와도 돌려받았으면 실패
```

confirms는 `publisher-confirm-type: correlated`, mandatory는 `template.mandatory: true`가 켠다 ([Spring AMQP 3.2: RabbitTemplate](https://docs.spring.io/spring-amqp/reference/3.2/amqp/template.html)). 바인딩이 틀려 갈 곳이 없으면 돌려받은 메시지가 `cd`에 먼저 담긴 뒤 ack가 오므로 마지막 `if`에 걸린다. Spring은 ack를 알리기 전에 돌려받은 메시지를 먼저 채워 두는 것을 보장하므로 이 순서로 검사하면 된다.

수동 ack 리스너가 처리 결과를 다른 큐로 보낸다면, 결과 메시지가 확인되고 돌려받지도 않았을 때만 원래 주문을 ack한다. 돌려받았다면 원래 주문을 `basicReject(tag, false)`로 거절해 `order.dlq`에 남긴다. 확인 응답을 기다리다 시간이 지나 나는 예외도 `catch`에서 거절로 이어지게 한다.

## 경보: DLQ에 메시지가 쌓이면 바로 알기
DLX와 DLQ를 제대로 만들어도 아무도 `order.dlq`를 보지 않으면 메시지가 사라지는 것과 크게 다르지 않다. 보관 기간 15일 안에 알아채야 하므로, DLQ에 메시지가 하나라도 들어오면 경보가 울리게 했다. RabbitMQ의 Prometheus 플러그인(기본 15692 포트)은 `/metrics`에서 큐 전체를 합친 값만 주므로, 큐별 값은 `/metrics/per-object`를 따로 수집해야 한다 ([RabbitMQ: Prometheus](https://www.rabbitmq.com/docs/prometheus)). 다음은 `order.dlq`에 꺼내 가길 기다리는 메시지가 1분 넘게 0보다 많으면 울리는 경보 규칙이다.

> 예제 기준: RabbitMQ 4.1 `rabbitmq_prometheus` 플러그인, Prometheus 경보 규칙 · 지표 이름은 `/metrics/per-object` 출력에서 확인 필요

```yaml
- alert: OrderDlqNotEmpty
  expr: max(rabbitmq_queue_messages_ready{queue="order.dlq"}) > 0  # ← DLQ에서 꺼내 가길 기다리는 메시지 수
  for: 1m                                                           # ← 1분 넘게 이어질 때만 울림
```

경보가 울렸을 때의 원칙은 세 가지다.

- DLQ를 통째로 비우거나(purge) 메시지를 아무렇게나 원래 큐로 다시 보내지 않는다.
- 먼저 `x-death` 헤더로 어느 큐에서 왜 죽었는지 보고, 같은 시간대 애플리케이션 로그에서 발행·처리 실패 기록을 찾는다.
- 원인과 재처리 방법이 정해진 뒤에만 관리 화면이나 정해진 도구로 처리한다. 그렇지 않은 메시지는 보관 기간이 지나 만료되게 둔다.

원인을 고치기 전에 다시 넣으면 같은 메시지가 다시 DLQ로 돌아올 뿐이기 때문이다.

## 직접 해본 결과
[직접 작성] 아래를 내 환경에서 실행해 보고 결과를 회사 정보 없이 적는다.

> 예제 기준: RabbitMQ 4.1의 `rabbitmqctl`

`rabbitmqctl`은 RabbitMQ 서버(노드)를 관리하는 명령줄 도구이고, `list_queues` 뒤에 붙는 단어들은 옵션이 아니라 보여 줄 열 이름이다 ([rabbitmqctl(8)](https://www.rabbitmq.com/docs/man/rabbitmqctl.8)).
- `rabbitmqctl version`: 4.0 이상인지 (이상이면 quorum 큐 재전달 한도 20이 적용된다)
- `rabbitmqctl list_policies`: `dead-letter-exchange`를 지정한 정책이 있는지
- `rabbitmqctl list_queues name type messages policy`: quorum 큐인데 DLX 정책이 없는 큐가 있는지 (열은 차례로 큐 이름, 큐 종류, 쌓인 메시지 수, 적용된 정책)
- Spring 설정에 `default-requeue-rejected`와 `acknowledge-mode`를 따로 지정했는지 (안 했으면 AUTO에 requeue=true)
- `rabbitmqctl list_queues name messages_ready messages_unacknowledged consumers`: 수동 ack 소비자가 멈춰 있지 않은지 (열은 차례로 큐 이름, 꺼내 가길 기다리는 메시지 수, ack를 기다리는 메시지 수, 소비자 수. ack를 기다리는 수가 소비자 수 × prefetch에 붙은 채 오래 줄지 않으면 의심한다)
- Spring 설정에 `publisher-confirm-type`, `publisher-returns`, `template.mandatory`가 켜져 있는지
- 받아 줄 큐가 없는 라우팅 키로 한 건을 일부러 보내 보고, confirm ack와 돌려받은 메시지가 둘 다 오는지
- direct DLX라면 큐의 dead-letter 라우팅 키와 DLQ 바인딩 키가 같은지 (`rabbitmqctl list_bindings`로 바인딩 키를 본다)

## 체크리스트
- DLQ는 소비자 장애 대비책이 아니다. 그 역할은 수동 ack가 한다.
- DLX를 만든 뒤에는 메시지가 실제로 DLQ에 쌓이는지 한 번 확인한다. 이름이 틀려도 오류가 나지 않는다.
- direct DLX를 쓰면 dead-letter 라우팅 키와 DLQ 바인딩 키를 같게 맞춘다.
- ① Spring의 `default-requeue-rejected`는 DLX 설정과 함께 바꾼다.
- ② 수동 ack(`MANUAL`)에서는 예외 경로까지 ack나 reject를 직접 보낸다. 빠뜨리면 소비자가 consumer timeout(4.1 기본 30분)까지 멈춘다.
- ③ publisher confirms의 ack만 보고 성공으로 치지 않는다. mandatory로 돌려받은 메시지도 본다.
- 나중에 바꿀 값(재전달 한도, TTL, DLX)은 큐 인자 대신 정책으로 건다.
- DLQ에도 보관 기간과 경보를 둔다. 아무도 보지 않는 DLQ는 디스크만 차지한다.

## 마무리
DLQ의 구조 자체는 단순하다. DLX를 거쳐 메시지가 모이는 일반 큐일 뿐이다. 다만 DLX가 없거나 이름·라우팅 키가 틀렸을 때, 수동 ack 응답을 빠뜨렸을 때, 생산자 쪽에서 받아 줄 큐가 없을 때는 오류 하나 없이 메시지가 사라지거나 소비자가 멈춘다. DLQ를 만든 뒤에는 실제로 메시지가 쌓이는지 꼭 확인하자.

## 참고 자료
- [RabbitMQ: Queues](https://www.rabbitmq.com/docs/queues)
- [RabbitMQ: Dead Letter Exchanges](https://rabbitmq.com/docs/dlx)
- [RabbitMQ: Consumer Acknowledgements](https://www.rabbitmq.com/docs/confirms)
- [RabbitMQ: Quorum Queues (4.0)](https://www.rabbitmq.com/docs/4.0/quorum-queues) · [4.1](https://www.rabbitmq.com/docs/4.1/quorum-queues) · [최신(4.3 이후 재전달 횟수 기준)](https://www.rabbitmq.com/docs/quorum-queues)
- [RabbitMQ 4.1: Consumers (consumer timeout)](https://www.rabbitmq.com/docs/4.1/consumers)
- [RabbitMQ: Publishers](https://www.rabbitmq.com/docs/publishers)
- [RabbitMQ: Time-To-Live and Expiration](https://www.rabbitmq.com/docs/ttl)
- [RabbitMQ: Disk Alarms](https://www.rabbitmq.com/docs/disk-alarms)
- [RabbitMQ: Prometheus](https://www.rabbitmq.com/docs/prometheus)
- [Spring AMQP: QueueBuilder](https://docs.spring.io/spring-amqp/api/org/springframework/amqp/core/QueueBuilder.html)
- [rabbitmqctl(8)](https://www.rabbitmq.com/docs/man/rabbitmqctl.8)
- [Spring AMQP: AcknowledgeMode](https://docs.spring.io/spring-amqp/api/org/springframework/amqp/core/AcknowledgeMode.html) · [Container Attributes (3.2)](https://docs.spring.io/spring-amqp/reference/3.2/amqp/containerAttributes.html) · [Exception Handling (3.2)](https://docs.spring.io/spring-amqp/reference/3.2/amqp/exception-handling.html)
- [Spring AMQP 3.2: Annotated Endpoint Method Signature](https://docs.spring.io/spring-amqp/reference/3.2/amqp/receiving-messages/async-annotation-driven/enable-signature.html) · [RabbitTemplate (Correlated Publisher Confirms and Returns)](https://docs.spring.io/spring-amqp/reference/3.2/amqp/template.html)
- [Spring AMQP 3.2.12 소스: BlockingQueueConsumer](https://github.com/spring-projects/spring-amqp/blob/v3.2.12/spring-rabbit/src/main/java/org/springframework/amqp/rabbit/listener/BlockingQueueConsumer.java) · [QueueBuilder](https://github.com/spring-projects/spring-amqp/blob/v3.2.12/spring-amqp/src/main/java/org/springframework/amqp/core/QueueBuilder.java)
- [Spring Boot: AMQP](https://docs.spring.io/spring-boot/reference/messaging/amqp.html)

---
작성일: 2026-11-16 · 버전: 초안(v3) · 수정 이력: 2026-11-16 rewrite본을 소제목·문단 구성 중심으로 다시 정리(중복 설명·곁가지 축소, 사실·코드·출처 유지)
