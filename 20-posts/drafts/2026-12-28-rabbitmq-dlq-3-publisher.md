---
title: "RabbitMQ에 보낸 메시지가 큐에 없다면? publisher confirms와 mandatory"
status: draft
source_notes: ["[[publisher confirms]]", "[[DLQ]]"]
post_format: short
post_type: 문제 해결형
created_at: 2026-12-28
published_at:
version_info: RabbitMQ 4.1, Spring AMQP 3.2, Spring Boot 3.5
---

> 발행 전 확인: ① "직접 해본 결과"가 비어 있음(`[직접 작성]`). ② 직접 겪은 상황 기록이 없어 "문제 상황"은 독자가 가질 의문으로 시작했다. 실제 경험이 있으면 바꾼다. ③ 예제는 문서와 소스를 보고 쓴 것으로 실행해 보지 않았다.

# RabbitMQ에 보낸 메시지가 큐에 없다면? publisher confirms와 mandatory

## 요약
- 받아 줄 큐가 없는 메시지는 기본으로 조용히 버려진다. DLQ로도 가지 않는다.
- 브로커의 확인 응답(publisher confirms)만 켜면 버려진 메시지도 성공으로 보인다.
- mandatory를 함께 켜고, 확인 응답과 돌려받은 메시지를 둘 다 검사해야 한다.

## 문제 상황: 오류 없이 보냈는데 큐가 비어 있다면?
주문 서비스가 메시지를 보냈고 예외도 나지 않았다. 그런데 `order.queue`에는 메시지가 없고 `order.dlq`도 비어 있다면, 메시지는 어디로 갔을까?

1편과 2편에서는 큐에 들어온 메시지를 지키는 방법을 살펴보았다. 하지만 DLQ는 큐에 들어온 메시지에만 쓸 수 있다. 이번에는 메시지가 큐에 들어가기 전에 사라지는 경우를 알아보자.

