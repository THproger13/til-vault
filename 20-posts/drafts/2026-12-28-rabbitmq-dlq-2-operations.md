---
title: "RabbitMQ DLQ 운영 설정: 재전달 한도, 보관 기간, 경보는 어떻게 정할까?"
status: draft
source_notes: ["[[DLQ]]", "[[DLX]]", "[[quorum 큐]]", "[[RabbitMQ ack 모드]]"]
post_format: short
post_type: 운영 설정형
created_at: 2026-12-28
published_at:
version_info: RabbitMQ 4.1, Spring AMQP 3.2, Spring Boot 3.5
---

> 발행 전 확인: ① "직접 해본 결과"가 비어 있음(`[직접 작성]`). ② 한도 4회와 보관 15일은 v3의 운영 구성에서 가져온 값이다. 공개해도 되는지, 이유가 맞는지 본다. ③ 정책 명령과 경보 규칙은 문서를 보고 쓴 것으로 실행해 보지 않았다.

# RabbitMQ DLQ 운영 설정: 재전달 한도, 보관 기간, 경보는 어떻게 정할까?

## 요약
- quorum 큐의 재전달 한도, 죽은 메시지의 라우팅 키, DLQ 보관 기간, 경보를 함께 정해야 DLQ가 제 역할을 한다.
- 나중에 바꿀 값은 코드의 큐 인자보다 RabbitMQ 정책으로 거는 편이 낫다. 큐 인자는 큐를 다시 만들지 않으면 바꿀 수 없다.
- 응답을 코드에서 직접 보내는 `MANUAL` 방식은 예외 경로에서 응답을 빠뜨리면 소비자가 멈춘다.

## 문제 상황: DLQ를 만들었는데 정할 것이 남았다
1편에서는 DLQ가 처리할 수 없는 메시지를 모아 두는 큐라는 것과, `order.queue`에서 `order.dlx`를 거쳐 `order.dlq`로 가는 구성을 살펴보았다. 하지만 큐를 만드는 것만으로는 운영에 쓰기 어렵다. 몇 번까지 다시 시도할지, 며칠 동안 보관할지, 쌓인 것을 누가 알아챌지가 정해지지 않았기 때문이다.

이 글에서는 같은 주문 예제에 이 값들을 하나씩 채워 보자.

