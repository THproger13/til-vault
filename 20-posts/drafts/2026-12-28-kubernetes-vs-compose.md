---
title: 쿠버네티스는 도커의 상위 버전일까? 서버마다 compose로 배포하는 방식과 비교
status: draft
source_notes: ["[[쿠버네티스]]", "[[컨테이너 엔진]]"]
post_format: short
post_type: 선택 비교형
created_at: 2026-12-28
published_at:
version_info: Kubernetes apps/v1 Deployment, Docker Compose — 버전 확인 필요
---

> 발행 전 확인: ① "직접 해본 결과"가 비어 있음(`[직접 작성]`). ② 예제 버전이 정해지지 않았고, 예제 YAML은 실제 클러스터에서 실행해 보지 않았다. ③ "문제 상황"은 인터뷰 답변으로 썼으니 실제 경험과 맞는지 본다. 회사 업무가 드러나지 않게 일반화했다.

# 쿠버네티스는 도커의 상위 버전일까? 서버마다 compose로 배포하는 방식과 비교

## 요약
- 쿠버네티스는 도커의 상위 버전이 아니다. 컨테이너를 실행하는 층과 여러 서버를 관리하는 층으로 맡는 일이 다르다.
- 실제로 비교할 것은 "서버마다 compose로 배포하기"와 "여러 서버를 쿠버네티스 하나로 묶기"다.
- 이득은 배치, 교체, 복구에서 나온다. 대신 클러스터 자체를 운영하는 일이 새로 생긴다.

## 문제 상황: 왜 도커를 안 쓰고 쿠버네티스를 썼을까?
다른 시스템의 구성을 분석하다가, 아주 많은 VM(가상 서버)에서 여러 서비스를 쿠버네티스로 배포하고 운영하는 것을 보았다. 이때 "왜 도커를 안 썼지?"라는 의문이 들었다. 그때까지 쿠버네티스를 도커의 상위 버전 정도로 알고 있었기 때문이다.

찾아보니 질문부터 잘못되어 있었다. 둘은 하나를 고르는 관계가 아니었다. 그렇다면 서버가 많을 때 쿠버네티스는 무엇을 대신해 주고, 그 대가는 무엇일까? 이 글에서는 `order-app`이라는 앱을 여러 서버에 배포하는 상황을 예로 들어 살펴보자.

## 1. 도커와 쿠버네티스는 무엇이 다를까?
컨테이너는 앱과 실행에 필요한 것을 함께 묶어 실행하는 방법이다. 서버 한 대에서 이 컨테이너를 만들고 실행하고 관리하는 프로그램을 컨테이너 엔진이라고 하고, 도커가 여기에 속한다.