## 1. 원인: 받아 줄 큐가 없으면 버려진다
생산자는 메시지를 큐에 직접 넣지 않는다. 교환기에 보내면, 교환기가 라우팅 키(목적지를 고를 때 쓰는 이름표)를 보고 연결된 큐로 넘긴다. 이때 키에 맞는 큐가 하나도 없으면 RabbitMQ는 기본으로 메시지를 버린다 ([Publishers](https://www.rabbitmq.com/docs/publishers)).

이런 일은 라우팅 키에 오타가 있거나, 큐를 교환기에 연결하는 작업을 빠뜨렸을 때 생긴다. 생산자에게는 아무 오류도 돌아오지 않으므로 로그만 봐서는 알 수 없다.

## 2. 확인 응답만 켜면 될까?
RabbitMQ에는 메시지를 받았는지 생산자에게 알려 주는 기능이 있다. publisher confirms라고 하며, 소비자가 보내는 ack를 브로커가 생산자에게 보내는 것이라고 생각하면 된다.

그런데 이것만으로는 부족하다. 받아 줄 큐가 없는 메시지에도 ack가 오기 때문이다 ([Confirms](https://www.rabbitmq.com/docs/confirms)). 이때의 ack는 "큐에 넣었다"가 아니라 "보낼 큐가 없다는 것까지 확인했다"는 뜻이다. ack만 보고 성공으로 처리하면 버려진 메시지도 성공이 된다.

그래서 mandatory라는 표시가 필요하다. 이것을 켜고 보내면 받아 줄 큐가 없을 때 메시지를 버리지 않고 생산자에게 돌려준다. 돌려주는 응답은 ack보다 먼저 온다.

```mermaid
sequenceDiagram
  participant P as 주문 서비스
  participant B as RabbitMQ
  P->>B: 주문 메시지 (mandatory, 키 오타)
  Note over B: 받아 줄 큐가 없음
  B-->>P: 1. 메시지를 돌려줌
  B-->>P: 2. ack
  Note over P: ack가 와도 돌려받았으면 실패
```

## 3. 해결: 두 응답을 모두 검사한다
다음은 메시지를 보낸 뒤 두 응답을 차례로 확인하는 코드다.

> 예제 기준: RabbitMQ 4.1, Spring AMQP 3.2, Spring Boot 3.5

```java
// spring.rabbitmq.publisher-confirm-type: correlated  ← publisher confirms
// spring.rabbitmq.publisher-returns: true             ← 돌려받은 메시지 받기
// spring.rabbitmq.template.mandatory: true            ← mandatory

CorrelationData cd = new CorrelationData(msg.id());    // ← 이 메시지의 응답을 담을 객체
rabbitTemplate.convertAndSend("order.exchange", "order.created", msg, cd);

CorrelationData.Confirm confirm = cd.getFuture().get(10, TimeUnit.SECONDS);
if (!confirm.isAck())
    throw new IllegalStateException("브로커가 받지 못함");
if (cd.getReturned() != null)                          // ← ack가 와도 여기서 걸림
    throw new IllegalStateException("받아 줄 큐가 없음");
```

`CorrelationData`는 보낸 메시지와 돌아온 응답을 짝지어 주는 객체다. `order.created`에 맞는 큐가 없으면 RabbitMQ가 메시지를 돌려주고, 이 메시지는 ack가 도착하기 전에 `cd`에 담긴다 ([RabbitTemplate](https://docs.spring.io/spring-amqp/reference/3.2/amqp/template.html)). 따라서 ack를 기다린 뒤 `getReturned()`를 검사하면 된다.

10초 안에 응답이 없으면 `get()`에서 예외가 난다. 이때는 메시지가 들어갔는지 알 수 없다. 다시 보내면 같은 주문이 두 번 들어갈 수 있으므로, 소비자는 같은 메시지를 두 번 받아도 결과가 같게 만들어 두어야 한다.

## 4. 재발 방지: 소비자가 다시 보내는 경우도 확인한다
주문을 처리한 소비자가 결과를 다른 큐로 보낼 때도 같은 문제가 생긴다. 결과 메시지가 버려졌는데 원래 주문에 ack를 보내면, 주문과 결과가 모두 사라진다.

순서를 지키면 막을 수 있다. 결과 메시지를 보내고, 위의 두 가지를 확인한 다음에 원래 주문을 ack한다. 확인에 실패하면 2편에서 본 것처럼 `requeue=false`로 거절해 주문을 `order.dlq`에 남긴다.

## 5. 트레이드오프: 모든 메시지에 필요할까?
메시지마다 응답을 기다리면 그만큼 느려진다. 디스크에 저장해야 하는 메시지는 부하가 높을 때 확인 응답까지 수백 밀리초가 걸릴 수 있다 ([Confirms](https://www.rabbitmq.com/docs/confirms)).

| 방법 | 얻는 것 | 잃는 것 | 어울리는 메시지 |
|---|---|---|---|
| 확인하지 않음 | 가장 빠르고 단순하다 | 사라져도 모른다 | 일부 잃어도 되는 통계, 로그 |
| 보낼 때마다 기다림 | 실패를 바로 안다 | 한 건씩 기다려 느리다 | 주문처럼 잃으면 안 되는 메시지 |
| 응답을 나중에 모아서 확인 | 덜 느리다 | 실패한 메시지를 찾아 다시 보내는 코드가 필요하다 | 양이 많고 잃으면 안 되는 메시지 |

위 예제는 두 번째 방법이다. 주문처럼 하나하나가 중요하고 양이 많지 않다면 이 방법이 가장 이해하기 쉽다.

## 직접 해본 결과
[직접 작성] 로컬 RabbitMQ에서 라우팅 키를 일부러 틀리게 적고 비교한다.
- mandatory를 껐을 때: ack만 오고 메시지는 사라지는지
- mandatory를 켰을 때: `getReturned()`에 메시지가 담기는지

## 다음 단계
지금까지 메시지가 큐에 들어가기 전에 사라지는 이유와 확인하는 방법을 알아보았다. 세 편을 합치면 생산자에서 큐까지는 confirms와 mandatory가, 소비자의 장애는 ack가, 처리할 수 없는 메시지는 DLQ가 맡는다. 다음에는 실패한 메시지를 바로 다시 넣지 않고 시간을 두고 재시도하는 구성을 보면 된다.

## 참고 자료
- [RabbitMQ: Publishers](https://www.rabbitmq.com/docs/publishers)
- [RabbitMQ: Consumer Acknowledgements and Publisher Confirms](https://www.rabbitmq.com/docs/confirms)
- [Spring AMQP 3.2: RabbitTemplate](https://docs.spring.io/spring-amqp/reference/3.2/amqp/template.html)

---
작성일: 2026-12-28 · 버전: 초안(v1) · 수정 이력: `2026-11-16-rabbitmq-dlq-operations-v3.md`를 세 편으로 나누고 사실관계를 고쳐 다시 씀