## 1. 몇 번까지 다시 시도할까?
재전달 한도는 quorum 큐에만 있다. quorum 큐는 메시지를 여러 서버에 복제해서, 서버 한 대가 죽어도 잃지 않게 하는 큐다. RabbitMQ 4.0부터는 한도를 따로 정하지 않아도 기본값 20이 적용된다 ([Quorum Queues 4.0](https://www.rabbitmq.com/docs/4.0/quorum-queues)).

운영 구성에서는 이 값을 4로 줄였다. 처리하지 못하는 메시지가 덜 오가고, 그만큼 빨리 `order.dlq`로 넘어가기 때문이다. 다음은 이 값들을 반영한 선언이다.

> 예제 기준: RabbitMQ 4.1, Spring AMQP 3.2, Spring Boot 3.5

```java
@Bean
Queue orderQueue() {
    return QueueBuilder.durable("order.queue").quorum()  // ← quorum 큐
            .deliveryLimit(4)                    // ← 재전달 한도
            .deadLetterExchange("order.dlx")
            .deadLetterRoutingKey("order.dead")  // ← 죽은 메시지에 붙일 키
            .build();
}
@Bean
DirectExchange orderDlx() { return new DirectExchange("order.dlx"); }
@Bean
Queue orderDlq() {
    return QueueBuilder.durable("order.dlq").quorum()
            .ttl(15 * 24 * 60 * 60 * 1000)       // ← 보관 기간 15일(밀리초)
            .build();
}
@Bean
Binding dlqBinding() {
    return BindingBuilder.bind(orderDlq()).to(orderDlx()).with("order.dead"); // ← 위와 같은 키
}
```

`deliveryLimit(4)`가 재전달 한도다. 4번을 넘겨 되돌아온 주문은 `order.dlx`를 거쳐 `order.dlq`에 쌓인다.

**이때 RabbitMQ 버전을 꼭 확인해야 한다.** 4.3부터는 `basic.nack`로 되돌아온 횟수를 한도에 세지 않는다 ([Quorum Queues](https://www.rabbitmq.com/docs/quorum-queues)). Spring AMQP 3.2.12의 기본 리스너가 예외 때 보내는 응답이 바로 `basic.nack`다 ([소스](https://github.com/spring-projects/spring-amqp/blob/v3.2.12/spring-rabbit/src/main/java/org/springframework/amqp/rabbit/listener/BlockingQueueConsumer.java)). 4.3 이상으로 올리면 한도를 4로 적어 두었어도 예외 난 메시지가 계속 돌 수 있으므로, 1편에서처럼 `requeue=false`로 분명하게 거절해야 한다.

## 2. 죽은 메시지가 DLQ를 찾아가게 하려면?
1편과 달리 여기서는 DLX를 `DirectExchange`로 만들었다. direct 교환기는 메시지의 라우팅 키(목적지를 고를 때 쓰는 이름표)와 연결할 때 적은 키가 정확히 같은 큐에만 메시지를 넘긴다. DLX 하나를 여러 큐가 함께 쓰면서 DLQ를 나눌 때 알맞다.

대신 키를 맞춰야 한다. `deadLetterRoutingKey`를 지정하지 않으면 메시지가 처음 가지고 있던 키를 그대로 쓴다 ([DLX](https://www.rabbitmq.com/docs/4.1/dlx)). `order.created`라는 키로 들어온 주문이 그 키를 단 채 `order.dlx`에 도착하면, `order.dead`로 연결된 `order.dlq`와 맞지 않아 어느 큐에도 들어가지 못한다. 그래서 위 코드의 두 곳에 같은 `order.dead`를 적었다.

## 3. DLQ에는 며칠이나 보관할까?
DLQ는 보통 꺼내 가는 소비자가 없어서 계속 쌓인다. RabbitMQ는 디스크의 남은 공간이 한도 아래로 떨어지면 메시지를 보내는 쪽을 모두 막으므로 ([Disk Alarms](https://www.rabbitmq.com/docs/disk-alarms)), 쌓인 DLQ가 다른 큐까지 멈추게 할 수 있다.

그래서 원인을 확인할 시간으로 15일만 남겼다. `order.dlq`에는 DLX가 없으므로 15일이 지난 메시지는 그대로 버려진다. 보관 기간은 "며칠 안에 반드시 확인한다"는 약속과 함께 정해야 한다.

값을 늘릴 때 조심할 점이 하나 있다. `ttl()`은 `int`를 받는데 ([소스](https://github.com/spring-projects/spring-amqp/blob/v3.2.12/spring-amqp/src/main/java/org/springframework/amqp/core/QueueBuilder.java)), 30일을 밀리초로 바꾸면 2,592,000,000으로 `int`의 최댓값(약 21억)을 넘는다. `30 * 24 * 60 * 60 * 1000`이라고 적으면 컴파일은 되지만 음수가 된다.

## 4. 코드에 적을까, 정책으로 걸까?
위 선언의 약점은 값을 코드에 적었다는 것이다. 이미 있는 큐를 다른 인자로 다시 선언하면 RabbitMQ가 `PRECONDITION_FAILED` 오류를 낸다 ([Queues](https://www.rabbitmq.com/docs/queues)). 보관 기간을 15일에서 20일로 바꿔 배포하기만 해도 애플리케이션이 큐를 선언하다가 이 오류를 만난다.

그래서 공식 문서는 정책(policy)을 권한다 ([DLX](https://www.rabbitmq.com/docs/4.1/dlx)). 정책은 이름이 패턴에 맞는 큐에 설정을 적용하는 RabbitMQ 기능으로, 큐를 다시 만들지 않고 값을 바꿀 수 있다.

> 예제 기준: RabbitMQ 4.1의 `rabbitmqctl`

```bash
rabbitmqctl set_policy order-queue "^order\.queue$" \
  '{"dead-letter-exchange":"order.dlx","dead-letter-routing-key":"order.dead","delivery-limit":4}' --apply-to queues
rabbitmqctl set_policy order-dlq "^order\.dlq$" '{"message-ttl":1296000000}' --apply-to queues
```

`order-queue`와 `order-dlq`는 정책의 이름, 그다음은 적용할 큐 이름의 패턴, 중괄호 안은 설정이다. DLX는 큐 인자와 정책에 모두 있으면 큐 인자가 우선하므로, 정책을 쓰려면 코드에서 해당 줄을 빼야 한다. 다만 이미 만들어진 큐는 인자를 빼는 것도 "다른 인자로 다시 선언"하는 일이라 같은 오류가 난다. 기존 큐라면 메시지를 비우고 큐를 다시 만드는 작업이 필요하다.

## 5. MANUAL을 쓴다면 무엇을 조심해야 할까?
처리 결과를 다른 곳에 넘긴 것까지 확인한 뒤 ack하고 싶을 때가 있다. 이때는 Spring의 확인 방식을 `MANUAL`로 바꾸고, 리스너가 응답을 직접 보낸다.

> 예제 기준: RabbitMQ 4.1, Spring AMQP 3.2, Spring Boot 3.5

```java
// spring.rabbitmq.listener.simple.acknowledge-mode: manual
// spring.rabbitmq.listener.simple.prefetch: 1
@RabbitListener(queues = "order.queue")
public void handle(OrderMessage msg, Channel channel,
                   @Header(AmqpHeaders.DELIVERY_TAG) long tag) throws IOException {
    try {
        orderService.process(msg);
    } catch (Exception e) {
        channel.basicReject(tag, false);  // ← 실패: order.dlq로
        return;
    }
    channel.basicAck(tag, false);         // ← 성공
}
```

문제는 `catch`를 빠뜨렸을 때다. 기본값인 `AUTO`에서는 Spring이 대신 거절을 보냈지만, `MANUAL`에서는 일반 예외가 나도 아무 응답을 보내지 않는다 ([소스](https://github.com/spring-projects/spring-amqp/blob/v3.2.12/spring-rabbit/src/main/java/org/springframework/amqp/rabbit/listener/BlockingQueueConsumer.java)). 메시지는 처리 중인 상태로 붙잡힌다.

이때 `prefetch`가 문제를 키운다. `prefetch`는 응답하지 않은 메시지를 소비자가 몇 개까지 가질 수 있는지 정하는 값이다. 위처럼 1이면 붙잡힌 메시지 하나 때문에 그 소비자는 다음 주문을 받지 못한다. RabbitMQ 4.1은 기본으로 30분이 지나야 이 상태를 끊고 메시지를 큐로 되돌린다 ([Consumers 4.1](https://www.rabbitmq.com/docs/4.1/consumers)). 따라서 `MANUAL`에서는 예외 경로까지 모든 길에서 응답이 나가는지 확인해야 한다.

## 6. DLQ에 쌓인 것은 어떻게 알아챌까?
아무도 보지 않으면 보관 기간이 지나 버려지므로, DLQ에 메시지가 들어오면 바로 알려야 한다. RabbitMQ의 Prometheus 플러그인은 `/metrics`에서 기본으로 합계만 주기 때문에, 큐별 값은 `/metrics/detailed`에서 따로 받아야 한다 ([Prometheus](https://www.rabbitmq.com/docs/prometheus)).

> 예제 기준: RabbitMQ 4.1 `rabbitmq_prometheus` 플러그인, Prometheus

```yaml
# prometheus.yml — 큐별 값 수집
- job_name: rabbitmq-queues
  metrics_path: /metrics/detailed
  params: { family: [queue_coarse_metrics] }   # ← 큐별 메시지 수
  static_configs: [{ targets: ["rabbitmq:15692"] }]
```
```yaml
# 경보 규칙
- alert: OrderDlqNotEmpty
  expr: max(rabbitmq_detailed_queue_messages_ready{queue="order.dlq"}) > 0
  for: 1m                                      # ← 1분 넘게 이어질 때만
```

경보가 울리면 먼저 메시지의 `x-death` 헤더를 본다. 어느 큐에서 왜 죽었는지가 여기에 남는다 ([DLX](https://www.rabbitmq.com/docs/4.1/dlx)). 원인을 고치기 전에 원래 큐로 다시 넣으면 같은 메시지가 다시 돌아올 뿐이다.

다음은 지금까지 정한 값이 어디에 걸리는지 정리한 그림이다.

```mermaid
flowchart LR
  Q["order.queue<br/>재전달 한도 4"] -->|"한도 초과 · 거절<br/>키: order.dead"| X["order.dlx"] --> D[("order.dlq<br/>보관 15일")]
  D -->|"1분 넘게 0보다 많음"| A["경보"]
  D -->|"15일 지남"| T["버려짐"]
```

## 7. 트레이드오프: 이 값들의 대가는?
| 선택 | 얻는 것 | 잃는 것 |
|---|---|---|
| 한도를 4로 줄이기 | 문제 메시지를 빨리 떼어 낸다 | 잠깐의 장애에도 정상 메시지가 DLQ로 간다 |
| quorum 큐 | 서버 한 대가 죽어도 메시지가 남는다 | 서버가 한 대뿐이면 이 이점이 없다 ([Quorum Queues](https://www.rabbitmq.com/docs/quorum-queues)) |
| 보관 15일 | 디스크가 차는 것을 막는다 | 그 안에 확인하지 못하면 잃는다 |
| 정책으로 관리 | 큐를 다시 만들지 않고 바꾼다 | 설정이 코드 밖에 있어 따로 기록해야 한다 |
| `MANUAL` | 응답 시점을 직접 정한다 | 응답을 빠뜨리면 소비자가 멈춘다 |

한도를 줄이면 다시 시도하는 사이에 장애가 풀릴 여유도 줄어든다. 재전달은 간격을 두지 않고 바로 일어날 수 있어서, 몇 초짜리 장애에도 4번을 금방 써 버릴 수 있다. 이런 장애가 잦다면 한도를 늘리기보다 시간을 두고 다시 시도하는 구성을 따로 두는 편이 낫다.

## 직접 해본 결과
[직접 작성] 아래 중 확인한 것을 회사 정보 없이 적는다.
- `rabbitmqctl version`: 4.3 이상인지
- `rabbitmqctl list_queues name type messages policy`: DLX 정책이 없는 quorum 큐가 있는지
- 항상 실패하는 메시지를 하나 보냈을 때 몇 번 만에 `order.dlq`에 도착하는지

## 다음 단계
지금까지 재전달 한도, 라우팅 키, 보관 기간, 경보를 어떻게 정하는지 알아보았다. 여기까지는 메시지가 큐에 들어온 뒤의 이야기다. 다음 글에서는 메시지가 큐에 들어가기도 전에 사라지는 경우를 살펴보자.

## 참고 자료
- [RabbitMQ: Quorum Queues](https://www.rabbitmq.com/docs/quorum-queues) · [4.0](https://www.rabbitmq.com/docs/4.0/quorum-queues)
- [RabbitMQ 4.1: Dead Letter Exchanges](https://www.rabbitmq.com/docs/4.1/dlx) · [Consumers](https://www.rabbitmq.com/docs/4.1/consumers)
- [RabbitMQ: Queues](https://www.rabbitmq.com/docs/queues) · [Disk Alarms](https://www.rabbitmq.com/docs/disk-alarms) · [Time-To-Live](https://www.rabbitmq.com/docs/ttl) · [Prometheus](https://www.rabbitmq.com/docs/prometheus)
- [Spring AMQP 3.2.12 소스: BlockingQueueConsumer](https://github.com/spring-projects/spring-amqp/blob/v3.2.12/spring-rabbit/src/main/java/org/springframework/amqp/rabbit/listener/BlockingQueueConsumer.java) · [QueueBuilder](https://github.com/spring-projects/spring-amqp/blob/v3.2.12/spring-amqp/src/main/java/org/springframework/amqp/core/QueueBuilder.java)

---
작성일: 2026-12-28 · 버전: 초안(v1) · 수정 이력: `2026-11-16-rabbitmq-dlq-operations-v3.md`를 세 편으로 나누고 사실관계를 고쳐 다시 씀
