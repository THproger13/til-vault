# 시험용 대화

`dlq.jsonl`: `10-concepts/DLQ.md`의 원본 메모와 2026-10-23 복습 기록으로 만든 짧은 대화다. 실제 세션 기록을 복사한 것이 아니다.

`node scripts/til-auto/til-scan.mjs --trial --file scripts/til-auto/fixtures/dlq.jsonl`

기대 결과
- "헷갈림" 1개: 개념은 "RabbitMQ ack 모드", 헷갈린 상대는 "DLQ". 처음 생각은 "소비자가 죽으면 DLQ가 메시지를 지켜 준다"는 뜻. 갈 곳은 "새 inbox 메모 (기존 씨앗을 키움)".
- 첫 질문("dlq 란 ??")은 "모름"으로 나오거나 나오지 않는다. 나오면 갈 곳은 "건너뜀"(원본 메모에 이미 있음). 여기서 오해를 지어내면 실패다.