문제는 서버가 여러 대일 때 생긴다. 엔진은 자기 서버만 돌보므로, `order-app`을 어느 서버에 띄울지, 죽으면 누가 다시 띄울지, 새 버전으로 어떻게 바꿀지를 서버 바깥에서 챙겨야 한다. 쿠버네티스는 이 일을 맡는다. 여러 서버를 클러스터라는 하나의 묶음으로 관리하면서, 어느 서버에 몇 개를 띄울지 정하고 그 상태를 유지한다 ([Kubernetes: Overview](https://kubernetes.io/docs/concepts/overview/)).

이때 쿠버네티스가 컨테이너를 직접 실행하는 것은 아니다. 실행은 각 서버에 있는 컨테이너 런타임(컨테이너를 실제로 돌리는 프로그램)이 한다 ([Kubernetes: Cluster Architecture](https://kubernetes.io/docs/concepts/architecture/)). 따라서 도커의 다음 버전이 아니라, 컨테이너를 실행하는 층 위에 올라가는 관리 층이라고 생각하면 된다.

## 2. 그럼 무엇과 무엇을 비교해야 할까?
맡는 층이 다르니 도커와 쿠버네티스를 바로 비교하면 답이 나오지 않는다. 여러 서버에 배포하는 방법으로 놓고 보면 후보는 둘이다.

첫 번째는 서버마다 Docker Compose로 배포하는 방법이다. Compose는 여러 컨테이너로 된 앱을 YAML 파일 하나에 적어 두고 한 번에 실행하는 도구다 ([Docker Compose](https://docs.docker.com/compose/)). 두 번째는 서버들을 쿠버네티스 클러스터로 묶고, 클러스터에 배포하는 방법이다. 다음은 두 방법에서 `order-app`이 서버까지 가는 과정이다.

```mermaid
flowchart LR
  subgraph S["서버마다 compose"]
    U1["사람"] -->|"서버 1에 배포"| E1["엔진"] --> A1["order-app"]
    U1 -->|"서버 2에 배포"| E2["엔진"] --> A2["order-app"]
  end
  subgraph K["쿠버네티스"]
    U2["사람"] -->|"order-app 4개"| CP["컨트롤 플레인"]
    CP --> N1["서버 1<br/>런타임"] --> P1["order-app × 2"]
    CP --> N2["서버 2<br/>런타임"] --> P2["order-app × 2"]
  end
```

왼쪽은 사람이 서버마다 배포한다. 오른쪽은 사람이 "4개가 떠 있어야 한다"고 한 번 말하면, 컨트롤 플레인(클러스터 전체의 결정을 내리는 구성 요소)이 서버를 골라 나눠 띄운다.

이 차이는 설정 파일에서도 드러난다. 먼저 compose 파일을 보자.

> 예제 기준: Docker Compose (버전 확인 필요)

```yaml
# compose.yaml
services:
  order-app:
    image: example/order-app:1.0.0
    restart: always        # ← 이 서버 안에서만 다시 띄움
```

다음은 같은 앱을 쿠버네티스의 Deployment로 적은 것이다. Deployment는 앱을 어떤 이미지로 몇 개 띄울지 적어 두는 설정이다.

> 예제 기준: Kubernetes `apps/v1` (클러스터 버전 확인 필요)

```yaml
# deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata: { name: order-app }
spec:
  replicas: 4                              # ← 원하는 상태: 클러스터 전체에서 4개
  selector: { matchLabels: { app: order-app } }
  template:                                # ← 띄울 파드의 내용
    metadata: { labels: { app: order-app } }
    spec:
      containers:
        - name: order-app
          image: example/order-app:1.0.0   # ← 이 값을 바꾸면 교체가 시작됨
```

compose 파일에는 "이 서버에서 이 컨테이너를 띄워라"가 적혀 있고, Deployment에는 `replicas: 4`라는 원하는 상태가 적혀 있다. 쿠버네티스는 컨테이너를 파드라는 단위에 담아 띄우는데, 이 파드가 4개보다 적어지면 다시 채워 넣는다. 어느 서버에 띄울지는 파일 어디에도 없다. 그 결정을 쿠버네티스가 하기 때문이다.

## 3. 배포할 때 무엇이 편해질까?
여러 서버에 배포하면서 번거로웠던 것은 세 가지였다. 서버마다 같은 작업을 반복하는 것, 배포 중에 서비스가 끊기는 것, 실패했을 때 되돌리는 것이다. 다음은 이 세 가지가 두 방법에서 어떻게 달라지는지 정리한 표다.

| 번거로운 점 | 서버마다 compose | 쿠버네티스 |
|---|---|---|
| 같은 작업 반복 | 서버마다 배포 명령을 실행한다 | 클러스터에 한 번 적용하면 서버를 골라 배치한다 ([Overview](https://kubernetes.io/docs/concepts/overview/)) |
| 배포 중 끊김 | 기존 컨테이너를 멈추고 지운 뒤 새로 만든다 ([Compose in production](https://docs.docker.com/compose/how-tos/production/)) | 새 버전을 띄우면서 옛 버전을 조금씩 내린다 ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)) |
| 실패했을 때 되돌리기 | 이전 이미지로 다시 배포한다 | 명령 한 번으로 이전 버전으로 되돌린다. 자동은 아니다 ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)) |

두 번째 줄의 조금씩 바꾸는 방식을 롤링 업데이트라고 한다. 기본값이면 원하는 개수의 75% 이상이 늘 떠 있다. `order-app`을 4개로 정했다면 교체하는 동안 3개에서 5개 사이가 유지된다.

세 번째 줄은 오해하기 쉽다. 새 버전이 제대로 뜨지 않으면 쿠버네티스는 배포가 멈췄다는 상태만 알려 주고, 이전 버전으로 알아서 돌아가지는 않는다. 되돌리려면 `kubectl rollout undo deployment/order-app`을 직접 실행해야 한다. `kubectl`은 쿠버네티스에 명령을 보내는 도구다.

반대로 달라지지 않는 것도 있다. 쿠버네티스는 소스 코드를 빌드하지 않으므로, 이미지를 만드는 과정은 두 방법 모두 따로 준비해야 한다 ([Overview](https://kubernetes.io/docs/concepts/overview/)).

## 4. 트레이드오프: 그 대신 무엇을 떠안게 될까?
배포가 편해지는 대신 클러스터를 운영하는 일이 생긴다.

| | 서버마다 compose | 쿠버네티스 |
|---|---|---|
| 얻는 것 | 구조가 단순하고 추가 서버가 필요 없다 | 배치, 교체, 복구를 맡길 수 있다 |
| 잃는 것 | 서버가 늘수록 사람이 챙길 일이 늘어난다 | 컨트롤 플레인과 클러스터 데이터를 운영해야 한다 |
| 맞지 않는 경우 | 서버가 많고 배포가 잦을 때 | 서버가 적고 배포가 드물거나, 클러스터를 맡을 사람이 없을 때 |

먼저 관리용 서버가 필요하다. 컨트롤 플레인 한 대가 죽어도 버티게 구성하려면, 설치 도구인 kubeadm 문서 기준으로 최소 3대가 있어야 한다 ([Kubernetes: HA topology](https://kubernetes.io/docs/setup/production-environment/tools/kubeadm/ha-topology/)). 클러스터의 모든 상태는 etcd라는 저장소에 들어 있으므로 백업 계획도 세워야 한다 ([Cluster Architecture](https://kubernetes.io/docs/concepts/architecture/)).

또한 쿠버네티스를 쓴다고 운영 환경이 모두 갖춰지는 것은 아니다. 로그 수집, 모니터링, 데이터베이스, 메시지 큐는 기본으로 들어 있지 않다 ([Overview](https://kubernetes.io/docs/concepts/overview/)).

## 5. 그래서 언제 쿠버네티스를 골라야 할까?
"서버가 몇 대부터"라는 기준은 이번에 살펴본 공식 문서에서 찾지 못했다. 서버 수만 보기보다 다음 질문에 답해 보는 편이 낫다.

- 같은 배포 작업을 여러 서버에 자주 반복하고 있는가?
- 배포하는 동안 서비스가 끊기면 안 되는가?
- 컨트롤 플레인과 etcd를 맡아 운영할 사람이 있는가?

앞의 두 질문에 "그렇다"가 나와도 세 번째가 "아니다"라면, 배포의 번거로움이 클러스터 운영의 번거로움으로 바뀔 뿐이다. 이때는 compose를 유지하면서 서버마다 반복하는 작업부터 자동화하는 것도 방법이다.

## 직접 해본 결과
[직접 작성] 아래 중 하나만 적어도 된다. 회사 정보는 뺀다.
- 최근 배포 한 번에서 같은 작업을 서버 몇 대에 반복했는지, 서비스가 얼마나 끊겼는지
- 테스트용 클러스터에 위 Deployment를 올리고 이미지를 바꿨을 때 파드가 어떻게 교체되는지

## 다음 단계
지금까지 도커와 쿠버네티스가 맡는 층이 다르다는 것과, 여러 서버에 배포할 때 무엇을 얻고 무엇을 떠안는지를 알아보았다. 쿠버네티스를 검토하게 된다면 다음에는 컨트롤 플레인이 어떻게 구성되는지부터 보면 된다. 위의 세 번째 질문에 답하려면 무엇을 운영해야 하는지 알아야 하기 때문이다.

## 참고 자료
- [Kubernetes: Overview](https://kubernetes.io/docs/concepts/overview/)
- [Kubernetes: Cluster Architecture](https://kubernetes.io/docs/concepts/architecture/)
- [Kubernetes: Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)
- [Kubernetes: Options for Highly Available Topology](https://kubernetes.io/docs/setup/production-environment/tools/kubeadm/ha-topology/)
- [Docker Compose](https://docs.docker.com/compose/)
- [Docker Compose: Use Compose in production](https://docs.docker.com/compose/how-tos/production/)

---
작성일: 2026-12-28 · 버전: 초안(v1) · 수정 이력: 없음
